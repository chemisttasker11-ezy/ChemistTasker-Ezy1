"""Approved four-day/manual reminders through real invoice, HTTP and SMTP paths."""
from datetime import timedelta
from email import policy
from email.parser import BytesParser
from queue import Queue
from threading import Barrier, Thread
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

import fitz
from django.core import mail
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from invoicing.models import Invoice
from invoicing.test_delivery import _InvoiceDeliveryFixture
from testing.smtp_capture import CapturedSMTP
from worker_finance.models import Delivery
from worker_finance.reminders import deliver_reminder, reserve_reminder
from worker_finance.services import save_draft, serialize_record
from worker_finance.tasks import send_due_invoice_reminders


class ReminderFixture:
    def setUp(self):
        super().setUp()
        self.worker = make_user('OTHER_STAFF')
        self.client = client_for(self.worker)
        self.invoice = _InvoiceDeliveryFixture.finance_record(self)
        self.invoice.status = 'sent'
        self.invoice.save(update_fields=['status'])
        self.invoice.revisions.update(invoice_status='sent')
        self.original = Delivery.objects.create(invoice=self.invoice, version=1,
            status='sent', recipient='managed@example.invalid', sent_at=timezone.now())
        self.url = f'/api/v1/finance/invoices/{self.invoice.pk}/remind/'
        self.request_key = str(uuid4())

    def remind(self, **changes):
        return self.client.post(self.url, {'version': 1, 'request_key': self.request_key,
            'confirmed': True, 'note': 'Please contact me if anything needs correcting.', **changes}, format='json')

    def reserve(self, **changes):
        return reserve_reminder(invoice_id=self.invoice.pk, version=1,
            request_key=self.request_key, owner=self.worker, **changes)

    def mark_paid(self):
        response = self.client.post(f'/api/v1/finance/invoices/{self.invoice.pk}/mark-paid/',
                                   {'version': 1}, format='json')
        self.assertEqual(response.status_code, 200, response.content)


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class InvoiceReminderTests(ReminderFixture, TransactionTestCase):
    def test_manual_reminder_is_available_immediately_with_note_and_actual_invoice_pdf(self):
        response = self.remind()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data['status'], 'sent')
        self.assertIn('no-store', response['Cache-Control'])
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ['managed@example.invalid'])
        self.assertEqual(message.reply_to, [self.worker.email])
        self.assertIn('Please contact me', message.body)
        name, payload, mime = message.attachments[0]
        self.assertEqual((name, mime), (f'INV-{self.invoice.pk:06d}.pdf', 'application/pdf'))
        with fitz.open(stream=payload, filetype='pdf') as document:
            text = '\n'.join(page.get_text() for page in document)
        self.assertIn('150.00', text)
        self.assertIn('Managed services', text)
        self.original.refresh_from_db()
        self.assertEqual(self.original.status, 'sent')
        self.assertEqual(serialize_record(self.invoice)['delivery_status'], 'sent')

    def test_same_request_replay_is_one_email_and_different_note_is_rejected(self):
        self.assertEqual(self.remind().status_code, 200)
        self.assertEqual(self.remind().status_code, 200)
        self.assertEqual(self.remind(note='Different note').status_code, 400)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(Delivery.objects.filter(invoice=self.invoice, purpose='reminder').count(), 1)

    def test_manual_note_is_optional_and_recipient_cannot_be_overridden(self):
        response = self.remind(note='', recipient='attacker@example.invalid')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(mail.outbox[0].to, ['managed@example.invalid'])
        self.assertNotIn('Note from', mail.outbox[0].body)

    def test_missing_confirmation_invalid_key_and_oversized_note_create_nothing(self):
        for changes in ({'confirmed': False}, {'request_key': 'invalid'}, {'note': 'n' * 2001}):
            with self.subTest(changes=tuple(changes)):
                response = self.remind(**changes)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn('no-store', response['Cache-Control'])
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())

    def test_foreign_issuer_and_explorer_cannot_send_reminders(self):
        self.client = client_for(make_user('OTHER_STAFF'))
        self.assertEqual(self.remind().status_code, 404)
        self.client = client_for(make_user('EXPLORER'))
        self.assertEqual(self.remind().status_code, 403)
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())

    def test_paid_and_void_invoices_cannot_be_reminded(self):
        self.mark_paid()
        self.assertEqual(self.remind().status_code, 400)
        self.invoice.refresh_from_db()
        self.invoice.status = 'sent'
        self.invoice.voided_at = timezone.now()
        self.invoice.save(update_fields=['status', 'voided_at'])
        self.assertEqual(self.remind().status_code, 400)
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())

    def test_new_unsent_revision_cannot_be_published_by_reminder(self):
        payload = dict(self.invoice.payload, version=1)
        payload['lines'] = [dict(payload['lines'][0], quantity='3.00')]
        revised = save_draft(self.worker, payload, self.invoice.pk)
        self.assertEqual(revised.version, 2)
        self.assertEqual(self.remind().status_code, 400)
        self.assertEqual(self.remind(version=2).status_code, 400)
        revised.refresh_from_db()
        self.assertEqual(revised.status, 'draft')
        self.assertEqual(revised.revisions.get(version=2).invoice_status, 'draft')
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())

    def test_payment_while_pdf_is_prepared_cancels_before_smtp_claim(self):
        from notifications.models import AlertEvent
        from worker_finance.documents import render_document_pdf
        def render_then_pay(document):
            pdf = render_document_pdf(document)
            self.mark_paid()
            return pdf
        with patch('worker_finance.documents.render_document_pdf', side_effect=render_then_pay):
            response = self.remind()
        self.assertEqual(response.status_code, 409, response.content)
        # Mark-paid sends its mandatory financial receipt to the issuer. The
        # cancelled reminder must send neither its customer email nor its PDF.
        receipt = AlertEvent.objects.get(user=self.worker, kind='invoice_payment_recorded')
        self.assertEqual(receipt.email_status, 'sent')
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual((message.subject, message.recipients(), message.attachments),
                         (receipt.notification.title, [self.worker.email], []))
        self.assertIn(f'INV-{self.invoice.pk:06d}', message.body)
        self.assertEqual(Delivery.objects.get(purpose='reminder').status, 'cancelled')
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.status, 'paid')

    def test_void_after_reservation_cancels_without_a_stuck_preparing_receipt(self):
        delivery, _ = self.reserve()
        Invoice.objects.filter(pk=self.invoice.pk).update(voided_at=timezone.now())
        self.assertEqual(deliver_reminder(delivery.pk), 'cancelled')
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, 'cancelled')

    def test_definite_preparation_failure_retries_once_with_new_attempt_identity(self):
        with patch('worker_finance.documents.render_document_pdf', side_effect=RuntimeError('PDF unavailable')), \
                patch('django.core.mail.EmailMessage.send') as smtp:
            self.assertEqual(self.remind().status_code, 503)
        smtp.assert_not_called()
        first = Delivery.objects.get(purpose='reminder')
        self.assertEqual(first.status, 'failed')
        self.assertEqual(self.remind().status_code, 200)
        replacement = Delivery.objects.get(purpose='reminder')
        self.assertNotEqual(first.pk, replacement.pk)
        self.assertEqual(deliver_reminder(first.pk), 'cancelled')
        self.assertEqual(len(mail.outbox), 1)

    def test_outer_atomic_does_not_allow_an_uncommitted_smtp_claim(self):
        with transaction.atomic(), patch('django.core.mail.EmailMessage.send') as smtp:
            response = self.remind()
        self.assertEqual(response.status_code, 503, response.content)
        smtp.assert_not_called()
        self.assertEqual(Delivery.objects.get(purpose='reminder').status, 'failed')

    def test_automatic_reminder_is_exactly_four_days_after_acceptance_and_only_once(self):
        sent = self.original.sent_at
        with patch('worker_finance.tasks.timezone.now', return_value=sent + timedelta(days=4) - timedelta(seconds=1)):
            self.assertEqual(send_due_invoice_reminders()['sent'], 0)
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())
        with patch('worker_finance.tasks.timezone.now', return_value=sent + timedelta(days=4)):
            self.assertEqual(send_due_invoice_reminders()['sent'], 1)
            self.assertEqual(send_due_invoice_reminders()['sent'], 0)
        self.assertEqual(len(mail.outbox), 1)
        automatic = Delivery.objects.get(purpose='reminder')
        self.assertEqual(automatic.request_key, 'automatic-four-day:1')
        self.assertEqual(self.remind().status_code, 200)
        self.assertEqual(len(mail.outbox), 2)

    def test_automatic_reminder_skips_paid_inactive_and_unsent_records(self):
        self.original.sent_at -= timedelta(days=5)
        self.original.save(update_fields=['sent_at'])
        self.worker.is_active = False
        self.worker.save(update_fields=['is_active'])
        self.assertEqual(send_due_invoice_reminders()['sent'], 0)
        self.worker.is_active = True
        self.worker.save(update_fields=['is_active'])
        self.mark_paid()
        self.assertEqual(send_due_invoice_reminders()['sent'], 0)
        self.assertFalse(Delivery.objects.filter(purpose='reminder').exists())

    def test_original_uniqueness_and_reminder_request_uniqueness_remain_database_enforced(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Delivery.objects.create(invoice=self.invoice, version=1, recipient='managed@example.invalid')
        reminder, _ = self.reserve()
        with self.assertRaises(IntegrityError), transaction.atomic():
            Delivery.objects.create(invoice=self.invoice, version=1, purpose='reminder',
                                    request_key=reminder.request_key, recipient=reminder.recipient)

    def test_unadopted_legacy_sent_invoice_uses_canonical_pdf_without_adoption(self):
        legacy = _InvoiceDeliveryFixture.create_legacy_invoice(self)
        legacy.status = 'sent'
        legacy.save(update_fields=['status'])
        self.url = f'/api/v1/finance/invoices/{legacy.pk}/remind/'
        response = self.remind(note='Legacy reminder')
        self.assertEqual(response.status_code, 200, response.content)
        legacy.refresh_from_db()
        self.assertIsNone(legacy.request_key)
        self.assertEqual(mail.outbox[0].to, ['accounts@example.invalid'])
        with fitz.open(stream=mail.outbox[0].attachments[0][1], filetype='pdf') as document:
            text = '\n'.join(page.get_text() for page in document)
            self.assertIn('Legacy Customer', text)
            self.assertIn('150.00', text)


@override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend', EMAIL_HOST='127.0.0.1',
    EMAIL_HOST_USER='', EMAIL_HOST_PASSWORD='', EMAIL_USE_TLS=False, EMAIL_USE_SSL=False, EMAIL_TIMEOUT=3)
