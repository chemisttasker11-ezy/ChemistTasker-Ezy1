"""Bind the existing payment receipt to its exact financial revision."""
import hashlib
import json

from django.core.serializers.json import DjangoJSONEncoder
from rest_framework.exceptions import ValidationError

from worker_finance.models import InvoiceRevision


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'),
                                    cls=DjangoJSONEncoder).encode()).hexdigest()


def revision_source(revision):
    # Review and payment statuses can change without changing financial terms.
    return {name: getattr(revision, name) for name in ('payload', 'calculation', 'source_snapshot')}


def payment_fingerprint(payment, invoice, revision):
    return digest({
        'payment_id': payment.pk,
        'request_key': str(payment.request_key),
        'date': payment.date.isoformat(),
        'amount': format(payment.amount, '.2f'),
        'gst': format(payment.gst, '.2f'),
        'sales': format(payment.sales, '.2f'),
        'reference': payment.reference,
        'invoice': {name: getattr(invoice, name) for name in (
            'pk', 'user_id', 'pharmacy_id', 'customer_id', 'parent_id',
            'request_key', 'kind', 'source', 'external',
        )},
        'version': payment.invoice_version,
        'source': revision_source(revision),
    })


def bind_payment_revision(payment, invoice):
    """Called once for a new payment while its invoice is locked.

    Older receipts have no reliable version and are deliberately not backfilled.
    An older invoice without a revision can acquire its first exact snapshot;
    an existing financial revision is never rewritten to manufacture a match.
    """
    revision, _ = InvoiceRevision.objects.get_or_create(invoice=invoice, version=invoice.version,
        defaults={**revision_source(invoice), 'invoice_status': invoice.status,
                  'review_status': invoice.review_status})
    if revision_source(revision) != revision_source(invoice):
        raise ValidationError('The invoice financial revision changed. Reload before recording payment.')
    payment.invoice_version = invoice.version
    payment.notice_fingerprint = payment_fingerprint(payment, invoice, revision)
    payment.save(update_fields=['invoice_version', 'notice_fingerprint'])
