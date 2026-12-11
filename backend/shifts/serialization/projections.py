"""shifts: cohesive projections serializers."""
from rest_framework import serializers
from shifts.access import _user_can_perform_shift_role
from shifts.models import Shift
from organizations.serializers import PharmacySerializer
from organizations.access import CAPABILITY_MANAGE_ROSTER, has_admin_capability, user_can_manage_pharmacy
from organizations.timezone import get_booking_timezone, get_known_booking_timezone
from shifts.occurrences import assignment_occurrence
from shifts.selectors import published_roster_assignment_q
from .shifts import ShiftSerializer
from .slots import ShiftSlotSerializer
from shifts.rate_visibility import project_published_rates


class MyShiftSerializer(serializers.ModelSerializer):
    published_rates_visible = serializers.SerializerMethodField()
    get_published_rates_visible = ShiftSerializer.get_published_rates_visible
    # reuse the full PharmacySerializer (with all the file‐fields)
    pharmacy_detail = PharmacySerializer(source='pharmacy', read_only=True)
    created_by_first_name = serializers.CharField(source='created_by.first_name', read_only=True)
    created_by_last_name  = serializers.CharField(source='created_by.last_name',  read_only=True)
    created_by_email      = serializers.EmailField(source='created_by.email',      read_only=True)

    # bring rate_type, fixed_rate, workload_tags straight through
    rate_type     = serializers.CharField(read_only=True)
    fixed_rate    = serializers.DecimalField(max_digits=6, decimal_places=2, read_only=True)
    workload_tags = serializers.ListField(child=serializers.CharField(), read_only=True)

    # only return the slots that this user is actually assigned to
    slots = serializers.SerializerMethodField()
    # Additive worker-only date-specific view. Legacy slots remain unchanged for web callers.
    assigned_occurrences = serializers.SerializerMethodField()
    booking_changes = serializers.SerializerMethodField()
    get_booking_changes = ShiftSerializer.get_booking_changes

    # Lineitems from service.py
    line_items = serializers.SerializerMethodField()
    owner_adjusted_rate = serializers.DecimalField(max_digits=6, decimal_places=2, read_only=True)

    class Meta:
        model = Shift
        fields = [
            'id',
            'pharmacy_detail',
            'created_by_first_name',
            'created_by_last_name',
            'created_by_email',
            'role_needed',
            'rate_type',
            'fixed_rate',
            'workload_tags',
            'support_on_shift',
            'slots',
            'assigned_occurrences',
            'booking_changes',
            'line_items',
            'owner_adjusted_rate',
            'published_rates_visible',
        ]
        read_only_fields = ['was_modified']  # ✅ this protects it

    def to_representation(self, instance):
        # Only the post's pay is redacted; the worker's own agreed line items stay intact.
        user = getattr(self.context.get('request'), 'user', None)
        data = super().to_representation(instance)
        terms = self._worker_assignments(instance, getattr(user, 'pk', None)).order_by(
            'slot_date', 'slot__date', 'pk',
        ).values_list('engagement_terms_snapshot', flat=True).first()
        if terms and terms.get('booking_site'):
            data['pharmacy_detail'].update(terms['booking_site'])
            data['pharmacy_detail']['timezone'] = get_booking_timezone(instance.pharmacy, terms).key
        return project_published_rates(data, user=user, pharmacy=instance.pharmacy)

    @staticmethod
    def build_allowed_tiers(pharmacy):
        # Delegate to main ShiftSerializer logic so viewsets can reuse it
        return ShiftSerializer.build_allowed_tiers(pharmacy)

    def _worker_assignments(self, obj, user_id):
        assignments = obj.slot_assignments.filter(user_id=user_id, cover_released_at__isnull=True)
        if self.context.get('confirmed_roster_only'):
            assignments = assignments.filter(published_roster_assignment_q())
        return assignments

    def get_slots(self, obj):
        user = self.context['request'].user

        # Show only the slots where the user has assignments
        slot_ids = self._worker_assignments(obj, user.pk).values_list('slot_id', flat=True)
        qs = obj.slots.filter(id__in=slot_ids)

        return ShiftSlotSerializer(qs, many=True).data
    def get_assigned_occurrences(self, obj):
        """Only this worker's booked occurrences, not recurring template dates or other workers' data."""
        user = getattr(self.context.get('request'), 'user', None)
        if not user or not user.is_authenticated:
            return []
        assignments = self._worker_assignments(obj, user.pk).filter(slot__unpublished_at__isnull=True).select_related('slot', 'source_offer').order_by('slot_date', 'pk')
        from shifts.engagement import assignment_allows_arrival_stamp, direct_pharmacy_staff_membership
        is_staff = direct_pharmacy_staff_membership(user=user, pharmacy=obj.pharmacy) is not None
        occurrences = []
        pharmacy = obj.pharmacy
        for assignment in assignments:
            zone = get_known_booking_timezone(pharmacy, assignment.engagement_terms_snapshot)
            occurrences.append({
                **assignment_occurrence(assignment, pharmacy),
                'display_timezone': zone.key if zone is not None else None,
                'arrival_stamp_available': assignment_allows_arrival_stamp(assignment, is_direct_staff=is_staff),
            })
        return occurrences

    def get_line_items(self, obj):
        user = self.context['request'].user
        from invoicing.services import generate_preview_invoice_lines

        try:
            return generate_preview_invoice_lines(shift=obj, user=user)
        except Exception:
            return []


