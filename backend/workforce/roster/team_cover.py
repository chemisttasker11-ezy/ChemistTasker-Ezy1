"""Internal cover publication, named invitations, explicit consent and approval.

Requests never change staffing. Approval uses the existing R06 same-slot vacancy
transaction and the target's own current staff terms; outside offers stay in M1.
"""
import hashlib
import json
import re

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.engagement import staff_assignment_defaults
from shifts.models import ShiftSlotAssignment, WorkerCoverInvitation, WorkerShiftRequest
from users.models import User
from users.presentation import user_display_name
from workforce.models import RosterActionAudit
from workforce.permissions import can_manage_roster_pharmacy
from workforce.roster.slot_locking import lock_roster_workers, locked_roster_slots
from workforce.roster.request_timing import request_window, require_open_request


def team_members(pharmacy):
    return Membership.objects.filter(pharmacy=pharmacy, is_active=True, status=Membership.Status.ACCEPTED,
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES, user__is_active=True).exclude(role='CONTACT')


def _actor(user):
    current = User.objects.filter(pk=getattr(user, 'pk', None), is_active=True).first()
    if current is None:
        raise PermissionDenied('Your account is no longer active.')
    return current


def _request(request_id, *, lock=False):
    qs = WorkerShiftRequest.objects.select_related('pharmacy', 'requested_by')
    if lock:
        qs = qs.select_for_update(of=('self',))
    row = qs.filter(pk=getattr(request_id, 'pk', request_id)).first()
    if row is None:
        raise ValidationError('This cover request is no longer available.')
    return row


def swap_target(request):
    return RosterActionAudit.objects.filter(
        pharmacy_id=request.pharmacy_id, shift_assignment_id=request.shift_id,
        performed_by_id=request.requested_by_id, action_type=RosterActionAudit.ActionType.SWAP_REQUESTED,
        details__request_id=request.pk,
    ).order_by('-created_at', '-pk').values_list('target_user_id', flat=True).first()


def _current_assignment(request):
    row = ShiftSlotAssignment.objects.select_related('shift__pharmacy', 'slot', 'user').filter(pk=request.shift_id).first()
    if (row is None or row.user_id != request.requested_by_id or row.cover_released_at
            or row.shift.pharmacy_id != request.pharmacy_id):
        raise ValidationError('The original assignment changed. Refresh and contact the manager.')
    from workforce.leave_staffing import assignment_allows_internal_cover
    if not row.is_rostered or not assignment_allows_internal_cover(row):
        raise ValidationError('This shift is booked: cancel the booking instead of swapping, replacing or releasing the worker.')
    if ((row.slot_date or row.slot.date) != request.slot_date or row.slot.start_time != request.start_time
            or row.slot.end_time != request.end_time or row.shift.role_needed != request.role):
        raise ValidationError('The requested occurrence changed. Create a request for the current shift.')
    return row


def _pending(request):
    if request.status != 'PENDING':
        raise ValidationError('This request is no longer pending.')
    require_open_request(request_window(request))


def _may_invite(actor, request):
    manager = can_manage_roster_pharmacy(actor, request.pharmacy)
    if not manager and not (actor.pk == request.requested_by_id
            and request.pharmacy.auto_publish_worker_requests
            and team_members(request.pharmacy).filter(user=actor).exists()):
        raise PermissionDenied('A roster manager must publish or invite colleagues for this pharmacy.')
    return manager


def visible_requests(actor, pharmacy):
    actor = _actor(actor)
    qs = WorkerShiftRequest.objects.filter(pharmacy=pharmacy, shift__isnull=False).select_related('requested_by', 'pharmacy')
    if can_manage_roster_pharmacy(actor, pharmacy):
        return qs
    if not team_members(pharmacy).filter(user=actor).exists():
        raise PermissionDenied('This pharmacy is not one of your current internal teams.')
    return qs.filter(Q(requested_by=actor) | Q(team_visible_at__isnull=False) | Q(cover_invitations__target=actor)).distinct()


def _can_respond(actor, request):
    if (actor.pk == request.requested_by_id or not team_members(request.pharmacy).filter(user=actor).exists()
            or (swap_target(request) not in (None, actor.pk))):
        raise PermissionDenied('Only an eligible replacement colleague can respond.')
    if not request.team_visible_at and not request.cover_invitations.filter(target=actor).exists():
        raise PermissionDenied('This request has not been shared with you.')


