"""Decision 59: keep required finance identity, without inventing a purge clock.

The archive is current identity at account erasure, not a statement of identity
at historical invoice issuance. Canonical financial snapshots are never changed.
"""
import json

from django.core.exceptions import ValidationError
from django.db import connection
from django.db.models import Q

from billing.models import AccountFinancialIdentity, FulfillmentCheckout, OwnerSubscription, PostingPurchase, ShiftPayment

RECORD_CLASSES = frozenset({
    'billing.ShiftPayment', 'billing.FulfillmentCheckout', 'billing.OwnerSubscription',
    'billing.PostingPurchase',
    'invoicing.Invoice', 'worker_finance.Expense', 'workforce.EmploymentEngagement',
    'workforce.Timesheet', 'client_profile.ShiftSlotAssignment',
})


def financial_identity_requirements(user):
    records = []
    if ShiftPayment.objects.filter(owner_id=user.pk).exists():
        records.append('billing.ShiftPayment')
    if FulfillmentCheckout.objects.filter(actor_id=user.pk).exists():
        records.append('billing.FulfillmentCheckout')
    if PostingPurchase.objects.filter(Q(original_actor_id=user.pk) | Q(billing_contact_id=user.pk)
                                      | Q(billing_owner_id_snapshot=user.pk)).exists():
        records.append('billing.PostingPurchase')
    if OwnerSubscription.objects.filter(owner_id=user.pk).filter(
            Q(payment_receipts__isnull=False) | Q(purchases__isnull=False)).exists():
        records.append('billing.OwnerSubscription')
    return records


def preserve_account_financial_identity(user, record_classes):
    if not connection.in_atomic_block:
        raise RuntimeError('Financial preservation requires the account-erasure transaction.')
    records = sorted(set(record_classes))
    if not set(records) <= RECORD_CLASSES:
        raise ValidationError('Only required canonical financial records may retain identity.')
    if not records:
        return None
    if user.deleted_at is not None:
        raise ValidationError('Financial identity must be preserved before account anonymization.')
    # No editable tax/profile/document/contact dump. These three existing
    # identity values are sufficient to identify a finance row's retained owner.
    row, _ = AccountFinancialIdentity.objects.get_or_create(user_id=user.pk, defaults={
        'identity_json': json.dumps({'first_name': user.first_name, 'last_name': user.last_name,
                                    'email': user.email}, sort_keys=True, separators=(',', ':')),
        'record_classes': records,
    })
    return row
