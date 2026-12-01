"""Certified inputs and source cutovers for the canonical leave balance engine."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from .leave_balance_models import ImmutableBalanceFact
from .leave_entitlement_catalog import normalise_coverage, normalise_schedule


class LeaveEmploymentCertification(ImmutableBalanceFact):
    membership = models.ForeignKey('client_profile.Membership', on_delete=models.PROTECT, related_name='leave_certifications')
    engagement = models.ForeignKey('workforce.EmploymentEngagement', on_delete=models.PROTECT, related_name='+')
    version = models.PositiveIntegerField()
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    coverage = models.JSONField()
    ordinary_schedule = models.JSONField()
    employment_snapshot = models.JSONField()
    source_reference = models.CharField(max_length=1000)
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['membership', 'version'], name='wf_leave_terms_version_unique'),
            models.UniqueConstraint(fields=['membership', 'request_key'], name='wf_leave_terms_request_unique'),
            models.CheckConstraint(condition=Q(effective_to__isnull=True) | Q(effective_to__gte=models.F('effective_from')), name='wf_leave_terms_dates_valid'),
        ]

    def clean(self):
        if self.engagement.membership_id != self.membership_id:
            raise ValidationError('Leave certification must identify this employee engagement.')
        if self.coverage != normalise_coverage(self.coverage) or self.ordinary_schedule != normalise_schedule(self.ordinary_schedule):
            raise ValidationError('Leave coverage and ordinary hours must be explicitly normalized.')


class LeaveSourceRevision(ImmutableBalanceFact):
    account = models.ForeignKey('workforce.LeaveBalanceAccount', on_delete=models.PROTECT, related_name='source_revisions')
    version = models.PositiveIntegerField()
    mode = models.CharField(max_length=24, choices=[('STANDALONE', 'Standalone ordinary-hours accrual'), ('EXTERNAL', 'Certified external balance source')])
    cutover_at = models.DateTimeField()
    source_reference = models.CharField(max_length=1000)
    evidence = models.JSONField()
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['account', 'version'], name='wf_leave_source_version_unique'),
            models.UniqueConstraint(fields=['account', 'request_key'], name='wf_leave_source_request_unique'),
        ]


class LeaveServiceException(ImmutableBalanceFact):
    """Evidence about eligible service, never a second leave approval workflow."""
    membership = models.ForeignKey('client_profile.Membership', on_delete=models.PROTECT, related_name='leave_service_exceptions')
    source_key = models.CharField(max_length=255)
    version = models.PositiveIntegerField()
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    treatment = models.CharField(max_length=32, choices=[
        ('UNPAID_ABSENCE', 'Unpaid absence'), ('UNAUTHORIZED_ABSENCE', 'Unauthorized absence'),
        ('PAID_LEAVE', 'Verified paid leave'), ('COMMUNITY_SERVICE', 'Statutory community service'),
        ('STATUTORY_STAND_DOWN', 'Qualifying stand down'), ('VOID', 'Superseded source withdrawn')])
    source_reference = models.CharField(max_length=1000)
    request_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['membership', 'source_key', 'version'], name='wf_leave_exception_version_unique'),
            models.CheckConstraint(condition=Q(end_at__gt=models.F('start_at')), name='wf_leave_exception_dates_valid'),
        ]


class LeaveAdvanceAgreement(ImmutableBalanceFact):
    leave = models.OneToOneField('workforce.WorkforceLeaveRequest', on_delete=models.PROTECT, related_name='advance_agreement')
    account = models.ForeignKey('workforce.LeaveBalanceAccount', on_delete=models.PROTECT, related_name='+')
    quantity = models.DecimalField(max_digits=18, decimal_places=6)
    leave_snapshot = models.JSONField()
    employee_signed_at = models.DateTimeField()
    employer_signed_at = models.DateTimeField()
    employee_under_18 = models.BooleanField()
    guardian_signed_at = models.DateTimeField(null=True, blank=True)
    document_reference = models.CharField(max_length=1000)
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(quantity__gt=0), name='wf_leave_advance_positive')]

    def clean(self):
        if self.leave.leave_type != 'ANNUAL' or self.leave.membership_id != self.account.membership_id:
            raise ValidationError('Advance agreements must identify this employee annual leave request.')
        if self.employee_under_18 and self.guardian_signed_at is None:
            raise ValidationError('The applicable Award requires the parent or guardian signature for an employee under 18.')


class LeaveApprovalCorrection(ImmutableBalanceFact):
    """One canonical withdrawal, its reviewed staffing and linked financial facts."""
    leave = models.OneToOneField('workforce.WorkforceLeaveRequest', on_delete=models.PROTECT, related_name='approval_correction')
    replacement = models.OneToOneField('workforce.WorkforceLeaveRequest', null=True, blank=True,
                                      on_delete=models.PROTECT, related_name='replaces_approved_leave')
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    reason = models.CharField(max_length=1000)
    source_reference = models.CharField(max_length=1000)
    original_snapshot = models.JSONField()
    staffing_snapshot = models.JSONField(blank=True)
    reversal_ids = models.JSONField(blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)


class LeaveDatedHoursCertification(ImmutableBalanceFact):
    """Complete dated ordinary intervals; never inferred from attendance or wages."""
    membership = models.ForeignKey('client_profile.Membership', on_delete=models.PROTECT, related_name='leave_dated_hours')
    version = models.PositiveIntegerField()
    start_date = models.DateField()
    end_date = models.DateField()
    days = models.JSONField()
    employment_evidence = models.JSONField()
    source_reference = models.CharField(max_length=1000)
    agreement_reference = models.CharField(max_length=1000)
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['membership', 'version'], name='wf_leave_dated_version_unique'),
            models.UniqueConstraint(fields=['membership', 'request_key'], name='wf_leave_dated_request_unique'),
            models.CheckConstraint(condition=Q(end_date__gte=models.F('start_date')), name='wf_leave_dated_dates_valid'),
        ]
