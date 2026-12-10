"""Read the work retained when a pharmacy member leaves, without changing bookings."""
import hashlib
import json

from django.db.models import Q

from memberships.models import Membership
from shifts.models import ShiftSlotAssignment
from shifts.pharmacy_changes import pharmacy_booking_impact
from shifts.emails import build_roster_email_link
from shifts.events import local_path
from workforce.roster.cover_review import roster_cover_review_rows


def end_open_employment_engagements(membership):
    """A leaver's agreements stop on their last day here (today, or the day their last kept roster shift ends), so
    they never cover later work; past hours keep them. Terms that start after that day are kept as records and stay unused."""
    from datetime import timedelta
    from django.db.models import Max
    from django.db.models.functions import Coalesce
    from django.utils import timezone
    from organizations.timezone import get_pharmacy_timezone
    from workforce.leave_staffing import assignment_interval
    from workforce.models import EmploymentEngagement
    if not membership.pharmacy_id:
        last_day = timezone.localdate()
    else:
        zone = get_pharmacy_timezone(membership.pharmacy)  # the pharmacy's own day, not the server's
        today = timezone.localdate(timezone=zone)
        # Single-date slots keep their date on the slot, not slot_date.
        kept = ShiftSlotAssignment.objects.filter(
            user_id=membership.user_id, shift__pharmacy_id=membership.pharmacy_id, cover_released_at__isnull=True,
        ).annotate(work_date=Coalesce('slot_date', 'slot__date')).filter(work_date__gte=today)
        last_date = kept.aggregate(last=Max('work_date'))['last']
        # Only shifts on the last date can run past it: an overnight one ends on the next local day.
        last_day = max([today, *(
            (assignment_interval(a)[1] - timedelta(microseconds=1)).astimezone(zone).date()
            for a in kept.filter(work_date=last_date).select_related('slot', 'shift__pharmacy')
        )]) if last_date else today
    EmploymentEngagement.objects.filter(membership=membership, effective_from__lte=last_day).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gt=last_day),
    ).update(effective_to=last_day)


def membership_removal_impact(membership, *, actor=None):
    if membership.pharmacy_id:
        # No draft/published filter: unpublished internal work is still a
        # manager obligation. Exact saved occurrence times decide recency.
        assignments = ShiftSlotAssignment.objects.filter(
            user_id=membership.user_id, shift__pharmacy_id=membership.pharmacy_id,
        ).select_related('shift__pharmacy', 'slot', 'user').order_by('pk')
        rows = roster_cover_review_rows(membership.pharmacy, assignments, actor=actor)
        bookings = pharmacy_booking_impact(membership.pharmacy, user_id=membership.user_id)
    else:
        rows, bookings = [], []
    result = {'membership_id': membership.pk, 'pharmacy_id': membership.pharmacy_id,
              'worker_id': membership.user_id, 'assignments': rows, 'confirmed_bookings': bookings,
              'roster_url': local_path(build_roster_email_link(actor, membership.pharmacy))
                  if actor is not None and membership.pharmacy_id else None}
    # The server recomputes under the worker/membership locks when DELETE is
    # committed. Changed dates, new work, cover or publication need fresh review.
    result['review_token'] = hashlib.sha256(json.dumps(result, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return result


def removed_member_roster_work(pharmacy, assignments, *, review_rows=None):
    """A live next-roster reminder, including removals made before this feature."""
    assignments = list(assignments)
    current = set(Membership.objects.filter(
        Q(is_active=True, status=Membership.Status.ACCEPTED) | Membership.roster_invite_filter(),
        pharmacy=pharmacy, user_id__in=[row.user_id for row in assignments],
    ).exclude(role='CONTACT').values_list('user_id', flat=True))
    if review_rows is not None:
        return [row for row in review_rows if row['worker_id'] not in current]
    return roster_cover_review_rows(pharmacy, [row for row in assignments if row.user_id not in current])