class InvoiceReminderSMTPTests(ReminderFixture, TransactionTestCase):
    def test_actual_smtp_mime_pdf_note_and_retry_receipt(self):
        with CapturedSMTP() as smtp, override_settings(EMAIL_PORT=smtp.port):
            self.assertEqual(self.remind().status_code, 200)
            self.assertEqual(self.remind().status_code, 200)
            self.assertEqual(len(smtp.messages), 1)
        message = BytesParser(policy=policy.default).parsebytes(smtp.messages[0])
        self.assertEqual(message['To'], 'managed@example.invalid')
        self.assertIn('Please contact me', message.get_body(preferencelist=('plain',)).get_content())
        [attachment] = list(message.iter_attachments())
        self.assertEqual(attachment.get_content_type(), 'application/pdf')
        with fitz.open(stream=attachment.get_payload(decode=True), filetype='pdf') as document:
            self.assertIn('150.00', '\n'.join(page.get_text() for page in document))

    def test_real_lost_ack_blocks_same_intent_new_intent_and_scheduler_without_downgrading_invoice(self):
        with CapturedSMTP('lost_ack') as smtp, override_settings(EMAIL_PORT=smtp.port):
            first = self.remind()
            self.assertEqual(first.status_code, 503, first.content)
            self.assertEqual(first.data['status'], 'uncertain')
            self.assertEqual(self.remind().status_code, 503)
            self.assertEqual(self.remind(request_key=str(uuid4())).status_code, 400)
            with patch('worker_finance.tasks.timezone.now', return_value=self.original.sent_at + timedelta(days=5)):
                self.assertEqual(send_due_invoice_reminders()['sent'], 0)
            self.assertEqual(len(smtp.messages), 1)
        self.original.refresh_from_db()
        self.invoice.refresh_from_db()
        self.assertEqual((self.original.status, self.invoice.status), ('sent', 'sent'))


