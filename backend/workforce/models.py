from __future__ import annotations

import uuid
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from datetime import timedelta


class RosterRevisionState(models.Model):
    """Optimistic-concurrency state layered over the existing RosterPeriod."""

    period = models.OneToOneField(
        "workforce.RosterPeriod",
        on_delete=models.CASCADE,
        related_name="workforce_revision_state",
    )
    draft_revision = models.PositiveBigIntegerField(default=1)
    published_revision = models.PositiveBigIntegerField(default=0)
    validated_revision = models.PositiveBigIntegerField(null=True, blank=True)
    validation_snapshot = models.JSONField(default=dict, blank=True)
    changed_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["period_id"]


class RosterOperation(models.Model):
    """Idempotency ledger for revision-sensitive roster commands."""

    operation_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    period = models.ForeignKey(
        "workforce.RosterPeriod",
        on_delete=models.CASCADE,
        related_name="workforce_operations",
    )
    operation_type = models.CharField(max_length=40)
    request_hash = models.CharField(max_length=64)
    result_json = models.JSONField(default=dict, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="workforce_roster_operations",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["period", "created_at"])]


class MembershipWorkSettings(models.Model):
    """Non-payroll work-pattern settings used for roster/timesheet comparisons."""

    membership = models.OneToOneField(
        "client_profile.Membership",
        on_delete=models.CASCADE,
        related_name="workforce_settings",
    )
    contracted_weekly_minutes = models.PositiveIntegerField(null=True, blank=True)
    work_pattern = models.JSONField(default=dict, blank=True)
    effective_from = models.DateField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class EmploymentEngagement(models.Model):
    """Dated employment/pay agreement for one pharmacy membership.

    Membership remains the stable worker-at-pharmacy identity. Engagements are
    immutable historical periods whose pay snapshot can be used by timesheets
    and payroll without rewriting prior terms when award rates change.
    """

    class PayBasis(models.TextChoices):
        AWARD = "AWARD", "Award"
        ABOVE_AWARD = "ABOVE_AWARD", "Above award"

    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    membership = models.ForeignKey(
        "client_profile.Membership",
        on_delete=models.PROTECT,
        related_name="employment_engagements",
    )
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)

    role = models.CharField(max_length=50)
    employment_type = models.CharField(max_length=20)
    job_title = models.CharField(max_length=255, blank=True)

    pay_basis = models.CharField(max_length=20, choices=PayBasis.choices)
    award_code = models.CharField(max_length=32, default="MA000012")
    award_classification = models.CharField(max_length=80, blank=True)
    award_source_label = models.CharField(
        max_length=255,
        default="Pharmacy Industry Award 2020",
    )
    award_source_url = models.URLField(
        max_length=500,
        default="https://calculate.fairwork.gov.au/payguides/fairwork/ma000012/pdf",
    )
    award_effective_from = models.DateField(null=True, blank=True)
    award_rate_snapshot = models.JSONField(default=dict, blank=True)
    ordinary_hours_pattern = models.JSONField(default=dict, blank=True)

    rate_weekday = models.DecimalField(max_digits=8, decimal_places=2)
    rate_saturday = models.DecimalField(max_digits=8, decimal_places=2)
    rate_sunday = models.DecimalField(max_digits=8, decimal_places=2)
    rate_public_holiday = models.DecimalField(max_digits=8, decimal_places=2)
    rate_early_morning = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    rate_late_night = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    early_morning_applicable = models.BooleanField(default=False)
    late_night_applicable = models.BooleanField(default=False)

    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_employment_engagements",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="updated_employment_engagements",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["membership_id", "-effective_from", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["membership", "effective_from"],
                name="wf_engagement_membership_start_unique",
            ),
            models.CheckConstraint(
                condition=Q(effective_to__isnull=True) | Q(effective_to__gte=models.F("effective_from")),
                name="wf_engagement_valid_date_range",
            ),
        ]
        indexes = [
            models.Index(fields=["membership", "effective_from", "effective_to"], name="wf_eng_membership_dates_idx"),
        ]

    def clean(self):
        super().clean()
        if self.membership_id and not self.membership.pharmacy_id:
            raise ValidationError("Employment engagement requires a pharmacy membership.")
        if self._state.adding and self.membership_id and self.role and self.role != self.membership.role:
            raise ValidationError({"role": "A new engagement role must match the current membership role."})

        from .employment_terms import normalise_part_time_pattern

        if self.employment_type == "PART_TIME":
            self.ordinary_hours_pattern = normalise_part_time_pattern(self.ordinary_hours_pattern)
        elif self.employment_type in {"FULL_TIME", "CASUAL"}:
            if self.ordinary_hours_pattern:
                raise ValidationError(
                    {"ordinary_hours_pattern": "Ordinary-hours patterns are stored only for part-time engagements."}
                )
        else:
            raise ValidationError(
                {"employment_type": "Employment engagement must be FULL_TIME, PART_TIME or CASUAL."}
            )
        if self.effective_to and self.effective_to < self.effective_from:
            raise ValidationError({"effective_to": "Must be on or after effective_from."})
        for field in ("rate_weekday", "rate_saturday", "rate_sunday", "rate_public_holiday"):
            value = getattr(self, field, None)
            if value is None or value < 0:
                raise ValidationError({field: "A non-negative agreed rate is required."})
        if self.early_morning_applicable and self.rate_early_morning is None:
            raise ValidationError({"rate_early_morning": "Required when early-morning rates apply."})
        if self.late_night_applicable and self.rate_late_night is None:
            raise ValidationError({"rate_late_night": "Required when late-night rates apply."})

        if self.membership_id and self.effective_from:
            overlap = EmploymentEngagement.objects.filter(membership_id=self.membership_id)
            if self.pk:
                overlap = overlap.exclude(pk=self.pk)
            overlap = overlap.filter(
                Q(effective_to__isnull=True) | Q(effective_to__gte=self.effective_from)
            )
            if self.effective_to:
                overlap = overlap.filter(effective_from__lte=self.effective_to)
            if overlap.exists():
                raise ValidationError("Employment engagement dates overlap an existing engagement.")

    @property
    def pharmacy_id(self):
        return self.membership.pharmacy_id