def _snapshot(request, target, assignment=None, defaults=None):
    assignment = assignment or _current_assignment(request)
    defaults = defaults or staff_assignment_defaults(user=target, pharmacy=assignment.shift.pharmacy,
                                                      work_date=assignment.slot_date or assignment.slot.date)
    return {'request_id': request.pk, 'assignment_id': assignment.pk, 'requester_id': request.requested_by_id,
        'target_id': target.pk, 'pharmacy_id': request.pharmacy_id, 'pharmacy_name': assignment.shift.pharmacy.name,
        'shift_id': assignment.shift_id,
        'slot_id': assignment.slot_id, 'date': str(assignment.slot_date or assignment.slot.date),
        'start_time': str(assignment.slot.start_time), 'end_time': str(assignment.slot.end_time),
        'role': assignment.shift.role_needed, 'timezone': str(get_pharmacy_timezone(assignment.shift.pharmacy)),
        'terms': defaults['engagement_terms_snapshot'], 'settlement_channel': defaults['settlement_channel'],
        'engagement_kind': defaults['engagement_kind'], 'payment_preference': defaults['payment_preference_snapshot']}


def _fingerprint(snapshot):
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def _eligible(request, target, assignment):
    from shifts.access import staff_membership_can_claim_role
    memberships = list(team_members(request.pharmacy).filter(user=target))
    if target.pk == request.requested_by_id or not memberships:
        raise ValidationError('Choose another active internal colleague. Outside cover uses offers and payment.')
    if not any(staff_membership_can_claim_role(member, request.role) for member in memberships):
        raise ValidationError('The colleague is not eligible for this shift role.')
    from workforce.roster.worker_actions import validate_worker_replacement_eligibility
    validate_worker_replacement_eligibility(request.pharmacy, target, request.slot_date,
        request.start_time, request.end_time, request.role, exclude_assignment_id=assignment.pk)


def _alert(request, kind, recipients, suffix):
    from shifts.events import booking_alert
    for recipient in {row.pk: row for row in recipients if row and row.is_active}.values():
        booking_alert.send(sender=WorkerCoverInvitation, event_key=f'team-cover:{request.pk}:{suffix}',
            kind=kind, recipient_ids=[recipient.pk], action_url=f'/dashboard/team-cover?pharmacy_id={request.pharmacy_id}')


def _managers(pharmacy):
    # Existing roster notification recipient policy includes current scoped org/admin managers.
    from workforce.leave_service import pharmacy_manager_users
    return pharmacy_manager_users(pharmacy)


@transaction.atomic
def publish_to_team(request_id, actor):
    request = _request(request_id, lock=True)
    actor = _actor(actor)
    _may_invite(actor, request)
    _pending(request)
    _current_assignment(request)
    if request.team_visible_at is None:
        request.team_visible_at, request.team_visible_by = timezone.now(), actor
        request.save(update_fields=['team_visible_at', 'team_visible_by', 'updated_at'])
    return request


def initialize_publication(request, *, target=None):
    """Called only inside request creation; never retroactively publishes old rows."""
    if request.pharmacy.auto_publish_worker_requests and request.shift_id:
        publish_to_team(request, request.requested_by)
        if target:
            invite_colleague(request, request.requested_by, target)


@transaction.atomic
def invite_colleague(request_id, actor, target):
    request = _request(request_id, lock=True)
    locked = {row.pk: row for row in lock_roster_workers({actor.pk, target.pk})}
    actor, target = _actor(locked.get(actor.pk)), _actor(locked.get(target.pk))
    _may_invite(actor, request)
    _pending(request)
    assignment = _current_assignment(request)
    original_target = swap_target(request)
    if original_target and original_target != target.pk:
        raise ValidationError('This direct swap names a different colleague.')
    try:
        _eligible(request, target, assignment)
    except ValidationError:
        # A requester learns no colleague's private leave or another store's roster.
        raise ValidationError('This colleague cannot cover the current occurrence. Choose another eligible colleague.')
    invitation, _created = WorkerCoverInvitation.objects.get_or_create(request=request, target=target,
        defaults={'invited_by': actor})
    if invitation.status == WorkerCoverInvitation.Status.INVITED:
        _alert(request, 'roster_cover_invited', [target], f'invite:{invitation.pk}')
    return invitation