class SharedShiftSerializer(serializers.ModelSerializer):
    """
    Public/shared shift serializer that reuses the full ShiftSerializer output
    for UI compatibility, then removes private user/payment/internal fields.
    """

    SENSITIVE_TOP_LEVEL_FIELDS = {
        'created_by',
        'dedicated_user',
        'slot_assignments',
        'pending_payment_slot_ids',
        'payment_options',
        'booking_changes',
        'reveal_quota',
        'reveal_count',
    }
    SENSITIVE_PHARMACY_FIELDS = {
        'email',
        'owner',
        'organization',
        'abn',
        'abn_entity_name',
        'abn_entity_type',
        'abn_status',
        'abn_gst_registered',
        'abn_gst_from',
        'abn_gst_to',
        'abn_last_checked',
        'abn_entity_confirmed',
        'abn_verification_note',
        'methadone_s8_protocols',
        'qld_sump_docs',
        'sops',
        'induction_guides',
        'claim_request_id',
    }
    SENSITIVE_SLOT_FIELDS = {
        'awaiting_payment',
        'awaiting_payment_offer_id',
        'is_locked',
        'locked_by_offer_id',
        'confirmed_assignment_id',
    }

    class Meta:
        model = Shift
        fields = ['id']

    def to_representation(self, instance):
        data = ShiftSerializer(instance, context=self.context).data
        user = getattr(self.context.get('request'), 'user', None)
        data['can_apply'] = _user_can_perform_shift_role(user, instance.role_needed) if user and user.is_authenticated else None
        data['management_context'] = None
        if user and user.is_authenticated and user.role != 'EXPLORER' and user_can_manage_pharmacy(user, instance.pharmacy):
            if instance.pharmacy.owner_id and instance.pharmacy.owner.user_id == user.pk:
                persona = 'owner'
            elif has_admin_capability(user, instance.pharmacy, CAPABILITY_MANAGE_ROSTER):
                persona = 'admin'
            else:
                persona = 'organization'
            data['management_context'] = {'pharmacy_id': instance.pharmacy_id, 'persona': persona}

        for field in self.SENSITIVE_TOP_LEVEL_FIELDS:
            data.pop(field, None)

        pharmacy_detail = data.get('pharmacy_detail')
        if isinstance(pharmacy_detail, dict):
            for field in self.SENSITIVE_PHARMACY_FIELDS:
                pharmacy_detail.pop(field, None)

        for slot in data.get('slots') or []:
            if isinstance(slot, dict):
                for field in self.SENSITIVE_SLOT_FIELDS:
                    slot.pop(field, None)

        return data


class OpenShiftSerializer(serializers.ModelSerializer):
    published_rates_visible = serializers.SerializerMethodField()
    get_published_rates_visible = ShiftSerializer.get_published_rates_visible
    slots = ShiftSlotSerializer(many=True, read_only=True)
    pharmacy_name = serializers.CharField(source='pharmacy.name', read_only=True)
    visibility = serializers.CharField(read_only=True)
    allowed_escalation_levels = serializers.SerializerMethodField()

    class Meta:
        model = Shift
        fields = [
            "id",
            "pharmacy",
            "pharmacy_name",
            "role_needed",
            "visibility",
            "allowed_escalation_levels",
            "description",
            "slots",
            "published_rates_visible",
        ]

    def get_allowed_escalation_levels(self, obj):
        return ShiftSerializer.build_allowed_tiers(obj.pharmacy)

    def to_representation(self, instance):
        return project_published_rates(
            super().to_representation(instance),
            user=getattr(self.context.get('request'), 'user', None), pharmacy=instance.pharmacy,
        )
