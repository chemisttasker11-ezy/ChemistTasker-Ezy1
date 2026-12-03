"""Shift e-mails and links: contexts for offer, counter-offer and interest e-mails, worker dashboard URLs and the payment/update notifications."""
import logging

from organizations.access import is_admin_of
from organizations.timezone import get_known_pharmacy_timezone
from users.role_labels import user_work_role_label
from shifts.pharmacy_visibility import should_mask_shift_pharmacy, shift_pharmacy_name
from shifts.pricing import expand_shift_slots
from shifts.travel import (
    extract_suburb_from_travel_origin,
    extract_travel_origin_from_message,
)
from memberships.models import Membership
from shifts.models import Shift, ShiftCounterOffer, ShiftInterest, ShiftOffer
from shifts.notifications import notify_shift_change
from users.task_dispatch import async_task
from datetime import date, datetime, time
from decimal import Decimal
from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils.timezone import is_aware
from notifications.models import Notification


logger = logging.getLogger(__name__)


def build_shift_email_context(shift, user=None, extra=None, role=None, shift_type=None):
    """
    Build context for shift notification emails with robust worker and owner links.
    """
    frontend_role = role or (user.role.lower() if user else 'owner')
    shift_link = ""

    if user:
        if user.role == 'OWNER':
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/owner/shifts/{shift.id}"
        elif hasattr(user, 'organization_memberships') and user.organization_memberships.filter(
            role__in=['ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN']
        ).exists():
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/organization/shifts/{shift.id}"
        elif user.role == 'PHARMACIST':
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/pharmacist/shifts/{shift.id}"
        elif user.role == 'OTHER_STAFF':
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/otherstaff/shifts/{shift.id}"
        elif user.role == 'EXPLORER':
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/explorer/shifts/{shift.id}"
        else:
            shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/{frontend_role}/shifts/{shift.id}"

    else:
        shift_link = f"{settings.FRONTEND_BASE_URL}/dashboard/owner/shifts/{shift.id}"


    ctx = {
        "shift_id": shift.id,
        "pharmacy_name": shift.pharmacy.name,
        "role_needed": shift.role_needed,
        "role_label": shift.get_role_needed_display() if hasattr(shift, "get_role_needed_display") else shift.role_needed,
        "employment_type_label": shift.get_employment_type_display() if hasattr(shift, "get_employment_type_display") else getattr(shift, "employment_type", ""),
        "frontend_role": frontend_role,
        "shift_link": shift_link,
    }
    if user:
        ctx.update({
            "user_first_name": user.first_name,
            "user_last_name": user.last_name,
            "user_email": user.email,
        })
    if extra:
        ctx.update(extra)
    return ctx


def active_shift_url_for_user(user, shift) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    role = str(getattr(user, "role", "") or "").upper()

    if role == "OWNER":
        return f"{base}/dashboard/owner/shifts/{shift.id}"
    if hasattr(user, "organization_memberships") and user.organization_memberships.filter(
        role__in=["ORG_ADMIN", "CHIEF_ADMIN", "REGION_ADMIN"]
    ).exists():
        return f"{base}/dashboard/organization/shifts/{shift.id}"
    if is_admin_of(user, getattr(shift, "pharmacy_id", None)):
        return f"{base}/dashboard/admin/{shift.pharmacy_id}/shifts/{shift.id}"
    if role == "PHARMACIST":
        return f"{base}/dashboard/pharmacist/shifts/{shift.id}"
    if role == "OTHER_STAFF":
        return f"{base}/dashboard/otherstaff/shifts/{shift.id}"
    if role == "EXPLORER":
        return f"{base}/dashboard/explorer/shifts/{shift.id}"
    return f"{base}/dashboard/owner/shifts/{shift.id}"


def worker_offer_url(user, shift, offer=None) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    role_value = str(getattr(user, "role", "") or "").upper()
    role_route_map = {
        "PHARMACIST": "pharmacist",
        "OTHER_STAFF": "otherstaff",
        "EXPLORER": "explorer",
    }
    role_path = role_route_map.get(role_value, "pharmacist")
    offer_id = getattr(offer, "id", "")
    return f"{base}/dashboard/{role_path}/shifts?tab=accepted&shift_id={shift.id}&offer_id={offer_id}"


