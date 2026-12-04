"""Pharmacy-local dated preferences. Neither leave nor a public availability post."""
from datetime import time

from django.utils import timezone
from rest_framework import serializers

from organizations.timezone import get_pharmacy_timezone
from talent.models import PharmacyUnavailability


class PharmacyUnavailabilitySerializer(serializers.ModelSerializer):
    pharmacy_name = serializers.CharField(source='pharmacy.name', read_only=True)
    timezone = serializers.SerializerMethodField()

    class Meta:
        model = PharmacyUnavailability
        fields = ['id', 'pharmacy', 'pharmacy_name', 'date', 'start_time', 'end_time',
                  'is_all_day', 'timezone', 'created_at']
        read_only_fields = ['id', 'pharmacy_name', 'timezone', 'created_at']
        # Creation is naturally idempotent for an identical, normalized block.
        validators = []

    def get_timezone(self, obj):
        return str(get_pharmacy_timezone(obj.pharmacy))

    def validate(self, attrs):
        pharmacy = attrs['pharmacy']
        if attrs['date'] < timezone.localdate(timezone=get_pharmacy_timezone(pharmacy)):
            raise serializers.ValidationError({'date': 'Choose today or a future date at this pharmacy.'})
        if attrs.get('is_all_day'):
            attrs['start_time'] = attrs['end_time'] = time(0)
        elif attrs['start_time'] == attrs['end_time']:
            raise serializers.ValidationError({'end_time': 'Choose a different end time or select all day.'})
        # End before start deliberately denotes the following morning. Dates and
        # times remain pharmacy-local; a device timezone cannot move the block.
        return attrs