class CoverageRequirement(models.Model):
    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.CASCADE,
        related_name="coverage_requirements",
    )
    weekday = models.PositiveSmallIntegerField(help_text="Monday=0 ... Sunday=6")
    start_time = models.TimeField()
    end_time = models.TimeField()
    role = models.CharField(max_length=30)
    minimum_staff = models.PositiveSmallIntegerField(default=1)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(weekday__gte=0) & Q(weekday__lte=6), name="wf_coverage_valid_weekday"),
            models.CheckConstraint(condition=Q(minimum_staff__gte=1), name="wf_coverage_min_staff_positive"),
        ]
        indexes = [models.Index(fields=["pharmacy", "weekday", "role"])]


class WorkforceLeaveRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        CANCELLED = "CANCELLED", "Cancelled"

    LEAVE_TYPES = [
        ("SICK", "Sick Leave"),
        ("ANNUAL", "Annual Leave"),
        ("COMPASSIONATE", "Compassionate Leave"),
        ("STUDY", "Study Leave"),
        ("CARER", "Carer's Leave"),
        ("UNPAID", "Unpaid Leave"),
        ("OTHER", "Other"),
    ]

    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.CASCADE,
        related_name="workforce_leave_requests",
    )
    membership = models.ForeignKey(
        "client_profile.Membership",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workforce_leave_requests",
    )
    slot_assignment = models.ForeignKey(
        "client_profile.ShiftSlotAssignment",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workforce_leave_requests",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="workforce_leave_requests",
    )
    leave_type = models.CharField(max_length=24, choices=LEAVE_TYPES)
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    note = models.TextField(blank=True)
    manager_note = models.TextField(blank=True)
    # Explicit manager choices captured against the exact affected roster occurrences.
    # This never replaces the original assignments, attendance or payroll records.
    staffing_decisions = models.JSONField(default=list, blank=True)
    # Versioned employee classification captured once at approval. Empty means
    # historical/undecided, never an entitlement inferred from today's membership.
    pay_treatment_snapshot = models.JSONField(default=dict, blank=True, editable=False)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="workforce_leave_decisions",
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    legacy_leave = models.OneToOneField(
        "client_profile.LeaveRequest",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workforce_window",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-start_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=Q(end_at__gt=models.F("start_at")), name="wf_leave_end_after_start")
        ]
        indexes = [
            models.Index(fields=["pharmacy", "start_at", "end_at"]),
            models.Index(fields=["user", "status", "start_at"]),
            models.Index(fields=["slot_assignment", "status"], name="wf_leave_slot_status_idx"),
        ]

    def clean(self):
        super().clean()
        if self.membership_id and self.user_id and self.membership.user_id != self.user_id:
            raise ValidationError("Leave membership does not belong to the selected worker.")
        if self.membership_id and self.pharmacy_id and self.membership.pharmacy_id != self.pharmacy_id:
            raise ValidationError("Leave membership does not belong to the selected pharmacy.")
        if self.slot_assignment_id and self.pharmacy_id and self.slot_assignment.shift.pharmacy_id != self.pharmacy_id:
            raise ValidationError("Leave roster assignment does not belong to the selected pharmacy.")
        if not self.membership_id and not self.slot_assignment_id:
            raise ValidationError("Leave requires either a pharmacy membership or a roster assignment.")

    def save(self, *args, **kwargs):
        fields = kwargs.get('update_fields')
        if self.pk and (fields is None or 'pay_treatment_snapshot' in fields):
            previous = type(self).objects.filter(pk=self.pk).values_list('pay_treatment_snapshot', flat=True).first()
            if previous and previous != self.pay_treatment_snapshot:
                raise ValidationError('Approved leave pay classification is frozen history.')
        return super().save(*args, **kwargs)


