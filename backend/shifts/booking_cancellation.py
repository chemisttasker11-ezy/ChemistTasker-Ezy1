"""Canonical confirmed posted-booking cancellation use cases (M8).

The booking lock order is Shift → profiles/offers → worker → assignments.
Assignments are retained using the existing inactive-history marker, so current
booking, attendance, reminders and availability cannot keep treating them as
live. No charge, invoice, bank or provider operation happens in this service.
"""
import hashlib
import json
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID

from django.core.exceptions import ValidationError as ModelValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from shifts.booking import lock_booking_offers, lock_booking_workers
from shifts.cancellation_models import BookingCancellation, CancellationAction, CancellationOccurrence
from shifts.cancellation_policy import POLICY_VERSION, confirmed_outside_assignment, occurrence_financial_facts
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.notifications import shift_manager_recipients
from shifts.cancellation_port import cancellation_services


def _hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), default=str).encode()).hexdigest()


def _ids(values):
    if not isinstance(values, list) or not values or len(values) > 200 or any(type(i) is not int or i <= 0 for i in values):
        raise ValidationError({'assignment_ids': 'Choose the exact booked occurrences to cancel.'})
    if len(set(values)) != len(values):
        raise ValidationError({'assignment_ids': 'Choose each occurrence only once.'})
    return sorted(values)


def request_uuid(value):
    try:
        return UUID(str(value))
    except (TypeError, ValueError, AttributeError):
        raise ValidationError({'request_key': 'A valid request key is required.'})


def actor_party(actor, shift, worker_id, *, party=None):
    if not actor.is_active:
        raise PermissionDenied()
    allowed = []
    if actor.pk == worker_id:
        allowed.append('worker')
    if user_can_manage_pharmacy(actor, shift.pharmacy):
        allowed.append('pharmacy')
    if party is not None:
        if party not in allowed:
            raise PermissionDenied('This account cannot act for that booking party.')
        return party
    if len(allowed) > 1:
        raise ValidationError({'party': 'Choose whether you are acting as the worker or the pharmacy.'})
    if not allowed:
        raise NotFound()
    return allowed[0]


def case_access(actor, case):
    return bool(actor.is_active and (case.worker_id == actor.pk or
        (case.pharmacy_id and user_can_manage_pharmacy(actor, case.pharmacy))))


def _qualifying_late_public_occurrence(case):
    return any(row['within_72_hours'] and cancellation_services().qualifies_public_reliability(row)
               for row in case.snapshot['occurrences'])


def _assignments(shift, ids, *, lock=False):
    qs = ShiftSlotAssignment.objects.filter(shift=shift, pk__in=ids).select_related('slot', 'shift__pharmacy', 'source_offer')
    if lock:
        qs = qs.select_for_update(of=('self',))
    rows = list(qs.order_by('pk'))
    if len(rows) != len(ids) or len({row.user_id for row in rows}) != 1:
        raise ValidationError({'assignment_ids': 'Choose booked occurrences for one worker on this posting.'})
    return rows


def _preview(actor, shift, rows, *, party=None, kind='cancel', now=None):
    now = now or timezone.now()
    acting_party = actor_party(actor, shift, rows[0].user_id, party=party)
    if kind not in ('cancel', 'mutual', 'no_show'):
        raise ValidationError({'kind': 'Choose a supported cancellation or incident type.'})
    if any(row.cover_released_at or not confirmed_outside_assignment(row) for row in rows):
        raise ValidationError({'detail': 'Only current confirmed outside bookings use this cancellation workflow.'})
    facts = [{**occurrence_financial_facts(row, now), 'terms_fingerprint': _hash(row.engagement_terms_snapshot)}
             for row in rows]
    if kind == 'no_show' and (acting_party != 'pharmacy' or any(
            datetime.fromisoformat(row['start_at']) > now for row in facts)):
        raise ValidationError({'kind': 'The pharmacy may report a no-show only after the booked start.'})
    if kind != 'no_show' and any(datetime.fromisoformat(row['end_at']) <= now for row in facts):
        raise ValidationError({'detail': 'Completed work cannot be cancelled. Ask support to review the recorded history.'})
    snapshot = {'policy_version': POLICY_VERSION, 'shift_id': shift.pk, 'pharmacy_id': shift.pharmacy_id,
                'worker_id': rows[0].user_id, 'party': acting_party, 'kind': kind, 'occurrences': facts,
                'fee_amount': '0.00' if kind == 'mutual' else str(sum((Decimal(row['fee_amount']) for row in facts), Decimal('0.00'))),
                'super_amount': '0.00', 'fee_recipient': 'worker' if acting_party == 'pharmacy' and kind != 'no_show' else 'pharmacy'}
    # A changed acceptance/version must be reviewed even if price and times match.
    token = _hash({'actor': actor.pk, 'preview': snapshot,
                   'terms': [row.engagement_terms_snapshot for row in rows]})
    return {**snapshot, 'preview_token': token}


