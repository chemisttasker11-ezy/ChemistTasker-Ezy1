"""Minimal append-only outcome of one scheduled accrual account review."""
from django.db import models

from .leave_balance_models import ImmutableBalanceFact


class LeaveAccrualRun(ImmutableBalanceFact):
    account = models.ForeignKey('workforce.LeaveBalanceAccount', on_delete=models.PROTECT, related_name='accrual_runs')
    through = models.DateTimeField()
    status = models.CharField(max_length=24, choices=[('POSTED', 'Accrual posted'),
        ('UP_TO_DATE', 'Completed service already posted'), ('EXTERNAL', 'External source active'),
        ('REVIEW_REQUIRED', 'Source or funding review required')])
    entry = models.ForeignKey('workforce.LeaveBalanceEntry', null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    code = models.CharField(max_length=80, blank=True)
    detail = models.CharField(max_length=1000, blank=True)

    class Meta:
        indexes = [models.Index(fields=['account', '-id'], name='wf_leave_accrual_run_latest')]