class TimesheetPeriod(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        REVIEW = "REVIEW", "Review"
        APPROVED = "APPROVED", "Approved"
        LOCKED = "LOCKED", "Locked"

    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.PROTECT,
        related_name="timesheet_periods",
    )
    start_date = models.DateField()
    end_date = models.DateField()
    timezone = models.CharField(max_length=64, default="Australia/Brisbane")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="approved_timesheet_periods",
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    locked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="locked_timesheet_periods",
    )
    locked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_timesheet_periods",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def overlapping_periods(self):
        return type(self).objects.filter(
            pharmacy_id=self.pharmacy_id, start_date__lte=self.end_date, end_date__gte=self.start_date,
        ).exclude(pk=self.pk)

    @staticmethod
    def manifest_has_payroll_history(snapshot):
        snapshot = snapshot or {}
        return any(
            row.get("payroll_enabled") or row.get("payroll_export")
            for row in [snapshot, *((c.get("superseded_manifest") or {})
                                     for c in snapshot.get("corrections", []))]
        )

    @staticmethod
    def manifest_is_report_only_correction(snapshot):
        corrections = (snapshot or {}).get("corrections", [])
        return bool(corrections and not corrections[-1].get("closed_at")
                    and corrections[-1].get("report_only")
                    and not TimesheetPeriod.manifest_has_payroll_history(snapshot))

    def is_report_only_correction(self):
        if not self.pk or self.status == self.Status.LOCKED:
            return False
        snapshot = TimesheetManifest.objects.filter(period_id=self.pk).values_list("snapshot", flat=True).first()
        return self.manifest_is_report_only_correction(snapshot)

    def payroll_preparation_enabled(self):
        return bool(self.pharmacy.use_chemisttasker_payroll and not self.is_report_only_correction())

    def payroll_overlapping_periods(self):
        """Exclude only audited reports that cannot settle the same work twice."""
        overlaps = self.overlapping_periods()
        never_pays = [
            period_id
            for period_id, period_status, snapshot in TimesheetManifest.objects.filter(
                period__in=overlaps,
            ).values_list("period_id", "period__status", "snapshot")
            if not self.manifest_has_payroll_history(snapshot)
            and (period_status == self.Status.LOCKED or self.manifest_is_report_only_correction(snapshot))
        ]
        return overlaps.exclude(pk__in=never_pays)

    class Meta:
        ordering = ["-start_date", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["pharmacy", "start_date", "end_date"], name="wf_timesheet_period_unique"),
            models.CheckConstraint(condition=Q(end_date__gte=models.F("start_date")), name="wf_timesheet_period_valid_range"),
        ]
        indexes = [models.Index(fields=["pharmacy", "start_date", "end_date", "status"])]


