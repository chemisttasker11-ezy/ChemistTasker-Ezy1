"""Audit real legacy sent/paid transitions without creating a payment ledger."""
from invoicing.events import payment_status_changed
from invoicing.models import InvoicePaymentStatusChange
from worker_finance.payment_receipts import digest


def status_fingerprint(change, invoice):
    # Bind the private document and its line provenance, never live bank or
    # customer data. Only the digest is persisted in the status audit.
    ignored = {'status', 'updated_at', 'review_status', 'last_review_note', 'last_reviewed_at'}
    source = {field.attname: getattr(invoice, field.attname)
              for field in invoice._meta.concrete_fields if field.attname not in ignored}
    return digest({
        'change_id': change.pk, 'version': change.invoice_version,
        'previous_status': change.previous_status, 'next_status': change.next_status,
        'source': source,
        'lines': list(invoice.line_items.order_by('pk').values()),
    })


def record_payment_status_change(*, invoice, previous_status, actor):
    """The caller holds the invoice lock and has rechecked current authority."""
    if {previous_status, invoice.status} != {'sent', 'paid'}:
        return None
    change = InvoicePaymentStatusChange.objects.create(
        invoice=invoice, invoice_version=invoice.version, actor=actor,
        previous_status=previous_status, next_status=invoice.status,
    )
    change.source_fingerprint = status_fingerprint(change, invoice)
    change.save(update_fields=['source_fingerprint'])
    payment_status_changed.send(sender=record_payment_status_change, change=change)
    return change
