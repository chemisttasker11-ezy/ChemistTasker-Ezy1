"""Read-only party receipts; never promote an offer outcome into worked history."""
from datetime import date
from heapq import merge
from itertools import islice
from uuid import UUID

from django.contrib.auth import get_user_model
from django.core import signing
from django.db.models import CharField, OuterRef, Q, Subquery
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Cast
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.cancellation_views import PrivateCancellationView, controlled_pharmacy_ids
from shifts.models import ShiftOffer


PAGE_SIZE = 30
CURSOR_SALT = 'shifts.booking-history-outcomes'
CASE_STREAM, OFFER_STREAM = 1, 0
NO_SHOW_DECISIONS = ('resolution_uphold', 'resolution_waive', 'resolution_reject_no_show')


class OutcomeQuery(serializers.Serializer):
    side = serializers.ChoiceField(choices=('worker', 'pharmacy'))
    pharmacy_id = serializers.IntegerField(min_value=1, required=False)
    cursor = serializers.CharField(max_length=1024, required=False)

    def validate(self, values):
        if values['side'] == 'worker' and 'pharmacy_id' in values:
            raise serializers.ValidationError({'pharmacy_id': 'Use the pharmacy view to select a pharmacy.'})
        return values


def _cursor(value, scope):
    if value is None:
        return None
    try:
        cursor_scope, instant, source, pk = signing.loads(value, salt=CURSOR_SALT)
        instant = parse_datetime(instant)
        if cursor_scope != scope or instant is None or instant.utcoffset() is None:
            raise ValueError
        if source == CASE_STREAM:
            pk = UUID(pk)
        elif source == OFFER_STREAM:
            pk = int(pk)
        else:
            raise ValueError
    except (TypeError, ValueError, OverflowError, signing.BadSignature):
        raise ValidationError({'cursor': 'This page is no longer available. Reload the first page.'})
    return instant, source, pk


def _page_stream(query, cursor, source):
    if cursor is not None:
        instant, cursor_source, pk = cursor
        older = Q(created_at__lt=instant)
        if source < cursor_source:
            older |= Q(created_at=instant)
        elif source == cursor_source:
            older |= Q(created_at=instant, pk__lt=pk)
        query = query.filter(older)
    # Creation is immutable, unlike the offer's update time or a review state.
    # This keeps subsequent pages stable even while support reviews an incident.
    return ((row.created_at, source, row.pk, row) for row in
            query.order_by('-created_at', '-pk')[:PAGE_SIZE + 1])


def _work_dates(terms, fallback=None):
    items = terms.get('occurrences') if isinstance(terms, dict) else None
    dates = set()
    for item in items if isinstance(items, list) else ():
        value = item.get('date') if isinstance(item, dict) else None
        if not isinstance(value, str):
            continue
        try:
            dates.add(date.fromisoformat(value).isoformat())
        except ValueError:
            continue
    if dates:
        return sorted(dates)
    return [fallback.isoformat()] if fallback is not None else []


def _case_row(row, *, worker_side):
    if row.kind == 'no_show':
        verdict = row.latest_no_show_decision
        outcome = 'no_show_reported'
        if row.state == 'resolved' and verdict == 'resolution_reject_no_show':
            outcome = 'no_show_dismissed'
        elif row.state == 'resolved' and row.cancelled_at and verdict == 'resolution_uphold':
            outcome = 'no_show_confirmed'
        elif row.state == 'resolved':
            outcome = 'no_show_reviewed'
    else:
        outcome = 'cancelled'  # Only evidenced releases enter this stream.
    return {
        'key': f'case:{row.pk}', 'outcome': outcome, 'state': row.state,
        'work_dates': _work_dates(row.snapshot),
        'pharmacy_name': row.pharmacy.name if row.pharmacy_id else 'Former pharmacy',
        'worker_name': None if worker_side else (
            (row.worker.get_full_name().strip() or 'Booked worker') if row.worker_id else 'Former worker'),
        'case_id': str(row.pk),
    }


def _offer_row(row, *, worker_side):
    return {
        'key': f'offer:{row.pk}', 'outcome': 'offer_expired', 'state': None,
        'work_dates': _work_dates(row.engagement_terms_snapshot, row.offered_slot_date),
        # Historical offers do not freeze the original anonymity setting or
        # display name. Never derive either from a potentially edited shift.
        'pharmacy_name': None,
        'worker_name': None if worker_side else row.user.get_full_name().strip() or 'Offered worker',
        'case_id': None,
    }


class BookingHistoryOutcomesView(PrivateCancellationView):
    def get(self, request):
        query = OutcomeQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        values = query.validated_data
        actor = get_user_model().objects.filter(
            pk=request.user.pk, is_active=True, deleted_at__isnull=True,
        ).first()
        if actor is None:
            raise NotFound()
        worker_side = values['side'] == 'worker'
        pharmacy_id = values.get('pharmacy_id')
        scope = [actor.pk, values['side'], pharmacy_id]
        cursor = _cursor(values.get('cursor'), scope)
        cases = BookingCancellation.objects.filter(
            Q(kind__in=('cancel', 'mutual'), cancelled_at__isnull=False) | Q(kind='no_show'),
        )
        # A row becomes expired only when the existing offer/checkout domain
        # records it. This read neither expires pending offers nor touches billing.
        offers = ShiftOffer.objects.filter(
            status=ShiftOffer.Status.EXPIRED, shift__is_roster_container=False,
        ).alias(
            frozen_worker=Cast(KeyTextTransform('worker_id', 'engagement_terms_snapshot'), output_field=CharField()),
        )
        exact_frozen_worker = Q(frozen_worker=Cast('user_id', output_field=CharField()))
        if worker_side:
            cases = cases.filter(worker_id=actor.pk)
            offers = offers.filter(user_id=actor.pk).filter(Q(frozen_worker__isnull=True) | exact_frozen_worker)
        else:
            pharmacies = controlled_pharmacy_ids(actor)
            if pharmacy_id is not None:
                if pharmacy_id not in pharmacies:
                    raise NotFound()
                pharmacies = [pharmacy_id]
            cases = cases.filter(pharmacy_id__in=pharmacies)
            # A pending offer does not necessarily retain its original site;
            # a shift may have moved after expiry. The accepted-intent snapshot
            # is the sole site evidence, regardless of the shift's current site.
            offers = offers.filter(
                exact_frozen_worker,
                engagement_terms_snapshot__version=1,
                engagement_terms_snapshot__pharmacy_id__in=pharmacies,
            )
        latest_decision = CancellationAction.objects.filter(
            case_id=OuterRef('pk'), kind__in=NO_SHOW_DECISIONS,
        ).order_by('-created_at', '-pk').values('kind')[:1]
        cases = cases.select_related('pharmacy', 'worker').annotate(latest_no_show_decision=Subquery(latest_decision))
        offers = offers.select_related('user')
        rows = list(islice(merge(
            _page_stream(cases, cursor, CASE_STREAM), _page_stream(offers, cursor, OFFER_STREAM),
            key=lambda item: item[:3], reverse=True,
        ), PAGE_SIZE + 1))
        next_cursor = None
        if len(rows) > PAGE_SIZE:
            instant, source, pk, _ = rows[PAGE_SIZE - 1]
            next_cursor = signing.dumps([scope, instant.isoformat(), source, str(pk)], salt=CURSOR_SALT)
        return Response({'results': [
            (_case_row if source == CASE_STREAM else _offer_row)(row, worker_side=worker_side)
            for _, source, _, row in rows[:PAGE_SIZE]
        ], 'next': next_cursor})
