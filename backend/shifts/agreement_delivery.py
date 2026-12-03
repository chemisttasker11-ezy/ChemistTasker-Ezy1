"""Durable agreement email: retry preparation, fence uncertain SMTP outcomes."""
from datetime import timedelta
import logging
from uuid import uuid4

from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from shifts.agreement_documents import agreement_filename, render_agreement_pdf
from shifts.agreements import agreement_access, agreement_party
from shifts.engagement import shift_engagement_terms_version
from shifts.models import BookingAgreementDelivery, ShiftOffer


logger = logging.getLogger(__name__)
LEASE = timedelta(minutes=10)
MAX_ATTEMPTS = 5


def _readiness(delivery):
    offer = delivery.agreement.offer
    if delivery.recipient != delivery.user.email or not agreement_party(delivery.user, offer):
        return 'cancelled'
    if offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
        return 'pending'
    if offer.status != ShiftOffer.Status.ACCEPTED or not agreement_access(delivery.user, offer):
        return 'cancelled'
    if not offer.slot_assignments.filter(
        shift_id=offer.shift_id, user_id=offer.user_id, cover_released_at__isnull=True,
    ).exists():
        return 'cancelled'
    source = delivery.agreement.source_key
    if source.startswith('terms:') and source != f'terms:{shift_engagement_terms_version(offer.engagement_terms_snapshot)}':
        # A revised set of dates displaced this pre-confirmation version. Keep it
        # in agreement history; do not present it by email as the booked version.
        return 'cancelled'
    return 'ready'


def _defer(row, state, *, prepared=False):
    row.status = state
    row.claim = None
    row.retry_at = timezone.now() + timedelta(minutes=1) if state == 'pending' else None
    if prepared:
        row.attempts = max(row.attempts - 1, 0)
    row.save(update_fields=['status', 'claim', 'retry_at', 'attempts'])
    return state


def _rows():
    return BookingAgreementDelivery.objects.select_related('user', 'agreement__offer__shift__pharmacy')


def deliver_agreement(delivery_id):
    if not transaction.get_autocommit() and not transaction.get_connection().in_atomic_block:
        raise RuntimeError('Agreement email requires autocommit before its durable claim.')
    now, claim = timezone.now(), uuid4()
    with transaction.atomic(durable=True):
        row = _rows().select_for_update(of=('self',)).filter(pk=delivery_id).first()
        if not row or row.status not in ('pending', 'failed') or row.attempts >= MAX_ATTEMPTS:
            return row.status if row else 'cancelled'
        if row.retry_at and row.retry_at > now:
            return row.status
        readiness = _readiness(row)
        if readiness != 'ready':
            return _defer(row, readiness)
        row.status, row.claim, row.claimed_at = 'preparing', claim, now
        row.attempts += 1
        row.save(update_fields=['status', 'claim', 'claimed_at', 'attempts'])
    try:
        agreement = row.agreement
        pdf = render_agreement_pdf(agreement)
        message = EmailMessage(
            subject=f'Your agreed shift terms - booking {agreement.offer_id}',
            body=('Your version of the agreed shift terms is attached. This records the terms accepted by the parties; '
                  'check the current booking in ChemistTasker for confirmation, changes or cancellation. '
                  f'Agreement reference: {agreement.version}.'),
            to=[row.recipient], connection=get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 30) or 30),
        )
        message.attach(agreement_filename(agreement), pdf, 'application/pdf')
        message.message()  # validate before the committed SMTP claim
    except Exception:
        BookingAgreementDelivery.objects.filter(pk=delivery_id, claim=claim, status='preparing').update(
            status='failed', retry_at=timezone.now() + timedelta(minutes=5),
        )
        logger.exception('Agreement preparation failed for delivery %s', delivery_id)
        return 'failed'
    with transaction.atomic(durable=True):
        current = _rows().select_for_update(of=('self',)).filter(pk=delivery_id, claim=claim, status='preparing').first()
        if not current:
            return 'cancelled'
        readiness = _readiness(current)
        if readiness != 'ready':
            return _defer(current, readiness, prepared=True)
        current.status, current.claimed_at = 'sending', timezone.now()
        current.save(update_fields=['status', 'claimed_at'])
    try:
        if message.send(fail_silently=False) != 1:
            raise RuntimeError('Agreement email provider acceptance was not confirmed.')
        saved = BookingAgreementDelivery.objects.filter(pk=delivery_id, claim=claim, status='sending').update(
            status='sent', sent_at=timezone.now(),
        )
        if not saved:
            raise RuntimeError('Agreement email acceptance was not recorded.')
    except Exception:
        BookingAgreementDelivery.objects.filter(pk=delivery_id, claim=claim, status='sending').update(status='uncertain')
        logger.exception('Agreement email acceptance uncertain for delivery %s', delivery_id)
        return 'uncertain'
    return 'sent'


def deliver_pending_agreements(*, limit=50):
    now = timezone.now()
    # A process lost before SMTP can safely prepare again; a process lost after
    # the durable sending claim can never be retried automatically.
    BookingAgreementDelivery.objects.filter(status='preparing', claimed_at__lt=now - LEASE).update(status='pending', claim=None)
    BookingAgreementDelivery.objects.filter(status='sending', claimed_at__lt=now - LEASE).update(status='uncertain')
    ids = list(BookingAgreementDelivery.objects.filter(status__in=('pending', 'failed'), attempts__lt=MAX_ATTEMPTS)
               .exclude(agreement__offer__status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
               .filter(Q(retry_at__isnull=True) | Q(retry_at__lte=now)).order_by('pk').values_list('pk', flat=True)[:limit])
    return [deliver_agreement(pk) for pk in ids]
