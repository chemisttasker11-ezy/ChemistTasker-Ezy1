"""Canonical confirmed posted-booking cancellation use cases (M8).

The booking lock order is Shift → profiles/offers → worker → assignments.
Assignments are retained using the existing inactive-history marker, so current
booking, attendance, reminders and availability cannot keep treating them as
live. No charge, invoice, bank or provider operation happens in this service.
"""
import hashlib
import json
from copy import copy
from datetime import datetime, timedelta, timezone as utc
from decimal import Decimal
from uuid import UUID

from django.core.exceptions import ValidationError as ModelValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy, managed_pharmacies
from organizations.models import Pharmacy
from shifts.booking import lock_booking_offers, lock_booking_workers
from shifts.cancellation_models import (BookingCancellation, CancellationAction, CancellationOccurrence,
                                        is_payer_remedy_action)
from shifts.cancellation_policy import (POLICY_VERSION, confirmed_outside_assignment, cancellable_posted_assignment,
                                        occurrence_financial_facts, occurrence_time_facts)
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.notifications import shift_manager_recipients
from shifts.cancellation_port import cancellation_services
from shifts.support_deadlines import appeal_response_deadline, first_review_deadline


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


def pharmacy_party_can_act(actor, pharmacy):
    """Explorer history is readable as a worker, never as a pharmacy admin."""
    return bool(actor.is_active and not getattr(actor, 'deleted_at', None) and actor.role != 'EXPLORER'
                and pharmacy and user_can_manage_pharmacy(actor, pharmacy))


def actor_party(actor, shift, worker_id, *, party=None):
    if not actor.is_active or getattr(actor, 'deleted_at', None):
        raise PermissionDenied()
    allowed = []
    if actor.pk == worker_id:
        allowed.append('worker')
    # R04D cannot be bypassed by choosing a second role on one's own work.
    if actor.pk != worker_id and pharmacy_party_can_act(actor, shift.pharmacy):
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
    return bool(actor.is_active and not getattr(actor, 'deleted_at', None) and (case.worker_id == actor.pk or
        (case.pharmacy_id and pharmacy_party_can_act(actor, case.pharmacy))))


def approved_pharmacy_cancellation_pay(case):
    """Only the other party's pharmacy cancellation can create worker pay."""
    return (case.initiator == 'pharmacy' and case.kind == 'cancel' and case.snapshot.get('fee_recipient') == 'worker'
            and str(case.original_actor_id) != str(case.snapshot.get('worker_id') or case.worker_id))


def cancellation_invoice_policy(invoice_id, *, actor=None):
    """Minimal current M8 facts requested by M6 through its configured port."""
    from django.contrib.auth import get_user_model
    case = BookingCancellation.objects.select_related('pharmacy').filter(invoice_id=invoice_id).first()
    if case is None:
        return None
    current = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
        deleted_at__isnull=True).exclude(role='EXPLORER').first() if actor is not None else None
    pharmacy_actor = bool(current and case.pharmacy_id and user_can_manage_pharmacy(current, case.pharmacy))
    accessible = bool(current and (pharmacy_actor or
        (case.snapshot['fee_recipient'] == 'worker' and current.pk == case.worker_id)))
    # NOPEN predates this implementation. Retain any pre-correction invoice's
    # financial history, but never treat a stored worker fine as approved money.
    collectible = approved_pharmacy_cancellation_pay(case)
    return {'accessible': accessible, 'receivable': collectible and pharmacy_actor,
            'collectible': collectible, 'fee_state': case.fee_state,
            # Owner 2026-12-10: any open dispute, a payer's review included, holds the worker's invoice.
            'state': case.state, 'fee_amount': case.fee_amount}


def cancellation_invoice_received_ids(actor):
    """Current pharmacy recipients; M6 still applies its delivered-revision gate."""
    from django.contrib.auth import get_user_model
    current = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
        deleted_at__isnull=True).exclude(role='EXPLORER').first()
    if current is None:
        return []
    return list(BookingCancellation.objects.filter(pharmacy__in=managed_pharmacies(current),
        invoice__isnull=False, initiator='pharmacy', kind='cancel', snapshot__fee_recipient='worker')
        .values_list('invoice_id', flat=True))


def lock_cancellation_invoice_scope(invoice_id):
    """M6 calls before User/Invoice locks; never exports a mutable case object."""
    case = BookingCancellation.objects.filter(invoice_id=invoice_id).only('shift_id', 'pharmacy_id').first()
    if case is None:
        return
    if case.shift_id:
        Shift.objects.select_for_update().filter(pk=case.shift_id).first()
    if case.pharmacy_id:
        Pharmacy.objects.select_for_update(no_key=True).filter(pk=case.pharmacy_id).first()


def _qualifying_late_public_occurrence(case):
    return any(row['within_72_hours'] and cancellation_services().qualifies_public_reliability(row)
               for row in case.snapshot['occurrences'])


