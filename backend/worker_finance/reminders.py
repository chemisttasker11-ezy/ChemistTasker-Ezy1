"""Invoice reminders use the canonical invoice, revision and delivery protocol.

One automatic reminder follows confirmed provider acceptance by four days.
An issuer can explicitly send another reminder with an optional note. A durable
request receipt prevents retries or concurrent workers sending the same intent.
"""
from datetime import timedelta
from decimal import Decimal
import logging

from django.apps import apps
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.fields import EmailField

from .delivery import begin_delivery, delivery_uncertain, finish_delivery, preparation_failed
from .models import Delivery


logger = logging.getLogger(__name__)
Invoice = apps.get_model('invoicing', 'Invoice')
AUTOMATIC_DELAY = timedelta(days=4)
MAX_NOTE_LENGTH = 2000


def reminder_facts(invoice, version):
    if invoice.version != version or invoice.voided_at or invoice.status == 'paid':
        raise ValidationError('The invoice changed or is settled. Reload it before sending a reminder.')
    original = invoice.deliveries.filter(purpose='invoice', version=version, status='sent').first()
    legacy_sent = invoice.status == 'sent' and (invoice.request_key is None or (invoice.legacy_snapshot and invoice.version == 1))
    if not original and not legacy_sent:
        raise ValidationError('Send this saved invoice successfully before sending a reminder.')
    paid = invoice.payments.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    total = Decimal(str(invoice.calculation.get('payable', invoice.total)))
    if total - paid <= 0:
        raise ValidationError('This invoice has no outstanding balance.')
    recipient = (invoice.payload.get('customer', {}).get('email') if invoice.request_key else invoice.bill_to_email) or ''
    recipient = recipient.strip()
    EmailField().run_validation(recipient)
    return original, recipient


def reminder_is_current(invoice, delivery):
    """Recheck under the invoice lock immediately before committed SMTP claim."""
    try:
        from .cancellation_access import can_access_cancellation_invoice, cancellation_invoice_publishable
        _original, recipient = reminder_facts(invoice, delivery.version)
        return (recipient == delivery.recipient and invoice.user.is_active
                and invoice.user.role != 'EXPLORER' and can_access_cancellation_invoice(invoice, invoice.user)
                and cancellation_invoice_publishable(invoice))
    except ValidationError:
        return False


def reserve_reminder(*, invoice_id, version, request_key, note='', owner=None, automatic=False, now=None):
    now = now or timezone.now()
    note = note.strip()
    if len(note) > MAX_NOTE_LENGTH:
        raise ValidationError({'note': 'Keep the note to 2000 characters or fewer.'})
    with transaction.atomic():
        from .cancellation_access import lock_cancellation_issuer, require_cancellation_invoice_access, cancellation_invoice_publishable
        lock_cancellation_issuer(invoice_id)
        invoices = Invoice.objects.select_for_update()
        if owner is not None:
            invoices = invoices.filter(user=owner)
        invoice = get_object_or_404(invoices, pk=invoice_id)
        require_cancellation_invoice_access(invoice, owner or invoice.user)
        if not cancellation_invoice_publishable(invoice):
            raise ValidationError('The cancellation fee requires review before a reminder can be sent.')
        if not invoice.user.is_active or invoice.user.role == 'EXPLORER':
            raise ValidationError('The issuer cannot send invoice reminders from this account.')
        key = f'automatic-four-day:{version}' if automatic else str(request_key)
        previous = Delivery.objects.filter(invoice=invoice, purpose='reminder', request_key=key).first()
        if previous:
            if previous.version != version or previous.note != note:
                raise ValidationError('This reminder request was already used with different details.')
            if previous.status != 'failed':
                return previous, False
        if Delivery.objects.filter(invoice=invoice, purpose='reminder',
                                   status__in=('preparing', 'sending', 'uncertain')).exists():
            raise ValidationError('Another reminder is pending or its acceptance is uncertain. Check its delivery status first.')
        original, recipient = reminder_facts(invoice, version)
        if automatic and (not original or not original.sent_at or original.sent_at + AUTOMATIC_DELAY > now):
            raise ValidationError('The automatic reminder is not due yet.')
        if previous:
            previous.delete()  # a new attempt ID fences any delayed prior task
        return Delivery.objects.create(invoice=invoice, version=version, purpose='reminder',
                                       request_key=key, recipient=recipient, note=note), True


