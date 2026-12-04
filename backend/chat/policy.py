"""Current permission to start or write a DM (Grill Me decisions 35/36).

A participant row is a history-access identity, not proof of a live business
relationship. Re-evaluate current team/favourite or committed outside booking
evidence on every write. Never use an application, unpaid offer or CONTACT
membership as authority.
"""
from datetime import datetime, timedelta

from django.conf import settings
from django.db.models import F, Q
from django.utils import timezone
from django.utils.dateparse import parse_time

from memberships.models import (
    Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES, FAVORITE_STAFF_EMPLOYMENT_TYPES,
)
from organizations.models import Pharmacy
from organizations.access import (
    CAPABILITY_MANAGE_COMMS, has_admin_capability, user_can_edit_pharmacy_record,
)
from chat.models import Conversation


def _active_memberships(user):
    return Membership.objects.filter(
        user=user, is_active=True, status=Membership.Status.ACCEPTED,
        pharmacy__isnull=False,
    )


def _can_represent_pharmacy(user, pharmacy):
    return (user_can_edit_pharmacy_record(user, pharmacy)
            or has_admin_capability(user, pharmacy, CAPABILITY_MANAGE_COMMS))


def communication_admin_pharmacy_ids(user):
    """Current, scoped owner/admin communications authority, never role text."""
    if not user or not user.is_authenticated or not user.is_active or user.is_explorer():
        return set()
    from users.org_roles import OrgCapability, membership_capabilities, membership_visible_pharmacy_ids

    ids = set(Pharmacy.objects.filter(owner__user=user).values_list('pk', flat=True))
    for pharmacy in Pharmacy.objects.filter(
        admin_assignments__user=user, admin_assignments__is_active=True,
    ).distinct():
        if has_admin_capability(user, pharmacy, CAPABILITY_MANAGE_COMMS):
            ids.add(pharmacy.pk)
    for membership in user.organization_memberships.all():
        if OrgCapability.MANAGE_COMMS in membership_capabilities(membership):
            ids.update(membership_visible_pharmacy_ids(membership))
    return ids


def group_admin_membership(user, pharmacy_ids):
    """Represent existing comms authority without fabricating employment.

    A CONTACT identity is inactive and usable for a group only while the
    caller retains comms authority at its pharmacy. Never revive a revoked
    employment membership or use an unrelated active membership.
    """
    ids = sorted(set(pharmacy_ids) & communication_admin_pharmacy_ids(user))
    for pharmacy_id in ids:
        existing = Membership.objects.filter(user=user, pharmacy_id=pharmacy_id).first()
        if existing and existing.status == Membership.Status.ACCEPTED and (
            existing.is_active or existing.employment_type == 'CONTACT'
        ):
            return existing
    for pharmacy_id in ids:
        membership, _ = Membership.objects.get_or_create(
            user=user, pharmacy_id=pharmacy_id,
            defaults={'role': 'CONTACT', 'employment_type': 'CONTACT',
                      'is_active': False, 'invited_by': user},
        )
        if membership.status == Membership.Status.ACCEPTED and (
            membership.is_active or membership.employment_type == 'CONTACT'
        ):
            return membership
    return None


def custom_group_management_scope(conversation, user):
    """A creator id or stale admin flag cannot confer current authority."""
    if conversation.type != Conversation.Type.GROUP or conversation.pharmacy_id:
        return set()
    allowed = communication_admin_pharmacy_ids(user)
    if not allowed:
        return set()
    participant = conversation.participants.filter(
        membership__user=user, membership__status=Membership.Status.ACCEPTED,
        membership__pharmacy_id__in=allowed,
    ).filter(
        Q(membership__is_active=True) | Q(membership__employment_type='CONTACT'),
    ).filter(Q(is_admin=True) | Q(conversation__created_by=user)).exists()
    return allowed if participant else set()


def can_manage_group(conversation, user):
    if conversation.type != Conversation.Type.GROUP:
        return False
    if conversation.pharmacy_id:
        return conversation.pharmacy_id in communication_admin_pharmacy_ids(user)
    return bool(custom_group_management_scope(conversation, user))