def worker_request_requires_attestation(case, *, now=None):
    """Approval after any selected start explicitly concerns unperformed work."""
    now = now or timezone.now()
    return any(datetime.fromisoformat(row['start_at']) <= now for row in case.snapshot['occurrences'])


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
    if any(row.cover_released_at or not cancellable_posted_assignment(row) for row in rows):
        raise ValidationError({'detail': 'Only current confirmed posted assignments use this cancellation workflow.'})
    fee_applies = acting_party == 'pharmacy' and kind == 'cancel'
    facts = [{**occurrence_financial_facts(row, now, fee_applies=fee_applies),
              'terms_fingerprint': _hash(row.engagement_terms_snapshot)}
             for row in rows]
    if kind == 'no_show' and (acting_party != 'pharmacy' or any(
            datetime.fromisoformat(row['start_at']) > now for row in facts)):
        raise ValidationError({'kind': 'The pharmacy may report a no-show at or after the booked start.'})
    if kind == 'no_show':
        pending = list(BookingCancellation.objects.filter(initiator='worker', kind='cancel', state='awaiting_approval',
            occurrences__original_assignment_id__in=[row.pk for row in rows], occurrences__active=True)
            .order_by('pk').values_list('pk', flat=True).distinct())
        if pending:
            # GM15-07: an earlier recorded request must not be bypassed by
            # reporting these same still-confirmed occurrences as a no-show.
            raise ValidationError({'detail': 'A worker cancellation request already exists. Open that request for '
                'manager and support review. Any reported non-attendance is reviewed as late cancellation, not a separate no-show.',
                'existing_cases': [{'case_id': str(case_id), 'case_url': f'/dashboard/booking-cancellations/{case_id}'}
                                   for case_id in pending]})
    if kind != 'no_show' and any(datetime.fromisoformat(row['end_at']) <= now for row in facts):
        raise ValidationError({'detail': 'Completed work cannot be cancelled. Ask support to review the recorded history.'})
    snapshot = {'policy_version': POLICY_VERSION, 'shift_id': shift.pk, 'pharmacy_id': shift.pharmacy_id,
                'worker_id': rows[0].user_id, 'party': acting_party, 'kind': kind, 'occurrences': facts,
                'fee_amount': str(sum((Decimal(row['fee_amount']) for row in facts), Decimal('0.00'))),
                'super_amount': '0.00', 'fee_recipient': 'worker' if fee_applies else 'none'}
    approval_required = acting_party == 'worker' and kind == 'cancel'
    snapshot['manager_approval_required'] = approval_required
    if approval_required:
        # GM15-05: exactly seven elapsed days still has the normal notice.
        notice = min(datetime.fromisoformat(row['start_at']).astimezone(utc.utc) for row in facts) - now.astimezone(utc.utc)
        snapshot['approval_mode'] = 'standard' if notice >= timedelta(days=7) else 'urgent'
    # A changed acceptance/version must be reviewed even if price and times match.
    token = _hash({'actor': actor.pk, 'preview': snapshot,
                   'terms': [row.engagement_terms_snapshot for row in rows]})
    return {**snapshot, 'preview_token': token}


def cancellation_preview(actor, *, shift_id, assignment_ids, party=None, kind='cancel', now=None):
    shift = Shift.objects.select_related('pharmacy').filter(pk=shift_id).first()
    if shift is None:
        raise NotFound()
    return _preview(actor, shift, _assignments(shift, _ids(assignment_ids)), party=party, kind=kind, now=now)


SUPPORT_CLOCK_FIELDS = (
    'support_first_review_opened_at', 'support_first_review_due_at', 'support_first_reviewed_at',
    'appeal_response_due_at', 'appeal_responded_at',
)


def _open_first_support_review(case, now):
    if case.support_first_review_opened_at is None:
        case.support_first_review_opened_at = now
        case.support_first_review_due_at = first_review_deadline(now).due_at


def _complete_first_support_review(case, now):
    if case.support_first_review_opened_at is not None and case.support_first_reviewed_at is None:
        case.support_first_reviewed_at = now


def audit_state(case):
    """Minimal permanent decision history, excluding reasons and private proof."""
    from shifts.cancellation_replacements import replacement_projection
    return {**{field: str(getattr(case, field)) if getattr(case, field) is not None else None
            for field in ('state', 'fee_amount', 'fee_state', 'incident_state', 'platform_remedy',
                          'invoice_id', 'replacement_worker_id', 'cancelled_at', 'response_due_at',
                          'appeal_until', 'support_due_at', 'resolved_at')},
            **{field: case.snapshot[field] for field in ('requested_at', 'approval_mode', 'manager_approved_at',
                'manager_approval_attested', 'request_escalated_at', 'request_start_reached_at',
                'platform_refund') if field in case.snapshot},
            **{field: str(value) for field in SUPPORT_CLOCK_FIELDS
               if (value := getattr(case, field)) is not None},
            'replacement_occurrences': replacement_projection(case)}