class Timesheet(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        NEEDS_REVIEW = "NEEDS_REVIEW", "Needs review"
        READY = "READY", "Ready"
        SUBMITTED = "SUBMITTED", "Submitted"
        APPROVED = "APPROVED", "Approved"
        REOPENED = "REOPENED", "Reopened"

    period = models.ForeignKey(TimesheetPeriod, on_delete=models.CASCADE, related_name="timesheets")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="workforce_timesheets")
    membership = models.ForeignKey(
        "client_profile.Membership",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="workforce_timesheets",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    needs_rebuild = models.BooleanField(default=True)
    rostered_minutes = models.PositiveIntegerField(default=0, help_text="Gross roster span; not payroll-authoritative.")
    planned_break_minutes = models.PositiveIntegerField(default=0)
    contracted_minutes = models.PositiveIntegerField(null=True, blank=True)
    worked_minutes = models.PositiveIntegerField(default=0)
    approved_leave_minutes = models.PositiveIntegerField(default=0)
    reviewed_minutes = models.PositiveIntegerField(default=0)
    blocking_checks = models.PositiveIntegerField(default=0)
    warning_checks = models.PositiveIntegerField(default=0)
    source_fingerprint = models.CharField(max_length=64, blank=True, default="")
    last_built_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["period", "user"], name="wf_timesheet_period_user_unique")]
        indexes = [
            models.Index(fields=["period", "status"]),
            models.Index(fields=["user", "period"]),
            models.Index(fields=["needs_rebuild"]),
        ]


class TimesheetRevision(models.Model):
    timesheet = models.ForeignKey(Timesheet, on_delete=models.CASCADE, related_name="revisions")
    revision_number = models.PositiveIntegerField()
    source_fingerprint = models.CharField(max_length=64)
    snapshot = models.JSONField(default=dict)
    rostered_minutes = models.PositiveIntegerField(default=0)
    planned_break_minutes = models.PositiveIntegerField(default=0)
    contracted_minutes = models.PositiveIntegerField(null=True, blank=True)
    worked_minutes = models.PositiveIntegerField(default=0)
    approved_leave_minutes = models.PositiveIntegerField(default=0)
    reviewed_minutes = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="created_timesheet_revisions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["timesheet", "revision_number"], name="wf_timesheet_revision_unique")
        ]
        ordering = ["timesheet_id", "revision_number"]


class TimesheetSegment(models.Model):
    class SegmentType(models.TextChoices):
        WORK = "WORK", "Work"
        BREAK = "BREAK", "Break"
        LEAVE = "LEAVE", "Leave"

    revision = models.ForeignKey(TimesheetRevision, on_delete=models.CASCADE, related_name="segments")
    segment_type = models.CharField(max_length=12, choices=SegmentType.choices)
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField()
    minutes = models.PositiveIntegerField()
    source_type = models.CharField(max_length=40)
    source_id = models.CharField(max_length=64, blank=True)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["started_at", "id"]
        indexes = [models.Index(fields=["revision", "segment_type", "started_at"])]