def can_moderate_group_messages(conversation, user):
    """Moderation never follows a creator flag alone or a foreign scope."""
    if not can_manage_group(conversation, user):
        return False
    if conversation.pharmacy_id:
        return True
    allowed = custom_group_management_scope(conversation, user)
    return not conversation.participants.exclude(
        membership__pharmacy_id__in=allowed,
    ).exists()


def can_delete_group(conversation, user):
    if not can_manage_group(conversation, user):
        return False
    if conversation.pharmacy_id:
        return True
    # Preserve creator-only deletion, but protect another pharmacy's history.
    if conversation.created_by_id != user.pk:
        return False
    allowed = custom_group_management_scope(conversation, user)
    return not conversation.participants.exclude(
        membership__pharmacy_id__in=allowed,
    ).exists()


def _assignment_end(assignment):
    """Use the booked local occurrence; malformed modern snapshots fail closed."""
    from organizations.timezone import get_booking_timezone

    snapshot = assignment.engagement_terms_snapshot
    if not isinstance(snapshot, dict) or ('booking_site' in snapshot and not isinstance(snapshot['booking_site'], dict)):
        return None
    day = assignment.slot_date or assignment.slot.date
    if not day:
        return None
    change = snapshot.get('agreed_booking_changes') or {}
    if not isinstance(change, dict):
        return None
    if 'occurrences' in snapshot:
        rows = snapshot['occurrences']
        if not isinstance(rows, list):
            return None
        occurrence = next((row for row in rows if isinstance(row, dict)
                           and str(row.get('slot_id')) == str(assignment.slot_id)
                           and str(row.get('date')) == str(day)), None)
        if occurrence is None:
            return None
        start = change.get('start_time') or occurrence.get('start_time')
        end = change.get('end_time') or occurrence.get('end_time')
    else:
        offer = assignment.source_offer
        start = change.get('start_time') or offer.offered_start_time or assignment.slot.start_time
        end = change.get('end_time') or offer.offered_end_time or assignment.slot.end_time
    try:
        start = parse_time(start) if isinstance(start, str) else start
        end = parse_time(end) if isinstance(end, str) else end
        if start is None or end is None:
            return None
        zone = get_booking_timezone(assignment.shift.pharmacy, snapshot)
        finish = datetime.combine(day, end, tzinfo=zone)
        if end <= start:
            finish += timedelta(days=1)
        return finish
    except (TypeError, ValueError, OverflowError, AttributeError):
        return None


def _current_booking_pharmacies(worker, now, pharmacy_id=None):
    # Same committed outside-worker assignment conditions as M14. A roster
    # display flag is irrelevant; an internal roster container never qualifies.
    from shifts.models import ShiftOffer, ShiftSlotAssignment
    from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT

    earliest = now.date() - timedelta(days=9)
    rows = ShiftSlotAssignment.objects.filter(
        user=worker, shift__is_roster_container=False,
        cover_released_at__isnull=True,
        engagement_kind__in=(KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT),
        source_offer__status=ShiftOffer.Status.ACCEPTED,
        source_offer__user_id=F('user_id'), source_offer__shift_id=F('shift_id'),
    ).filter(
        Q(slot_date__gte=earliest) | Q(slot_date__isnull=True, slot__date__gte=earliest),
    ).select_related('slot', 'source_offer', 'shift__pharmacy')
    if pharmacy_id is not None:
        rows = rows.filter(shift__pharmacy_id=pharmacy_id)
    for assignment in rows.iterator():
        end = _assignment_end(assignment)
        if end is not None and now < end + timedelta(days=7):
            yield assignment.shift.pharmacy


def suspended_team_sites(user):
    """GM20-Q14: a suspended worker retains current internal-team communication.

    The account-level freeze is broader and lives in onboarding. Do not treat
    a favourite, external booking or historic CONTACT membership as employment.
    Owners retain their existing manager/owner authority.
    """
    if (not settings.AHPRA_ENFORCEMENT_ENABLED or user.is_staff
            or str(user.role).upper() == 'OWNER'):
        return None
    from onboarding.verification.state import ahpra_profile, ahpra_state

    if ahpra_state(ahpra_profile(user))['state'] != 'suspended':
        return None
    return set(_active_memberships(user).filter(
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
    ).values_list('pharmacy_id', flat=True))


