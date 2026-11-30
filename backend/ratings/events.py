"""Rating-owned recipient selection and durable feedback lifecycle events."""
from django.contrib.auth import get_user_model
from django.dispatch import Signal

from organizations.access import user_can_manage_pharmacy
from organizations.models import PharmacyAdmin
from ratings.models import Rating
from users.models import OrganizationMembership


# Composition connects this to the existing notification catalogue. Delivery is
# deferred there; the durable event is written inside the rating transaction.
rating_alert = Signal()


def rating_recipients(rating):
    if rating.direction == Rating.Direction.OWNER_TO_WORKER:
        return list(get_user_model().objects.filter(pk=rating.ratee_user_id, is_active=True))
    pharmacy = rating.ratee_pharmacy
    if pharmacy is None:
        return []
    candidates = set(PharmacyAdmin.objects.filter(
        pharmacy=pharmacy, is_active=True,
    ).values_list('user_id', flat=True))
    if pharmacy.owner_id:
        candidates.add(pharmacy.owner.user_id)
    if pharmacy.organization_id:
        candidates.update(OrganizationMembership.objects.filter(
            organization_id=pharmacy.organization_id,
        ).values_list('user_id', flat=True))
    return [user for user in get_user_model().objects.filter(pk__in=candidates, is_active=True)
            if user_can_manage_pharmacy(user, pharmacy)]


def publish_rating_alert(rating, *, created=False, repeat=None):
    if repeat is not None:
        kind = 'repeat_feedback_received'
        event_key = f'rating:{rating.pk}:repeat:{repeat.pk}'
    elif created:
        kind = 'rating_received'
        event_key = f'rating:{rating.pk}:created'
    else:
        kind = 'rating_updated'
        event_key = f'rating:{rating.pk}:updated:{rating.updated_at.isoformat()}'
    path = '/dashboard/ratings'
    if rating.ratee_pharmacy_id:
        path += f'?pharmacy_id={rating.ratee_pharmacy_id}'
    recipients = [user.pk for user in rating_recipients(rating) if user.pk != rating.rater_user_id]
    # send() is intentional: failing to persist the event rolls back the rating,
    # so a retry cannot leave a successful write with a permanently lost notice.
    rating_alert.send(sender=Rating, event_key=event_key, kind=kind,
                      recipient_ids=recipients, action_url=path)