class TimesheetCheck(models.Model):
    class Severity(models.TextChoices):
        BLOCKER = "BLOCKER", "Blocker"
        WARNING = "WARNING", "Warning"
        INFO = "INFO", "Info"

    revision = models.ForeignKey(TimesheetRevision, on_delete=models.CASCADE, related_name="checks")
    identity_key = models.CharField(max_length=160)
    code = models.CharField(max_length=50)
    severity = models.CharField(max_length=12, choices=Severity.choices)
    work_date = models.DateField(null=True, blank=True)
    message = models.CharField(max_length=500)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["revision", "identity_key"], name="wf_timesheet_check_unique")
        ]
        indexes = [models.Index(fields=["revision", "severity", "code"])]


class TimesheetCheckDecision(models.Model):
    class Decision(models.TextChoices):
        RESOLVED = "RESOLVED", "Resolved"
        WAIVED = "WAIVED", "Waived"
        REOPENED = "REOPENED", "Reopened"

    timesheet_check = models.ForeignKey(TimesheetCheck, on_delete=models.CASCADE, related_name="decisions")
    decision = models.CharField(max_length=12, choices=Decision.choices)
    reason = models.TextField()
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class TimesheetPayrollCoverInclusion(models.Model):
    timesheet = models.ForeignKey(Timesheet, on_delete=models.CASCADE, related_name="payroll_cover_inclusions")
    cover = models.ForeignKey("attendance.ProvisionalAttendance", on_delete=models.PROTECT)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reason = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["timesheet", "cover"], name="wf_payroll_cover_once_per_sheet")]


class TimesheetComment(models.Model):
    timesheet = models.ForeignKey(Timesheet, on_delete=models.CASCADE, related_name="comments")
    revision = models.ForeignKey(
        TimesheetRevision,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="comments",
    )
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    body = models.TextField()
    worker_visible = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class TimesheetCorrectionRequest(models.Model):
    class Kind(models.TextChoices):
        GENERAL = "GENERAL", "General"
        MISSING_PUNCH = "MISSING_PUNCH", "Missing punch"
        ROSTER_MISMATCH = "ROSTER_MISMATCH", "Roster mismatch"
        BREAK = "BREAK", "Break"
        LEAVE = "LEAVE", "Leave"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        RESOLVED = "RESOLVED", "Resolved"
        DECLINED = "DECLINED", "Declined"

    timesheet = models.ForeignKey(Timesheet, on_delete=models.CASCADE, related_name="correction_requests")
    revision = models.ForeignKey(TimesheetRevision, on_delete=models.PROTECT, related_name="correction_requests")
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="timesheet_correction_requests"
    )
    kind = models.CharField(max_length=24, choices=Kind.choices, default=Kind.GENERAL)
    body = models.TextField()
    request_key = models.UUIDField(null=True, blank=True)
    request_fingerprint = models.CharField(max_length=64, blank=True)
    context = models.JSONField(default=dict)
    context_fingerprint = models.CharField(max_length=64, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    manager_response = models.TextField(blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True,
        related_name="decided_timesheet_correction_requests",
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["timesheet", "status", "created_at"])]
        constraints = [models.UniqueConstraint(
            fields=["requested_by", "request_key"], name="wf_correction_request_key_unique",
        )]


class TimesheetApproval(models.Model):
    class Kind(models.TextChoices):
        EMPLOYEE_SUBMIT = "EMPLOYEE_SUBMIT", "Employee submit"
        TIME_APPROVAL = "TIME_APPROVAL", "Time approval"
        REOPEN = "REOPEN", "Reopen"

    revision = models.ForeignKey(TimesheetRevision, on_delete=models.PROTECT, related_name="approvals")
    kind = models.CharField(max_length=24, choices=Kind.choices)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]




