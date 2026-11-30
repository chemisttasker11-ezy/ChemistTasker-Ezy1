"""Optional owner-only availability review and user-selected reminders."""
import hashlib
import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied

from talent.models import AvailabilityReview, UserAvailability


class ReviewConflict(APIException):
    status_code = 409
    default_detail = 'Availability changed. Refresh and review your current dates.'


class ReviewInput(serializers.Serializer):
    version = serializers.IntegerField(min_value=0)
    fingerprint = serializers.RegexField(r'^[a-f0-9]{64}$')
    client_request_id = serializers.UUIDField()
    remind_after_days = serializers.ChoiceField(choices=(7, 30, 60), allow_null=True)

    def validate(self, attrs):
        if set(self.initial_data) != set(self.fields):
            raise serializers.ValidationError('Only the reviewed version, fingerprint, request ID and reminder are accepted.')
        return attrs


def availability_snapshot(user):
    rows = list(UserAvailability.objects.filter(user=user).order_by('pk').values(
        'id', 'date', 'start_time', 'end_time', 'is_all_day', 'is_unavailable', 'is_recurring',
        'recurring_days', 'recurring_end_date', 'notify_new_shifts', 'notes', 'updated_at',
    ))
    fingerprint = hashlib.sha256(json.dumps(rows, sort_keys=True, default=str,
                                             separators=(',', ':')).encode()).hexdigest()
    return rows, fingerprint


def review_state(user, review=None):
    review = review if review is not None else AvailabilityReview.objects.filter(user=user).first()
    rows, fingerprint = availability_snapshot(user)
    changed = (review.last_changed_at if review else None) or max((row['updated_at'] for row in rows), default=None)
    return {
        'account_id': user.pk, 'version': review.version if review else 0,
        'fingerprint': fingerprint, 'count': len(rows),
        'last_changed_at': changed.isoformat() if changed else None,
        'confirmed_at': review.confirmed_at.isoformat() if review and review.confirmed_at else None,
        'remind_at': review.remind_at.isoformat() if review and review.remind_at else None,
        'is_current': bool(review and review.confirmed_at and review.confirmed_fingerprint == fingerprint),
    }


@transaction.atomic
def confirm_availability(user, payload):
    form = ReviewInput(data=payload)
    form.is_valid(raise_exception=True)
    data = form.validated_data
    # Shares the owner lock with online/offline availability writes. NO KEY
    # UPDATE permits unrelated notifications referencing the same account.
    user = get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    if not user.is_active or user.deleted_at:
        raise PermissionDenied('An active account is required.')
    review, _ = AvailabilityReview.objects.get_or_create(user=user)
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    if review.last_request_id == data['client_request_id']:
        if review.last_request_fingerprint != digest:
            raise ReviewConflict('This request ID already belongs to different review details.')
        return review_state(user, review)
    current = review_state(user, review)
    if data['version'] != review.version or data['fingerprint'] != current['fingerprint']:
        raise ReviewConflict()
    if not current['count']:
        raise serializers.ValidationError('Add availability before confirming it or scheduling a reminder.')
    now = timezone.now()
    review.version += 1
    review.confirmed_at = now
    review.confirmed_fingerprint = current['fingerprint']
    review.remind_at = now + timedelta(days=data['remind_after_days']) if data['remind_after_days'] else None
    review.reminder_sent_at = None
    review.last_request_id = data['client_request_id']
    review.last_request_fingerprint = digest
    review.save()
    return review_state(user, review)


def review_path(user):
    role = {'PHARMACIST': 'pharmacist', 'OTHER_STAFF': 'otherstaff', 'EXPLORER': 'explorer'}.get(user.role)
    return f'/dashboard/{role}/availability' if role else None


def authorize_review_alert(event):
    review = AvailabilityReview.objects.select_related('user').filter(user_id=event.user_id).first()
    return bool(review and review.user.is_active and not review.user.deleted_at
                and review.remind_at and review.remind_at <= timezone.now()
                and event.event_key == f'availability-review:{review.user_id}:{review.version}'
                and event.action_url == review_path(review.user)
                and UserAvailability.objects.filter(user_id=event.user_id).exists())


def send_due_availability_reviews():
    from notifications.alerts import emit_alert

    due = AvailabilityReview.objects.filter(remind_at__lte=timezone.now(), reminder_sent_at__isnull=True)
    count = 0
    for user_id in due.order_by('user_id').values_list('user_id', flat=True).iterator():
        with transaction.atomic():
            user = get_user_model().objects.select_for_update(no_key=True).get(pk=user_id)
            review = AvailabilityReview.objects.select_for_update().get(user=user)
            path = review_path(user)
            if (not user.is_active or user.deleted_at or not path or review.reminder_sent_at
                    or not review.remind_at or review.remind_at > timezone.now()
                    or not UserAvailability.objects.filter(user=user).exists()):
                continue
            emit_alert(event_key=f'availability-review:{user_id}:{review.version}',
                       kind='availability_review_due', recipient_ids=[user_id], action_url=path)
            review.reminder_sent_at = timezone.now()
            review.save(update_fields=['reminder_sent_at'])
            count += 1
    return count


def mark_availability_changed(user):
    """Called under the canonical owner lock after each successful online/offline write."""
    AvailabilityReview.objects.update_or_create(user=user, defaults={'last_changed_at': timezone.now()})
