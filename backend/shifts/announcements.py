"""Telling workers about a newly posted shift: the pharmacy's staff, favourites and chain members (as the poster
chose and the visibility allows) and, for platform shifts, workers whose availability and travel preferences match.

Both run after the posting transaction commits. Each recipient gets one e-mail with its in-app notification.
"""
import logging
from datetime import date, datetime, time
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from users.task_dispatch import async_task
from memberships.models import Membership
from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding
from organizations.chains import active_owner_chain_peer_pharmacy_ids
from shifts.emails import build_shift_email_context
from shifts.pharmacy_visibility import project_shift_pharmacy, shift_pharmacy_name
from shifts.pricing import expand_shift_slots
from shifts.access import _user_can_perform_shift_role
from shifts.engagement import open_posted_occurrences
from shifts.models import Shift
from shifts.talent_availability import confirmed_booking_clashes_with_shift_occurrences, unbooked_shift_occurrences
from shifts.travel import haversine_km
from talent.models import UserAvailability
from talent.availability_rules import positive_slot_matches, saved_availability_allows

logger = logging.getLogger(__name__)

SHIFT_EMAIL_RECIPIENT_CAP = 50
AVAILABILITY_MATCH_SLOT_CAP = 180
MEMBER_NOTICE_CHOICES = ('notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members')
MEMBER_WIDENING_ALERT = 'member_shift_widened'


def _collect_membership_users(shift, pharmacy_ids, employment_types):
    qs = Membership.objects.filter(
        pharmacy_id__in=pharmacy_ids,
        employment_type__in=employment_types,
        is_active=True,
        status=Membership.Status.ACCEPTED,
        user__is_active=True,
    ).select_related("user")
    users = []
    for membership in qs:
        user = membership.user
        if not user or not user.email:
            continue
        if shift.created_by_id and user.id == shift.created_by_id:
            continue
        if not _user_can_perform_shift_role(user, shift.role_needed):
            continue
        users.append(user)
    return users

def _format_slot_date(value):
    if not value:
        return None
    if isinstance(value, date):
        parsed = value
    elif isinstance(value, datetime):
        parsed = value.date()
    elif isinstance(value, str):
        try:
            parsed = datetime.strptime(value, "%Y-%m-%d").date()
        except ValueError:
            try:
                parsed = datetime.fromisoformat(value).date()
            except ValueError:
                return value
    else:
        return str(value)
    return parsed.strftime("%d %B, %Y").lstrip("0")

def _format_slot_time(value):
    if not value:
        return None
    if isinstance(value, time):
        parsed = value
    elif isinstance(value, datetime):
        parsed = value.time()
    elif isinstance(value, str):
        parsed = None
        for fmt in ("%H:%M:%S", "%H:%M"):
            try:
                parsed = datetime.strptime(value, fmt).time()
                break
            except ValueError:
                continue
        if parsed is None:
            return value
    else:
        return str(value)
    return parsed.strftime("%I:%M %p").lstrip("0")

def _format_money(value):
    if value is None or value == "":
        return None
    try:
        amount = Decimal(str(value))
    except Exception:
        return None
    formatted = f"{amount:.2f}".rstrip("0").rstrip(".")
    return f"${formatted}"

def _get_pharmacy_display_name(shift, user):
    return shift_pharmacy_name(shift, user) if getattr(shift, "pharmacy", None) else "Pharmacy"

def _get_location_line_for_email(shift, user):
    pharmacy = getattr(shift, "pharmacy", None)
    if not pharmacy:
        return None
    fields = ("street_address", "suburb", "state", "postcode")
    detail = project_shift_pharmacy(shift, user, {field: getattr(pharmacy, field) for field in fields})
    parts = [detail.get(field) for field in fields]
    return ", ".join(part for part in parts if part) or None