def _action(case, actor, kind, summary, *, key=None, evidence='', before=None, notify=True):
    kwargs = dict(case=case, actor=actor, original_actor_id=actor.pk if actor else None,
                  kind=kind, summary=summary, private_evidence=evidence,
                  before=before or {}, after=audit_state(case))
    if key is not None:
        kwargs['request_key'] = request_uuid(key)
    action = CancellationAction.objects.create(**kwargs)
    if not notify:
        return action
    # Existing M14 durable catalogue/outbox; rollback also removes the receipt.
    from notifications.alerts import emit_alert
    users = {case.worker_id} if case.worker_id else set()
    if case.shift_id:
        users.update(user.pk for user in shift_manager_recipients(case.shift) if case_access(user, case))
    if is_payer_remedy_action(kind):
        # Also covers a booked worker who holds a pharmacy role on the same booking.
        users.discard(case.worker_id)
    emit_alert(event_key=f'cancellation:{case.pk}:action:{action.pk}', kind='booking_cancellation_update',
               recipient_ids=users, action_url=f'/dashboard/booking-cancellations/{case.pk}')
    return action


def _return_pills(case, *, now):
    pills = cancellation_services().return_cancelled_booking_pills(case)
    if pills['returned'] or pills['review_required']:
        case.snapshot['pill_return'] = pills
        case.platform_remedy = 'pills_review' if pills['review_required'] else 'pills_returned'
        if pills['review_required']:
            case.support_due_at = min(case.support_due_at, now + timedelta(days=5)) if case.support_due_at else now + timedelta(days=5)


def _release(case, rows, *, now, provisional=False, track_support_intake=True):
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
    elif any(row.get('booking_kind', 'BOOKING') == 'BOOKING' for row in case.snapshot['occurrences']) and (
            case.initiator == 'worker' or case.kind == 'no_show'):
        case.incident_state = 'pending' if _qualifying_late_public_occurrence(case) else 'none'
        case.support_due_at = now + timedelta(days=5) if case.incident_state == 'pending' else None
        if track_support_intake and case.incident_state == 'pending' and case.kind != 'no_show':
            _open_first_support_review(case, now)
        case.platform_remedy = 'choice_required'
    if provisional:
        case.state, case.fee_state, case.platform_remedy = 'response_due', 'review', 'no_show_pending'
    else:
        _return_pills(case, now=now)
    case.save()


@transaction.atomic
def request_cancellation(actor, *, shift_id, assignment_ids, request_key, preview_token, reason,
                         kind='cancel', party=None, now=None):
    now = now or timezone.now()
    ids, key = _ids(assignment_ids), request_uuid(request_key)
    reason = str(reason or '').strip()
    if not reason or len(reason) > 2000 or kind not in ('cancel', 'mutual', 'no_show'):
        raise ValidationError({'reason': 'Give a reason of 1–2000 characters and a valid cancellation type.'})
    shift = Shift.objects.select_for_update().filter(pk=shift_id).first()
    if shift is None:
        raise NotFound()
    shift.pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=shift.pharmacy_id)
    rows = _assignments(shift, ids)
    acting_party = actor_party(actor, shift, rows[0].user_id, party=party)
    fingerprint = _hash({'shift': shift_id, 'ids': ids, 'kind': kind, 'party': acting_party, 'reason': reason})
    lock_booking_offers(shift, offer_ids={row.source_offer_id for row in rows if row.source_offer_id})
    lock_booking_workers({rows[0].user_id, actor.pk} | cancellation_services().cancellation_payer_ids(shift.pk))
    actor = type(actor).objects.get(pk=actor.pk)
    actor_party(actor, shift, rows[0].user_id, party=acting_party)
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
        raise ValidationError({'kind': 'The pharmacy may report a no-show at or after the booked start.'})
    preview.pop('preview_token')
    # Capture only after validating the preview. A clock timestamp must never
    # make a reviewed preview change every second or be supplied by the client.
    preview['requested_at'] = now.isoformat()
    preview['pharmacy_owner_user_id'] = getattr(getattr(shift.pharmacy, 'owner', None), 'user_id', None)
    case = BookingCancellation.objects.create(
        shift=shift, pharmacy=shift.pharmacy, worker_id=rows[0].user_id,
        requested_by=actor, original_actor_id=actor.pk, request_key=key, request_fingerprint=fingerprint,
        initiator=acting_party, kind=kind, reason=reason, snapshot=preview, fee_amount=Decimal(preview['fee_amount']),
        public_origin=any(cancellation_services().qualifies_public_reliability(row.engagement_terms_snapshot) for row in rows),
        state='awaiting_agreement' if kind == 'mutual' else 'response_due' if kind == 'no_show'
              else 'awaiting_approval' if preview['manager_approval_required'] else 'cancelled',
        response_due_at=now + timedelta(hours=48) if kind == 'no_show' else None,
        support_due_at=now + timedelta(days=5) if kind == 'no_show' else None,
    )
    CancellationOccurrence.objects.bulk_create([CancellationOccurrence(
        case=case, assignment=row, original_assignment_id=row.pk, snapshot=facts,
    ) for row, facts in zip(rows, preview['occurrences'])])
    if kind == 'cancel' and not preview['manager_approval_required']:
        _release(case, rows, now=now)
        if acting_party == 'pharmacy':
            cancellation_services().auto_prepare_pharmacy_bundle_refund(case, actor=actor)
    elif kind == 'no_show':
        _open_first_support_review(case, now)
        case.save(update_fields=[*SUPPORT_CLOCK_FIELDS, 'updated_at'])
    _action(case, actor, 'requested', 'A no-show was reported. The worker has 48 hours to respond.'
            if kind == 'no_show' else 'A mutual cancellation was proposed.' if kind == 'mutual'
            else f'A worker cancellation request was recorded for {preview["approval_mode"]} manager review. The booking remains confirmed until pharmacy approval.'
            if preview['manager_approval_required']
            else 'The confirmed booking was cancelled.', key=key, before={'state': 'confirmed'})
    if kind == 'cancel' and not preview['manager_approval_required']:
        cancellation_services().release_paid_reservations(case.shift_id)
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
        occurrence = occurrence_time_facts(row)
        end = datetime.fromisoformat(occurrence['end_at'])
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
        action = CancellationAction.objects.select_related('case__pharmacy').get(pk=action_id, case_id=case_id)
    except (ValueError, TypeError, ModelValidationError, CancellationAction.DoesNotExist):
        return False
    case = action.case
    if event.user.pk == case.worker_id and is_payer_remedy_action(action.kind):
        return False
    return case_access(event.user, case) and event.action_url == f'/dashboard/booking-cancellations/{case.pk}'


