"""Private invoice payment notices over existing receipts and invoice access."""
import re

from django.contrib.auth import get_user_model

from invoicing.access import active_finance_user, invoice_queryset_for_user
from invoicing.models import InvoicePaymentStatusChange
from invoicing.payment_status import status_fingerprint
from organizations.access import managed_pharmacies
from organizations.models import PharmacyAdmin
from users.models import OrganizationMembership
from worker_finance.delivery_states import PUBLISHED_DELIVERY_STATUSES
from worker_finance.models import InvoiceRevision, Payment
from worker_finance.payment_receipts import payment_fingerprint, revision_source


PAYMENT_KIND = 'invoice_payment_recorded'
STATUS_KIND = 'invoice_payment_status_changed'
KINDS = frozenset({PAYMENT_KIND, STATUS_KIND})
ACTION_URL = '/dashboard/alerts'


def _payment_key(payment):
    return f'invoice-payment:{payment.pk}:v{payment.invoice_version}:{payment.notice_fingerprint}'


def _status_key(change):
    return f'invoice-payment-status:{change.pk}:v{change.invoice_version}:{change.source_fingerprint}'


def _current_revision_visible(invoice, version):
    if invoice.deliveries.filter(version=version, purpose='invoice',
                                 status__in=PUBLISHED_DELIVERY_STATUSES).exists():
        return True
    return version == invoice.version and (
        invoice.status == 'sent' or invoice.review_status != 'NONE'
        or (invoice.legacy_snapshot and version == 1 and invoice.status in {'sent', 'paid'})
    )


def _received_version_visible(user, invoice, version):
    # This is the Received invoices boundary, including the exact historical
    # delivered revision. A newer saved draft is never substituted into a notice.
    if (invoice.source_snapshot or {}).get('source') == 'BOOKING_CANCELLATION':
        from worker_finance.invoice_bridge import can_receive_cancellation_invoice
        return (active_finance_user(user) and invoice.request_key is not None
                and can_receive_cancellation_invoice(invoice, user) and _current_revision_visible(invoice, version))
    return (active_finance_user(user) and invoice.source == 'internal'
            and not invoice.external and invoice.request_key is not None
            and invoice.pharmacy_id is not None
            and managed_pharmacies(user).filter(pk=invoice.pharmacy_id).exists()
            and _current_revision_visible(invoice, version))


def authorize_received_payment(*, actor, invoice, **kwargs):
    return _received_version_visible(actor, invoice, invoice.version)


def _payment_source(event_key):
    match = re.fullmatch(r'invoice-payment:([1-9][0-9]*):v([1-9][0-9]*):[0-9a-f]{64}', event_key or '')
    if match is None:
        return None
    payment = Payment.objects.select_related('invoice').filter(pk=int(match[1])).first()
    if payment is None or _payment_key(payment) != event_key:
        return None
    invoice = payment.invoice
    revision = InvoiceRevision.objects.filter(invoice=invoice, version=payment.invoice_version).first()
    if (revision is None or invoice.voided_at is not None or invoice.version < payment.invoice_version
            or (invoice.version == payment.invoice_version
                and revision_source(invoice) != revision_source(revision))
            or payment_fingerprint(payment, invoice, revision) != payment.notice_fingerprint):
        return None
    return payment


def _status_source(event_key):
    match = re.fullmatch(r'invoice-payment-status:([1-9][0-9]*):v([1-9][0-9]*):[0-9a-f]{64}', event_key or '')
    if match is None:
        return None
    change = InvoicePaymentStatusChange.objects.select_related('invoice').filter(pk=int(match[1])).first()
    if change is None or _status_key(change) != event_key:
        return None
    invoice = change.invoice
    if (invoice.request_key is not None or invoice.version != change.invoice_version
            or invoice.status != change.next_status or invoice.voided_at is not None
            or invoice.payment_status_changes.order_by('-pk').values_list('pk', flat=True).first() != change.pk
            or status_fingerprint(change, invoice) != change.source_fingerprint):
        return None
    return change


def _can_view(user, source, kind):
    if not active_finance_user(user):
        return False
    invoice = source.invoice
    if invoice.user_id == user.pk:
        from worker_finance.invoice_bridge import can_access_cancellation_invoice
        return can_access_cancellation_invoice(invoice, user)
    if kind == PAYMENT_KIND:
        return _received_version_visible(user, invoice, source.invoice_version)
    return (not invoice.external and invoice.pharmacy_id is not None
            and invoice_queryset_for_user(user).filter(pk=invoice.pk).exists())


def _current_receipt(*, kind, event_key, user_id):
    source = _payment_source(event_key) if kind == PAYMENT_KIND else _status_source(event_key) if kind == STATUS_KIND else None
    if source is None:
        return None
    user = get_user_model().objects.filter(pk=user_id, is_active=True).first()
    return source if _can_view(user, source, kind) else None


def authorize_invoice_payment_alert(event):
    return (event.action_url == ACTION_URL
            and _current_receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id) is not None)


def invoice_payment_content(*, kind, event_key, user_id):
    source = _current_receipt(kind=kind, event_key=event_key, user_id=user_id)
    if source is None:
        return None
    invoice = source.invoice
    number = f"{'SUP' if invoice.kind == 'super_request' else 'INV'}-{invoice.pk:06d}"
    if kind == PAYMENT_KIND:
        destination = ' to the super fund' if invoice.kind == 'super_request' else ''
        reference = f' Reference: {source.reference}.' if source.reference else ''
        return (f'A payment{destination} of AUD {source.amount:.2f} was recorded for {number}, '
                f'version {source.invoice_version}, dated {source.date.isoformat()}.{reference}')
    labels = {'sent': 'unpaid (sent)', 'paid': 'paid'}
    return (f'Invoice {number}, version {source.invoice_version}: payment status changed '
            f'from {labels[source.previous_status]} to {labels[source.next_status]}.')


def _recipients(source, kind):
    invoice = source.invoice
    ids = {invoice.user_id}
    if invoice.pharmacy_id and (not invoice.external
            or (invoice.source_snapshot or {}).get('source') == 'BOOKING_CANCELLATION'):
        pharmacy = invoice.pharmacy
        owner_id = getattr(getattr(pharmacy, 'owner', None), 'user_id', None)
        if owner_id:
            ids.add(owner_id)
        ids.update(PharmacyAdmin.objects.filter(pharmacy=pharmacy, is_active=True).values_list('user_id', flat=True))
        if pharmacy.organization_id:
            ids.update(OrganizationMembership.objects.filter(organization_id=pharmacy.organization_id)
                       .values_list('user_id', flat=True))
    return [user.pk for user in get_user_model().objects.filter(pk__in=ids, is_active=True)
            if _can_view(user, source, kind)]


def record_payment_alert(*, payment, **kwargs):
    from notifications.alerts import emit_financial_alert

    source = _payment_source(_payment_key(payment))
    if source is None:
        raise ValueError('The payment notice no longer matches its recorded invoice revision.')
    emit_financial_alert(event_key=_payment_key(source), kind=PAYMENT_KIND,
                         recipient_ids=_recipients(source, PAYMENT_KIND), action_url=ACTION_URL)


def record_payment_status_alert(*, change, **kwargs):
    from notifications.alerts import emit_financial_alert

    source = _status_source(_status_key(change))
    if source is None:
        raise ValueError('The payment status notice no longer matches its invoice transition.')
    emit_financial_alert(event_key=_status_key(source), kind=STATUS_KIND,
                         recipient_ids=_recipients(source, STATUS_KIND), action_url=ACTION_URL)
