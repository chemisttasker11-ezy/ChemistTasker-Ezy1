"""Owner-certified leave administration, independent of payroll enrollment."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from .leave_balance_models import ImmutableBalanceFact


LEAVE_ADMIN_OPERATIONS = frozenset({
    'READ_BALANCES', 'CONFIGURE_POLICY', 'IMPORT_OPENINGS', 'POST_ACCRUAL',
    'CORRECT_BALANCE', 'REVERSE_APPROVED_COMMITMENT', 'MANAGE_WORK_EVIDENCE',
    'RECONCILE_EXTERNAL_SOURCE', 'CERTIFY_ADVANCE_AGREEMENT',
})


class LeaveAdministratorGrant(ImmutableBalanceFact):
    """An append-only owner decision; a later revision grants or revokes access."""

    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.PROTECT)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    version = models.PositiveIntegerField()
    enabled = models.BooleanField()
    operations = models.JSONField(default=list, blank=True)
    request_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    reason = models.CharField(max_length=1000)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    supersedes = models.OneToOneField('self', on_delete=models.PROTECT, null=True, blank=True,
                                     related_name='successor')

    class Meta:
        ordering = ['pharmacy_id', 'user_id', '-version']
        constraints = [
            models.UniqueConstraint(fields=['pharmacy', 'user', 'version'], name='wf_leave_grant_revision_unique'),
            models.UniqueConstraint(fields=['pharmacy', 'request_key'], name='wf_leave_grant_request_unique'),
            models.CheckConstraint(condition=Q(version__gte=1), name='wf_leave_grant_positive_revision'),
        ]

    def clean(self):
        if (not isinstance(self.operations, list) or any(not isinstance(value, str) for value in self.operations)
                or self.operations != sorted(set(self.operations))
                or not set(self.operations) <= LEAVE_ADMIN_OPERATIONS):
            raise ValidationError('A leave grant must name supported, unique operations.')
        if self.enabled and not self.operations:
            raise ValidationError('An enabled leave grant requires an explicit operation.')
        if not self.enabled and self.operations:
            raise ValidationError('A revoked leave grant cannot retain operations.')
        if self.supersedes_id and (self.supersedes.pharmacy_id != self.pharmacy_id
                or self.supersedes.user_id != self.user_id or self.version != self.supersedes.version + 1):
            raise ValidationError('A leave grant must succeed the same pharmacy and account.')
        if not self.supersedes_id and self.version != 1:
            raise ValidationError('An initial leave grant must be revision one.')