def worker_shift_board_url(user) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    role_value = str(getattr(user, "role", "") or "").upper()
    role_route_map = {
        "PHARMACIST": "pharmacist",
        "OTHER_STAFF": "otherstaff",
        "EXPLORER": "explorer",
    }
    role_path = role_route_map.get(role_value, "pharmacist")
    return f"{base}/dashboard/shifts/public-board"


def worker_availability_url(user) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    role_value = str(getattr(user, "role", "") or "").upper()
    role_route_map = {
        "PHARMACIST": "pharmacist",
        "OTHER_STAFF": "otherstaff",
        "EXPLORER": "explorer",
    }
    role_path = role_route_map.get(role_value, "pharmacist")
    return f"{base}/dashboard/{role_path}/availability"


def worker_interests_url(user) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    role_value = str(getattr(user, "role", "") or "").upper()
    role_route_map = {
        "PHARMACIST": "pharmacist",
        "OTHER_STAFF": "otherstaff",
        "EXPLORER": "explorer",
    }
    role_path = role_route_map.get(role_value, "pharmacist")
    return f"{base}/dashboard/{role_path}/interests"


def build_offer_shift_details(shift, offer=None, *, recipient=None):
    pharmacy_name = shift_pharmacy_name(shift, recipient) if recipient is not None else shift.pharmacy.name
    from shifts.rate_visibility import published_rates_visible
    from shifts.occurrences import accepted_occurrences

    slots = []
    terms = getattr(offer, 'engagement_terms_snapshot', None) or {}
    if terms.get('booking_occurrence_ids'):
        occurrence_terms = {(row['slot_id'], row['date']): row for row in terms.get('occurrences', [])}
        for entry in accepted_occurrences(offer, expand_shift_slots(shift)):
            row = occurrence_terms.get((entry['slot'].pk, str(entry['date'])), {})
            start = offer.offered_start_time or entry['start_time']
            end = offer.offered_end_time or entry['end_time']
            slots.append({
                "pharmacy_name": pharmacy_name,
                "date": _format_slot_date(entry['date']),
                "start_time": _format_slot_time(start),
                "end_time": _format_slot_time(end),
                "time_range": _format_slot_time_range(start, end),
                "rate": _format_rate(row.get('agreed_rate')),
            })
    elif offer and getattr(offer, "offered_slot_date", None):
        slots.append({
            "pharmacy_name": pharmacy_name,
            "date": _format_slot_date(offer.offered_slot_date),
            "start_time": _format_slot_time(offer.offered_start_time),
            "end_time": _format_slot_time(offer.offered_end_time),
            "time_range": _format_slot_time_range(offer.offered_start_time, offer.offered_end_time),
            "rate": _format_rate(getattr(offer, "offered_rate", None)),
        })
    elif offer and getattr(offer, "slot_id", None):
        slot = offer.slot
        slots.append({
            "pharmacy_name": pharmacy_name,
            "date": _format_slot_date(slot.date),
            "start_time": _format_slot_time(slot.start_time),
            "end_time": _format_slot_time(slot.end_time),
            "time_range": _format_slot_time_range(slot.start_time, slot.end_time),
            "rate": _format_rate(getattr(offer, "offered_rate", None) or getattr(slot, "rate", None)),
        })
    else:
        for entry in expand_shift_slots(shift):
            slot = entry.get("slot")
            slots.append({
                "pharmacy_name": pharmacy_name,
                "date": _format_slot_date(entry.get("date")),
                "start_time": _format_slot_time(entry.get("start_time")),
                "end_time": _format_slot_time(entry.get("end_time")),
                "time_range": _format_slot_time_range(entry.get("start_time"), entry.get("end_time")),
                "rate": _format_rate(getattr(slot, "rate", None) if slot else getattr(shift, "fixed_rate", None)),
            })

    if recipient is not None and not published_rates_visible(recipient, shift.pharmacy):
        for slot in slots:
            slot['rate'] = ''

    summary_parts = []
    for slot in slots[:3]:
        if slot.get("date") and slot.get("time_range"):
            summary_parts.append(f"{pharmacy_name} | {slot['date']} {slot['time_range']}")
    if len(slots) > 3:
        summary_parts.append(f"+ {len(slots) - 3} more")

    return {
        "pharmacy_name": pharmacy_name,
        "shift_summary": "; ".join(summary_parts) or pharmacy_name,
        "slot_details": slots,
    }