def _build_shift_email_slot_meta(shift, slot_entries, *, user=None):
    from shifts.rate_visibility import published_rates_visible
    show_rates = published_rates_visible(user, shift.pharmacy)
    first_slot = slot_entries[0] if slot_entries else {}
    slot_date = first_slot.get('date') if isinstance(first_slot, dict) else None
    slot_start = first_slot.get('start_time') if isinstance(first_slot, dict) else None
    slot_end = first_slot.get('end_time') if isinstance(first_slot, dict) else None
    slot_summary = None
    if slot_date and slot_start and slot_end:
        slot_summary = f"{_format_slot_date(slot_date)} — {_format_slot_time(slot_start)} to {_format_slot_time(slot_end)}"

    slot_lines = []
    slot_cards = []
    for slot in slot_entries or []:
        if not isinstance(slot, dict):
            continue
        date_text = _format_slot_date(slot.get('date'))
        start_text = _format_slot_time(slot.get('start_time'))
        end_text = _format_slot_time(slot.get('end_time'))
        if date_text and start_text and end_text:
            rate_value = slot.get("rate") if show_rates else None
            rate_text = f"{_format_money(rate_value)}/hr" if rate_value not in (None, "") else None
            slot_cards.append({
                "date": date_text,
                "time": f"{start_text} - {end_text}",
                "rate": rate_text,
                "line": f"{date_text} - {start_text} to {end_text}{f' - {rate_text}' if rate_text else ''}",
            })
            slot_lines.append(f"{date_text} — {start_text} to {end_text}")
    max_slots_in_email = 6
    slots_display = slot_lines[:max_slots_in_email]
    slots_display_details = slot_cards[:max_slots_in_email]
    slots_extra_count = max(0, len(slot_lines) - len(slots_display))

    location_line = _get_location_line_for_email(shift, user)

    rate_summary = None
    min_annual = getattr(shift, "min_annual_salary", None)
    max_annual = getattr(shift, "max_annual_salary", None)
    min_hourly = getattr(shift, "min_hourly_rate", None)
    max_hourly = getattr(shift, "max_hourly_rate", None)
    fixed_rate = getattr(shift, "fixed_rate", None)
    slot_rates = [
        Decimal(str(s.get("rate")))
        for s in slot_entries or []
        if isinstance(s, dict) and s.get("rate") not in (None, "")
    ]
    if min_annual or max_annual:
        min_display = _format_money(min_annual)
        max_display = _format_money(max_annual)
        if min_display and max_display:
            rate_summary = f"{min_display}–{max_display} package"
        else:
            rate_summary = f"{min_display or max_display} package"
    elif fixed_rate:
        rate_summary = f"{_format_money(fixed_rate)}/hr"
    elif min_hourly or max_hourly:
        min_display = _format_money(min_hourly)
        max_display = _format_money(max_hourly)
        if min_display and max_display:
            rate_summary = f"{min_display}–{max_display}/hr"
        else:
            rate_summary = f"{min_display or max_display}/hr"
    elif slot_rates:
        min_rate = min(slot_rates)
        max_rate = max(slot_rates)
        if min_rate == max_rate:
            rate_summary = f"{_format_money(min_rate)}/hr"
        else:
            rate_summary = f"{_format_money(min_rate)}–{_format_money(max_rate)}/hr"

    return {
        "slot_summary": slot_summary,
        "slot_date": slot_date,
        "slot_start": slot_start,
        "slot_end": slot_end,
        "slots_display": slots_display,
        "slots_display_details": slots_display_details,
        "slots_extra_count": slots_extra_count,
        "location_line": location_line,
        "rate_summary": rate_summary if show_rates else None,
    }

def _availability_matches_slot(availability, slot_date, slot_start, slot_end):
    return positive_slot_matches(availability, slot_date, slot_start, slot_end)