def cancellation_preview(actor, *, shift_id, assignment_ids, party=None, kind='cancel', now=None):
    shift = Shift.objects.select_related('pharmacy').filter(pk=shift_id).first()
    if shift is None:
        raise NotFound()
    return _preview(actor, shift, _assignments(shift, _ids(assignment_ids)), party=party, kind=kind, now=now)


def audit_state(case):
    """Minimal permanent decision history, excluding reasons and private proof."""
    return {field: str(getattr(case, field)) if getattr(case, field) is not None else None
            for field in ('state', 'fee_amount', 'fee_state', 'incident_state', 'platform_remedy',
                          'invoice_id', 'replacement_worker_id', 'cancelled_at', 'response_due_at',
                          'appeal_until', 'support_due_at', 'resolved_at')}


def _action(case, actor, kind, summary, *, key=None, evidence='', before=None):
    kwargs = dict(case=case, actor=actor, original_actor_id=actor.pk if actor else None,
                  kind=kind, summary=summary, private_evidence=evidence,
                  before=before or {}, after=audit_state(case))
    if key is not None:
        kwargs['request_key'] = request_uuid(key)
    action = CancellationAction.objects.create(**kwargs)
    # Existing M14 durable catalogue/outbox; rollback also removes the receipt.
    from notifications.alerts import emit_alert
    users = {case.worker_id} if case.worker_id else set()
    if case.shift_id:
        users.update(user.pk for user in shift_manager_recipients(case.shift) if case_access(user, case))
    emit_alert(event_key=f'cancellation:{case.pk}:action:{action.pk}', kind='booking_cancellation_update',
               recipient_ids=users, action_url=f'/dashboard/booking-cancellations/{case.pk}')
    return action


def _release(case, rows, *, now):
    for row in rows:
        if row.cover_released_at:
            raise ValidationError({'detail': 'The booking changed. Refresh before confirming cancellation.'})
        from shifts.assignment_lifecycle import release_cancelled_booking
        release_cancelled_booking(row, case, at=now)
    offer_ids = {row.source_offer_id for row in rows if row.source_offer_id}
    for offer in ShiftOffer.objects.filter(pk__in=offer_ids):
        if not offer.slot_assignments.filter(cover_released_at__isnull=True).exists():
            offer.status = ShiftOffer.Status.DECLINED
            offer.save(update_fields=['status', 'updated_at'])
    case.cancelled_at = now
    case.state = 'cancelled'
    case.appeal_until = now + timedelta(days=14)
    if case.kind == 'mutual':
        case.fee_amount = 0
        case.fee_state = 'waived'
        case.incident_state = 'waived'
    elif case.initiator == 'worker' or case.kind == 'no_show':
        case.incident_state = 'pending' if _qualifying_late_public_occurrence(case) else 'none'
        case.support_due_at = now + timedelta(days=5) if case.incident_state == 'pending' else None
        case.platform_remedy = 'choice_required'
    case.save()


