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
    """A leaver's agreements stop today, so they never cover later work; past hours keep them."""
    from django.utils import timezone
    from workforce.models import EmploymentEngagement
    today = timezone.localdate()
    EmploymentEngagement.objects.filter(membership=membership, effective_from__lte=today).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gt=today),
    ).update(effective_to=today)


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