@skipUnless(connection.vendor == 'postgresql', 'Requires migrated PostgreSQL independent row locks.')
@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class InvoiceReminderConcurrencyTests(ReminderFixture, TransactionTestCase):
    def test_concurrent_manual_and_scheduler_reservations_only_allow_one_pending_intent(self):
        self.original.sent_at -= timedelta(days=5)
        self.original.save(update_fields=['sent_at'])
        start = Barrier(2)
        outcomes = Queue()
        def reserve(automatic):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5s'")
                    cursor.execute("SET statement_timeout = '8s'")
                start.wait(5)
                receipt, created = reserve_reminder(invoice_id=self.invoice.pk, version=1,
                    request_key=self.request_key, automatic=automatic)
                outcomes.put(('reserved', receipt.pk, created))
            except Exception as exc:
                outcomes.put((type(exc).__name__, str(exc)))
            finally:
                connection.close()
        workers = [Thread(target=reserve, args=(auto,), daemon=True) for auto in (True, False)]
        for worker in workers: worker.start()
        for worker in workers: worker.join(12)
        self.assertTrue(all(not worker.is_alive() for worker in workers))
        results = [outcomes.get(timeout=2), outcomes.get(timeout=2)]
        self.assertEqual(sorted(result[0] for result in results), ['ValidationError', 'reserved'], results)
        self.assertEqual(Delivery.objects.filter(purpose='reminder').count(), 1)

    def test_two_concurrent_retries_share_one_receipt(self):
        start = Barrier(2)
        outcomes = Queue()
        def reserve():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5s'")
                    cursor.execute("SET statement_timeout = '8s'")
                start.wait(5)
                receipt, created = self.reserve()
                outcomes.put((receipt.pk, created))
            except Exception as exc:
                outcomes.put(('error', repr(exc)))
            finally:
                connection.close()
        workers = [Thread(target=reserve, daemon=True) for _ in range(2)]
        for worker in workers: worker.start()
        for worker in workers: worker.join(12)
        self.assertTrue(all(not worker.is_alive() for worker in workers))
        results = [outcomes.get(timeout=2), outcomes.get(timeout=2)]
        self.assertEqual(len({result[0] for result in results}), 1, results)
        self.assertEqual(sorted(result[1] for result in results), [False, True], results)
        self.assertEqual(Delivery.objects.filter(purpose='reminder').count(), 1)