@transaction.atomic
def request_cancellation(actor, *, shift_id, assignment_ids, request_key, preview_token, reason,
                         kind='cancel', party=None, now=None):
    now = now or timezone.now()
    ids, key = _ids(assignment_ids), request_uuid(request_key)
    reason = str(reason or '').strip()
    if not reason or len(reason) > 2000 or kind not in ('cancel', 'mutual', 'no_show'):
        raise ValidationError({'reason': 'Give a reason of 1–2000 characters and a valid cancellation type.'})
    shift = Shift.objects.select_for_update().select_related('pharmacy').filter(pk=shift_id).first()
    if shift is None:
        raise NotFound()
    rows = _assignments(shift, ids)
    acting_party = actor_party(actor, shift, rows[0].user_id, party=party)
    fingerprint = _hash({'shift': shift_id, 'ids': ids, 'kind': kind, 'party': acting_party, 'reason': reason})
    existing = BookingCancellation.objects.filter(original_actor_id=actor.pk, request_key=key).first()
    if existing:
        if existing.request_fingerprint != fingerprint or not case_access(actor, existing):
            raise ValidationError({'request_key': 'This key was already used for a different request.'})
        return existing
    lock_booking_offers(shift, offer_ids={row.source_offer_id for row in rows if row.source_offer_id})
    lock_booking_workers({rows[0].user_id, actor.pk})
    actor = type(actor).objects.get(pk=actor.pk)
    existing = BookingCancellation.objects.filter(original_actor_id=actor.pk, request_key=key).first()
    if existing:
        if existing.request_fingerprint != fingerprint or not case_access(actor, existing):
            raise ValidationError({'request_key': 'This key was already used for a different request.'})
        return existing
    rows = _assignments(shift, ids, lock=True)
    preview = _preview(actor, shift, rows, party=acting_party, kind=kind, now=now)
    if preview_token != preview['preview_token']:
        raise ValidationError({'preview_token': 'The booking or fee band changed. Review the current preview.'})
    if CancellationOccurrence.objects.filter(original_assignment_id__in=ids, active=True).exists():
        raise ValidationError({'detail': 'A cancellation or no-show case already exists for this booking.'})
    if kind == 'no_show' and (acting_party != 'pharmacy' or any(
            datetime.fromisoformat(row['start_at']) > now for row in preview['occurrences'])):
        raise ValidationError({'kind': 'The pharmacy may report a no-show only after the booked start.'})
    preview.pop('preview_token')
    case = BookingCancellation.objects.create(
        shift=shift, pharmacy=shift.pharmacy, worker_id=rows[0].user_id,
        requested_by=actor, original_actor_id=actor.pk, request_key=key, request_fingerprint=fingerprint,
        initiator=acting_party, kind=kind, reason=reason, snapshot=preview, fee_amount=Decimal(preview['fee_amount']),
        public_origin=any(cancellation_services().qualifies_public_reliability(row.engagement_terms_snapshot) for row in rows),
        state='awaiting_agreement' if kind == 'mutual' else 'response_due' if kind == 'no_show' else 'cancelled',
        response_due_at=now + timedelta(hours=48) if kind == 'no_show' else None,
        support_due_at=now + timedelta(days=5) if kind == 'no_show' else None,
    )
    CancellationOccurrence.objects.bulk_create([CancellationOccurrence(
        case=case, assignment=row, original_assignment_id=row.pk, snapshot=facts,
    ) for row, facts in zip(rows, preview['occurrences'])])
    if kind == 'cancel':
        _release(case, rows, now=now)
    elif kind == 'no_show':
        case.snapshot['fee_recipient'] = 'pharmacy'
        case.save(update_fields=['snapshot'])
    _action(case, actor, 'requested', 'A no-show was reported. The worker has 48 hours to respond.'
            if kind == 'no_show' else 'A mutual cancellation was proposed.' if kind == 'mutual'
            else 'The confirmed booking was cancelled.', key=key, before={'state': 'confirmed'})
    return case


def account_booking_obligations(user):
    """Side-effect-free M13 preflight; includes owner and worker obligations.

    Ordinary internal assignments are returned separately as manager obligations
    so identity cannot silently delete them through a posted cancellation route.
    """
    now = timezone.now()
    rows = ShiftSlotAssignment.objects.filter(
        Q(user=user) | Q(shift__pharmacy__owner__user=user), cover_released_at__isnull=True,
    ).select_related('shift__pharmacy', 'source_offer', 'slot').order_by('pk')
    result = []
    for row in rows:
        from shifts.occurrences import assignment_occurrence
        from datetime import date, time
        from zoneinfo import ZoneInfo
        occurrence = assignment_occurrence(row)
        end = datetime.combine(date.fromisoformat(occurrence['date']), time.fromisoformat(occurrence['end_time']),
                               ZoneInfo(occurrence['timezone']))
        if occurrence['end_time'] <= occurrence['start_time']:
            end += timedelta(days=1)
        if end <= now:
            continue
        result.append({**occurrence, 'shift_id': row.shift_id, 'pharmacy_id': row.shift.pharmacy_id,
                       'party': 'worker' if row.user_id == user.pk else 'pharmacy',
                       'kind': 'BOOKING' if confirmed_outside_assignment(row) else 'INTERNAL_ROSTER',
                       'end_at': end.isoformat()})
    return result


def authorize_cancellation_alert(event):
    try:
        prefix, case_id, action_prefix, action_id = event.event_key.split(':')
        if prefix != 'cancellation' or action_prefix != 'action':
            return False
        case = BookingCancellation.objects.select_related('pharmacy').get(pk=case_id, actions__pk=action_id)
    except (ValueError, TypeError, ModelValidationError, BookingCancellation.DoesNotExist):
        return False
    return case_access(event.user, case) and event.action_url == f'/dashboard/booking-cancellations/{case.pk}'