def _worker_display_name(user):
    if not user:
        return "A candidate"
    return user.get_full_name() or user.email or getattr(user, "username", "") or "A candidate"


def _queue_payment_notification_email(**kwargs):
    """A post-commit confirmation queue failure must not suppress other recipients."""
    try:
        async_task("users.tasks.send_async_email", **kwargs)
    except Exception:
        logger.exception("Could not enqueue a shift payment confirmation email")


def _not_selected_listing_details(shift, worker, advertised_slots, slot_id):
    """Only share the recipient-visible pharmacy name and advertised schedule."""
    pharmacy_name = shift_pharmacy_name(shift, worker)
    slots = [
        {
            "date": _format_slot_date(entry["date"]),
            "time_range": _format_slot_time_range(entry["start_time"], entry["end_time"]),
        }
        for entry in advertised_slots
        if slot_id is None or entry["slot"].pk == slot_id
    ]
    summary = [
        f"{pharmacy_name} | {slot['date']} {slot['time_range']}"
        for slot in slots[:3]
        if slot["date"] and slot["time_range"]
    ]
    if len(slots) > 3:
        summary.append(f"+ {len(slots) - 3} more")
    return {
        "pharmacy_name": pharmacy_name,
        "shift_summary": "; ".join(summary) or pharmacy_name,
        "slot_details": slots,
    }


def send_shift_not_selected_after_payment_notifications(*, shift, selected_offers):
    from notifications.services import notify_users

    selected_offers = [offer for offer in selected_offers if offer and getattr(offer, "id", None)]
    if not selected_offers:
        return

    selected_user_ids = {offer.user_id for offer in selected_offers if getattr(offer, "user_id", None)}
    slot_scopes = [None] if shift.single_user_only else list(dict.fromkeys(
        offer.slot_id for offer in selected_offers if getattr(offer, "slot_id", None)
    ))
    candidate_scopes = {}
    for slot_id in slot_scopes:
        interests = ShiftInterest.objects.filter(shift=shift)
        offers = ShiftOffer.objects.filter(shift=shift)
        if slot_id is not None:
            interests = interests.filter(slot_id=slot_id)
            offers = offers.filter(slot_id=slot_id)
        candidates = set(interests.values_list("user_id", flat=True))
        candidates.update(offers.values_list("user_id", flat=True))
        for user_id in candidates - selected_user_ids:
            candidate_scopes.setdefault(user_id, slot_id)
    if not candidate_scopes:
        return

    advertised_slots = expand_shift_slots(shift)
    for worker in get_user_model().objects.filter(id__in=candidate_scopes, is_active=True):
        details = _not_selected_listing_details(shift, worker, advertised_slots, candidate_scopes[worker.pk])
        pharmacy_name = details["pharmacy_name"]
        notify_users(
            [worker.id],
            title=f"Shift filled: {pharmacy_name}",
            body=f"Thanks for your interest. Another candidate was selected for this shift. {details['shift_summary']}",
            notification_type=Notification.Type.ALERT,
            action_url="",
            payload={
                "shift_id": shift.id,
                "notification_kind": "shift_not_selected_after_payment",
                **details,
            },
        )
        if worker.email:
            ctx = {
                "user_first_name": worker.first_name,
                "role_needed": shift.role_needed,
                **details,
                "shift_board_link": worker_shift_board_url(worker),
                "availability_link": worker_availability_url(worker),
                "interests_link": worker_interests_url(worker),
            }
            _queue_payment_notification_email(
                subject=f"Shift filled at {pharmacy_name}",
                recipient_list=[worker.email],
                template_name="emails/shift_not_selected_after_payment.html",
                context=ctx,
                text_template="emails/shift_not_selected_after_payment.txt",
                suppress_auto_notification=True,
            )