def lock_cancellation_case(case_id, actor=None):
    """Acquire canonical booking locks before the case lock, never in reverse."""
    existing = BookingCancellation.objects.filter(pk=case_id).first()
    if existing is None:
        raise NotFound()
    if existing.shift_id:
        shift = Shift.objects.select_for_update().get(pk=existing.shift_id)
        Pharmacy.objects.select_for_update(no_key=True).filter(pk=existing.pharmacy_id).first()
        existing = BookingCancellation.objects.select_related('invoice').get(pk=case_id)
        ids = list(existing.occurrences.values_list('original_assignment_id', flat=True))
        rows = list(ShiftSlotAssignment.objects.filter(shift=shift, pk__in=ids))
        lock_booking_offers(shift, offer_ids={row.source_offer_id for row in rows if row.source_offer_id})
        lock_booking_workers({value for value in (existing.worker_id, existing.replacement_worker_id,
                             existing.invoice.user_id if existing.invoice_id else None, actor.pk if actor else None) if value}
                             | cancellation_services().cancellation_payer_ids(shift.pk))
    else:
        # Financial history can outlive the posting. Dispute/waiver changes still
        # serialize against the canonical invoice's durable delivery claim.
        existing = BookingCancellation.objects.select_related('invoice').get(pk=case_id)
        if existing.pharmacy_id:
            Pharmacy.objects.select_for_update(no_key=True).filter(pk=existing.pharmacy_id).first()
        lock_booking_workers({value for value in (existing.worker_id,
            existing.invoice.user_id if existing.invoice_id else None, actor.pk if actor else None) if value})
    return BookingCancellation.objects.select_for_update(of=('self',)).select_related('shift__pharmacy', 'pharmacy').get(pk=case_id)


def _repeat_action(case, actor, key, kind, text, evidence=''):
    key = request_uuid(key)
    action = case.actions.filter(original_actor_id=actor.pk, request_key=key).first()
    if action and (action.kind != kind or action.summary != text or action.private_evidence != evidence):
        raise ValidationError({'request_key': 'This action key was already used for another response.'})
    return action


def require_independent_support_reviewer(actor, case=None, *, permission='shifts.change_bookingcancellation'):
    """Platform case permission does not let a participant decide their case."""
    if not actor.is_active or getattr(actor, 'deleted_at', None) or actor.role == 'EXPLORER' or not actor.is_staff \
            or not actor.has_perm(permission):
        raise PermissionDenied('Support case permission is required.')
    if case is None:
        return
    # Preserve the canonical pharmacy business roles but remove its global
    # superuser bypass for this affiliation check. An unrelated platform
    # reviewer must not be mistaken for every pharmacy's business manager.
    business_actor = copy(actor)
    business_actor.is_superuser = False
    party_ids = {case.worker_id, case.snapshot.get('worker_id'), case.original_actor_id, case.snapshot.get('pharmacy_owner_user_id')}
    if actor.pk in party_ids or (case.pharmacy_id and user_can_manage_pharmacy(business_actor, case.pharmacy)):
        raise PermissionDenied('An independent support reviewer must handle a booking party’s case.')