def lock_cancellation_case(case_id, actor=None):
    """Acquire canonical booking locks before the case lock, never in reverse."""
    existing = BookingCancellation.objects.filter(pk=case_id).first()
    if existing is None:
        raise NotFound()
    if existing.shift_id:
        shift = Shift.objects.select_for_update().get(pk=existing.shift_id)
        ids = list(existing.occurrences.values_list('original_assignment_id', flat=True))
        rows = list(ShiftSlotAssignment.objects.filter(shift=shift, pk__in=ids))
        lock_booking_offers(shift, offer_ids={row.source_offer_id for row in rows if row.source_offer_id})
        lock_booking_workers({value for value in (existing.worker_id, actor.pk if actor else None) if value})
    return BookingCancellation.objects.select_for_update(of=('self',)).select_related('shift__pharmacy', 'pharmacy').get(pk=case_id)


def _repeat_action(case, actor, key, kind, text, evidence=''):
    key = request_uuid(key)
    action = case.actions.filter(original_actor_id=actor.pk, request_key=key).first()
    if action and (action.kind != kind or action.summary != text or action.private_evidence != evidence):
        raise ValidationError({'request_key': 'This action key was already used for another response.'})
    return action


@transaction.atomic
def respond_to_mutual(actor, *, case_id, agree, request_key, now=None):
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case) or actor.pk == case.original_actor_id:
        raise PermissionDenied('The other booking party must respond.')
    party = actor_party(actor, case.shift, case.worker_id,
                        party='pharmacy' if case.initiator == 'worker' else 'worker')
    if type(agree) is not bool:
        raise ValidationError({'agree': 'Choose agree or decline.'})
    kind, summary = ('mutual_agreed', 'Both parties agreed to cancellation.') if agree else ('mutual_declined', 'Mutual cancellation was declined.')
    if _repeat_action(case, actor, request_key, kind, summary):
        return case
    if case.kind != 'mutual' or case.state != 'awaiting_agreement' or party == case.initiator:
        raise ValidationError({'detail': 'This case is no longer awaiting your agreement.'})
    before = audit_state(case)
    if agree:
        rows = _assignments(case.shift, list(case.occurrences.values_list('original_assignment_id', flat=True)), lock=True)
        for row, facts in zip(rows, case.snapshot['occurrences']):
            if _hash(row.engagement_terms_snapshot) != facts['terms_fingerprint'] or datetime.fromisoformat(facts['end_at']) <= now:
                raise ValidationError({'detail': 'The booked work changed or ended. Review a new cancellation request.'})
        _release(case, rows, now=now)
    else:
        case.state = 'declined'
        case.occurrences.update(active=False)
        case.save(update_fields=['state', 'updated_at'])
    _action(case, actor, kind, summary, key=request_key, before=before)
    return case


@transaction.atomic
def submit_case_response(actor, *, case_id, kind, message, request_key, evidence='', now=None):
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    message, evidence = str(message or '').strip(), str(evidence or '').strip()
    if not message or len(message) > 4000 or len(evidence) > 12000 or kind not in ('response', 'dispute', 'appeal'):
        raise ValidationError({'message': 'Give a response of 1–4000 characters and a supported action.'})
    if _repeat_action(case, actor, request_key, kind, message, evidence):
        return case
    if kind == 'response':
        if case.kind != 'no_show' or actor.pk != case.worker_id or case.state != 'response_due' or now > case.response_due_at:
            raise ValidationError({'detail': 'The 48-hour response window is closed. Use the appeal or support route.'})
    elif kind == 'appeal':
        if not case.appeal_until or now > case.appeal_until or case.state == 'awaiting_agreement':
            raise ValidationError({'detail': 'The 14-day appeal window is closed.'})
    elif case.state not in ('cancelled', 'disputed', 'response_due'):
        raise ValidationError({'detail': 'This case cannot be disputed in its current state.'})
    if evidence and kind not in ('dispute', 'appeal'):
        raise ValidationError({'evidence': 'Proof is requested only for a dispute or appeal.'})
    before = audit_state(case)
    case.state = 'disputed'
    if case.incident_state == 'counted':
        case.incident_state = 'pending'
    case.support_due_at = min(case.support_due_at, now + timedelta(days=5)) if case.support_due_at else now + timedelta(days=5)
    case.save(update_fields=['state', 'incident_state', 'support_due_at', 'updated_at'])
    _action(case, actor, kind, message, key=request_key, evidence=evidence, before=before)
    return case