def _load_user_travel_prefs(user_ids_by_role):
    prefs = {}
    pharm_ids = user_ids_by_role.get("PHARMACIST") or []
    other_ids = user_ids_by_role.get("OTHER_STAFF") or []
    explorer_ids = user_ids_by_role.get("EXPLORER") or []

    if pharm_ids:
        for row in PharmacistOnboarding.objects.filter(user_id__in=pharm_ids).values(
            "user_id", "latitude", "longitude", "open_to_travel", "travel_states", "coverage_radius_km"
        ):
            prefs[row["user_id"]] = row

    if other_ids:
        for row in OtherStaffOnboarding.objects.filter(user_id__in=other_ids).values(
            "user_id", "latitude", "longitude", "open_to_travel", "travel_states", "coverage_radius_km"
        ):
            prefs[row["user_id"]] = row

    if explorer_ids:
        for row in ExplorerOnboarding.objects.filter(user_id__in=explorer_ids).values(
            "user_id", "latitude", "longitude", "open_to_travel", "travel_states", "coverage_radius_km"
        ):
            prefs[row["user_id"]] = row

    return prefs

def _user_can_travel_to_shift(pref_row, shift):
    if not pref_row or not shift or not shift.pharmacy:
        return False
    if pref_row.get("open_to_travel"):
        travel_states = pref_row.get("travel_states") or []
        if not travel_states:
            return False
        pharmacy_state = getattr(shift.pharmacy, "state", None)
        if not pharmacy_state:
            return False
        normalized = {str(s).strip().upper() for s in travel_states if str(s).strip()}
        return pharmacy_state.strip().upper() in normalized
    user_lat = pref_row.get("latitude")
    user_lon = pref_row.get("longitude")
    pharm_lat = getattr(shift.pharmacy, "latitude", None)
    pharm_lon = getattr(shift.pharmacy, "longitude", None)
    if user_lat is None or user_lon is None or pharm_lat is None or pharm_lon is None:
        return False
    radius_km = pref_row.get("coverage_radius_km")
    if radius_km is None:
        return False
    distance = haversine_km(float(user_lat), float(user_lon), float(pharm_lat), float(pharm_lon))
    return distance <= float(radius_km)

def _has_availability_match(user, shift, availabilities, entries, *, required_entries=()):
    compatible = [entry for entry in entries if saved_availability_allows(
        availabilities, entry.get("date"), entry.get("start_time"), entry.get("end_time"),
    )]
    free = unbooked_shift_occurrences(user, shift, compatible)
    # Discovery remains any-overlap. A confirmed clash on another mandatory
    # date still makes a whole-post offer unbookable, even if that date did not
    # match a declared window. Partial posts and exact repost scopes differ.
    return bool(free) and (
        len(required_entries) <= len(free)
        or not confirmed_booking_clashes_with_shift_occurrences(user, shift, required_entries)
    )


def find_availability_matched_shifts(user, shifts_qs, *, limit=6, notification_only=False, occurrence_ids=None):
    """Return open shifts that genuinely fit this worker's declared availability and travel preferences.

    This reuses the same availability/location rules used by new-shift notifications so dashboard recommendations
    cannot drift from notification behaviour. The worker does not need to opt into notifications for the dashboard
    to use availability they have already declared.
    """
    from shifts.private_blocks import filter_shift_opportunities
    shifts_qs = filter_shift_opportunities(shifts_qs, user).filter(withdrawn_at__isnull=True)
    availability_query = UserAvailability.objects.filter(user=user)
    if notification_only:
        availability_query = availability_query.filter(Q(notify_new_shifts=True) | Q(is_unavailable=True))
    availabilities = list(availability_query.select_related("user"))
    if not availabilities:
        return []

    role = str(getattr(user, "role", "") or "").upper()
    prefs = _load_user_travel_prefs({role: [user.id]})
    pref_row = prefs.get(user.id)
    if not pref_row:
        return []

    matches = []
    candidates = (
        shifts_qs.select_related("pharmacy")
        .prefetch_related("slots")
        .order_by("-created_at", "id")
        .distinct()
    )

    for shift in candidates[:80]:
        if not _user_can_perform_shift_role(user, shift.role_needed):
            continue
        if not _user_can_travel_to_shift(pref_row, shift):
            continue

        entries = open_posted_occurrences(shift, expand_shift_slots(shift))
        slot_entries = [
            entry
            for entry in entries
            # open_posted_occurrences already compares the actual future
            # instant in the pharmacy timezone. The app's date may differ.
            if entry.get("date")
            and (occurrence_ids is None or f"{entry['slot'].pk}:{entry['date']}" in occurrence_ids)
        ]
        if not slot_entries:
            continue

        required = slot_entries if shift.single_user_only and occurrence_ids is None else ()
        if _has_availability_match(user, shift, availabilities, slot_entries, required_entries=required):
            matches.append(shift)
            if len(matches) >= limit:
                break

    return matches