class ManagerAttendanceEventAudit(models.Model):
    """Reason/actor for an append-only manager-created missing punch."""

    event = models.OneToOneField(
        "attendance.AttendanceEvent",
        on_delete=models.PROTECT,
        related_name="manager_creation_audit",
    )
    reason = models.TextField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_manager_attendance_events",
    )
    created_at = models.DateTimeField(auto_now_add=True)


class TimesheetDetailReadEvents(models.QuerySet):
    def update(self, **kwargs):
        raise ValueError("Timesheet detail read events cannot be changed.")

    def delete(self):
        raise ValueError("Timesheet detail read events cannot be deleted.")

    def bulk_create(self, *args, **kwargs):
        raise ValueError("Record each timesheet detail read separately.")


class TimesheetDetailReadAudit(models.Model):
    """Minimal manager-read evidence; no content or cascading relationships."""

    actor_id = models.PositiveBigIntegerField()
    pharmacy_id = models.PositiveBigIntegerField()
    timesheet_id = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    objects = TimesheetDetailReadEvents.as_manager()

    class Meta:
        default_permissions = ()
        indexes = [models.Index(fields=["pharmacy_id", "created_at"], name="wf_ts_detail_read_site_time")]

    def save(self, *args, **kwargs):
        if not self._state.adding or kwargs.get("force_update"):
            raise ValueError("Timesheet detail read events cannot be changed.")
        kwargs["force_insert"] = True
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Timesheet detail read events cannot be deleted.")


class TimesheetManifest(models.Model):
    """Future payroll/integration boundary. No payroll execution lives here."""

    period = models.OneToOneField(TimesheetPeriod, on_delete=models.PROTECT, related_name="manifest")
    manifest_hash = models.CharField(max_length=64, unique=True)
    snapshot = models.JSONField(default=dict)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)


# ---- Roster: periods, publication audits, acknowledgements, templates and action audits ----

class RosterPeriod(models.Model):
    """
    Groups a week's worth of ShiftSlotAssignment rows into a manageable
    period that can be drafted, validated, and published.
    """
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        ARCHIVED = "ARCHIVED", "Archived"

    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.CASCADE,
        related_name="roster_periods",
    )
    week_start = models.DateField(
        help_text="Monday of the roster week (ISO weekday 1)."
    )
    status = models.CharField(
        max_length=12,
        choices=Status.choices,
        default=Status.DRAFT,
    )
    published_at = models.DateTimeField(null=True, blank=True)
    published_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="published_roster_periods",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_roster_periods",
    )
    copied_from = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="copies",
        help_text="Source period when created via copy-week.",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("pharmacy", "week_start")
        ordering = ["-week_start"]
        indexes = [
            models.Index(fields=["pharmacy", "week_start"]),
            models.Index(fields=["status"]),
        ]

    def clean(self):
        if self.week_start and self.week_start.weekday() != 0:
            raise ValidationError({"week_start": "week_start must be a Monday."})

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    @property
    def week_end(self):
        """Return Sunday of the roster week."""
        return self.week_start + timedelta(days=6)

    def __str__(self):
        return f"Roster {self.pharmacy.name} w/c {self.week_start} [{self.status}]"


class RosterPublicationAudit(models.Model):
    """
    Append-only audit log of each publish action on a RosterPeriod.
    """
    roster_period = models.ForeignKey(
        RosterPeriod,
        on_delete=models.CASCADE,
        related_name="publication_audits",
    )
    published_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="roster_publication_audits",
    )
    published_at = models.DateTimeField(auto_now_add=True)
    revision_number = models.PositiveIntegerField(default=1)
    total_assignments = models.PositiveIntegerField(default=0)
    validation_snapshot = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-published_at", "-id"]
        indexes = [
            models.Index(fields=["roster_period", "published_at"]),
        ]

    def __str__(self):
        return f"Rev {self.revision_number} for {self.roster_period} at {self.published_at}"