def _internal_suspension_dm_site(user_a, user_b, sites_a, sites_b, pharmacy_id):
    # If either person is suspended, both endpoints must represent the same
    # current pharmacy team; a locum relationship alone cannot qualify.
    scope = sites_a if sites_b is None else sites_b if sites_a is None else sites_a & sites_b
    if pharmacy_id is not None:
        scope = scope & {pharmacy_id}
    if not scope:
        return None
    for pharmacy in Pharmacy.objects.filter(pk__in=scope).select_related('owner').order_by('pk'):
        def is_team_contact(user, restricted):
            if restricted is not None:
                return pharmacy.pk in restricted
            return (_active_memberships(user).filter(
                pharmacy=pharmacy, employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
            ).exists() or _can_represent_pharmacy(user, pharmacy))
        if is_team_contact(user_a, sites_a) and is_team_contact(user_b, sites_b):
            return pharmacy.pk
    return None


def _suspended_group_write_allowed(conversation, actor_id):
    from users.models import User

    actor = User.objects.filter(pk=actor_id, is_active=True).first()
    if not actor:
        return False
    sites = suspended_team_sites(actor)
    if sites is None:
        return True
    if conversation.pharmacy_id:
        return conversation.pharmacy_id in sites
    # For a custom group, require a common current pharmacy team for every
    # participant, not a matching organisation or a stale membership alias.
    from chat.realtime import participant_can_receive_chat_updates

    participants = list(conversation.participants.select_related('membership__user', 'conversation'))
    if not participants:
        return False
    for pharmacy_id in sites:
        if all(
            part.membership_id and part.membership.pharmacy_id == pharmacy_id
            and participant_can_receive_chat_updates(part)
            and (part.membership.employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES
                 or (part.is_admin and pharmacy_id in communication_admin_pharmacy_ids(part.membership.user)))
            for part in participants
        ):
            return True
    return False


def dm_chat_pharmacy(user_a, user_b, *, now=None, pharmacy_id=None):
    """Return one currently authorised pharmacy for this pair, else None."""
    if (not user_a or not user_b or not user_a.is_active or not user_b.is_active
            or user_a.pk == user_b.pk):
        return None
    from chat.private_blocks import pair_blocked
    if pair_blocked(user_a.pk, user_b.pk):
        return None
    sites_a, sites_b = suspended_team_sites(user_a), suspended_team_sites(user_b)
    if sites_a is not None or sites_b is not None:
        return _internal_suspension_dm_site(user_a, user_b, sites_a, sites_b, pharmacy_id)
    now = timezone.now() if now is None else now
    a = _active_memberships(user_a)
    b = _active_memberships(user_b)
    if pharmacy_id is not None:
        a, b = a.filter(pharmacy_id=pharmacy_id), b.filter(pharmacy_id=pharmacy_id)
    common_staff = a.filter(employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
                            pharmacy_id__in=b.filter(
                                employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES
                            ).values('pharmacy_id')).order_by('pharmacy_id').first()
    if common_staff:
        return common_staff.pharmacy_id
    # A pharmacy representative may communicate with their own team/favourites.
    # Sharing a chain, organisation or two favourite lists is not enough.
    permitted_types = PHARMACY_STAFF_EMPLOYMENT_TYPES + FAVORITE_STAFF_EMPLOYMENT_TYPES
    for representative, worker_memberships in ((user_a, b), (user_b, a)):
        for pharmacy in Pharmacy.objects.filter(
            pk__in=worker_memberships.filter(employment_type__in=permitted_types).values('pharmacy_id')
        ).select_related('owner'):
            if _can_represent_pharmacy(representative, pharmacy):
                return pharmacy.pk
    # Owner/admin communications with another owner/admin of the same pharmacy
    # are allowed only when both actually hold current communication authority.
    for pharmacy in Pharmacy.objects.filter(
        Q(owner__user=user_a) | Q(admin_assignments__user=user_a, admin_assignments__is_active=True)
    ).select_related('owner').distinct():
        if ((pharmacy_id is None or pharmacy.pk == pharmacy_id)
                and _can_represent_pharmacy(user_a, pharmacy)
                and _can_represent_pharmacy(user_b, pharmacy)):
            return pharmacy.pk
    for representative, worker in ((user_a, user_b), (user_b, user_a)):
        for pharmacy in _current_booking_pharmacies(worker, now, pharmacy_id):
            if _can_represent_pharmacy(representative, pharmacy):
                return pharmacy.pk
    return None