def _posted_shift_recipients(
    shift,
    *,
    notify_pharmacy_staff=False,
    notify_favorite_staff=False,
    notify_chain_members=False,
    visibility=None,
    cap=True,
    widening=False,
):
    if getattr(shift, 'dedicated_user_id', None):
        return [], set()  # Direct offers notify through offer_dedicated_shift.
    from organizations.proprietor_publication import public_advertising_q
    if not Shift.objects.filter(public_advertising_q(), pk=shift.pk).exists():
        return [], set()
    visibility = visibility or shift.visibility
    visibility_rules = {
        'FULL_PART_TIME': {'notify_pharmacy_staff'},
        'LOCUM_CASUAL': {'notify_pharmacy_staff', 'notify_favorite_staff'},
        'OWNER_CHAIN': {'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'},
        'REGION': {'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'},
        'ORG_CHAIN': {'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'},
        'PLATFORM': {'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'},
    }
    allowed = set(visibility_rules.get(visibility, set()))
    if getattr(shift, "post_anonymously", False):
        anonymous_rules = {
            'FULL_PART_TIME': {'notify_pharmacy_staff'},
            'LOCUM_CASUAL': {'notify_favorite_staff'},
            'OWNER_CHAIN': {'notify_chain_members'},
            'REGION': {'notify_chain_members'},
            'ORG_CHAIN': {'notify_chain_members'},
            'PLATFORM': set(),
        }
        allowed &= anonymous_rules.get(visibility, set())
    if not allowed:
        return [], set()

    if not notify_pharmacy_staff:
        allowed.discard('notify_pharmacy_staff')
    if not notify_favorite_staff:
        allowed.discard('notify_favorite_staff')
    if not notify_chain_members:
        allowed.discard('notify_chain_members')

    if not allowed:
        return [], set()

    staff_types = {'FULL_TIME', 'PART_TIME', 'CASUAL'}
    favorite_types = {'LOCUM', 'SHIFT_HERO'}
    recipient_map = {}

    if 'notify_pharmacy_staff' in allowed:
        users = _collect_membership_users(shift, [shift.pharmacy_id], staff_types)
        for user in users:
            recipient_map[user.id] = user

    if 'notify_favorite_staff' in allowed:
        users = _collect_membership_users(shift, [shift.pharmacy_id], favorite_types)
        for user in users:
            recipient_map[user.id] = user

    if 'notify_chain_members' in allowed:
        chain_peers = active_owner_chain_peer_pharmacy_ids(shift.pharmacy)
        if widening:
            chain_peers = chain_peers.exclude(pk=shift.pharmacy_id)
        for user in _collect_membership_users(shift, chain_peers, staff_types | favorite_types):
            recipient_map[user.id] = user
        if visibility == 'REGION':
            from organizations.regional_escalation import region_pharmacy_ids
            regional_pharmacies = region_pharmacy_ids(shift)
            if widening:
                regional_pharmacies = [pharmacy_id for pharmacy_id in regional_pharmacies if pharmacy_id != shift.pharmacy_id]
            for user in _collect_membership_users(shift, regional_pharmacies, staff_types):
                recipient_map[user.id] = user

    if not recipient_map:
        return [], allowed

    from shifts.private_blocks import blocked_workers_for_shift
    blocked_ids = set(blocked_workers_for_shift(shift))
    recipients = sorted((user for user in recipient_map.values() if user.pk not in blocked_ids), key=lambda user: user.id)
    if cap and len(recipients) > SHIFT_EMAIL_RECIPIENT_CAP:
        logger.warning(
            "Shift %s posted notification recipient cap hit: sending %s of %s recipients.",
            shift.id,
            SHIFT_EMAIL_RECIPIENT_CAP,
            len(recipients),
        )
        recipients = recipients[:SHIFT_EMAIL_RECIPIENT_CAP]

    return recipients, allowed