def send_shift_payment_finalized_notifications(*, shift, offers, paid_by=None, payment_method="payment"):
    from shifts.notifications import notify_shift_users

    finalized_offers = [offer for offer in offers if offer and getattr(offer, "user_id", None)]
    if not finalized_offers:
        return
    from shifts.events import booking_catalogue_handles_delivery
    if not shift.is_roster_container and booking_catalogue_handles_delivery():
        return  # The booking event owns the confirmation and displacement notices.

    owner_user = paid_by or getattr(shift, "created_by", None) or getattr(getattr(shift.pharmacy, "owner", None), "user", None)
    method_key = str(payment_method).lower()
    payment_label = "Pills" if method_key == "pills" else ("Free period" if method_key == "free" else "Stripe")

    for offer in finalized_offers:
        worker = offer.user
        details = build_offer_shift_details(shift, offer, recipient=worker)
        pharmacy_name = details["pharmacy_name"]
        worker_link = active_shift_url_for_user(worker, shift)
        notify_shift_users(
            [worker],
            shift=shift,
            title=f"Shift locked in: {pharmacy_name}",
            body=f"Congratulations, your shift is now locked in. {details['shift_summary']}",
            kind="shift_payment_finalized_worker",
            payload={
                "offer_id": offer.id,
                "occurrence_ids": (offer.engagement_terms_snapshot or {}).get('booking_occurrence_ids', []),
                "status": offer.status,
                "payment_method": payment_label,
                **details,
            },
        )
        if worker.email:
            ctx = build_shift_email_context(shift, user=worker, role=worker.role.lower())
            ctx.update(details)
            ctx.update({
                "shift_link": worker_link,
                "payment_method": payment_label,
                "rate": details["slot_details"][0].get("rate") if details["slot_details"] else "",
            })
            _queue_payment_notification_email(
                subject=f"Your shift is locked in at {pharmacy_name}",
                recipient_list=[worker.email],
                template_name="emails/shift_payment_finalized_worker.html",
                context=ctx,
                text_template="emails/shift_payment_finalized_worker.txt",
                suppress_auto_notification=True,
            )

    send_shift_not_selected_after_payment_notifications(
        shift=shift,
        selected_offers=finalized_offers,
    )

    if owner_user and getattr(owner_user, "email", None):
        owner_slot_details = []
        for offer in finalized_offers:
            owner_slot_details.extend(build_offer_shift_details(shift, offer)["slot_details"])
        owner_summary_parts = []
        for slot in owner_slot_details[:3]:
            if slot.get("date") and slot.get("time_range"):
                owner_summary_parts.append(f"{shift.pharmacy.name} | {slot['date']} {slot['time_range']}")
        if len(owner_slot_details) > 3:
            owner_summary_parts.append(f"+ {len(owner_slot_details) - 3} more")
        details = {
            "pharmacy_name": shift.pharmacy.name,
            "shift_summary": "; ".join(owner_summary_parts) or shift.pharmacy.name,
            "slot_details": owner_slot_details,
        }
        owner_link = active_shift_url_for_user(owner_user, shift)
        worker_names = ", ".join(
            offer.user.get_full_name() or offer.user.email for offer in finalized_offers
        )
        owner_title = (
            f"Shift finalized: {shift.pharmacy.name}"
            if method_key == "free"
            else f"Payment complete: {shift.pharmacy.name}"
        )
        owner_body = (
            f"The shift is locked in for {worker_names}. No payment was required."
            if method_key == "free"
            else f"Payment received and the shift is locked in for {worker_names}."
        )
        notify_shift_users(
            [owner_user],
            shift=shift,
            title=owner_title,
            body=owner_body,
            kind="shift_payment_finalized_owner",
            payload={
                "offer_ids": [offer.id for offer in finalized_offers],
                "worker_names": worker_names,
                "payment_method": payment_label,
                **details,
            },
        )
        ctx = build_shift_email_context(shift, user=owner_user)
        ctx.update(details)
        ctx.update({
            "shift_link": owner_link,
            "worker_names": worker_names,
            "worker_role_label": user_work_role_label(finalized_offers[0].user, "team member"),
            "payment_method": payment_label,
            "rate": details["slot_details"][0].get("rate") if details["slot_details"] else "",
        })
        _queue_payment_notification_email(
            subject=(
                f"Shift finalized at {shift.pharmacy.name}"
                if method_key == "free"
                else f"Payment complete for your shift at {shift.pharmacy.name}"
            ),
            recipient_list=[owner_user.email],
            template_name="emails/shift_payment_finalized_owner.html",
            context=ctx,
            text_template="emails/shift_payment_finalized_owner.txt",
            suppress_auto_notification=True,
        )