def discover_dm_contacts(user, query, *, limit=50):
    """Discover only current relationship candidates; history is not entitlement.

    Search the names that may actually be displayed, never email or a global
    directory. The canonical DM policy is the final authority for every result.
    """
    from users.models import OrganizationMembership, User
    from shifts.models import ShiftSlotAssignment
    from chat.text import mask_chat_email

    query = " ".join(query.split())
    if len(query) < 2 or len(query) > 100 or "@" in query or not user.is_active:
        return []
    now = timezone.now()
    staff_types = PHARMACY_STAFF_EMPLOYMENT_TYPES
    permitted_types = staff_types + FAVORITE_STAFF_EMPLOYMENT_TYPES
    active = _active_memberships(user)
    staff_sites = set(active.filter(employment_type__in=staff_types).values_list('pharmacy_id', flat=True))
    member_sites = set(active.filter(employment_type__in=permitted_types).values_list('pharmacy_id', flat=True))
    represented_sites = communication_admin_pharmacy_ids(user)
    booking_sites = {pharmacy.pk for pharmacy in _current_booking_pharmacies(user, now)}
    representative_sites = member_sites | booking_sites | represented_sites

    peers = Membership.objects.filter(is_active=True, status=Membership.Status.ACCEPTED).filter(
        Q(pharmacy_id__in=staff_sites, employment_type__in=staff_types)
        | Q(pharmacy_id__in=represented_sites, employment_type__in=permitted_types)
    )
    pharmacies = Pharmacy.objects.filter(pk__in=representative_sites)
    # These are candidate IDs only; neither an organisation membership nor
    # an assignment alone grants permission to discover a person.
    candidates = Q(pk__in=peers.values('user_id')) | Q(pk__in=pharmacies.values('owner__user_id'))
    candidates |= Q(pk__in=pharmacies.filter(admin_assignments__is_active=True).values('admin_assignments__user_id'))
    candidates |= Q(pk__in=OrganizationMembership.objects.filter(
        organization_id__in=pharmacies.exclude(organization_id=None).values('organization_id'),
    ).values('user_id'))
    earliest = now.date() - timedelta(days=9)
    possible_bookings = ShiftSlotAssignment.objects.filter(
        shift__pharmacy_id__in=represented_sites, shift__is_roster_container=False,
        cover_released_at__isnull=True,
    ).filter(Q(slot_date__gte=earliest) | Q(slot_date__isnull=True, slot__date__gte=earliest))
    candidates |= Q(pk__in=possible_bookings.values('user_id'))
    people = User.objects.filter(candidates, is_active=True).exclude(pk=user.pk)
    for token in query.split():
        people = people.filter(Q(first_name__icontains=token) | Q(last_name__icontains=token))
    results = []
    for person in people.order_by('first_name', 'last_name', 'pk').iterator():
        # Filter again against the redacted projection; a malformed profile
        # containing an email must not become an email-discovery oracle.
        first = mask_chat_email(person.first_name or '')
        last = mask_chat_email(person.last_name or '')
        if query.casefold() not in f"{first} {last}".strip().casefold():
            continue
        if dm_chat_pharmacy(user, person, now=now) is None:
            continue
        results.append({'id': person.pk, 'first_name': first, 'last_name': last})
        if len(results) >= limit:
            break
    return results


def dm_is_writable(conversation, actor_id):
    if conversation.type != Conversation.Type.DM:
        return _suspended_group_write_allowed(conversation, actor_id)
    from users.models import User

    participant_ids = set(conversation.participants.exclude(
        membership__user_id__isnull=True
    ).values_list('membership__user_id', flat=True))
    if actor_id not in participant_ids:
        return False
    # The unique pair key also retains the other identity after delete-for-me.
    if conversation.dm_key:
        try:
            pair = {int(value) for value in conversation.dm_key.split(':')}
        except ValueError:
            return False
        if len(pair) != 2 or not participant_ids.issubset(pair):
            return False
    else:
        pair = participant_ids
    if len(pair) != 2:
        return False
    users = User.objects.in_bulk(pair)
    if len(users) != 2:
        return False
    return dm_chat_pharmacy(users[actor_id], users[next(iter(pair - {actor_id}))]) is not None