def _opportunity_scope(shift, user, audiences=()):
    from shifts.rate_visibility import published_rates_visible
    return {'recipient_id': user.pk, 'pharmacy_id': shift.pharmacy_id,
            'audiences': sorted(audiences), 'rates_visible': published_rates_visible(user, shift.pharmacy)}


def announce_posted_shift(
    shift, slots_data, *, notify_pharmacy_staff=False,
    notify_favorite_staff=False, notify_chain_members=False,
):
    # These callbacks can run after the creating transaction and retain an old
    # model instance. Check persisted lifecycle state before the queue adapter
    # creates its immediate in-app notification, as well as the email job.
    shift = Shift.objects.select_related('pharmacy').filter(
        pk=shift.pk, pharmacy_id=shift.pharmacy_id,
        withdrawn_at__isnull=True, public_hidden_at__isnull=True,
    ).first()
    if shift is None:
        return
    recipients, audiences = _posted_shift_recipients(
        shift, notify_pharmacy_staff=notify_pharmacy_staff,
        notify_favorite_staff=notify_favorite_staff, notify_chain_members=notify_chain_members,
    )
    _send_member_notices(shift, slots_data, recipients, audiences)


def member_widening_alert_prefix(shift_id, pharmacy_id, visibility):
    return f'{MEMBER_WIDENING_ALERT}:{shift_id}:{pharmacy_id}:{visibility}:'


def member_widening_receipt_shift(shift_id, pharmacy_id, previous_visibility, visibility):
    from shifts.escalation import _has_open_posted_work, audience_at_least

    if previous_visibility == visibility or not audience_at_least(visibility, previous_visibility):
        return None
    shift = Shift.objects.select_related('pharmacy').filter(
        pk=shift_id, pharmacy_id=pharmacy_id,
        withdrawn_at__isnull=True, public_hidden_at__isnull=True,
    ).first()
    if (shift is None or not audience_at_least(shift.visibility, visibility)
            or not _has_open_posted_work(shift, timezone.now())):
        return None
    # In a whole-post booking each sibling date belongs to the same worker.
    if shift.single_user_only and shift.slot_assignments.filter(cover_released_at__isnull=True).exists():
        return None
    return shift


def member_widening_recipients(shift, previous_visibility, visibility):
    choices = {key: shift.widening_notice_choices.get(key) is True for key in MEMBER_NOTICE_CHOICES}
    previous, _ = _posted_shift_recipients(shift, **choices, visibility=previous_visibility, cap=False, widening=True)
    previous_ids = {user.pk for user in previous}
    recipients, _ = _posted_shift_recipients(shift, **choices, visibility=visibility, cap=False, widening=True)
    if shift.visibility != visibility:
        current, _ = _posted_shift_recipients(shift, **choices, cap=False, widening=True)
        current_ids = {user.pk for user in current}
        recipients = [user for user in recipients if user.pk in current_ids]
    return [user for user in recipients if user.pk not in previous_ids]


def member_widening_available_dates(shift, worker):
    """None is ineligible; an empty list is a genuine slotless FT/PT job."""
    rows = open_posted_occurrences(shift, expand_shift_slots(shift))
    if not rows:
        return [] if shift.employment_type in ('FULL_TIME', 'PART_TIME') and not shift.slots.exists() else None
    free = unbooked_shift_occurrences(worker, shift, rows)
    if not free or (shift.single_user_only and len(free) != len(rows)):
        return None
    return free


