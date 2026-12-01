"""Versioned optional conditions for an individual, unconfirmed posted offer."""
import re
from uuid import UUID

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from shifts.booking import lock_booking_workers, lock_offer_for_acceptance
from shifts.events import offer_requirements_alert, pending_intent_closure_allowed
from shifts.models import Shift, ShiftOffer, ShiftOfferRequirementRevision
from shifts.private_blocks import filter_shift_opportunities
from shifts.requirement_evidence import current_revision, evidence_status, normalize_requirements, requirement_options

KIND = 'offer_requirements_changed'
PENDING = (ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)


class RequirementConflict(APIException):
    status_code = 409
    default_detail = 'These offer requirements changed. Refresh and review the current version.'


def current_actor(actor):
    user = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
                                          deleted_at__isnull=True).first()
    if user is None:
        raise PermissionDenied()
    return user


def can_read_requirements(offer, actor):
    if not actor or not actor.is_active:
        return False
    if user_can_manage_pharmacy(actor, offer.shift.pharmacy):
        return True
    if offer.user_id != actor.pk:
        return False
    return offer.status != ShiftOffer.Status.PENDING or filter_shift_opportunities(
        Shift.objects.filter(pk=offer.shift_id), actor, preserve_existing=True,
    ).exists()


def payment_is_clear(offer):
    responses = pending_intent_closure_allowed.send(sender=ShiftOffer, shift=offer.shift, offer_ids=[offer.pk])
    return bool(responses) and all(result is True for _receiver, result in responses)


def deadline_passed(offer):
    deadline = offer.expires_at if offer.status == ShiftOffer.Status.PENDING else offer.pay_by_at
    return bool(deadline and deadline <= timezone.now())


def edit_blocked_reason(offer):
    if getattr(offer.shift, 'withdrawn_at', None):
        return 'The post has been withdrawn. Its offer requirements cannot change.'
    if offer.shift.is_roster_container or offer.status not in PENDING:
        return 'Only an unconfirmed posted offer can change its profile requirements.'
    if deadline_passed(offer):
        return 'The offer deadline has passed.'
    if offer.slot_assignments.filter(cover_released_at__isnull=True).exists():
        return 'Confirmed work keeps its recorded conditions.'
    if not payment_is_clear(offer):
        return 'A payment or checkout still owns this offer. Resolve that checkout before changing its requirements.'
    return None


def requirement_summary(offer, actor):
    actor = current_actor(actor)
    if not can_read_requirements(offer, actor):
        raise NotFound()
    row = current_revision(offer)
    manager = user_can_manage_pharmacy(actor, offer.shift.pharmacy)
    worker = actor.pk == offer.user_id
    profile_visible = (worker or offer.shift.visibility != 'PLATFORM'
        or offer.shift.revealed_users.filter(pk=offer.user_id).exists())
    requirements = evidence_status(offer, row) if row else []
    if not profile_visible:
        requirements = [{**item, 'met': False, 'state': 'profile_not_revealed', 'profile_section': None}
                        for item in requirements]
    blocked = edit_blocked_reason(offer)
    live = offer.status in PENDING and not offer.shift.is_roster_container
    return {
        'offer_id': offer.pk, 'shift_id': offer.shift_id,
        'worker_name': (offer.user.get_full_name() or 'Worker') if profile_visible else 'Candidate',
        'worker_role': offer.user.role,
        'status': offer.status, 'version': row.version if row else 0,
        'requirements': requirements,
        'options': requirement_options(offer.user) if manager else [],
        'created_at': row.created_at.isoformat() if row else None,
        'reviewed_at': row.reviewed_at.isoformat() if row and row.reviewed_at else None,
        'declined_at': row.declined_at.isoformat() if row and row.declined_at else None,
        'can_manage': manager, 'can_edit': manager and blocked is None,
        'can_review': bool(worker and live and row and row.requirements and not row.reviewed_at and blocked is None),
        'can_decline': bool(worker and live and blocked is None),
        'edit_blocked_reason': blocked,
    }


def _version(value):
    if type(value) is not int or value < 0:
        raise ValidationError({'version': 'A current nonnegative requirement version is required.'})
    return value


def _locked(offer):
    shift, locked = lock_offer_for_acceptance(offer, offer.user)
    lock_booking_workers([locked.user_id])
    locked.shift = shift
    locked.user = get_user_model().objects.get(pk=locked.user_id)
    return locked


def notice_path(offer):
    return f'/dashboard/offer-requirements/{offer.pk}'


def _notify(row, offer):
    if not offer_requirements_alert.has_listeners():
        raise RuntimeError('The offer requirements notification receiver is not configured.')
    # The durable app/email event is in this transaction. Delivery and each
    # current-recipient check belong to the existing notification outbox.
    offer_requirements_alert.send(sender=ShiftOfferRequirementRevision,
        event_key=f'offer:{offer.pk}:requirements:{row.version}', kind=KIND,
        recipient_ids=[offer.user_id], action_url=notice_path(offer))