@transaction.atomic
def record_first_support_review(actor, *, case_id, summary, request_key, now=None):
    """Record a human first review without adjudicating or changing any participant right."""
    now = now or timezone.now()
    require_independent_support_reviewer(actor)
    summary = str(summary or '').strip()
    if not summary or len(summary) > 4000:
        raise ValidationError({'summary': 'Give an internal first-review rationale of 1–4000 characters.'})
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    require_independent_support_reviewer(actor, case)
    action_kind = 'support_first_review'
    if _repeat_action(case, actor, request_key, action_kind, summary):
        return case
    if (not case.support_first_review_opened_at or case.support_first_reviewed_at is not None
            or case.state in ('declined', 'withdrawn', 'resolved')):
        raise ValidationError({'detail': 'This case has no outstanding first support review.'})
    before = audit_state(case)
    _complete_first_support_review(case, now)
    case.save(update_fields=['support_first_reviewed_at', 'updated_at'])
    _action(case, actor, action_kind, summary, key=request_key, before=before, notify=False)
    return case


@transaction.atomic
def respond_to_pending_worker_request(actor, *, case_id, summary, request_key):
    """A support reply answers the deadline without approving or releasing work."""
    require_independent_support_reviewer(actor)
    summary = str(summary or '').strip()
    if not summary or len(summary) > 4000:
        raise ValidationError({'summary': 'Give a shareable support response of 1–4000 characters.'})
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    require_independent_support_reviewer(actor, case)
    if _repeat_action(case, actor, request_key, 'support_request_response', summary):
        return case
    if case.kind != 'cancel' or case.initiator != 'worker' or case.state != 'awaiting_approval':
        raise ValidationError({'detail': 'Only an unanswered worker request can receive this support response.'})
    before = audit_state(case)
    case.support_due_at = None
    case.save(update_fields=['support_due_at', 'updated_at'])
    _action(case, actor, 'support_request_response', summary, key=request_key, before=before)
    return case


@transaction.atomic
def review_worker_cancellation(actor, *, case_id, decision, message, request_key, attested=False, now=None):
    """R04D/D04: a request never releases confirmed work on a deadline.

    GM15-07 preserves the earlier request if the manager answers after start.
    Approval then requires explicit absence attestation, not clock-in inference.
    It remains a cancellation subject to the existing review/appeal contract.
    """
    now = now or timezone.now()
    message = str(message or '').strip()
    if decision not in ('approve', 'decline', 'withdraw') or not message or len(message) > 4000 or type(attested) is not bool:
        raise ValidationError({'message': 'Choose a valid decision and give a shareable reason of 1–4000 characters.'})
    if attested and decision != 'approve':
        raise ValidationError({'attested': 'The unperformed-work attestation applies only to approval.'})
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    if decision == 'withdraw':
        if actor.pk != case.worker_id:
            raise PermissionDenied('Only the booked worker may withdraw their undecided request.')
    else:
        if actor.pk == case.worker_id or not case.shift_id:
            raise PermissionDenied('A pharmacy manager other than the booked worker must decide.')
        actor_party(actor, case.shift, case.worker_id, party='pharmacy')
    action_kind = {'approve': 'worker_request_approved', 'decline': 'worker_request_declined',
                   'withdraw': 'worker_request_withdrawn'}[decision]
    summary = {'approve': 'The pharmacy approved the worker cancellation request.',
               'decline': 'The pharmacy declined the worker cancellation request. The booking remains confirmed.',
               'withdraw': 'The worker withdrew the cancellation request. The booking remains confirmed.'}[decision]
    if attested:
        summary += ' The manager confirmed that the selected work has not been performed.'
    summary += f' Reason: {message}'
    if _repeat_action(case, actor, request_key, action_kind, summary):
        return case
    if case.kind != 'cancel' or case.initiator != 'worker' or case.state != 'awaiting_approval' or case.cancelled_at:
        raise ValidationError({'detail': 'This case is no longer awaiting a worker-request decision.'})
    before = audit_state(case)
    if decision == 'approve':
        if worker_request_requires_attestation(case, now=now) and not attested:
            raise ValidationError({'attested': 'Confirm that the worker has not performed the selected work being released.'})
        rows = _assignments(case.shift, list(case.occurrences.values_list('original_assignment_id', flat=True)), lock=True)
        facts_by_id = {row['assignment_id']: row for row in case.snapshot['occurrences']}
        for row in rows:
            facts = facts_by_id[row.pk]
            accepted_at = row.engagement_terms_accepted_at.isoformat() if row.engagement_terms_accepted_at else None
            if (row.cover_released_at or row.user_id != case.worker_id or not cancellable_posted_assignment(row)
                    or row.source_offer_id != facts.get('source_offer_id')
                    or accepted_at != facts.get('terms_accepted_at')
                    or _hash(row.engagement_terms_snapshot) != facts['terms_fingerprint']):
                raise ValidationError({'detail': 'The booked work changed. Decline this request and review the current booking.'})
        case.snapshot['manager_approved_at'] = now.isoformat()
        case.snapshot['manager_approval_attested'] = attested
        _release(case, rows, now=now)
    else:
        case.state = 'withdrawn' if decision == 'withdraw' else 'declined'
        case.support_due_at = None
        case.occurrences.update(active=False)
        case.save(update_fields=['state', 'support_due_at', 'updated_at'])
    _action(case, actor, action_kind, summary, key=request_key, before=before)
    if decision == 'approve':
        cancellation_services().release_paid_reservations(case.shift_id)
    return case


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
    if agree:
        cancellation_services().release_paid_reservations(case.shift_id)
    return case