def announce_shift_widening(shift_id, previous_visibility, visibility, pharmacy_id):
    from notifications.alerts import emit_alert_for_current_recipients
    from notifications.models import AlertEvent
    from users.authority_lock import lock_authority_users

    shift = member_widening_receipt_shift(shift_id, pharmacy_id, previous_visibility, visibility)
    if shift is None:
        return
    prefix = member_widening_alert_prefix(shift_id, pharmacy_id, visibility)
    count = 0
    for worker in member_widening_recipients(shift, previous_visibility, visibility):
        with transaction.atomic():
            current = lock_authority_users([worker.pk]).get(worker.pk)
            if current is None or not current.is_active or current.deleted_at is not None:
                continue
            if member_widening_available_dates(shift, current) is None:
                continue
            # The target-tier identity is independent of the earlier tier.
            # Serializing under the recipient lock lets the event key keep the
            # original source tier for subsequent authorization without ever
            # allowing a different source to create a second recipient receipt.
            if not AlertEvent.objects.filter(user_id=current.pk, event_key__startswith=prefix).exists():
                emit_alert_for_current_recipients(
                    event_key=prefix + previous_visibility, kind=MEMBER_WIDENING_ALERT,
                    recipient_ids=[current.pk], action_url=availability_match_path(shift, current),
                )
            count += 1
            if count >= SHIFT_EMAIL_RECIPIENT_CAP:
                return


def _send_member_notices(shift, slots_data, recipients, audiences):

    for user in recipients:
        ctx = build_shift_email_context(shift, user=user)
        pharmacy_display_name = _get_pharmacy_display_name(shift, user)
        slot_meta = _build_shift_email_slot_meta(shift, slots_data, user=user)
        ctx.update({
            "pharmacy_name": pharmacy_display_name,
            "role_label": shift.get_role_needed_display(),
            "employment_type_label": shift.get_employment_type_display(),
            "opportunity_scope": _opportunity_scope(shift, user, audiences),
            **slot_meta,
        })
        notification_payload = {
            "title": "New shift available",
            "body": f"{ctx['role_label']} shift at {pharmacy_display_name}.",
            "type": "shift",
            "action_url": ctx.get("shift_link"),
            "payload": {"shift_id": shift.id},
            "user_ids": [user.id],
        }
        async_task(
            'users.tasks.send_async_email',
            subject=f"New {ctx['role_label']} shift at {pharmacy_display_name}",
            recipient_list=[user.email],
            template_name="emails/shift_posted.html",
            context=ctx,
            text_template="emails/shift_posted.txt",
            notification=notification_payload,
        )

def _availability_match_slots(shift):
    slot_entries = open_posted_occurrences(shift, expand_shift_slots(shift))
    return sorted(slot_entries, key=lambda entry: (
        entry.get("date") or date.max, entry.get("start_time") or time.min,
    ))


def _matching_availability_recipients(shift, slot_entries):
    """Use the same opted-in availability and travel audience for all public postings."""
    if not slot_entries:
        return
    user_availabilities = (
        UserAvailability.objects.filter(Q(notify_new_shifts=True) | Q(is_unavailable=True), user__is_active=True)
        .select_related("user")
    )
    from shifts.private_blocks import blocked_workers_for_shift
    user_availabilities = user_availabilities.exclude(user_id__in=blocked_workers_for_shift(shift))
    if shift.created_by_id:
        user_availabilities = user_availabilities.exclude(user_id=shift.created_by_id)
    if not user_availabilities.exists():
        return

    user_availability_map = {}
    user_ids_by_role = {"PHARMACIST": set(), "OTHER_STAFF": set(), "EXPLORER": set()}
    for availability in user_availabilities:
        user = availability.user
        if not user or not _user_can_perform_shift_role(user, shift.role_needed):
            continue
        user_availability_map.setdefault(user.id, []).append(availability)
        if user.role in user_ids_by_role:
            user_ids_by_role[user.role].add(user.id)

    if not user_availability_map:
        return

    prefs = _load_user_travel_prefs(
        {role: list(ids) for role, ids in user_ids_by_role.items() if ids}
    )

    match_entries = slot_entries[:AVAILABILITY_MATCH_SLOT_CAP]
    required = slot_entries if shift.single_user_only else ()
    sent_count = 0
    for user_id, availabilities in sorted(user_availability_map.items()):
        user = availabilities[0].user
        if not user or not user.email or not _user_can_travel_to_shift(prefs.get(user_id), shift):
            continue
        if not _has_availability_match(user, shift, availabilities, match_entries, required_entries=required):
            continue
        if sent_count >= SHIFT_EMAIL_RECIPIENT_CAP:
            logger.warning("Shift %s availability notification recipient cap reached.", shift.pk)
            break
        yield user
        sent_count += 1


