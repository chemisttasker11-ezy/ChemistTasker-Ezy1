"""Current authority for cancellation invoices within the canonical M6 engine.

A pharmacy manager preparing the business's invoice does not turn that record
into a permanently personal document. Removal of pharmacy authority must apply
to reads, revisions, payments and the final committed delivery claim.
"""
from decimal import Decimal

from django.apps import apps
from django.contrib.auth import get_user_model
from rest_framework.exceptions import PermissionDenied, ValidationError
from .cancellation_port import (cancellation_invoice_policy, lock_cancellation_invoice_scope,
                                cancellation_invoice_received_ids)

def cancellation_case(invoice, actor=None):
    if (invoice.source_snapshot or {}).get('source') != 'BOOKING_CANCELLATION':
        return None
    case = cancellation_invoice_policy(invoice.pk, actor=actor)
    if case is None:
        raise PermissionDenied('The cancellation invoice needs its original case before it can be accessed.')
    return case


def can_access_cancellation_invoice(invoice, actor):
    case = cancellation_case(invoice, actor)
    return case is None or case['accessible']


def require_cancellation_invoice_access(invoice, actor):
    if not can_access_cancellation_invoice(invoice, actor):
        raise PermissionDenied('Current pharmacy authority is required for this cancellation invoice.')


def received_cancellation_invoice_ids(actor):
    if not apps.get_model('invoicing', 'Invoice').objects.filter(source_snapshot__source='BOOKING_CANCELLATION').exists():
        return []
    return cancellation_invoice_received_ids(actor)


def can_receive_cancellation_invoice(invoice, actor):
    case = cancellation_case(invoice, actor)
    return bool(case and case['receivable'])


def cancellation_invoice_workspace(invoice_id, actor):
    """Resolve the existing M6 workspace; never expose an unsent recipient draft."""
    invoice = apps.get_model('invoicing', 'Invoice').objects.filter(pk=invoice_id).first()
    if invoice is None or not can_access_cancellation_invoice(invoice, actor):
        return None
    if invoice.user_id == actor.pk:
        return 'issued'
    if can_receive_cancellation_invoice(invoice, actor):
        from .services import owner_visible_document
        return 'received' if owner_visible_document(invoice) is not None else None
    return None


def scope_cancellation_invoices(queryset, actor):
    # Normal M6 invoices have no M8 dependency or extra per-record query. This
    # also keeps M6's existing standalone canonical-model contract suite valid.
    denied = []
    for invoice in queryset.filter(source_snapshot__source='BOOKING_CANCELLATION'):
        try:
            allowed = can_access_cancellation_invoice(invoice, actor)
        except PermissionDenied:
            allowed = False
        if not allowed:
            denied.append(invoice.pk)
    return queryset.exclude(pk__in=denied)


def scope_cancellation_customers(queryset, actor):
    """Do not turn a case-only worker contact into a removed manager's address book."""
    invoices = apps.get_model('invoicing', 'Invoice').objects.filter(user=actor,
        customer_id__in=queryset.values('pk'))
    scoped_ids = set(invoices.filter(source_snapshot__customer_created_for_cancellation=True)
                     .values_list('customer_id', flat=True))
    if not scoped_ids:
        return queryset
    accessible_ids = set(scope_cancellation_invoices(invoices.filter(customer_id__in=scoped_ids,
        source_snapshot__source='BOOKING_CANCELLATION'), actor)
                         .values_list('customer_id', flat=True))
    return queryset.exclude(pk__in=scoped_ids - accessible_ids)


def require_cancellation_customer_access(customer, actor):
    if not scope_cancellation_customers(type(customer).objects.filter(pk=customer.pk), actor).exists():
        raise PermissionDenied('Current pharmacy authority is required for this cancellation customer.')


def validate_cancellation_revision(record, data, calculation):
    case = cancellation_case(record)
    if case is None:
        return
    if not case['collectible'] or case['fee_state'] != 'assessed' or case['state'] == 'disputed':
        raise ValidationError('Support must resolve this cancellation fee before another invoice revision is prepared.')
    if (int(data['customer_id']) != record.customer_id or data.get('super_mode') != 'none'
            or Decimal(str(calculation.get('super', 0))) != 0
            or Decimal(str(calculation['subtotal'])) != case['fee_amount']):
        raise ValidationError('Keep the agreed cancellation pay, its original customer and no super. Dispute a changed fee through the case.')


def cancellation_invoice_publishable(record):
    case = cancellation_case(record)
    return case is None or (case['collectible'] and case['fee_state'] == 'assessed' and case['state'] != 'disputed'
        and Decimal(str(record.calculation.get('subtotal', 0))) == case['fee_amount']
        and Decimal(str(record.calculation.get('super', 0))) == 0)


def require_cancellation_invoice_publishable(record):
    if not cancellation_invoice_publishable(record):
        raise ValidationError('This cancellation pay changed or is under support review. It can be sent once the review is finished.')


def lock_cancellation_issuer(invoice_id, *, actor=None):
    """M8 Shift → Pharmacy → ordered Users → M6 Invoice → Delivery.

    The domain's scope lock prevents pharmacy transfer/deletion from revoking a
    previously read authority result inside the durable delivery claim. User
    locks serialize the authority grants and account changes. Ordinary M6
    invoices keep their existing User → Invoice protocol.
    """
    invoice = apps.get_model('invoicing', 'Invoice').objects.filter(pk=invoice_id,
        source_snapshot__source='BOOKING_CANCELLATION').first()
    if invoice is not None:
        lock_cancellation_invoice_scope(invoice.pk)
        # Do not raise before the pending receipt can be cancelled. The final
        # current-scope check runs after the invoice/delivery rows are locked.
        ids = {invoice.user_id, getattr(actor, 'pk', None)} - {None}
        list(get_user_model().objects.select_for_update(no_key=True).filter(pk__in=ids)
             .order_by('pk').values_list('pk', flat=True))