def preview_response(request_id, actor):
    request = _request(request_id)
    actor = _actor(actor)
    _can_respond(actor, request)
    _pending(request)
    assignment = _current_assignment(request)
    _eligible(request, actor, assignment)
    snapshot = _snapshot(request, actor, assignment)
    invitation = request.cover_invitations.filter(target=actor).first()
    return {'request_id': request.pk, 'version': _fingerprint(snapshot), 'snapshot': snapshot,
            'response': invitation.status if invitation else None}


@transaction.atomic
def respond(request_id, actor, *, decision, expected_version):
    request = _request(request_id, lock=True)
    locked = lock_roster_workers([actor.pk])
    actor = _actor(locked[0] if locked else None)
    _can_respond(actor, request)
    _pending(request)
    if decision not in (WorkerCoverInvitation.Status.ACCEPTED, WorkerCoverInvitation.Status.DECLINED):
        raise ValidationError('Choose accept or decline.')
    # Membership revocation and consent serialize on the actual membership row.
    # Keep a selected Membership column so Django emits OF membership rather
    # than an existence projection that also locks the joined User row.
    if not team_members(request.pharmacy).select_for_update(of=('self',)).filter(user=actor).only('pk').first():
        raise PermissionDenied('Your team membership changed.')
    if decision == WorkerCoverInvitation.Status.ACCEPTED:
        assignment = _current_assignment(request)
        snapshot = _snapshot(request, actor, assignment)
        if not isinstance(expected_version, str) or expected_version != _fingerprint(snapshot):
            raise ValidationError('The shift or your own terms changed. Review them again before responding.')
        _eligible(request, actor, assignment)
    else:
        snapshot = {}
    row, _created = WorkerCoverInvitation.objects.get_or_create(request=request, target=actor,
        defaults={'invited_by': None})
    if row.status == decision and row.accepted_snapshot == snapshot:
        return row
    row.status, row.accepted_snapshot, row.responded_at = decision, snapshot, timezone.now()
    row.save(update_fields=['status', 'accepted_snapshot', 'responded_at'])
    _alert(request, 'roster_cover_responded', [request.requested_by, *_managers(request.pharmacy)],
           f'response:{row.pk}:{decision.lower()}:{_fingerprint(snapshot)[:16]}')
    return row


def approve_consented_cover(request_id, target, manager, *, direct_swap=False):
    initial = _request(request_id)
    if not can_manage_roster_pharmacy(_actor(manager), initial.pharmacy):
        raise PermissionDenied('You are not authorized to approve roster actions for this pharmacy.')
    assignment = _current_assignment(initial)
    # Canonical period -> workers -> shift -> slots order precedes request and
    # invitation locks. A concurrent response holding the request never waits
    # on our workers (its worker lock is NOWAIT), preventing an inversion.
    with locked_roster_slots(assignment.shift_id, manager, extra_worker_ids=[manager.pk, target.pk]) as (_shift, _slots, assignments, _periods, workers):
        manager, target = _actor(workers.get(manager.pk)), _actor(workers.get(target.pk))
        request = _request(request_id, lock=True)
        if not can_manage_roster_pharmacy(manager, request.pharmacy):
            raise PermissionDenied('You no longer manage this pharmacy roster.')
        _pending(request)
        current = _current_assignment(request)
        from workforce.roster.worker_actions import _guard_booked
        _guard_booked(current)
        requested_target = swap_target(request)
        if (direct_swap or requested_target) and requested_target != target.pk:
            raise ValidationError('Target worker does not match the original swap request.')
        if not team_members(request.pharmacy).select_for_update(of=('self',)).filter(user=target).only('pk').first():
            raise ValidationError('Outside cover must use the posted offer and payment workflow.')
        consent = request.cover_invitations.select_for_update().filter(target=target, status='ACCEPTED').first()
        if consent is None:
            raise ValidationError('The replacement must accept this cover request before manager approval.')
        if consent.accepted_snapshot != _snapshot(request, target, current):
            raise ValidationError('The shift or replacement terms changed. The colleague must review and accept again.')
        _eligible(request, target, current)
        from workforce.roster.cover_vacancies import fill_internal_roster_cover
        replacement = fill_internal_roster_cover(manager, current.pk, target, expected_worker_id=request.requested_by_id)
        actual = {field: getattr(replacement, field) for field in (
            'engagement_terms_snapshot', 'settlement_channel', 'engagement_kind', 'payment_preference_snapshot')}
        if consent.accepted_snapshot != _snapshot(request, target, current, defaults=actual):
            raise ValidationError('The replacement terms changed during approval. Review and accept again.')
        request.status, request.resolved_by, request.resolved_at = 'APPROVED', manager, timezone.now()
        request.save(update_fields=['status', 'resolved_by', 'resolved_at', 'updated_at'])
        RosterActionAudit.objects.create(pharmacy=request.pharmacy, shift_assignment=replacement,
            action_type=RosterActionAudit.ActionType.SWAP_APPROVED if requested_target else RosterActionAudit.ActionType.COVER_APPROVED,
            performed_by=manager, target_user=target, details={'request_id': request.pk,
                'original_assignment_id': current.pk, 'replacement_assignment_id': replacement.pk,
                'consent_id': consent.pk, 'consent_version': _fingerprint(consent.accepted_snapshot)})
        return replacement