PUBLIC_AVAILABILITY_MATCH = 'public_shift_availability_match'
PUBLIC_AVAILABILITY_EVENT_PREFIX = 'public-shift-match:'


def public_availability_shift(shift_id):
    from organizations.proprietor_publication import public_advertising_q

    return Shift.objects.select_related('pharmacy').filter(
        public_advertising_q(), pk=shift_id, visibility='PLATFORM', public_hidden_at__isnull=True,
        withdrawn_at__isnull=True, dedicated_user__isnull=True, is_roster_container=False,
        pharmacy__abn_verified=True,
    ).first()


def availability_match_path(shift, user):
    from shifts.events import local_path

    return local_path(build_shift_email_context(shift, user=user)['shift_link'])


def record_public_availability_matches(shift_id):
    """Persist the new audience with the visibility change, before any transport."""
    from notifications.alerts import emit_alert

    shift = public_availability_shift(shift_id)
    if shift is None:
        return
    slots = _availability_match_slots(shift)
    for worker in _matching_availability_recipients(shift, slots):
        emit_alert(
            event_key=f'{PUBLIC_AVAILABILITY_EVENT_PREFIX}{shift_id}', kind=PUBLIC_AVAILABILITY_MATCH,
            recipient_ids=[worker.pk], action_url=availability_match_path(shift, worker),
        )


def announce_availability_matches(shift):
    # A delayed callback from an originally private post is not the public
    # transition producer. That transition records its own durable receipt.
    if shift.visibility != 'PLATFORM':
        return
    shift = Shift.objects.select_related('pharmacy').filter(
        pk=shift.pk, pharmacy_id=shift.pharmacy_id,
        withdrawn_at__isnull=True, public_hidden_at__isnull=True,
    ).first()
    if shift is None or shift.dedicated_user_id or shift.visibility != 'PLATFORM':
        return
    slots = _availability_match_slots(shift)
    slot_meta_entries = [
        {
            "date": entry.get("date"),
            "start_time": entry.get("start_time"),
            "end_time": entry.get("end_time"),
            "rate": getattr(entry.get("slot"), "rate", None) if entry.get("slot") else None,
        }
        for entry in slots[:AVAILABILITY_MATCH_SLOT_CAP]
    ]
    for user in _matching_availability_recipients(shift, slots):
        ctx = build_shift_email_context(shift, user=user, role=user.role.lower())
        pharmacy_display_name = _get_pharmacy_display_name(shift, user)
        slot_meta = _build_shift_email_slot_meta(shift, slot_meta_entries, user=user)
        ctx.update({
            "pharmacy_name": pharmacy_display_name,
            "role_label": shift.get_role_needed_display(),
            "employment_type_label": shift.get_employment_type_display(),
            "opportunity_scope": _opportunity_scope(shift, user),
            **slot_meta,
        })
        notification_payload = {
            "title": "Shift match found",
            "body": f"A {ctx['role_label']} shift matches your availability.",
            "type": "shift",
            "action_url": ctx.get("shift_link"),
            "payload": {"shift_id": shift.id},
            "user_ids": [user.id],
        }
        async_task(
            'users.tasks.send_async_email',
            subject=f"New {ctx['role_label']} shift that matches your availability",
            recipient_list=[user.email],
            template_name="emails/shift_availability_match.html",
            context=ctx,
            text_template="emails/shift_availability_match.txt",
            notification=notification_payload,
        )