@transaction.atomic
def request_requirements(*, offer, actor, data):
    offer = _locked(offer)
    actor = current_actor(actor)
    if not user_can_manage_pharmacy(actor, offer.shift.pharmacy):
        raise NotFound()
    if not isinstance(data, dict) or set(data) != {'request_id', 'expected_version', 'requirements'}:
        raise ValidationError({'detail': 'Send the request identity, current version and exact requirement choices.'})
    try:
        request_id = UUID(str(data['request_id']))
    except (TypeError, ValueError, AttributeError):
        raise ValidationError({'request_id': 'A UUID request identity is required.'})
    expected = _version(data['expected_version'])
    choices = normalize_requirements(data['requirements'], offer.user)
    row = current_revision(offer)
    previous = ShiftOfferRequirementRevision.objects.filter(offer=offer, request_id=request_id).first()
    if previous:
        if (previous.requested_by_id != actor.pk or previous.requirements != choices
                or previous.version != expected + 1 or row.pk != previous.pk or previous.worker_id != offer.user_id):
            raise RequirementConflict()
        if edit_blocked_reason(offer):
            raise RequirementConflict(edit_blocked_reason(offer))
        _notify(previous, offer)
        return offer, False
    if expected != (row.version if row else 0):
        raise RequirementConflict()
    blocked = edit_blocked_reason(offer)
    if blocked:
        raise RequirementConflict(blocked)
    if choices == (row.requirements if row else []):
        raise RequirementConflict('These are already the current requirements. No change was recorded.')
    row = ShiftOfferRequirementRevision.objects.create(offer=offer, version=expected + 1,
        request_id=request_id, requested_by=actor, worker_id=offer.user_id, requirements=choices)
    _notify(row, offer)
    return offer, True


def acknowledge_requirements(offer, actor, version):
    """Caller holds the canonical offer locks; completeness is not an acceptance gate."""
    if actor.pk != offer.user_id or not current_actor(actor).is_active:
        raise PermissionDenied()
    row = current_revision(offer)
    if _version(version) != (row.version if row else 0) or (row and row.worker_id != actor.pk):
        raise RequirementConflict()
    if row and not row.reviewed_at:
        row.reviewed_at = timezone.now()
        row.save(update_fields=['reviewed_at'])
    return row


@transaction.atomic
def review_requirements(*, offer, actor, version):
    offer = _locked(offer)
    actor = current_actor(actor)
    if actor.pk != offer.user_id or not can_read_requirements(offer, actor):
        raise NotFound()
    blocked = edit_blocked_reason(offer)
    if blocked:
        raise RequirementConflict(blocked)
    acknowledge_requirements(offer, actor, version)
    return offer


def requirement_decline(offer, actor, version):
    """Validate an exact condition-specific decline in the existing decline action.

    Returns true only for the replay of that recorded decline. A generic offer
    decline keeps its existing authority and behavior when no version is sent.
    """
    actor = current_actor(actor)
    if actor.pk != offer.user_id:
        raise PermissionDenied()
    row = current_revision(offer)
    if row is None or row.version != _version(version) or row.worker_id != actor.pk:
        raise RequirementConflict()
    if row.declined_at and offer.status == ShiftOffer.Status.DECLINED:
        return True
    blocked = edit_blocked_reason(offer)
    if blocked:
        raise RequirementConflict(blocked)
    row.declined_at = timezone.now()
    row.save(update_fields=['declined_at'])
    return False


def _alert_row(kind, event_key, user_id):
    match = re.fullmatch(r'offer:([1-9][0-9]*):requirements:([1-9][0-9]*)', event_key or '')
    if kind != KIND or not match:
        return None
    row = ShiftOfferRequirementRevision.objects.select_related('offer__shift__pharmacy', 'offer__user').filter(
        offer_id=int(match[1]), version=int(match[2]), worker_id=user_id,
        offer__user_id=user_id, worker__is_active=True, worker__deleted_at__isnull=True,
        offer__status__in=PENDING,
    ).first()
    current = current_revision(row.offer) if row else None
    if (row is None or current is None or current.pk != row.pk
            or getattr(row.offer.shift, 'withdrawn_at', None)
            or deadline_passed(row.offer)
            or not can_read_requirements(row.offer, row.offer.user)):
        return None
    return row


def authorize_requirement_alert(event):
    row = _alert_row(event.kind, event.event_key, event.user_id)
    return row is not None and event.action_url == notice_path(row.offer)


def requirement_alert_content(*, kind, event_key, user_id):
    row = _alert_row(kind, event_key, user_id)
    if row is None:
        return None
    if not row.requirements:
        return f'The manager removed the requested profile requirements for offer #{row.offer_id}.'
    options = {item['code']: item['label'] for item in requirement_options(row.offer.user)}
    modes = {'PROFILE': 'listed on your profile', 'VERIFIED': 'verified evidence', 'SHOWN': 'current proof shown'}
    labels = [f'{options.get(item["code"], item["code"])} ({modes[item["mode"]]})' for item in row.requirements]
    return (f'The manager requested profile requirements for offer #{row.offer_id}:\n' + '\n'.join(labels)
        + '\n\nReview the current requirements. You may accept the offer while completing them; '
          'they must be complete before final booking confirmation. You can also decline the offer.')