@transaction.atomic
def resolve_cancellation_case(actor, *, case_id, outcome, summary, request_key, now=None):
    """Support's permanent reviewed decision; no implicit ban or provider charge."""
    now = now or timezone.now()
    if not actor.is_active or not actor.is_staff or not actor.has_perm('shifts.change_bookingcancellation'):
        raise PermissionDenied('Support case permission is required.')
    summary = str(summary or '').strip()
    if not summary or len(summary) > 4000 or outcome not in ('uphold', 'waive', 'reject_no_show'):
        raise ValidationError({'summary': 'Provide the reviewed outcome and a shareable explanation.'})
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not actor.is_active or not actor.is_staff or not actor.has_perm('shifts.change_bookingcancellation'):
        raise PermissionDenied('Support case permission is required.')
    action_kind = f'resolution_{outcome}'
    if _repeat_action(case, actor, request_key, action_kind, summary):
        return case
    if case.state in ('awaiting_agreement', 'declined'):
        raise ValidationError({'detail': 'An undecided mutual cancellation cannot be resolved as a unilateral cancellation.'})
    if case.kind == 'no_show' and outcome != 'reject_no_show' and now < case.response_due_at:
        raise ValidationError({'detail': 'The worker must receive the full 48-hour no-show response window.'})
    if outcome == 'waive' and not case.actions.exclude(private_evidence='').exists():
        raise ValidationError({'evidence': 'Record the disputed evidence before waiving the fee.'})
    before = audit_state(case)
    if outcome == 'reject_no_show':
        if case.kind != 'no_show' or case.cancelled_at:
            raise ValidationError({'detail': 'Only an unconfirmed no-show may be rejected.'})
        case.occurrences.update(active=False)
        case.fee_amount, case.fee_state, case.incident_state = 0, 'waived', 'waived'
    else:
        if not case.cancelled_at:
            rows = _assignments(case.shift, list(case.occurrences.values_list('original_assignment_id', flat=True)), lock=True)
            _release(case, rows, now=now)
        if outcome == 'waive':
            case.fee_amount, case.fee_state, case.incident_state = 0, 'waived', 'waived'
        elif case.kind != 'mutual' and (case.initiator == 'worker' or case.kind == 'no_show') and _qualifying_late_public_occurrence(case):
            case.incident_state = 'counted'
    case.state, case.resolved_at, case.resolution_summary = 'resolved', now, summary
    if case.invoice_id and Decimal(case.invoice.source_snapshot.get('fee_amount', case.fee_amount)) != case.fee_amount:
        # A support outcome never silently rewrites an issued or paid invoice.
        # Its issuer reviews the existing M6 document/payment revision history.
        case.fee_state = 'review'
    case.appeal_until, case.support_due_at = now + timedelta(days=14), None
    case.save()
    _action(case, actor, action_kind, summary, key=request_key, before=before)
    return case


@transaction.atomic
def choose_platform_remedy(actor, *, case_id, remedy, request_key, target_visibility=None, notify_matches=False):
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    if type(notify_matches) is not bool or (remedy != 'repost' and (target_visibility or notify_matches)):
        raise ValidationError({'remedy': 'Audience and match alerts apply only to a replacement posting.'})
    summary = f'The pharmacy requested {remedy} of the platform booking fee.'
    if remedy == 'repost':
        summary += f' Audience: {target_visibility or "current"}; matching alerts: {"yes" if notify_matches else "no"}.'
    if _repeat_action(case, actor, request_key, f'remedy_{remedy}', summary):
        return case
    before = audit_state(case)
    cancellation_services().request_platform_remedy(case, actor=actor, remedy=remedy)
    if remedy == 'repost':
        from shifts.escalation import _has_open_posted_work, allowed_tiers, escalate_shift
        if not _has_open_posted_work(case.shift, timezone.now()):
            raise ValidationError({'remedy': 'There is no future open occurrence to repost. Review a refund or contact support.'})
        if target_visibility and target_visibility != case.shift.visibility:
            escalate_shift(case.shift, allowed_tiers=allowed_tiers(case.pharmacy), target_visibility=target_visibility)
            case.shift.refresh_from_db()
        case.shift.is_urgent = True
        case.shift.save(update_fields=['is_urgent'])
        if notify_matches:
            from shifts.cancellation_notifications import emit_replacement_matches
            emit_replacement_matches(case)
    _action(case, actor, f'remedy_{remedy}', summary, key=request_key, before=before)
    return case


@transaction.atomic
def prepare_cancellation_invoice(actor, *, case_id, request_key):
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    summary = 'A cancellation pay invoice draft was prepared for the beneficiary to review.'
    if _repeat_action(case, actor, request_key, 'invoice_draft', summary):
        return case
    before = audit_state(case)
    cancellation_services().prepare_cancellation_invoice(case, actor=actor)
    _action(case, actor, 'invoice_draft', summary, key=request_key, before=before)
    return case
