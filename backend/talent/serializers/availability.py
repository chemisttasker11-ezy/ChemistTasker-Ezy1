"""Serializer for users' availability slots."""
from datetime import time
from django.utils import timezone
from rest_framework import serializers
from talent.models import UserAvailability


def _weekdays(value):
    return frozenset(day for day in range(7) if isinstance(value, list) and day in value)


def _positive_schedule(instance, changes):
    def value(name, default=None):
        return changes.get(name, getattr(instance, name, default))

    if value('is_unavailable', False):
        return None
    all_day = value('is_all_day', False)
    recurring = value('is_recurring', False)
    return (
        value('date'), all_day, recurring,
        None if all_day else (value('start_time'), value('end_time')),
        (value('recurring_end_date'), _weekdays(value('recurring_days'))) if recurring else None,
    )


# Availability
class UserAvailabilitySerializer(serializers.ModelSerializer):
    class Meta:
        model = UserAvailability
        fields = [
            'id', 'date', 'start_time', 'end_time',
            'is_all_day', 'is_unavailable', 'is_recurring', 'recurring_days',
            'recurring_end_date', 'notify_new_shifts', 'notes', 'updated_at'
        ]
        read_only_fields = ['id', 'updated_at']

    def validate_date(self, value):
        # Existing history remains editable; new schedules and moved dates cannot be backdated.
        if value < timezone.localdate() and (self.instance is None or value != self.instance.date):
            raise serializers.ValidationError('Choose today or a future availability date.', code='past_date')
        return value

    def validate(self, attrs):
        if attrs.get('is_unavailable', getattr(self.instance, 'is_unavailable', False)):
            if attrs.get('is_recurring', getattr(self.instance, 'is_recurring', False)):
                raise serializers.ValidationError({'is_recurring': 'Dates off are individual whole dates, not repeating hours.'})
            if attrs.get('notify_new_shifts', False):
                raise serializers.ValidationError({'notify_new_shifts': 'A date off cannot request matching shift alerts.'})
            attrs.update(is_all_day=True, is_recurring=False, recurring_days=[], recurring_end_date=None,
                         notify_new_shifts=False, start_time=time.min, end_time=time(23, 59))
        scheduling_fields = (
            'date', 'start_time', 'end_time', 'is_all_day', 'is_unavailable',
            'is_recurring', 'recurring_days', 'recurring_end_date',
        )
        supplied_days = attrs.get('recurring_days')
        if supplied_days is not None and (
            not isinstance(supplied_days, list) or any(type(d) is not int or d < 0 or d > 6 for d in supplied_days)
        ):
            raise serializers.ValidationError({'recurring_days': 'Recurring days must be integers 0..6.'})
        # Metadata PATCHes must keep supported legacy open-ended schedules editable.
        if self.partial and self.instance is not None and not any(
            field in attrs and attrs[field] != getattr(self.instance, field) for field in scheduling_fields
        ):
            return attrs

        start_time = attrs.get('start_time', getattr(self.instance, 'start_time', None))
        end_time = attrs.get('end_time', getattr(self.instance, 'end_time', None))
        if start_time is not None and end_time is not None and end_time <= start_time:
            raise serializers.ValidationError({'end_time': 'End time must be after start time.'})

        is_recurring = attrs.get('is_recurring', getattr(self.instance, 'is_recurring', False))
        recurring_days = attrs.get('recurring_days', getattr(self.instance, 'recurring_days', None))
        recurring_end_date = attrs.get('recurring_end_date', getattr(self.instance, 'recurring_end_date', None))
        if is_recurring:
            if not recurring_days or not isinstance(recurring_days, list):
                raise serializers.ValidationError({'recurring_days': 'Recurring availability requires at least one weekday.'})
            if not recurring_end_date:
                raise serializers.ValidationError({'recurring_end_date': 'Recurring availability requires an end date.'})

        if recurring_days is not None:
            if not isinstance(recurring_days, list) or any(
                type(d) is not int or d < 0 or d > 6 for d in recurring_days
            ):
                raise serializers.ValidationError({'recurring_days': 'Recurring days must be integers 0..6.'})

        date = attrs.get('date', getattr(self.instance, 'date', None))
        if recurring_end_date is not None and date is not None and recurring_end_date < date:
            raise serializers.ValidationError({'recurring_end_date': 'Recurring end date must be on or after start date.'})

        return attrs


    def _validate_date_off_owner(self, user, data):
        if data.get('is_unavailable', getattr(self.instance, 'is_unavailable', False)):
            duplicates = UserAvailability.objects.filter(user=user, is_unavailable=True,
                date=data.get('date', getattr(self.instance, 'date', None)))
            if self.instance is not None:
                duplicates = duplicates.exclude(pk=self.instance.pk)
            if duplicates.exists():
                raise serializers.ValidationError({'date': 'This date is already saved as a day off.'})

    def _validate_new_positive_schedule(self, user, data, instance=None):
        # Both online writes and offline replay hold the same owner row lock.
        schedule = _positive_schedule(instance, data)
        if schedule is None or (instance is not None and schedule == _positive_schedule(instance, {})):
            return  # Keep historical duplicates editable or removable without changing their schedule.
        day, all_day, recurring, times, pattern = schedule
        candidates = UserAvailability.objects.filter(
            user=user, date=day, is_unavailable=False, is_all_day=all_day, is_recurring=recurring,
        )
        if instance is not None:
            candidates = candidates.exclude(pk=instance.pk)
        if times is not None:
            candidates = candidates.filter(start_time=times[0], end_time=times[1])
        if pattern is None:
            exists = candidates.exists()
        else:
            end_date, days = pattern
            exists = any(_weekdays(saved) == days for saved in
                         candidates.filter(recurring_end_date=end_date).values_list('recurring_days', flat=True))
        if exists:
            raise serializers.ValidationError({'date': 'This availability schedule is already saved.'})

    def create(self, validated_data):
        user = validated_data['user']
        self._validate_date_off_owner(user, validated_data)
        self._validate_new_positive_schedule(user, validated_data)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._validate_date_off_owner(instance.user, validated_data)
        self._validate_new_positive_schedule(instance.user, validated_data, instance)
        return super().update(instance, validated_data)