def send_shift_updated_notifications(shift):
    from notifications.services import notify_users

    # Managers can edit a withdrawn post before explicitly reopening it. The
    # edit must not invite historical applicants or followers back to the post.
    # Re-read because this function also runs through captured on-commit work.
    shift = Shift.objects.select_related('pharmacy').filter(pk=shift.pk, withdrawn_at__isnull=True).first()
    if shift is None:
        return
    user_ids = set()
    user_ids.update(
        ShiftInterest.objects.filter(shift=shift, user__is_active=True).values_list("user_id", flat=True)
    )
    user_ids.update(
        ShiftCounterOffer.objects.filter(shift=shift, user__is_active=True).values_list("user_id", flat=True)
    )
    user_ids.update(
        ShiftOffer.objects.filter(
            shift=shift,
            user__is_active=True,
            status__in=[
                ShiftOffer.Status.PENDING,
                ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                ShiftOffer.Status.ACCEPTED,
            ],
        ).values_list("user_id", flat=True)
    )
    user_ids.discard(getattr(shift, "created_by_id", None))
    workers = [row.user for row in shift.slot_assignments.filter(user__is_active=True, cover_released_at__isnull=True).select_related("user")]
    notify_shift_change(
        shift, kind="shift_updated", title="Shift updated",
        workers=workers, already_notified=user_ids,
    )
    if not user_ids:
        return

    users = list(get_user_model().objects.filter(id__in=user_ids, is_active=True))
    for worker in users:
        details = build_offer_shift_details(shift, recipient=worker)
        pharmacy_name = details["pharmacy_name"]
        shift_link = active_shift_url_for_user(worker, shift)
        notify_users(
            [worker.id],
            title=f"Shift updated: {pharmacy_name}",
            body=f"This shift has changed. Please review if it still matches you. {details['shift_summary']}",
            notification_type=Notification.Type.ALERT,
            action_url=shift_link,
            payload={
                "shift_id": shift.id,
                "notification_kind": "shift_updated",
                **details,
            },
        )
        if worker.email:
            ctx = build_shift_email_context(shift, user=worker, role=worker.role.lower())
            ctx.update(details)
            ctx.update({
                "shift_link": shift_link,
            })
            async_task(
                "users.tasks.send_async_email",
                subject=f"Shift details changed at {pharmacy_name}",
                recipient_list=[worker.email],
                template_name="emails/shift_updated.html",
                context=ctx,
                text_template="emails/shift_updated.txt",
                suppress_auto_notification=True,
            )


def build_shift_counter_offer_context(shift, offer, recipient=None):
    """
    Build context for counter-offer notifications. Reuses the shift link logic so owners/admins land on the shift page.
    """
    cleaned_message, travel_origin = extract_travel_origin_from_message(offer.message or "")
    travel_origin = extract_suburb_from_travel_origin(travel_origin)

    base_ctx = build_shift_email_context(shift, user=recipient)
    slots = []
    for offer_slot in offer.slots.select_related('slot'):
        slot = offer_slot.slot
        date_value = offer_slot.slot_date or getattr(slot, "date", None)
        slots.append({
            "date": _format_slot_date(date_value),
            "start_time": _format_slot_time(offer_slot.proposed_start_time),
            "end_time": _format_slot_time(offer_slot.proposed_end_time),
            "time_range": _format_slot_time_range(offer_slot.proposed_start_time, offer_slot.proposed_end_time),
            "proposed_rate": _format_rate(offer_slot.proposed_rate),
        })

    base_ctx.update({
        "worker_name": "A candidate"
        if getattr(shift, "visibility", None) == "PLATFORM"
        else (offer.user.get_full_name() if offer.user else "A candidate"),
        "worker_email": offer.user.email if offer.user else "",
        "message": cleaned_message,
        "request_travel": bool(offer.request_travel),
        "travel_origin": travel_origin,
        "slots": slots,
    })
    return base_ctx


