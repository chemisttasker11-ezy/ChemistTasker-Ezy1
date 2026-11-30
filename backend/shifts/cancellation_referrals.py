"""GM15-17: a colleague consents through the existing application/booking path."""
from datetime import datetime, timedelta
from urllib.parse import urlencode
from uuid import UUID

from django.core import signing
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from shifts.booking_cancellation import (_action, _repeat_action, audit_state, actor_party,
                                        case_access, lock_cancellation_case)
from shifts.cancellation_models import BookingCancellation
from shifts.cancellation_policy import cancellable_posted_assignment, occurrence_time_facts
from shifts.cancellation_port import cancellation_services
from shifts.models import ShiftInterest, ShiftOffer, ShiftSlotAssignment
from shifts.emails import active_shift_url_for_user
from shifts.events import local_path

SALT = 'chemisttasker.booking-cancellation-referral.v1'


def _open_referral(case):
    return bool(case.kind == 'cancel' and case.initiator == 'worker' and case.cancelled_at
                and case.shift_id and case.worker_id and any(
                    datetime.fromisoformat(row['end_at']) > timezone.now() for row in case.snapshot['occurrences']))


def referral_link(case, actor):
    if actor.pk != case.worker_id or not case_access(actor, case) or not _open_referral(case):
        return None
    token = signing.dumps({'case': str(case.pk), 'generation': case.snapshot.get('referral_generation', 0)}, salt=SALT)
    return '/dashboard/booking-cancellation-referral?' + urlencode({'token': token})


def _read_token(token):
    try:
        data = signing.loads(token, salt=SALT, max_age=14 * 24 * 3600)
        if not isinstance(data, dict) or not data.get('case'):
            raise ValueError()
        UUID(str(data['case']))
        if type(data.get('generation')) is not int or data['generation'] < 0:
            raise ValueError()
        return data
    except (ValueError, TypeError, signing.BadSignature):
        raise NotFound('The replacement suggestion is unavailable or expired.')


def _allowed(case, actor, data):
    return bool(actor.is_active and not getattr(actor, 'deleted_at', None)
        and actor.role in ('PHARMACIST', 'OTHER_STAFF') and actor.pk != case.worker_id
        and _open_referral(case) and data['generation'] == case.snapshot.get('referral_generation', 0)
        and cancellation_services().referral_visible(case.shift, actor))


def referral_preview(actor, token):
    data = _read_token(token)
    case = BookingCancellation.objects.select_related('shift__pharmacy').filter(pk=data['case']).first()
    if case is None or not _allowed(case, actor, data):
        raise NotFound()
    applied = ShiftInterest.objects.filter(shift_id=case.shift_id, user=actor).exists() or ShiftOffer.objects.filter(
        shift_id=case.shift_id, user=actor, status__in=('PENDING', 'ACCEPTED_AWAITING_PAYMENT', 'ACCEPTED')).exists()
    return {'shift_id': case.shift_id, 'application_url': local_path(active_shift_url_for_user(actor, case.shift)),
            'applied': applied, 'already_suggested': case.replacement_worker_id == actor.pk,
            'can_consent': applied and case.replacement_worker_id in (None, actor.pk)}


@transaction.atomic
def consent_to_referral(actor, *, token, request_key, consent):
    data = _read_token(token)
    case = lock_cancellation_case(data['case'], actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not _allowed(case, actor, data):
        raise NotFound()
    if consent is not True:
        raise ValidationError({'consent': 'Confirm that the pharmacy may consider you as the suggested replacement.'})
    summary = 'A colleague applied through the normal booking workflow and consented to the replacement suggestion.'
    if _repeat_action(case, actor, request_key, 'replacement_consented', summary):
        return referral_preview(actor, token)
    if case.replacement_worker_id not in (None, actor.pk):
        raise ValidationError({'detail': 'The pharmacy is reviewing another suggested replacement.'})
    if not referral_preview(actor, token)['applied']:
        raise ValidationError({'detail': 'Review the shift and apply through its normal application or offer workflow first.'})
    before = audit_state(case)
    case.replacement_worker = actor
    case.save(update_fields=['replacement_worker', 'updated_at'])
    _action(case, actor, 'replacement_consented', summary, key=request_key, before=before)
    return referral_preview(actor, token)


def _replacement_fills_all_occurrences(case):
    from shifts.cancellation_replacements import replacement_target
    if not case.replacement_worker_id:
        return False
    rows = ShiftSlotAssignment.objects.filter(shift_id=case.shift_id, user_id=case.replacement_worker_id,
        cover_released_at__isnull=True).select_related('slot', 'shift__pharmacy', 'source_offer')
    confirmed = [row for row in rows if cancellable_posted_assignment(row)]
    for original in case.occurrences.all():
        occurrence = replacement_target(case, original)
        if not any(row.slot_id == occurrence['slot_id'] and str(row.slot_date or row.slot.date) == occurrence['date']
            and datetime.fromisoformat(occurrence_time_facts(row)['start_at']) <= datetime.fromisoformat(occurrence['start_at'])
            and datetime.fromisoformat(occurrence_time_facts(row)['end_at']) >= datetime.fromisoformat(occurrence['end_at'])
            for row in confirmed):
            return False
    return True


@transaction.atomic
def decide_replacement(actor, *, case_id, waive, request_key, now=None):
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case.shift_id or actor.pk == case.worker_id:
        raise PermissionDenied('The other booking party must decide about the replacement.')
    actor_party(actor, case.shift, case.worker_id, party='pharmacy')
    if type(waive) is not bool or case.initiator != 'worker' or case.kind != 'cancel':
        raise ValidationError({'detail': 'Only a worker cancellation can use a replacement waiver.'})
    kind = 'replacement_waived' if waive else 'replacement_declined'
    summary = ('The suggested replacement filled all cancelled occurrences. The pharmacy waived cancellation pay and the reliability incident.'
               if waive else 'The pharmacy declined the suggested replacement. A new colleague may be suggested.')
    if _repeat_action(case, actor, request_key, kind, summary):
        return case
    if not case.replacement_worker_id:
        raise ValidationError({'detail': 'No colleague has consented to this replacement suggestion.'})
    before = audit_state(case)
    if waive:
        if not _replacement_fills_all_occurrences(case):
            raise ValidationError({'detail': 'The suggested colleague must be confirmed through the normal booking workflow for every cancelled occurrence first.'})
        case.fee_amount, case.fee_state, case.incident_state = 0, 'review' if case.invoice_id else 'waived', 'waived'
        case.state, case.resolved_at, case.resolution_summary = 'resolved', now, summary
        case.appeal_until = now + timedelta(days=14)
        case.support_due_at = (case.support_due_at or now + timedelta(days=5)) if case.invoice_id or case.platform_remedy.endswith('_review') else None
    else:
        case.replacement_worker = None
        case.snapshot['referral_generation'] = case.snapshot.get('referral_generation', 0) + 1
    case.save()
    _action(case, actor, kind, summary, key=request_key, before=before)
    return case