def worker_case_view(case, actor=None):
    """The case as its booked worker sees and acts on it (owner, 2026-12-09); actor=None means the worker.

    A payer refund or repost review that moved the case into 'disputed' is not the worker's
    dispute: they keep the state and support deadline from just before it, and so the same
    actions, until a party responds, disputes or appeals. Only the latest move counts. Their pay
    invoice still waits while any dispute is open (owner, 2026-12-10).
    """
    if (actor is not None and actor.pk != case.worker_id) or case.state != 'disputed':
        return case
    prior = None
    for action in case.actions.all():
        if action.kind in ('response', 'dispute', 'appeal'):
            prior = None
        elif (is_payer_remedy_action(action.kind)
                and action.before.get('state') != 'disputed' and action.after.get('state') == 'disputed'):
            prior = action.before
    if prior is None:
        return case
    view = copy(case)
    view.state = prior['state']
    view.support_due_at = parse_datetime(prior['support_due_at']) if prior.get('support_due_at') else None
    return view


def can_submit_no_show_response(case, actor, *, now):
    """A dispute does not remove the worker's one reply during the original window."""
    return (case.kind == 'no_show' and actor.pk == case.worker_id
            and case.state in ('response_due', 'disputed') and case.resolved_at is None
            and case.response_due_at is not None and now <= case.response_due_at
            and not any(action.kind == 'response' and action.original_actor_id == actor.pk
                        for action in case.actions.all()))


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
    view = worker_case_view(case, actor)
    if kind == 'response':
        if not can_submit_no_show_response(view, actor, now=now):
            raise ValidationError({'detail': 'The 48-hour response window is closed. Use the appeal or support route.'})
    elif kind == 'appeal':
        if not case.appeal_until or now > case.appeal_until or view.state == 'awaiting_agreement':
            raise ValidationError({'detail': 'The 14-day appeal window is closed.'})
    elif view.state not in ('cancelled', 'disputed', 'response_due'):
        raise ValidationError({'detail': 'This case cannot be disputed in its current state.'})
    if evidence and kind not in ('dispute', 'appeal'):
        raise ValidationError({'evidence': 'Proof is requested only for a dispute or appeal.'})
    before = audit_state(case)
    case.state = 'disputed'
    if case.incident_state == 'counted':
        case.incident_state = 'pending'
    case.support_due_at = min(case.support_due_at, now + timedelta(days=5)) if case.support_due_at else now + timedelta(days=5)
    # A historical decision already has a human first review, but its timing
    # was not tracked. Do not mislabel a later appeal as that first review.
    if (not case.support_first_review_opened_at and case.kind != 'no_show'
            and not case.actions.filter(kind__startswith='resolution_').exists()):
        _open_first_support_review(case, now)
    if kind == 'appeal':
        due_at = appeal_response_deadline(now)
        if case.appeal_response_due_at is not None and case.appeal_responded_at is None:
            due_at = min(case.appeal_response_due_at, due_at)
        case.appeal_response_due_at = due_at
        case.appeal_responded_at = None
    case.save(update_fields=['state', 'incident_state', 'support_due_at', *SUPPORT_CLOCK_FIELDS, 'updated_at'])
    _action(case, actor, kind, message, key=request_key, evidence=evidence, before=before)
    return case