def deliver_reminder(delivery_id):
    """No retry after uncertain SMTP acceptance; same durable claim as Send."""
    delivery = Delivery.objects.select_related('invoice__user').filter(pk=delivery_id, purpose='reminder').first()
    if not delivery or delivery.status != 'preparing':
        return delivery.status if delivery else 'cancelled'
    invoice = delivery.invoice
    try:
        reminder_facts(invoice, delivery.version)
        if invoice.request_key:
            from .documents import render_document_pdf
            from .services import serialize_record, serialize_revision
            revision = invoice.revisions.filter(version=delivery.version).first()
            document = serialize_revision(invoice, revision) if revision else serialize_record(invoice)
            attachment = render_document_pdf(document)
            number = document['number']
            issuer = document['payload'].get('issuer_name') or invoice.user.get_full_name()
        else:
            from invoicing.services import render_invoice_to_pdf
            attachment = render_invoice_to_pdf(invoice)
            number = f'INV-{invoice.pk:06d}'
            issuer = f'{invoice.issuer_first_name} {invoice.issuer_last_name}'.strip()
        body = f'Please review the attached invoice {number}. If you have already paid, please mark it as paid in ChemistTasker or let the sender know.'
        if delivery.note:
            body += f'\n\nNote from {issuer or "the sender"}:\n{delivery.note}'
        message = EmailMessage(subject=f'Reminder: {number} from {issuer or "ChemistTasker"}',
                               body=body, to=[delivery.recipient], reply_to=[invoice.user.email],
                               connection=get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 30) or 30))
        message.attach(f'{number}.pdf', attachment, 'application/pdf')
        message.message()
    except ValidationError:
        Delivery.objects.filter(pk=delivery_id, status='preparing').update(status='cancelled')
        return 'cancelled'
    except Exception:
        preparation_failed(delivery_id)
        logger.exception('Invoice reminder preparation failed for delivery %s', delivery_id)
        return 'failed'
    try:
        claimed, _ = begin_delivery(delivery_id)
    except RuntimeError:
        preparation_failed(delivery_id)
        return 'failed'
    if not claimed:
        return Delivery.objects.filter(pk=delivery_id).values_list('status', flat=True).first() or 'cancelled'
    try:
        if message.send(fail_silently=False) != 1 or not finish_delivery(delivery_id):
            raise RuntimeError('Mail provider acceptance was not recorded')
    except Exception:
        logger.exception('Invoice reminder acceptance is uncertain for delivery %s', delivery_id)
        try:
            delivery_uncertain(delivery_id)
        except Exception:
            logger.exception('Could not record uncertain reminder; durable sending claim remains fenced')
        return 'uncertain'
    return 'sent'


def reminder_response(delivery, created):
    outcome = deliver_reminder(delivery.pk) if created else delivery.status
    detail = {
        'sent': 'Reminder accepted by the email provider; inbox delivery is not guaranteed.',
        'preparing': 'This reminder is already being prepared. Refresh to check its status.',
        'sending': 'This reminder is already being sent. Refresh to check its status.',
        'uncertain': 'Email acceptance is uncertain. Check with your email provider before sending another reminder.',
        'failed': 'Reminder preparation failed. No email was attempted. You can retry this request.',
        'cancelled': 'The invoice changed or is settled. Refresh before sending a reminder.',
    }.get(outcome, 'Refresh to check this reminder status.')
    return {'detail': detail, 'delivery_id': delivery.pk, 'status': outcome}, (503 if outcome in ('failed', 'uncertain') else 409 if outcome == 'cancelled' else 200)