class RosterAcknowledgement(models.Model):
    """
    Records worker acknowledgement of their published shifts in a RosterPeriod.
    """
    roster_period = models.ForeignKey(
        RosterPeriod,
        on_delete=models.CASCADE,
        related_name="acknowledgements",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="roster_acknowledgements",
    )
    acknowledged_at = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        unique_together = ("roster_period", "user")
        indexes = [
            models.Index(fields=["roster_period", "user"]),
        ]

    def __str__(self):
        return f"{self.user} acknowledged {self.roster_period} at {self.acknowledged_at}"


class RosterTemplate(models.Model):
    """
    Reusable weekly template that can be applied to generate draft
    ShiftSlotAssignment rows for a given week.
    """
    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.CASCADE,
        related_name="roster_templates",
    )
    name = models.CharField(max_length=120)
    template_data = models.JSONField(
        default=list,
        help_text=(
            "Array of objects: "
            "[{day_of_week: 0-6, start_time, end_time, role, user_id?}, ...]"
        ),
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_roster_templates",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["pharmacy"]),
        ]

    def __str__(self):
        return f"RosterTemplate '{self.name}' @ {self.pharmacy.name}"


class RosterActionAudit(models.Model):
    """
    Audit log of worker/manager roster actions: swaps, covers, releases, and leave.
    Tracks state transitions and preserves audit history.
    """
    class ActionType(models.TextChoices):
        SWAP_REQUESTED = "SWAP_REQUESTED", "Swap Requested"
        SWAP_APPROVED = "SWAP_APPROVED", "Swap Approved"
        SWAP_REJECTED = "SWAP_REJECTED", "Swap Rejected"
        COVER_REQUESTED = "COVER_REQUESTED", "Cover Requested"
        COVER_APPROVED = "COVER_APPROVED", "Cover Approved"
        COVER_REJECTED = "COVER_REJECTED", "Cover Rejected"
        WORKER_RELEASED = "WORKER_RELEASED", "Worker Released"
        LEAVE_REQUESTED = "LEAVE_REQUESTED", "Leave Requested"
        LEAVE_APPROVED = "LEAVE_APPROVED", "Leave Approved"
        SHIFT_UNPUBLISHED = "SHIFT_UNPUBLISHED", "Shift Unpublished For Editing"
        SHIFT_REPUBLISHED = "SHIFT_REPUBLISHED", "Shift Republished"

    pharmacy = models.ForeignKey(
        "client_profile.Pharmacy",
        on_delete=models.CASCADE,
        related_name="roster_action_audits",
    )
    shift_assignment = models.ForeignKey(
        "client_profile.ShiftSlotAssignment",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="roster_action_audits",
    )
    action_type = models.CharField(
        max_length=32,
        choices=ActionType.choices,
    )
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="roster_actions_performed",
    )
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="roster_actions_targeted",
        help_text="Target worker for swap or replacement cover.",
    )
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["pharmacy", "action_type"]),
            models.Index(fields=["created_at"]),
        ]

    def __str__(self):
        return f"[{self.action_type}] at {self.pharmacy.name} by {self.performed_by} at {self.created_at}"


from .cover_models import RosterCoverVacancy  # noqa: E402,F401
from .leave_balance_models import (  # noqa: E402,F401
    LeaveBalanceScope, LeaveBalancePolicy, LeaveBalanceAccount, LeaveBalanceEntry, LeaveBalanceImport,
)
from .leave_administration_models import LeaveAdministratorGrant  # noqa: E402,F401
from .leave_accrual_run_models import LeaveAccrualRun  # noqa: E402,F401

from .leave_entitlement_models import (LeaveEmploymentCertification, LeaveSourceRevision,
    LeaveServiceException, LeaveAdvanceAgreement, LeaveApprovalCorrection, LeaveDatedHoursCertification)