@transaction.atomic
def resolve_cancellation_case(actor, *, case_id, outcome, summary, request_key, now=None):
    """Support's permanent reviewed decision; no implicit ban or provider charge."""
    now = now or timezone.now()
    require_independent_support_reviewer(actor)
    summary = str(summary or '').strip()
    if not summary or len(summary) > 4000 or outcome not in ('uphold', 'waive', 'reject_no_show'):
        raise ValidationError({'summary': 'Provide the reviewed outcome and a shareable explanation.'})
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    require_independent_support_reviewer(actor, case)
    action_kind = f'resolution_{outcome}'
    if _repeat_action(case, actor, request_key, action_kind, summary):
        return case
    if case.state in ('awaiting_agreement', 'awaiting_approval', 'declined', 'withdrawn'):
        raise ValidationError({'detail': 'An undecided or closed request cannot be resolved as a unilateral cancellation.'})
    if case.kind == 'no_show' and outcome != 'reject_no_show' and now < case.response_due_at:
        raise ValidationError({'detail': 'The worker must receive the full 48-hour no-show response window.'})
    if outcome == 'waive' and not case.actions.exclude(private_evidence='').exists():
        raise ValidationError({'evidence': 'Record the disputed evidence before waiving the fee.'})
    before = audit_state(case)
    releasing = outcome != 'reject_no_show' and not case.cancelled_at
    if outcome == 'reject_no_show':
        if case.kind != 'no_show':
            raise ValidationError({'detail': 'Only a reported no-show may be rejected.'})
        if not case.cancelled_at:
            case.occurrences.update(active=False)
        else:
            # A replacement may already own the released occurrence. Do not
            # silently reinstate a conflicting booking or erase the old work.
            case.platform_remedy = 'no_show_review'
        case.fee_amount, case.fee_state, case.incident_state = 0, 'waived', 'waived'
    else:
        if not case.cancelled_at:
            rows = _assignments(case.shift, list(case.occurrences.values_list('original_assignment_id', flat=True)), lock=True)
            _release(case, rows, now=now, track_support_intake=False)
        elif case.kind == 'no_show' and case.platform_remedy in ('no_show_pending', 'no_show_repost'):
            case.platform_remedy = 'choice_required'
            _return_pills(case, now=now)
        if case.kind == 'no_show' and outcome == 'uphold' and not case.invoice_id:
            case.fee_state = 'assessed'
        if outcome == 'waive':
            case.fee_amount, case.fee_state, case.incident_state = 0, 'waived', 'waived'
        elif case.kind != 'mutual' and not case.actions.filter(kind='replacement_waived').exists() \
                and (case.initiator == 'worker' or case.kind == 'no_show') and _qualifying_late_public_occurrence(case):
            case.incident_state = 'counted'
    case.state, case.resolved_at, case.resolution_summary = 'resolved', now, summary
    if case.invoice_id and Decimal(case.invoice.source_snapshot.get('fee_amount', case.fee_amount)) != case.fee_amount:
        # A support outcome never silently rewrites an issued or paid invoice.
        # Its issuer reviews the existing M6 document/payment revision history.
        case.fee_state = 'review'
    if case.fee_amount > 0 and not approved_pharmacy_cancellation_pay(case):
        # NOPEN/R04D: an incident verdict cannot authorize a historical worker
        # fine or a worker's self-initiated pharmacy-side cancellation payment.
        case.fee_state = 'review'
    case.appeal_until = now + timedelta(days=14)
    case.support_due_at = (case.support_due_at or now + timedelta(days=5)) \
        if case.platform_remedy.endswith('_review') or case.fee_state == 'review' else None
    _complete_first_support_review(case, now)
    if case.appeal_response_due_at is not None and case.appeal_responded_at is None:
        case.appeal_responded_at = now
    case.save()
    _action(case, actor, action_kind, summary, key=request_key, before=before)
    if (case.worker_id and case.public_origin and case.incident_state == 'counted'
            and before['incident_state'] != 'counted'
            and cancellation_services().reliability_summary(case.worker_id, now=now)['qualifying_incidents'] == 4
            and not case.actions.filter(kind='reliability_review_referred').exists()):
        _action(case, actor, 'reliability_review_referred', 'Fourth qualifying public incident referred for Support review.',
                notify=False)
    if releasing:
        cancellation_services().release_paid_reservations(case.shift_id)
    if case.worker_id:
        cancellation_services().notify_reliability_warning(case.worker_id, now=now)
    return case


@transaction.atomic
def release_no_show_for_cover(actor, *, case_id, request_key, attested, now=None):
    """GM15-16: explicit operational release, separate from a no-show verdict.

    No automatic numeric no-show cutoff or missing-clock inference is used.
    The manager attests after the booked start; 48-hour response and financial
    review remain in force. The unresolved automatic cutoff is a policy gate.
    """
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case.shift_id or actor_party(actor, case.shift, case.worker_id, party='pharmacy') != 'pharmacy':
        raise PermissionDenied()
    if attested is not True:
        raise ValidationError({'attested': 'Confirm that you checked the reported absence and need replacement cover.'})
    summary = 'The pharmacy confirmed the reported absence and released the occurrence for cover. The no-show remains under review.'
    if _repeat_action(case, actor, request_key, 'no_show_cover', summary):
        return case
    if case.kind != 'no_show' or case.cancelled_at or case.state not in ('response_due', 'disputed'):
        raise ValidationError({'detail': 'This report is not awaiting an operational release.'})
    if any(datetime.fromisoformat(row['start_at']) > now for row in case.snapshot['occurrences']):
        raise ValidationError({'detail': 'The booked start has not passed.'})
    before, previous_state, support_due = audit_state(case), case.state, case.support_due_at
    rows = _assignments(case.shift, list(case.occurrences.values_list('original_assignment_id', flat=True)), lock=True)
    _release(case, rows, now=now, provisional=True)
    case.state, case.support_due_at = previous_state, support_due
    case.save(update_fields=['state', 'support_due_at', 'updated_at'])
    _action(case, actor, 'no_show_cover', summary, key=request_key, before=before)
    cancellation_services().release_paid_reservations(case.shift_id)
    return case


