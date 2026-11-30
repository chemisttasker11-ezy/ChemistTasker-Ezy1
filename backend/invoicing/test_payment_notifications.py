"""Invoice payment receipts: exact source, current private access and replay."""
from copy import deepcopy
from decimal import Decimal
from uuid import uuid4
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from invoicing import payment_notifications as notices
from invoicing.models import Invoice, InvoiceLineItem, InvoicePaymentStatusChange
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import _deliver_notification, notification_is_authorized
from organizations.models import PharmacyAdmin
from worker_finance.models import Customer, Delivery, InvoiceRevision, Payment
from worker_finance.services import record_payment, save_draft


class InvoiceNoticeFixture:
    def setUp(self):
        super().setUp()
        self.worker = make_user('PHARMACIST')
        self.owner, self.pharmacy = make_owner_with_pharmacy('Invoice notice pharmacy')
        self.manager = make_user('PHARMACIST')
        self.grant = PharmacyAdmin.objects.create(user=self.manager, pharmacy=self.pharmacy,
            is_active=True, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.today = timezone.localdate()
        self.queue = patch('notifications.alerts.queue_alert_email').start()
        self.push = patch('notifications.alerts.deliver_created_notification').start()
        self.addCleanup(patch.stopall)

    def invoice(self, *, published=True, **changes):
        values = dict(user=self.worker, pharmacy=self.pharmacy, source='internal', external=False,
            request_key=uuid4(), status='sent', payload={'invoice_date': self.today.isoformat()},
            calculation={'payable': '1100.00', 'gst': '100.00', 'sales_gross': '1100.00'})
        values.update(changes)
        invoice = Invoice.objects.create(**values)
        if published:
            Delivery.objects.create(invoice=invoice, version=invoice.version, status='sent',
                                    recipient=self.owner.email, sent_at=timezone.now())
        return invoice

    def legacy(self, **changes):
        values = dict(user=self.worker, pharmacy=self.pharmacy, source='internal', external=False,
                      status='sent', invoice_date=self.today, total='110.00', subtotal='100.00', gst_amount='10.00')
        values.update(changes)
        invoice = Invoice.objects.create(**values)
        InvoiceLineItem.objects.create(invoice=invoice, description='Private professional service',
            category_code='ProfessionalServices', quantity='1', unit='Hours', unit_price='100.00',
            total='100.00', super_applicable=False)
        return invoice

    def receipt(self, invoice, *, amount='440.00', actor=None, request_key=None):
        return record_payment(invoice.user, invoice.pk, {'date': self.today, 'amount': Decimal(amount),
            'request_key': request_key or uuid4(), 'reference': 'Bank receipt'}, actor=actor)

    def change(self, invoice, actor, status):
        return client_for(actor).patch(f'/api/v1/invoices/{invoice.pk}/', {'status': status}, format='json')

    def saved_external(self):
        customer = Customer.objects.create(owner=self.worker, name='Private customer', email='accounts@example.test')
        data = {'request_key': uuid4(), 'customer_id': customer.pk,
                'invoice_date': self.today.isoformat(), 'due_date': self.today.isoformat(),
                'issuer_name': 'Invoice worker', 'issuer_abn': '51824753556',
                'gst_registered': True, 'price_mode': 'exclusive', 'super_mode': 'none',
                'super_rate': '12.00', 'lines': [{'description': 'Services', 'category_code': 'ProfessionalServices',
                'unit': 'Hours', 'quantity': '10.00', 'unit_price': '100.00', 'discount': '0.00',
                'tax_code': 'GST', 'super_eligible': False}]}
        return save_draft(self.worker, data), data


class InvoicePaymentNoticeContracts(InvoiceNoticeFixture, TestCase):
    def test_partial_and_remaining_payment_emit_mandatory_complete_notices_once(self):
        invoice = self.invoice()
        for user in (self.worker, self.owner, self.manager):
            AlertPreference.objects.create(user=user, category='money', app_enabled=False, email_enabled=False)
        key = uuid4()
        with self.captureOnCommitCallbacks(execute=True):
            self.receipt(invoice, request_key=key)
            self.receipt(invoice, request_key=key)
            path = f'/api/v1/finance/received-invoices/{invoice.pk}/mark-paid/'
            for _ in range(2):
                response = client_for(self.manager).post(path, {'version': 1}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(list(invoice.payments.order_by('id').values_list('amount', 'invoice_version')),
                         [(Decimal('440.00'), 1), (Decimal('660.00'), 1)])
        events = AlertEvent.objects.filter(kind=notices.PAYMENT_KIND)
        self.assertEqual(events.count(), 6)
        self.assertEqual(self.queue.call_count, 6)
        self.assertEqual(self.push.call_count, 6)
        self.assertEqual(set(events.values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk, self.manager.pk})
        self.assertEqual(set(events.values_list('email_status', flat=True)), {'pending'})
        self.assertFalse(Notification.objects.filter(payload__kind='invoice_paid').exists())
        for event in events.select_related('notification'):
            self.assertEqual(event.action_url, '/dashboard/alerts')
            self.assertTrue(event.notification.payload['important'])
            self.assertIn(f'INV-{invoice.pk:06d}', event.notification.body)
            self.assertIn('version 1', event.notification.body)
            self.assertIn(self.today.isoformat(), event.notification.body)
        self.assertEqual(sum('AUD 440.00' in event.notification.body for event in events), 3)
        self.assertEqual(sum('AUD 660.00' in event.notification.body for event in events), 3)

    def test_manager_mark_paid_on_sent_only_record_keeps_its_existing_review_path(self):
        invoice = self.invoice(published=False)
        response = client_for(self.manager).post(
            f'/api/v1/finance/received-invoices/{invoice.pk}/mark-paid/', {'version': 1}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        invoice.refresh_from_db()
        self.assertEqual((invoice.status, invoice.review_status), ('paid', 'APPROVED_FOR_PAYMENT'))
        self.assertEqual(AlertEvent.objects.filter(kind=notices.PAYMENT_KIND).count(), 3)

    def test_legacy_actual_transitions_have_distinct_audits_and_same_status_retries_do_not(self):
        invoice = self.legacy()
        for actor, status in ((self.worker, 'paid'), (self.owner, 'sent'), (self.manager, 'paid')):
            for _ in range(2):
                response = self.change(invoice, actor, status)
                self.assertEqual(response.status_code, 200, response.data)
        changes = list(invoice.payment_status_changes.order_by('pk'))
        self.assertEqual([(row.previous_status, row.next_status) for row in changes],
                         [('sent', 'paid'), ('paid', 'sent'), ('sent', 'paid')])
        self.assertEqual([row.actor_id for row in changes], [self.worker.pk, self.owner.pk, self.manager.pk])
        self.assertEqual(AlertEvent.objects.filter(kind=notices.STATUS_KIND).count(), 9)
        self.assertFalse(invoice.payments.exists())
        for change in changes:
            event = AlertEvent.objects.get(user=self.worker, event_key=notices._status_key(change))
            self.assertEqual(notices.authorize_invoice_payment_alert(event), change == changes[-1])
        self.assertIn('unpaid (sent) to paid', AlertEvent.objects.get(
            user=self.worker, event_key=notices._status_key(changes[-1])).notification.body)

    def test_draft_send_is_not_a_payment_status_notice_or_another_invoice_email(self):
        invoice = self.legacy(status='draft')
        response = self.change(invoice, self.worker, 'sent')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(InvoicePaymentStatusChange.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.queue.assert_not_called()

    def test_newer_unsent_revision_never_replaces_the_recorded_payment_source(self):
        invoice = self.invoice()
        self.receipt(invoice)
        payment = invoice.payments.get()
        event = AlertEvent.objects.get(user=self.manager, event_key=notices._payment_key(payment))
        old_payload = deepcopy(invoice.payload)
        Invoice.objects.filter(pk=invoice.pk).update(version=2, status='draft',
            payload={**old_payload, 'notes': 'PRIVATE UNSENT CORRECTION'},
            calculation={'payable': '3300.00', 'gst': '300.00', 'sales_gross': '3300.00'})
        self.assertTrue(notices.authorize_invoice_payment_alert(event))
        body = notices.invoice_payment_content(kind=event.kind, event_key=event.event_key, user_id=self.manager.pk)
        self.assertIn('AUD 440.00', body)
        self.assertIn('version 1', body)
        self.assertNotIn('PRIVATE UNSENT', body)
        response = client_for(self.manager).get(f'/api/v1/finance/received-invoices/{invoice.pk}/revisions/1/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['version'], 1)

    def test_payment_revision_and_current_source_mutations_fail_closed(self):
        invoice = self.invoice()
        self.receipt(invoice)
        payment = invoice.payments.get()
        event = AlertEvent.objects.get(user=self.worker, event_key=notices._payment_key(payment))
        Payment.objects.filter(pk=payment.pk).update(amount='441.00')
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        Payment.objects.filter(pk=payment.pk).update(amount='440.00')
        InvoiceRevision.objects.filter(invoice=invoice, version=1).update(calculation={'payable': '9999.00'})
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        InvoiceRevision.objects.filter(invoice=invoice, version=1).update(calculation=invoice.calculation)
        self.assertTrue(notices.authorize_invoice_payment_alert(event))
        Invoice.objects.filter(pk=invoice.pk).update(payload={'invoice_date': self.today.isoformat(), 'notes': 'changed'})
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        self.assertIsNone(notices.invoice_payment_content(kind=event.kind, event_key=event.event_key, user_id=self.worker.pk))
        with patch('notifications.alerts.send_mail') as mail:
            deliver_alert_email(event.pk)
        mail.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')

    def test_legacy_document_edit_revokes_old_status_receipt_without_rebinding_it(self):
        invoice = self.legacy()
        self.assertEqual(self.change(invoice, self.worker, 'paid').status_code, 200)
        change = invoice.payment_status_changes.get()
        event = AlertEvent.objects.get(user=self.worker, event_key=notices._status_key(change))
        response = client_for(self.worker).patch(f'/api/v1/invoices/{invoice.pk}/',
                                                {'bill_to_email': 'new@example.test'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        change.refresh_from_db()
        self.assertEqual(invoice.payment_status_changes.count(), 1)
        self.assertEqual(event.event_key, notices._status_key(change))

    def test_revoked_manager_cannot_read_count_mark_read_push_or_email_private_notice(self):
        invoice = self.invoice()
        self.receipt(invoice)
        event = AlertEvent.objects.get(user=self.manager, kind=notices.PAYMENT_KIND)
        notification = event.notification
        PharmacyAdmin.objects.filter(pk=self.grant.pk).update(is_active=False)
        for path in ('alerts', 'notifications'):
            client = client_for(self.manager)
            listed = client.get(f'/api/v1/{path}/')
            self.assertEqual(listed.status_code, 200, listed.data)
            self.assertEqual(listed.data['count'], 0)
            self.assertEqual(client.get(f'/api/v1/{path}/{notification.pk}/').status_code, 404)
            marked = client.post(f'/api/v1/{path}/mark-read/', {'ids': [notification.pk]}, format='json')
            self.assertEqual(marked.status_code, 200, marked.data)
            self.assertEqual(marked.data['marked'], 0)
        with patch('notifications.services._broadcast') as broadcast, patch('notifications.services._send_expo_push') as push:
            _deliver_notification(notification)
        broadcast.assert_not_called()
        push.assert_not_called()
        with patch('notifications.alerts.send_mail') as mail:
            deliver_alert_email(event.pk)
        mail.assert_not_called()
        notification.refresh_from_db()
        self.assertIsNone(notification.read_at)
        self.assertFalse(notification_is_authorized(notification))

    def test_private_draft_and_external_payment_do_not_fan_out_to_pharmacy(self):
        for changes in ({'status': 'draft'}, {'external': True, 'source': 'external'}):
            invoice = self.invoice(published=False, **changes)
            self.receipt(invoice)
            event_key = notices._payment_key(invoice.payments.get())
            self.assertEqual(list(AlertEvent.objects.filter(event_key=event_key).values_list('user_id', flat=True)),
                             [self.worker.pk])

    def test_reused_key_cannot_change_details_and_historical_payment_is_not_guessed(self):
        invoice = self.invoice()
        key = uuid4()
        self.receipt(invoice, request_key=key)
        with self.assertRaises(ValidationError):
            self.receipt(invoice, request_key=key, amount='441.00')
        self.assertEqual(invoice.payments.count(), 1)
        self.assertEqual(AlertEvent.objects.count(), 3)
        old = self.invoice()
        key = uuid4()
        Payment.objects.create(invoice=old, request_key=key, date=self.today, amount='440.00',
                               gst='40.00', sales='440.00', reference='Bank receipt')
        self.receipt(old, request_key=key)
        self.assertIsNone(old.payments.get().invoice_version)
        self.assertEqual(AlertEvent.objects.count(), 3)

    def test_inactive_or_unscoped_actor_cannot_record_payment(self):
        invoice = self.invoice()
        PharmacyAdmin.objects.filter(pk=self.grant.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            self.receipt(invoice, actor=self.manager)
        type(self.worker).objects.filter(pk=self.worker.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            self.receipt(invoice)
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_receipt_persistence_failure_rolls_back_money_and_legacy_status(self):
        invoice = self.invoice()
        with patch('notifications.alerts.Notification.objects.create', side_effect=RuntimeError('receipt failed')):
            with self.assertRaisesMessage(RuntimeError, 'receipt failed'):
                self.receipt(invoice, amount='1100.00')
        invoice.refresh_from_db()
        self.assertEqual(invoice.status, 'sent')
        self.assertFalse(invoice.payments.exists())
        self.assertFalse(invoice.revisions.exists())
        legacy = self.legacy()
        with patch('notifications.alerts.Notification.objects.create', side_effect=RuntimeError('status receipt failed')):
            with self.assertRaisesMessage(RuntimeError, 'status receipt failed'):
                self.change(legacy, self.worker, 'paid')
        legacy.refresh_from_db()
        self.assertEqual(legacy.status, 'sent')
        self.assertFalse(legacy.payment_status_changes.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_inconsistent_existing_revision_is_not_rewritten_to_bind_a_new_payment(self):
        invoice = self.invoice()
        revision = InvoiceRevision.objects.create(invoice=invoice, version=1,
            payload=invoice.payload, calculation={'payable': '9999.00'})
        with self.assertRaises(ValidationError):
            self.receipt(invoice)
        revision.refresh_from_db()
        self.assertEqual(revision.calculation, {'payable': '9999.00'})
        self.assertFalse(invoice.payments.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_email_has_recorded_details_and_retries_never_resend_or_attach_invoice(self):
        invoice = self.invoice()
        self.receipt(invoice)
        event = AlertEvent.objects.get(user=self.worker, kind=notices.PAYMENT_KIND)
        with patch('notifications.alerts.send_mail', return_value=1) as mail, patch('worker_finance.documents.render_pdf') as pdf:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        mail.assert_called_once()
        pdf.assert_not_called()
        self.assertIn('AUD 440.00', mail.call_args.args[1])
        self.assertIn(f'INV-{invoice.pk:06d}, version 1', mail.call_args.args[1])
        self.assertIn('/dashboard/alerts', mail.call_args.args[1])
        self.assertEqual(mail.call_args.args[3], [self.worker.email])

    def test_wrong_kind_key_destination_or_recipient_never_authorizes(self):
        invoice = self.invoice()
        self.receipt(invoice)
        event = AlertEvent.objects.get(user=self.worker, kind=notices.PAYMENT_KIND)
        original = event.event_key
        event.event_key = original.replace(':v1:', ':v2:')
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        event.event_key = original
        event.action_url = '/dashboard/invoices'
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        event.action_url = notices.ACTION_URL
        event.kind = notices.STATUS_KIND
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
        event.kind = notices.PAYMENT_KIND
        event.user_id = make_user('PHARMACIST').pk
        self.assertFalse(notices.authorize_invoice_payment_alert(event))