def build_shift_interest_context(shift, interest, recipient=None):
    """
    Build owner/admin notification context for a worker expressing interest.
    Public shifts keep the candidate anonymous; pharmacy/favourite-member shifts show the member details.
    """
    base_ctx = build_shift_email_context(shift, user=recipient)
    is_public = getattr(shift, "visibility", None) == "PLATFORM"
    worker = getattr(interest, "user", None)
    worker_name = "A candidate" if is_public else ((worker.get_full_name() or worker.email) if worker else "A member")
    membership = None
    if worker:
        membership = Membership.objects.filter(user=worker, pharmacy=shift.pharmacy, is_active=True).first()

    slot_entries = []
    slot = getattr(interest, "slot", None)
    if slot:
        slot_entries = [{
            "date": _format_slot_date(slot.date),
            "start_time": _format_slot_time(slot.start_time),
            "end_time": _format_slot_time(slot.end_time),
        }]
    else:
        for entry in expand_shift_slots(shift):
            slot_entries.append({
                "date": _format_slot_date(entry.get("date")),
                "start_time": _format_slot_time(entry.get("start_time")),
                "end_time": _format_slot_time(entry.get("end_time")),
            })

    base_ctx.update({
        "worker_name": worker_name,
        "worker_email": "" if is_public else (worker.email if worker else ""),
        "member_type": getattr(membership, "staff_category", "") if membership else "",
        "employment_type": getattr(membership, "employment_type", "") if membership else "",
        "slots": slot_entries,
        "is_public_interest": is_public,
    })
    return base_ctx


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


def _format_slot_time_range(start, end):
    start_text = _format_slot_time(start)
    end_text = _format_slot_time(end)
    if start_text and end_text:
        return f"{start_text} - {end_text}"
    return start_text or end_text or ""


def _format_rate(value):
    if value in (None, ""):
        return ""
    try:
        amount = Decimal(str(value))
    except Exception:
        return str(value)
    if amount == amount.to_integral_value():
        return str(amount.quantize(Decimal("1")))
    return str(amount.quantize(Decimal("0.01")))


def format_offer_deadline_for_email(shift, expires_at, *, recipient):
    if not isinstance(expires_at, datetime) or not is_aware(expires_at):
        return None
    zone = get_known_pharmacy_timezone(shift.pharmacy)
    if zone is None:
        return None
    local = expires_at.astimezone(zone)
    label = "pharmacy local time" if should_mask_shift_pharmacy(shift, recipient) else local.tzname() or zone.key
    return f"{_format_slot_date(local.date())} at {_format_slot_time(local.time())} ({label})"


def build_shift_offer_context(shift, offer, recipient=None, *, ignore_slot_filter: bool = False):
    """
    Build context for shift offer notifications sent to workers.
    """
    base_ctx = build_shift_email_context(shift, user=recipient)

    slot_lines = []
    slots_display_details = []
    offered_date = getattr(offer, "offered_slot_date", None)
    offered_start = getattr(offer, "offered_start_time", None)
    offered_end = getattr(offer, "offered_end_time", None)
    if offered_date and offered_start and offered_end:
        date_text = _format_slot_date(offered_date)
        start_text = _format_slot_time(offered_start)
        end_text = _format_slot_time(offered_end)
        slot_lines.append(f"{date_text} - {start_text} to {end_text}")
        slots_display_details.append({
            "date": date_text,
            "time_range": _format_slot_time_range(offered_start, offered_end),
            "rate": _format_rate(getattr(offer, "offered_rate", None)),
        })

    if not slot_lines:
        slot_entries = expand_shift_slots(shift)
        if getattr(offer, "slot_id", None) and not ignore_slot_filter:
            slot_entries = [e for e in slot_entries if e.get("slot") and e["slot"].id == offer.slot_id]

        for entry in slot_entries or []:
            date_text = _format_slot_date(entry.get("date"))
            start_text = _format_slot_time(entry.get("start_time"))
            end_text = _format_slot_time(entry.get("end_time"))
            if date_text and start_text and end_text:
                slot_lines.append(f"{date_text} - {start_text} to {end_text}")
                slots_display_details.append({
                    "date": date_text,
                    "time_range": _format_slot_time_range(entry.get("start_time"), entry.get("end_time")),
                    "rate": _format_rate(getattr(offer, "offered_rate", None)),
                })

    slot_summary = slot_lines[0] if slot_lines else None
    max_slots_in_email = 6
    slots_display = slot_lines[:max_slots_in_email]
    slots_display_details = slots_display_details[:max_slots_in_email]
    slots_extra_count = max(0, len(slot_lines) - len(slots_display))

    if recipient and getattr(recipient, "role", None):
        role_value = str(recipient.role).upper()
        role_route_map = {
            "PHARMACIST": "pharmacist",
            "OTHER_STAFF": "otherstaff",
            "EXPLORER": "explorer",
        }
        role_path = role_route_map.get(role_value)
        if role_path:
            base_ctx["shift_link"] = (
                f"{settings.FRONTEND_BASE_URL}/dashboard/{role_path}/shifts"
                f"?tab=accepted&shift_id={shift.id}&offer_id={getattr(offer, 'id', '')}"
            )

    base_ctx.update({
        "pharmacy_name": shift_pharmacy_name(shift, recipient),
        "role_label": shift.get_role_needed_display() if hasattr(shift, "get_role_needed_display") else shift.role_needed,
        "employment_type_label": shift.get_employment_type_display() if hasattr(shift, "get_employment_type_display") else shift.employment_type,
        "slot_summary": slot_summary,
        "slots_display": slots_display,
        "slots_display_details": slots_display_details,
        "slots_extra_count": slots_extra_count,
        "expires_at": getattr(offer, "expires_at", None),
        "expires_at_display": format_offer_deadline_for_email(
            shift, getattr(offer, "expires_at", None), recipient=recipient,
        ),
        "offered_rate": getattr(offer, "offered_rate", None),
    })
    return base_ctx


