"""Append-only entitlement facts, separate from wage/payroll classification."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


class ImmutableFactQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValidationError('Leave balance facts are append-only; post a linked correction.')

    def delete(self):
        raise ValidationError('Leave balance facts are append-only; post a linked correction.')

    def bulk_create(self, *args, **kwargs):
        raise ValidationError('Leave balance facts must use the validated posting service.')

    def bulk_update(self, *args, **kwargs):
        raise ValidationError('Leave balance facts are append-only; post a linked correction.')


class ImmutableBalanceFact(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    objects = ImmutableFactQuerySet.as_manager()

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Leave balance facts are append-only; post a linked correction.')
        self.full_clean()
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Leave balance facts are append-only; post a linked correction.')


class LeaveBalanceScope(models.Model):
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.PROTECT)
    account_code = models.CharField(max_length=64)
    current_policy = models.ForeignKey('workforce.LeaveBalancePolicy', on_delete=models.PROTECT,
        null=True, related_name='+')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['pharmacy', 'account_code'], name='wf_lb_scope_unique')]


class LeaveBalancePolicy(ImmutableBalanceFact):
    scope = models.ForeignKey(LeaveBalanceScope, on_delete=models.PROTECT, related_name='policies')
    version = models.PositiveIntegerField()
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    inputs = models.JSONField()
    content_hash = models.CharField(max_length=64)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['scope', 'version'], name='wf_lb_policy_version_unique'),
            models.CheckConstraint(condition=Q(version__gte=1), name='wf_lb_policy_positive_version'),
            models.CheckConstraint(condition=Q(effective_to__isnull=True) | Q(effective_to__gte=models.F('effective_from')),
                                   name='wf_lb_policy_valid_dates')]

    def clean(self):
        from .leave_balance_policy import fingerprint, validate_policy
        normalized = validate_policy(self.inputs)
        payload = {'version': self.version, 'effective_from': str(self.effective_from),
                   'effective_to': str(self.effective_to) if self.effective_to else None,
                   'inputs': normalized, 'recorded_by': self.recorded_by_id,
                   'authority_reference': self.authority_reference}
        if self.inputs != normalized or self.content_hash != fingerprint(payload):
            raise ValidationError('Policy inputs must match their immutable recorded fingerprint.')


class BalanceAccountQuerySet(models.QuerySet):
    def update(self, **kwargs):
        if {'scope', 'scope_id', 'membership', 'membership_id', 'unit'} & kwargs.keys():
            raise ValidationError('An entitlement account cannot be reassigned or implicitly converted.')
        return super().update(**kwargs)

    def bulk_update(self, objs, fields, *args, **kwargs):
        if {'scope', 'scope_id', 'membership', 'membership_id', 'unit'} & set(fields):
            raise ValidationError('An entitlement account cannot be reassigned or implicitly converted.')
        return super().bulk_update(objs, fields, *args, **kwargs)


class LeaveBalanceAccount(models.Model):
    objects = BalanceAccountQuerySet.as_manager()
    scope = models.ForeignKey(LeaveBalanceScope, on_delete=models.PROTECT, related_name='accounts')
    membership = models.ForeignKey('client_profile.Membership', on_delete=models.PROTECT, related_name='leave_balance_accounts')
    unit = models.CharField(max_length=32)
    revision = models.PositiveBigIntegerField(default=0)
    initialized_at = models.DateTimeField(null=True, blank=True)
    opening_as_of = models.DateTimeField(null=True, blank=True)
    last_posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['scope', 'membership'], name='wf_lb_account_unique')]

    def clean(self):
        if self.membership.pharmacy_id != self.scope.pharmacy_id:
            raise ValidationError('Leave account and employment membership must have the same pharmacy.')

    def save(self, *args, **kwargs):
        if self.pk:
            previous = type(self).objects.filter(pk=self.pk).values('scope_id', 'membership_id', 'unit').first()
            if previous and previous != {'scope_id': self.scope_id, 'membership_id': self.membership_id, 'unit': self.unit}:
                raise ValidationError('An entitlement account cannot be reassigned or implicitly converted.')
        self.full_clean()
        return super().save(*args, **kwargs)


class LeaveBalanceEntry(ImmutableBalanceFact):
    class Kind(models.TextChoices):
        OPENING = 'OPENING'
        ACCRUAL = 'ACCRUAL'
        COMMITMENT = 'COMMITMENT'
        TAKEN = 'TAKEN'
        ADJUSTMENT = 'ADJUSTMENT'
        REVERSAL = 'REVERSAL'

    account = models.ForeignKey(LeaveBalanceAccount, on_delete=models.PROTECT, related_name='entries')
    policy = models.ForeignKey(LeaveBalancePolicy, on_delete=models.PROTECT, related_name='+')
    kind = models.CharField(max_length=16, choices=Kind.choices)
    quantity = models.DecimalField(max_digits=18, decimal_places=6)
    source_type = models.CharField(max_length=32)
    source_key = models.CharField(max_length=255)
    source_version = models.CharField(max_length=64)
    request_hash = models.CharField(max_length=64)
    evidence = models.JSONField()
    effective_at = models.DateTimeField()
    reverses = models.OneToOneField('self', null=True, blank=True, on_delete=models.PROTECT, related_name='reversal')
    leave = models.ForeignKey('workforce.WorkforceLeaveRequest', on_delete=models.PROTECT, null=True, blank=True, related_name='balance_entries')
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['account', 'source_type', 'source_key', 'source_version'], name='wf_lb_event_unique'),
            models.UniqueConstraint(fields=['leave'], condition=Q(kind='COMMITMENT'), name='wf_lb_leave_commit_unique'),
            models.CheckConstraint(condition=~Q(kind='COMMITMENT') | Q(quantity__lte=0), name='wf_lb_commit_nonpositive'),
            models.CheckConstraint(condition=~Q(kind='TAKEN') | Q(quantity__lte=0), name='wf_lb_taken_nonpositive'),
            models.UniqueConstraint(fields=['leave'], condition=Q(kind='TAKEN'), name='wf_lb_leave_taken_unique'),
            models.CheckConstraint(condition=~Q(kind__in=['OPENING', 'ACCRUAL']) | Q(quantity__gte=0), name='wf_lb_credit_nonnegative'),
            models.CheckConstraint(condition=(Q(kind='REVERSAL', reverses__isnull=False) | (~Q(kind='REVERSAL') & Q(reverses__isnull=True))), name='wf_lb_reversal_link'),
        ]

    def clean(self):
        if self.policy.scope_id != self.account.scope_id:
            raise ValidationError('Entry policy does not belong to this account.')
        if self.reverses_id and self.reverses.account_id != self.account_id:
            raise ValidationError('A reversal cannot cross accounts.')
        if self.reverses_id and (self.reverses.kind == 'REVERSAL' or self.quantity != -self.reverses.quantity):
            raise ValidationError('A reversal must exactly compensate one original fact.')
        if self.kind in {'COMMITMENT', 'TAKEN'} and self.leave_id is None:
            raise ValidationError('An approved commitment must identify its leave request.')
        if self.leave_id and (self.leave.membership_id != self.account.membership_id
                             or self.leave.pharmacy_id != self.account.scope.pharmacy_id):
            raise ValidationError('A leave commitment cannot cross employment accounts.')


class LeaveBalanceImport(ImmutableBalanceFact):
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.PROTECT)
    batch_key = models.CharField(max_length=255)
    request_hash = models.CharField(max_length=64)
    evidence = models.JSONField()
    receipts = models.JSONField()
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    authority_reference = models.CharField(max_length=500)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['pharmacy', 'batch_key'], name='wf_lb_import_unique')]