def request_summary(request, actor):
    timing = request_window(request)
    manager = can_manage_roster_pharmacy(actor, request.pharmacy)
    own = request.requested_by_id == actor.pk
    target_id = swap_target(request)
    can_invite = timing['can_submit'] and (manager or (own and request.pharmacy.auto_publish_worker_requests))
    candidates = []
    if can_invite:
        from shifts.access import staff_membership_can_claim_role
        candidates = [{'id': member.user_id, 'name': user_display_name(member.user)}
            for member in team_members(request.pharmacy).select_related('user').order_by('user__first_name', 'user_id')
            if member.user_id != request.requested_by_id and (target_id is None or member.user_id == target_id)
            and staff_membership_can_claim_role(member, request.role)]
    invitations = request.cover_invitations.select_related('target')
    if not manager and not own:
        invitations = invitations.filter(target=actor)
    responses = []
    for invitation in invitations:
        current = False
        if invitation.status == 'ACCEPTED':
            try:
                current = timing['can_submit'] and invitation.accepted_snapshot == _snapshot(request, invitation.target)
            except ValidationError:
                pass
        responses.append({'id': invitation.pk, 'target_id': invitation.target_id,
            'target_name': user_display_name(invitation.target), 'status': invitation.status,
            'consent_current': current})
    return {'id': request.pk, 'assignment_id': request.shift_id, 'requester_name': user_display_name(request.requested_by),
        'own': own, 'kind': 'SWAP' if target_id else 'COVER', 'date': str(request.slot_date),
        'start_time': str(request.start_time), 'end_time': str(request.end_time), 'role': request.role,
        'timezone': str(get_pharmacy_timezone(request.pharmacy)), 'status': request.status,
        'team_visible': request.team_visible_at is not None, 'can_invite': can_invite,
        'can_respond': timing['can_submit'] and not own and target_id in (None, actor.pk) and team_members(request.pharmacy).filter(user=actor).exists(),
        'request_timing': timing,
        'note': request.note if manager or own else None, 'candidates': candidates, 'invitations': responses}


def authorize_cover_alert(event):
    match = re.fullmatch(r'team-cover:([1-9][0-9]*):(invite|response):([1-9][0-9]*)(?::(?:accepted|declined):[a-f0-9]{16})?', event.event_key or '')
    if not match or event.kind not in {'roster_cover_invited', 'roster_cover_responded'}:
        return False
    row = WorkerCoverInvitation.objects.select_related('request__pharmacy').filter(
        pk=int(match[3]), request_id=int(match[1])).first()
    user = User.objects.filter(pk=event.user_id, is_active=True).first()
    if row is None or user is None:
        return False
    request = row.request
    if request.status != 'PENDING':
        return False
    if not request_window(request)['can_submit']:
        return False
    try:
        _current_assignment(request)
    except ValidationError:
        return False
    if event.kind == 'roster_cover_invited':
        return (match[2] == 'invite' and row.target_id == user.pk and row.status == 'INVITED'
                and team_members(request.pharmacy).filter(user=user).exists())
    if event.event_key != f'team-cover:{request.pk}:response:{row.pk}:{row.status.lower()}:{_fingerprint(row.accepted_snapshot)[:16]}':
        return False
    return bool(can_manage_roster_pharmacy(user, request.pharmacy) or
                (request.requested_by_id == user.pk and team_members(request.pharmacy).filter(user=user).exists()))