def build_counter_offer_shift_details(shift, counter_offer, *, recipient=None):
    pharmacy_name = (
        shift_pharmacy_name(shift, recipient) if recipient is not None
        else getattr(getattr(shift, "pharmacy", None), "name", "") or "Pharmacy"
    )
    slot_details = []
    counter_slots = list(counter_offer.slots.select_related("slot")) if counter_offer else []

    for counter_slot in counter_slots:
        slot = getattr(counter_slot, "slot", None)
        date_value = getattr(counter_slot, "slot_date", None) or getattr(slot, "date", None)
        start_value = getattr(counter_slot, "proposed_start_time", None) or getattr(slot, "start_time", None)
        end_value = getattr(counter_slot, "proposed_end_time", None) or getattr(slot, "end_time", None)
        rate_value = getattr(counter_slot, "proposed_rate", None)
        if rate_value in (None, "") and slot is not None:
            rate_value = getattr(slot, "rate", None)
        slot_details.append({
            "pharmacy_name": pharmacy_name,
            "date": _format_slot_date(date_value),
            "start_time": _format_slot_time(start_value),
            "end_time": _format_slot_time(end_value),
            "time_range": _format_slot_time_range(start_value, end_value),
            "rate": _format_rate(rate_value),
            "slot_id": getattr(slot, "id", None),
        })

    if not slot_details:
        return build_offer_shift_details(shift, recipient=recipient)

    summary_parts = []
    for item in slot_details:
        date_text = item.get("date") or "date not set"
        time_text = item.get("time_range") or "time not set"
        summary_parts.append(f"{pharmacy_name} | {date_text} {time_text}")

    return {
        "pharmacy_name": pharmacy_name,
        "shift_summary": "; ".join(summary_parts),
        "slot_details": slot_details,
    }


def build_roster_email_link(user, pharmacy):
    base = f"{settings.FRONTEND_BASE_URL}/dashboard"
    if not user or not pharmacy:
        return base

    def with_pharmacy(url: str) -> str:
        return f"{url}?pharmacy={pharmacy.id}" if getattr(pharmacy, 'id', None) else url

    # Explicit role-based routing first
    if user.role == "OWNER" or (getattr(pharmacy, "owner", None) and getattr(pharmacy.owner, "user", None) == user):
        return with_pharmacy(f"{base}/owner/manage-pharmacies/roster")
    if hasattr(user, 'organization_memberships') and user.organization_memberships.filter(
        role__in=['ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN']
    ).exists():
        return with_pharmacy(f"{base}/organization/manage-pharmacies/roster")

    # Pharmacy admins (regardless of top-level role) get the admin roster path
    if is_admin_of(user, getattr(pharmacy, 'id', None)):
        return with_pharmacy(f"{base}/admin/manage-pharmacies/roster")

    if user.role == "PHARMACIST":
        return with_pharmacy(f"{base}/pharmacist/shifts/roster")
    if user.role == "OTHER_STAFF":
        return with_pharmacy(f"{base}/otherstaff/shifts/roster")

    return with_pharmacy(f"{base}/explorer/roster")
