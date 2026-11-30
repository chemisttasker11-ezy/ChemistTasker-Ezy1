"""Financial receipts use real provider handlers, current private access and PG locks."""
from decimal import Decimal
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.core import mail
from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from billing.models import FulfillmentCheckout, OwnerSubscription, ShiftPayment, SubscriptionPaymentReceipt
from billing.money_alerts import authorize_money_alert, record_payment_notice, record_subscription_payment
from billing.payment_events import handle_charge_refunded
from billing.subscription_events import handle_invoice_paid
from billing.test_f08_n2 import StripeObject
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from notifications.services import authorized_notifications, deliver_created_notification
from organizations.models import Organization
from shifts.models import Shift
from users.models import OrganizationMembership


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', STRIPE_WEBHOOK_SECRET='whsec-test-money')
class MoneyReceiptTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Money receipt pharmacy')
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', payment_status='PENDING')
        self.sub = OwnerSubscription.objects.create(owner=self.owner, billing_contact=self.owner,
            stripe_customer_id='cus_receipt', stripe_subscription_id='sub_receipt', status='active')
        self.enterContext(patch('notifications.alerts.queue_alert_email', side_effect=deliver_alert_email))
        self.enterContext(patch('notifications.services._broadcast'))
        self.enterContext(patch('notifications.services._send_expo_push'))

    def invoice(self, **changes):
        return StripeObject(id='in_receipt', customer='cus_receipt', subscription='sub_receipt',
            status='paid', currency='aud', amount_paid=3000, lines={'data': []}) | changes

    def provider(self):
        return StripeObject(id='sub_receipt', customer='cus_receipt', status='active', latest_invoice=self.invoice())

    def payment(self, **changes):
        defaults = dict(owner=self.owner, shift=self.shift, amount_aud=Decimal('30'),
            payment_type='fulfillment', payment_method='card', status='paid', paid_at=timezone.now(),
            stripe_payment_intent_id='pi_' + uuid4().hex)
        return ShiftPayment.objects.create(**(defaults | changes))

    def deliver(self, kind, obj, provider=None):
        event = StripeObject(id='evt_' + uuid4().hex, type=kind, data=StripeObject(object=obj))
        with self.captureOnCommitCallbacks(execute=True), \
                patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event), \
                patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider or self.provider()):
            response = client_for().post('/api/v1/billing/webhook/', b'{}', content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)

    def test_actual_paid_checkout_is_mandatory_and_retry_creates_one_receipt(self):
        AlertPreference.objects.create(user=self.owner, category='money', app_enabled=False, email_enabled=False)
        session = StripeObject(id='cs_money', mode='payment', payment_status='paid', amount_total=3000,
            currency='aud', payment_intent='pi_actual', metadata={'shift_id': str(self.shift.pk),
            'type': 'cancellation', 'owner_user_id': str(self.owner.pk)})
        self.deliver('checkout.session.completed', session)
        self.deliver('checkout.session.completed', session)
        event = AlertEvent.objects.get(kind='platform_payment_recorded')
        self.assertEqual(event.email_status, 'sent')
        self.assertIn('AUD 30.00', event.notification.body)
        self.assertIn('does not confirm', event.notification.body)
        self.assertIn('/dashboard/alerts', mail.outbox[0].body)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)

    def test_refund_cumulative_changes_are_not_replayed_or_mislabelled_full(self):
        payment = self.payment()
        for amount in (600, 600, 300, 1000, 3000):
            self.deliver('charge.refunded', StripeObject(payment_intent=payment.stripe_payment_intent_id, amount_refunded=amount))
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('30.00'))
        self.assertEqual(payment.status, 'refunded')
        self.assertEqual(AlertEvent.objects.filter(kind='platform_refund_recorded').count(), 3)
        self.assertEqual(len(mail.outbox), 3)
        self.assertTrue(any('cumulative refund' in item.body and 'AUD 6.00 of AUD 30.00' in item.body for item in mail.outbox))

    def test_existing_automatic_full_refund_has_one_guarded_receipt(self):
        payment = self.payment(reconciliation_reason='duplicate_paid_checkout_intent', reconciliation_required=True)
        self.deliver('charge.refunded', StripeObject(payment_intent=payment.stripe_payment_intent_id, amount_refunded=3000))
        self.assertEqual(AlertEvent.objects.count(), 1)
        event = AlertEvent.objects.get(kind='platform_refund_recorded')
        self.assertTrue(authorize_money_alert(event))
        self.assertIn('AUD 30.00 of AUD 30.00', event.notification.body)

    def test_confirmed_refund_survives_lost_original_billing_authority(self):
        former = make_user('PHARMACIST')
        payment = self.payment(owner=former, reconciliation_required=True,
                               reconciliation_reason='checkout_actor_no_longer_authorized')
        self.deliver('charge.refunded', StripeObject(payment_intent=payment.stripe_payment_intent_id, amount_refunded=3000))
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'refunded')
        self.assertEqual(payment.refunded_amount_aud, Decimal('30'))
        self.assertFalse(payment.reconciliation_required)
        self.assertFalse(AlertEvent.objects.exists())

    def test_audience_revocation_during_content_resolution_keeps_refund_fact(self):
        from billing.money_alerts import money_alert_content
        org = Organization.objects.create(name='Race organization')
        admin = make_user('ORG_STAFF')
        membership = OrganizationMembership.objects.create(organization=org, user=admin, role='ORG_ADMIN')
        payment = self.payment()
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=admin, payment=payment, expected_amount_cents=3000, parameter_hash='a' * 64,
            parameters={'metadata': {'billing_scope': 'organization', 'organization_id': str(org.pk)}})
        def revoked(**kwargs):
            membership.delete()
            return money_alert_content(**kwargs)
        with patch('billing.money_alerts.money_alert_content', side_effect=revoked):
            self.deliver('charge.refunded', StripeObject(payment_intent=payment.stripe_payment_intent_id, amount_refunded=600))
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('6'))
        self.assertEqual(payment.status, 'partially_refunded')
        self.assertFalse(AlertEvent.objects.exists())

    def test_other_receipt_persistence_failure_still_rolls_back_for_provider_retry(self):
        payment = self.payment()
        with patch('notifications.models.AlertEvent.objects.get_or_create', side_effect=RuntimeError('receipt database unavailable')):
            with self.assertRaises(RuntimeError), transaction.atomic():
                handle_charge_refunded(StripeObject(data=StripeObject(object=StripeObject(
                    payment_intent=payment.stripe_payment_intent_id, amount_refunded=600))))
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'paid')
        self.assertEqual(payment.refunded_amount_aud, Decimal('0'))

    def test_current_organization_billing_authority_fences_all_reads_and_delivery(self):
        org = Organization.objects.create(name='Receipt organization')
        admin = make_user('ORG_STAFF')
        membership = OrganizationMembership.objects.create(organization=org, user=admin, role='ORG_ADMIN')
        payment = self.payment()
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=admin, payment=payment, expected_amount_cents=3000, parameter_hash='a' * 64,
            parameters={'metadata': {'billing_scope': 'organization', 'organization_id': str(org.pk)}})
        record_payment_notice(payment)
        event = AlertEvent.objects.get(kind='platform_payment_recorded')
        self.assertEqual(event.user_id, admin.pk)
        self.assertEqual(authorized_notifications(admin.pk).count(), 1)
        membership.delete()
        self.assertFalse(authorize_money_alert(event))
        self.assertEqual(authorized_notifications(admin.pk).count(), 0)
        client = client_for(admin)
        for prefix in ('alerts', 'notifications'):
            self.assertEqual(client.get(f'/api/v1/{prefix}/{event.notification_id}/').status_code, 404)
            response = client.post(f'/api/v1/{prefix}/mark-read/', {'ids': [event.notification_id]}, format='json')
            self.assertEqual(response.data['marked'], 0)
        with patch('notifications.alerts.send_mail') as send, patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            deliver_alert_email(event.pk)
            deliver_created_notification(event.notification)
        send.assert_not_called(); broadcast.assert_not_called(); push.assert_not_called()
        event.refresh_from_db(); self.assertEqual(event.email_status, 'skipped')

    def test_current_owner_scope_not_operational_roster_access_controls_money(self):
        outsider = make_user('PHARMACIST')
        payment = self.payment(owner=outsider)
        record_payment_notice(payment)
        self.assertFalse(AlertEvent.objects.exists())

    def test_deleted_shift_keeps_canonical_payer_receipt_without_booking_claim(self):
        payment = self.payment(shift=None)
        record_payment_notice(payment)
        self.assertEqual(AlertEvent.objects.get().user_id, self.owner.pk)

    def test_reconciliation_and_status_changes_do_not_duplicate_success_receipt(self):
        payment = self.payment(reconciliation_required=True, reconciliation_reason='checkout_amount_mismatch')
        record_payment_notice(payment)
        event = AlertEvent.objects.get()
        self.assertIn('needs reconciliation', event.notification.body)
        payment.status = 'partially_refunded'; payment.refunded_amount_aud = Decimal('3')
        payment.save(); record_payment_notice(payment)
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_actual_subscription_paid_invoice_deduplicates_checkout_arrival(self):
        invoice = StripeObject(**self.invoice())
        self.deliver('invoice.paid', invoice)
        session = StripeObject(id='cs_subscription', mode='subscription', payment_status='paid',
            customer='cus_receipt', subscription='sub_receipt', metadata={'owner_user_id': str(self.owner.pk)})
        self.deliver('checkout.session.completed', session)
        self.deliver('invoice.paid', invoice)
        self.assertEqual(SubscriptionPaymentReceipt.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='subscription_payment_recorded').count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('AUD 30.00', mail.outbox[0].body)

    def test_verified_first_invoice_before_local_provider_binding_records_money(self):
        self.sub.stripe_subscription_id = None; self.sub.save()
        self.deliver('invoice.paid', StripeObject(**self.invoice()))
        self.assertEqual(SubscriptionPaymentReceipt.objects.count(), 1)

    def test_unverified_or_malformed_invoice_never_becomes_money_fact(self):
        for changes in ({'currency': 'usd'}, {'amount_paid': True}, {'amount_paid': -1}, {'amount_paid': '3000'},
                        {'status': 'open'}, {'customer': 'cus_foreign'}, {'subscription': 'sub_foreign'}, {'id': 'bad'}):
            with self.subTest(changes=changes):
                self.assertIsNone(record_subscription_payment(self.sub, self.invoice(**changes), 'base'))
        self.assertFalse(SubscriptionPaymentReceipt.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_receipt_never_changes_entitlement_and_zero_paid_is_not_a_cash_charge(self):
        self.sub.status = 'inactive'; self.sub.save()
        record_subscription_payment(self.sub, self.invoice(amount_paid=0), 'base')
        self.sub.refresh_from_db(); self.assertEqual(self.sub.status, 'inactive')
        self.assertIn('Amount paid: AUD 0.00', AlertEvent.objects.get().notification.body)

    def test_same_invoice_cannot_be_rebound_to_changed_amount_or_account(self):
        record_subscription_payment(self.sub, self.invoice(), 'base')
        with self.assertRaises(ValueError):
            record_subscription_payment(self.sub, self.invoice(amount_paid=4000), 'base')
        self.assertEqual(SubscriptionPaymentReceipt.objects.get().amount_paid_cents, 3000)

    def test_rollback_keeps_financial_receipt_and_alert_atomic(self):
        with self.assertRaises(RuntimeError), transaction.atomic():
            record_subscription_payment(self.sub, self.invoice(), 'base')
            raise RuntimeError('transaction aborted')
        self.assertFalse(SubscriptionPaymentReceipt.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_deleted_account_cannot_block_recording_paid_provider_facts(self):
        self.owner.deleted_at = timezone.now(); self.owner.save(update_fields=['deleted_at'])
        record_subscription_payment(self.sub, self.invoice(), 'base')
        self.assertEqual(SubscriptionPaymentReceipt.objects.count(), 1)
        self.assertFalse(AlertEvent.objects.exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL row locks.')
@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class MoneyReceiptConcurrencyTests(TransactionTestCase):
    from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as Helpers
    worker = Helpers.worker
    assert_waiting_for_lock = Helpers.assert_waiting_for_lock
    invoice = MoneyReceiptTests.invoice
    provider = MoneyReceiptTests.provider

    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Concurrent money')
        self.sub = OwnerSubscription.objects.create(owner=self.owner, stripe_customer_id='cus_receipt',
            stripe_subscription_id='sub_receipt', status='active')
        self.enterContext(patch('notifications.alerts.queue_alert_email'))
        self.enterContext(patch('notifications.alerts.deliver_created_notification'))

    def test_two_paid_invoice_callbacks_commit_one_financial_and_channel_receipt(self):
        def pay():
            with transaction.atomic():
                handle_invoice_paid(StripeObject(data=StripeObject(object=StripeObject(**self.invoice()))))
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider()):
            with transaction.atomic():
                OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                workers = [self.worker(pay), self.worker(pay)]
                for _, pid, _ in workers: self.assert_waiting_for_lock(pid)
            for thread, _, result in workers:
                thread.join(15); self.assertFalse(thread.is_alive()); self.assertEqual(result.get(timeout=2), ('ok', None))
        self.assertEqual(SubscriptionPaymentReceipt.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_two_equal_refund_callbacks_serialize_without_duplicate_notice(self):
        payment = ShiftPayment.objects.create(owner=self.owner, amount_aud=Decimal('30'), payment_type='fulfillment',
            payment_method='card', status='paid', stripe_payment_intent_id='pi_refund_race')
        def refund():
            with transaction.atomic():
                handle_charge_refunded(StripeObject(data=StripeObject(object=StripeObject(
                    payment_intent=payment.stripe_payment_intent_id, amount_refunded=600))))
        with transaction.atomic():
            ShiftPayment.objects.select_for_update().get(pk=payment.pk)
            workers = [self.worker(refund), self.worker(refund)]
            for _, pid, _ in workers: self.assert_waiting_for_lock(pid)
        for thread, _, result in workers:
            thread.join(15); self.assertFalse(thread.is_alive()); self.assertEqual(result.get(timeout=2), ('ok', None))
        payment.refresh_from_db(); self.assertEqual(payment.refunded_amount_aud, Decimal('6'))
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_committed_audience_revocation_between_selection_and_content_keeps_refund(self):
        from billing.money_alerts import money_alert_content
        org = Organization.objects.create(name='Concurrent financial audience')
        admin = make_user('ORG_STAFF')
        membership = OrganizationMembership.objects.create(organization=org, user=admin, role='ORG_ADMIN')
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM')
        payment = ShiftPayment.objects.create(owner=self.owner, shift=shift, amount_aud=Decimal('30'),
            payment_type='fulfillment', payment_method='card', status='paid', stripe_payment_intent_id='pi_audience_race')
        FulfillmentCheckout.objects.create(shift=shift, original_shift_id=shift.pk, payment=payment,
            actor=admin, expected_amount_cents=3000, parameter_hash='b' * 64,
            parameters={'metadata': {'billing_scope': 'organization', 'organization_id': str(org.pk)}})
        selected, resume = Event(), Event()
        def pause_content(**kwargs):
            selected.set()
            if not resume.wait(8): raise RuntimeError('audience revocation did not complete')
            return money_alert_content(**kwargs)
        def refund():
            with transaction.atomic():
                handle_charge_refunded(StripeObject(data=StripeObject(object=StripeObject(
                    payment_intent=payment.stripe_payment_intent_id, amount_refunded=600))))
        with patch('billing.money_alerts.money_alert_content', side_effect=pause_content):
            thread, _, result = self.worker(refund)
            try:
                self.assertTrue(selected.wait(5), 'callback did not reach content after recipient selection')
                membership.delete()  # committed on a separate connection from the webhook
            finally:
                resume.set()
            thread.join(15)
            self.assertFalse(thread.is_alive())
            self.assertEqual(result.get(timeout=2), ('ok', None))
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('6'))
        self.assertFalse(OrganizationMembership.objects.filter(organization=org, user=admin).exists())
        self.assertFalse(AlertEvent.objects.exists())
