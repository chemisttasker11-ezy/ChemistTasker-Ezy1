"""shifts: cohesive worker requests serializers."""
from rest_framework import serializers
from onboarding.models import OtherStaffOnboarding
from shifts.models import Shift, WorkerShiftRequest


class WorkerShiftRequestSerializer(serializers.ModelSerializer):
    request_timing = serializers.SerializerMethodField()
    requested_by = serializers.HiddenField(default=serializers.CurrentUserDefault())
    pharmacy_name = serializers.CharField(source="pharmacy.name", read_only=True)
    requester_name = serializers.CharField(source="requested_by.get_full_name", read_only=True)

    class Meta:
        model = WorkerShiftRequest
        fields = [
            "id",
            "pharmacy",
            "pharmacy_name",
            "requested_by",
            "requester_name",
            "shift",
            "role",
            "slot_date",
            "start_time",
            "end_time",
            "note",
            "status",
            "created_at",
            "updated_at",
            "request_timing",
        ]
        read_only_fields = ["status", "created_at", "updated_at"]

    def get_request_timing(self, obj):
        from workforce.roster.request_timing import request_window
        return request_window(obj)

    @staticmethod
    def _normalize_shift_role(value):
        raw = str(value or "").strip().upper().replace("-", "_").replace(" ", "_")
        if raw in {"PHARMACY_ASSISTANT", "ASSISTANT"}:
            return "ASSISTANT"
        if raw in {"DISPENSARY_TECHNICIAN", "PHARMACY_TECHNICIAN", "TECHNICIAN"}:
            return "TECHNICIAN"
        if raw in {"INTERN_PHARMACIST", "INTERN"}:
            return "INTERN"
        if raw in {"PHARMACY_STUDENT", "STUDENT"}:
            return "STUDENT"
        if raw in {"PHARMACIST", "EXPLORER", "OTHER_STAFF"}:
            return raw
        return raw

    @staticmethod
    def _otherstaff_onboarding_role(user):
        onboarding = OtherStaffOnboarding.objects.filter(user=user).first()
        return WorkerShiftRequestSerializer._normalize_shift_role(getattr(onboarding, "role_type", None))

    def _resolve_role(self, attrs):
        role = self._normalize_shift_role(attrs.get("role"))
        assignment = attrs.get("shift") or getattr(self.instance, "shift", None)
        requester = attrs.get("requested_by") or getattr(self.instance, "requested_by", None)
        request = self.context.get("request")
        if not requester and request:
            requester = request.user

        if role == "OTHER_STAFF":
            if assignment and getattr(assignment, "shift", None):
                assignment_role = self._normalize_shift_role(assignment.shift.role_needed)
                if assignment_role in dict(Shift.ROLE_CHOICES):
                    return assignment_role
            onboarding_role = self._otherstaff_onboarding_role(requester)
            if onboarding_role in dict(Shift.ROLE_CHOICES):
                return onboarding_role
            raise serializers.ValidationError({
                "role": "Other staff cover requests must use a specific shift role."
            })

        if role not in dict(Shift.ROLE_CHOICES):
            raise serializers.ValidationError({"role": "Invalid shift role."})

        return role

    def validate(self, attrs):
        attrs = super().validate(attrs)
        from django.core.exceptions import ValidationError as DjangoValidationError
        from workforce.roster.request_timing import assignment_request_window, request_window, worker_request_window, require_open_request
        assignment = attrs["shift"] if "shift" in attrs else getattr(self.instance, "shift", None)
        if assignment is not None:
            requester = self.context["request"].user
            pharmacy = attrs.get("pharmacy") or getattr(self.instance, "pharmacy", None)
            # Managers approve on the request's pharmacy, so it must be the assignment's own pharmacy.
            if assignment.user_id != requester.pk or assignment.shift.pharmacy_id != getattr(pharmacy, "pk", None):
                raise serializers.ValidationError({"shift": "Select one of your own assignments at this pharmacy."})
        try:
            if self.instance:
                # Changing the submitted dates cannot revive a closed request.
                require_open_request(request_window(self.instance))
                if self.instance.shift_id:
                    for field in ('shift', 'pharmacy', 'slot_date', 'start_time', 'end_time'):
                        if field in attrs and attrs[field] != getattr(self.instance, field):
                            raise serializers.ValidationError({field: 'This request keeps its original assignment and schedule. Create a new request for different work.'})
            window = assignment_request_window(assignment) if assignment else worker_request_window(
                attrs.get('pharmacy', getattr(self.instance, 'pharmacy', None)),
                attrs.get('slot_date', getattr(self.instance, 'slot_date', None)),
                attrs.get('start_time', getattr(self.instance, 'start_time', None)),
                attrs.get('end_time', getattr(self.instance, 'end_time', None)),
            )
            require_open_request(window)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.message_dict)
        if "role" in attrs:
            attrs["role"] = self._resolve_role(attrs)
        return attrs

    def create(self, validated_data):
        user = self.context["request"].user

        # Explicitly link requester
        validated_data["requested_by"] = user
        validated_data["status"] = "PENDING"

        if validated_data.get('shift'):
            from workforce.roster.worker_actions import submit_cover_request
            from django.core.exceptions import PermissionDenied, ValidationError
            try:
                request, _audit = submit_cover_request(validated_data['shift'], user, validated_data.get('note') or '')
            except (PermissionDenied, ValidationError) as exc:
                raise serializers.ValidationError({'shift': str(exc)})
            return request
        from django.core.exceptions import ValidationError as DjangoValidationError
        from workforce.roster.request_timing import require_open_request, worker_request_window
        try:
            require_open_request(worker_request_window(validated_data['pharmacy'], validated_data['slot_date'],
                validated_data['start_time'], validated_data['end_time']))
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.message_dict)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        from django.core.exceptions import ValidationError as DjangoValidationError
        from workforce.roster.request_timing import require_open_request, request_window
        try:
            require_open_request(request_window(instance))
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.message_dict)
        return super().update(instance, validated_data)