@transaction.atomic
def choose_platform_remedy(actor, *, case_id, remedy, request_key, target_visibility=None, notify_matches=False):
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    if actor.pk == case.worker_id:
        raise PermissionDenied('The other pharmacy party must choose its platform remedy.')
    if type(notify_matches) is not bool or (remedy != 'repost' and (target_visibility or notify_matches)):
        raise ValidationError({'remedy': 'Audience and match alerts apply only to a replacement posting.'})
    summary = f'The pharmacy requested {remedy} of the platform booking fee.'
    if remedy == 'repost':
        summary += f' Audience: {target_visibility or "current"}; matching alerts: {"yes" if notify_matches else "no"}.'
    if _repeat_action(case, actor, request_key, f'remedy_{remedy}', summary):
        return case
    before = audit_state(case)
    if remedy == 'repost':
        from shifts.escalation import allowed_tiers, validate_visibility, PUBLIC_LEVEL
        if not case.shift_id or not case.pharmacy_id:
            raise ValidationError({'remedy': 'This historical posting is unavailable. Ask support to review its financial record.'})
        target = target_visibility or case.shift.visibility
        # A same-tier repost still needs current publication eligibility.
        # Only checking a wider escalation would bypass revoked ABN/moderation.
        validate_visibility(case.pharmacy, target, allowed_tiers(case.pharmacy))
        if target == PUBLIC_LEVEL and case.shift.public_hidden_at is not None:
            raise ValidationError({'remedy': 'A moderated posting cannot be reposted to the public board.'})
        from shifts.cancellation_replacements import publish_remaining_work
        publish_remaining_work(case)
    cancellation_services().request_platform_remedy(case, actor=actor, remedy=remedy)
    if remedy == 'repost':
        from shifts.escalation import _has_open_posted_work, allowed_tiers, escalate_shift
        if not _has_open_posted_work(case.shift, timezone.now()):
            raise ValidationError({'remedy': 'There is no future open occurrence to repost. Review a refund or contact support.'})
        if target_visibility and target_visibility != case.shift.visibility:
            # This flow has its own explicit choice and occurrence-bound audience.
            escalate_shift(case.shift, allowed_tiers=allowed_tiers(case.pharmacy),
                           target_visibility=target_visibility, notify_public_matches=False, notify_member_matches=False)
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


@transaction.atomic
def record_reliability_review(actor, *, case_id, recommend_restriction, request_key, now=None):
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    require_independent_support_reviewer(actor, case)
    kind, summary = (
        ('reliability_review_recommended', 'Support recommends a restriction after review.')
        if recommend_restriction else ('reliability_review_closed', 'Support closed the review without a restriction.')
    )
    if _repeat_action(case, actor, request_key, kind, summary):
        return case
    if (not case.actions.filter(kind='reliability_review_referred').exists()
            or case.actions.filter(kind__in=('reliability_review_closed',
                                             'reliability_review_recommended')).exists()):
        raise ValidationError({'detail': 'This case has no pending reliability review.'})
    if recommend_restriction and (
            not case.worker_id or case.state != 'resolved' or case.incident_state != 'counted'
            or cancellation_services().reliability_summary(case.worker_id, now=now)['qualifying_incidents'] < 4):
        raise ValidationError({'detail': 'The qualifying incidents must still be upheld and in the review window.'})
    _action(case, actor, kind, summary, key=request_key, before=audit_state(case), notify=False)
    return case


def closed_evidence_review_scope(now):
    from django.db.models import Q

    return Q(state='resolved', appeal_until__lt=now) & (
        Q(appeal_response_due_at__isnull=True) | Q(appeal_responded_at__isnull=False))


@transaction.atomic
def redact_case_evidence(actor, *, case_id, retention_cleared, request_key, now=None):
    """Remove private evidence after a case-specific, cleared retention review."""
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    require_independent_support_reviewer(actor, case)
    require_independent_support_reviewer(actor, case, permission='shifts.view_cancellationaction')
    summary = 'Private evidence was removed after a retention review.'
    if _repeat_action(case, actor, request_key, 'evidence_redacted', summary):
        return case
    if retention_cleared is not True:
        raise ValidationError({'detail': 'Confirm that retention requirements are satisfied and there is no active hold.'})
    if not BookingCancellation.objects.filter(closed_evidence_review_scope(now), pk=case.pk).exists():
        raise ValidationError({'detail': 'Resolve the case and allow its appeal window to close before removing evidence.'})
    if not case.actions.exclude(private_evidence='')._redact_private_evidence():
        raise ValidationError({'detail': 'There is no private evidence to remove.'})
    _action(case, actor, 'evidence_redacted', summary, key=request_key, before=audit_state(case), notify=False)
    return case
