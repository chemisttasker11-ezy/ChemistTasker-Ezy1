"""Renewal grace through signed-event routing, canonical access and M14 delivery."""
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch
from uuid import uuid4

from django.core import mail
from django.test import TestCase, override_settings

from billing.models import OwnerSubscription, SubscriptionRenewalGrace
from billing.stripe_support import BASE_SUB_PRICE, EXTRA_SEAT_PRICE
from billing.subscription_grace import effective_staff_count, subscription_is_active
from billing.subscriptions import serialize_subscription
from billing.tasks import expire_subscription_grace
from billing.test_f08_n2 import StripeObject
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference
from organizations.models import Organization
from users.models import OrganizationMembership


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', STRIPE_WEBHOOK_SECRET='whsec-disposable-grace')
class SubscriptionRenewalGraceTests(TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 1, 3, tzinfo=dt_timezone.utc)
        self.start = self.now
        self.enterContext(patch('django.utils.timezone.now', side_effect=lambda: self.now))
        self.owner, self.pharmacy = make_owner_with_pharmacy('Renewal tests')
        self.client = client_for(self.owner)
        self.sub = OwnerSubscription.objects.create(owner=self.owner, billing_contact=self.owner,
            stripe_customer_id='cus_grace', stripe_subscription_id='sub_grace',
            stripe_extra_seat_subscription_id='sub_grace_seats', status='active', staff_count=8,
            current_period_end=self.now, extra_seat_period_end=self.now)
        self.enterContext(patch('notifications.alerts.queue_alert_email', side_effect=deliver_alert_email))

    def invoice(self, component='base', **changes):
        sub_id = 'sub_grace_seats' if component == 'extra_seats' else 'sub_grace'
        return StripeObject(id='in_grace_' + component, customer='cus_grace', subscription=sub_id,
            status='open', billing_reason='subscription_cycle', due_date=None,
            hosted_invoice_url='https://invoice.stripe.com/i/disposable-test',
            lines={'data': [{'type': 'subscription', 'subscription': sub_id,
                'period': {'start': int(self.start.timestamp()), 'end': int((self.start + timedelta(days=30)).timestamp())}}]},
            **changes)

    def provider(self, component='base', status='past_due', invoice=None):
        return StripeObject(id='sub_grace_seats' if component == 'extra_seats' else 'sub_grace',
            customer='cus_grace', status=status, latest_invoice=invoice or self.invoice(component),
            items={'data': [{'price': {'id': EXTRA_SEAT_PRICE if component == 'extra_seats' else BASE_SUB_PRICE},
                              'quantity': 3 if component == 'extra_seats' else 1}]})

    def deliver(self, kind='invoice.payment_failed', *, component='base', provider=None, invoice=None):
        provider = provider or self.provider(component, invoice=invoice)
        obj = provider if kind.startswith('customer.subscription.') else invoice or self.invoice(component)
        event = StripeObject(id='evt_grace_' + uuid4().hex, type=kind, created=int(self.now.timestamp()), data=StripeObject(object=obj))
        with self.captureOnCommitCallbacks(execute=True), \
                patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event), \
                patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider):
            response = self.client.post('/api/v1/billing/webhook/', b'{}', content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.sub.refresh_from_db()
        return event

    def test_renewal_failure_keeps_access_for_exactly_seven_days_with_one_app_and_email_warning(self):
        AlertPreference.objects.create(user=self.owner, category='money', app_enabled=False, email_enabled=False)
        self.deliver()
        grace = SubscriptionRenewalGrace.objects.get()
        self.assertEqual(grace.grace_until, self.start + timedelta(days=7))
        self.assertTrue(subscription_is_active(self.sub))
        self.now = self.start + timedelta(days=7) - timedelta(seconds=1)
        self.assertTrue(subscription_is_active(self.sub))
        self.now += timedelta(seconds=1)
        self.assertFalse(subscription_is_active(self.sub))
        event = AlertEvent.objects.get(kind='subscription_payment_failed')
        self.assertEqual(event.email_status, 'sent')
        self.assertIn('08 Dec 2026 at 03:00 UTC', event.notification.body)
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(mail.outbox[0].body.startswith(event.notification.body))
        self.assertIn('/dashboard/owner/overview?view=billing', mail.outbox[0].body)
        self.assertEqual(serialize_subscription(self.sub)['renewalPayments'][0]['paymentUrl'], 'https://invoice.stripe.com/i/disposable-test')

    def test_retry_events_do_not_extend_window_or_duplicate_warnings(self):
        self.deliver()
        cutoff = SubscriptionRenewalGrace.objects.get().grace_until
        self.now += timedelta(days=3)
        self.deliver()
        self.deliver('customer.subscription.updated')
        self.assertEqual(SubscriptionRenewalGrace.objects.count(), 1)
        self.assertEqual(SubscriptionRenewalGrace.objects.get().grace_until, cutoff)
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_deadline_applies_to_reads_before_expiry_task_and_task_is_idempotent(self):
        self.deliver()
        self.now += timedelta(days=7)
        self.assertFalse(serialize_subscription(self.sub)['active'])
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(expire_subscription_grace(), 1)
            self.assertEqual(expire_subscription_grace(), 0)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'inactive')
        self.assertEqual(AlertEvent.objects.filter(kind='subscription_grace_ended').count(), 1)
        self.assertEqual(len(mail.outbox), 2)

    def test_paid_renewal_recovers_access_and_late_failure_cannot_revoke_it(self):
        self.deliver()
        self.now += timedelta(days=8)
        with self.captureOnCommitCallbacks(execute=True):
            expire_subscription_grace()
        paid = self.invoice()
        paid['status'] = 'paid'
        provider = self.provider(status='active', invoice=paid)
        self.deliver('invoice.paid', invoice=paid, provider=provider)
        self.assertEqual(SubscriptionRenewalGrace.objects.get().state, 'recovered')
        self.assertTrue(subscription_is_active(self.sub))
        self.assertEqual(self.sub.current_period_end, self.start + timedelta(days=30))
        self.assertNotIn('paymentOverdue', serialize_subscription(self.sub))
        self.deliver(provider=provider)
        self.assertTrue(subscription_is_active(self.sub))
        self.assertEqual(expire_subscription_grace(), 0)

    def test_old_paid_invoice_cannot_clear_current_renewal_failure_or_move_period_backward(self):
        self.deliver()
        old = self.invoice()
        old['id'] = 'in_previous'; old['status'] = 'paid'
        old['lines']['data'][0]['period'] = {'start': int((self.start - timedelta(days=30)).timestamp()), 'end': int(self.start.timestamp())}
        self.deliver('invoice.paid', invoice=old, provider=self.provider(status='active'))
        self.assertEqual(SubscriptionRenewalGrace.objects.get().state, 'pending')
        self.assertEqual(self.sub.current_period_end, self.start)
        self.now += timedelta(days=7)
        self.assertFalse(subscription_is_active(self.sub))

    def test_initial_purchase_failure_does_not_grant_grace(self):
        self.sub.current_period_end = None; self.sub.save(update_fields=['current_period_end'])
        invoice = self.invoice(); invoice['billing_reason'] = 'subscription_create'
        self.deliver(invoice=invoice, provider=self.provider(invoice=invoice))
        self.assertFalse(subscription_is_active(self.sub))
        self.assertFalse(SubscriptionRenewalGrace.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_current_provider_identity_and_invoice_account_are_authoritative(self):
        for changed in ('provider_customer', 'invoice_customer', 'invoice_subscription'):
            with self.subTest(changed=changed):
                invoice = self.invoice(); provider = self.provider(invoice=invoice)
                if changed == 'provider_customer': provider['customer'] = 'cus_foreign'
                elif changed == 'invoice_customer': invoice['customer'] = 'cus_foreign'
                else: invoice['subscription'] = 'sub_foreign'
                self.deliver(invoice=invoice, provider=provider)
        self.assertFalse(SubscriptionRenewalGrace.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_extra_seat_failure_keeps_purchased_count_then_reverts_to_five_without_disabling_base(self):
        self.deliver(component='extra_seats')
        self.assertEqual(effective_staff_count(self.sub), 8)
        self.assertTrue(subscription_is_active(self.sub))
        self.now += timedelta(days=7)
        self.assertEqual(serialize_subscription(self.sub)['staffCount'], 5)
        with self.captureOnCommitCallbacks(execute=True): expire_subscription_grace()
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.staff_count, 5)
        self.assertEqual(self.sub.status, 'active')
        paid = self.invoice('extra_seats'); paid['status'] = 'paid'
        self.deliver('invoice.paid', component='extra_seats', invoice=paid,
            provider=self.provider('extra_seats', status='active', invoice=paid))
        self.assertEqual(self.sub.staff_count, 8)
        self.assertEqual(self.sub.current_period_end, self.start)
        self.assertEqual(self.sub.extra_seat_period_end, self.start + timedelta(days=30))

    def test_intentional_cancellation_keeps_paid_period_without_new_grace(self):
        self.sub.current_period_end += timedelta(days=5)
        self.sub.save(update_fields=['current_period_end'])
        provider = self.provider(status='canceled')
        provider['cancellation_details'] = {'reason': 'cancellation_requested'}
        self.deliver('customer.subscription.deleted', provider=provider)
        self.assertEqual(self.sub.status, 'canceled')
        self.assertTrue(subscription_is_active(self.sub))
        self.assertFalse(SubscriptionRenewalGrace.objects.exists())
        self.now += timedelta(days=5)
        self.assertFalse(subscription_is_active(self.sub))

    def test_provider_auto_cancel_for_failed_payment_does_not_shorten_existing_grace(self):
        self.deliver()
        provider = self.provider(status='canceled')
        provider['cancellation_details'] = {'reason': 'payment_failed'}
        self.deliver('customer.subscription.deleted', provider=provider)
        self.assertTrue(subscription_is_active(self.sub))
        self.now += timedelta(days=7)
        self.assertFalse(subscription_is_active(self.sub))

    def test_modern_invoice_parent_shape_and_invoice_due_date_are_supported(self):
        invoice = self.invoice()
        del invoice['subscription']
        invoice['parent'] = {'type': 'subscription_details', 'subscription_details': {'subscription': 'sub_grace'}}
        invoice['due_date'] = int((self.start + timedelta(days=2)).timestamp())
        line = invoice['lines']['data'][0]
        del line['subscription']; del line['type']
        line['parent'] = {'type': 'subscription_item_details', 'subscription_item_details': {'subscription': 'sub_grace', 'proration': False}}
        self.deliver(invoice=invoice, provider=self.provider(invoice=invoice))
        self.assertEqual(SubscriptionRenewalGrace.objects.get().grace_until, self.start + timedelta(days=9))

    def test_payment_link_is_saved_provider_invoice_and_never_accepts_an_external_redirect(self):
        invoice = self.invoice(); invoice['hosted_invoice_url'] = 'https://attacker.invalid/renew'
        self.deliver(invoice=invoice, provider=self.provider(invoice=invoice))
        snapshot = serialize_subscription(self.sub)
        self.assertTrue(snapshot['paymentOverdue'])
        self.assertIsNone(snapshot['renewalPayments'][0]['paymentUrl'])
        self.assertEqual(snapshot['graceUntil'], (self.start + timedelta(days=7)).isoformat())

    def test_malformed_provider_payment_links_never_fail_processing_or_reach_clients(self):
        for url in ('https://invoice.stripe.com:invalid/i/1', 'https://invoice.stripe.com\\@attacker.invalid/i/1',
                    'https://invoice.stripe.com/\ni/1', 'https://user@invoice.stripe.com/i/1', 'https://[broken', 12):
            with self.subTest(url=url):
                self.sub.renewal_graces.all().delete()
                invoice = self.invoice(); invoice['hosted_invoice_url'] = url
                self.deliver(invoice=invoice, provider=self.provider(invoice=invoice))
                self.assertIsNone(serialize_subscription(self.sub)['renewalPayments'][0]['paymentUrl'])

    def test_first_addon_paid_before_checkout_still_records_its_own_paid_period(self):
        self.sub.stripe_extra_seat_subscription_id = None
        self.sub.extra_seat_period_end = None
        self.sub.save(update_fields=['stripe_extra_seat_subscription_id', 'extra_seat_period_end'])
        invoice = self.invoice('extra_seats'); invoice['status'] = 'paid'
        provider = self.provider('extra_seats', status='active', invoice=invoice)
        session = StripeObject(id='cs_first_addon', customer='cus_grace', subscription='sub_grace_seats',
            mode='subscription', payment_status='paid', metadata={'owner_user_id': self.owner.pk,
                'subscription_kind': 'extra_seats', 'extra_seat_count': '3'})
        event = StripeObject(id='evt_first_addon', type='checkout.session.completed', data=StripeObject(object=session))
        with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event), \
                patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider):
            response = self.client.post('/api/v1/billing/webhook/', b'{}', content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.staff_count, 8)
        self.assertEqual(self.sub.current_period_end, self.start)
        self.assertEqual(self.sub.extra_seat_period_end, self.start + timedelta(days=30))

    def test_existing_addon_reconciles_its_paid_receipt_before_first_failure_after_upgrade(self):
        self.sub.extra_seat_period_end = None; self.sub.save(update_fields=['extra_seat_period_end'])
        paid = self.invoice('extra_seats'); paid['status'] = 'paid'; paid['id'] = 'in_previous_paid'
        paid['lines']['data'][0]['period'] = {'start': int((self.start - timedelta(days=30)).timestamp()), 'end': int(self.start.timestamp())}
        with patch('billing.stripe_support.stripe.Invoice.list', return_value={'data': [paid]}) as history:
            self.deliver(component='extra_seats')
        history.assert_called_once_with(customer='cus_grace', subscription='sub_grace_seats', status='paid', limit=100)
        self.assertEqual(self.sub.extra_seat_period_end, self.start)
        self.assertEqual(effective_staff_count(self.sub), 8)
        self.assertEqual(SubscriptionRenewalGrace.objects.get().grace_until, self.start + timedelta(days=7))

    def test_unproven_or_foreign_paid_history_never_manufactures_a_grace_period(self):
        self.sub.extra_seat_period_end = None; self.sub.save(update_fields=['extra_seat_period_end'])
        paid = self.invoice('extra_seats'); paid['status'] = 'paid'; paid['customer'] = 'cus_foreign'
        with patch('billing.stripe_support.stripe.Invoice.list', return_value={'data': [paid]}):
            self.deliver(component='extra_seats')
        self.assertIsNone(self.sub.extra_seat_period_end)
        self.assertEqual(effective_staff_count(self.sub), 5)
        self.assertFalse(SubscriptionRenewalGrace.objects.exists())

    def organization(self):
        organization = Organization.objects.create(name='Renewal organization')
        self.pharmacy.organization = organization; self.pharmacy.save(update_fields=['organization'])
        admin = make_user('ORG_STAFF'); chief = make_user('ORG_STAFF')
        OrganizationMembership.objects.create(organization=organization, user=admin, role='ORG_ADMIN')
        OrganizationMembership.objects.create(organization=organization, user=chief, role='CHIEF_ADMIN')
        return organization, admin, chief

    def test_organization_warnings_target_billing_admins_and_survive_owner_entitlement_fallback(self):
        organization, admin, chief = self.organization()
        self.sub.owner = None; self.sub.organization = organization
        self.sub.save(update_fields=['owner', 'organization'])
        OwnerSubscription.objects.create(owner=self.owner, status='active')
        self.deliver()
        event = AlertEvent.objects.get()
        self.assertEqual(event.user_id, admin.pk)
        self.assertEqual(event.action_url, f'/dashboard/organization/overview?billing=1&pharmacy_id={self.pharmacy.pk}')
        self.now += timedelta(days=7)
        response = client_for(admin).get('/api/v1/billing/subscription/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['active'])  # Existing owner-plan entitlement fallback.
        self.assertEqual(response.data['renewalPayments'][0]['paymentUrl'], 'https://invoice.stripe.com/i/disposable-test')
        self.assertEqual(client_for(chief).get('/api/v1/billing/subscription/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)

    def test_owner_private_renewal_invoice_never_leaks_into_organization_entitlement_fallback(self):
        organization, admin, _chief = self.organization()
        OwnerSubscription.objects.create(organization=organization, status='inactive')
        self.deliver()
        response = client_for(admin).get('/api/v1/billing/subscription/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['active'])
        self.assertNotIn('renewalPayments', response.data)
        self.assertNotIn('paymentOverdue', response.data)

    def test_warning_deadline_is_restricted_to_subscription_catalogue_and_requires_timezone(self):
        with self.assertRaises(ValueError):
            emit_alert(event_key='invalid', kind='subscription_payment_failed', recipient_ids=[self.owner.pk], deadline=datetime(2026, 12, 8))
        with self.assertRaises(ValueError):
            emit_alert(event_key='invalid', kind='booking_confirmed', recipient_ids=[self.owner.pk], deadline=self.now)

    def test_expired_grace_cannot_create_another_recurring_charge_while_provider_plan_exists(self):
        self.deliver(); self.now += timedelta(days=7)
        with self.captureOnCommitCallbacks(execute=True): expire_subscription_grace()
        for status in ('past_due', 'unpaid', 'active', 'incomplete', 'trialing'):
            with self.subTest(status=status), \
                    patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider(status=status)), \
                    patch('billing.stripe_support.stripe.checkout.Session.create') as checkout, \
                    patch('billing.stripe_support.stripe.Subscription.create') as invoice_plan:
                for payment_method in ('card', 'invoice'):
                    response = self.client.post('/api/v1/billing/subscribe/', {'payment_method': payment_method}, format='json')
                    self.assertEqual(response.status_code, 409)
                checkout.assert_not_called(); invoice_plan.assert_not_called()

    def test_terminal_verified_provider_plan_allows_a_new_paid_checkout(self):
        from billing.platform_invoice_test_support import configure_platform_invoice_contract
        configure_platform_invoice_contract(self)
        self.sub.status = 'canceled'; self.sub.save(update_fields=['status'])
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider(status='canceled')), \
                patch('billing.stripe_support.stripe.checkout.Session.create', return_value=StripeObject(id='cs_replacement', url='https://checkout.stripe.com/replacement')) as checkout:
            response = self.client.post('/api/v1/billing/subscribe/', {'payment_method': 'card'}, format='json')
        self.assertEqual(response.status_code, 200)
        checkout.assert_called_once()

    def test_provider_reconciliation_failure_never_creates_a_replacement_subscription(self):
        self.sub.status = 'inactive'; self.sub.save(update_fields=['status'])
        with patch('billing.stripe_support.stripe.Subscription.retrieve', side_effect=RuntimeError('Unavailable')), \
                patch('billing.stripe_support.stripe.checkout.Session.create') as checkout:
            response = self.client.post('/api/v1/billing/subscribe/', {'payment_method': 'card'}, format='json')
        self.assertEqual(response.status_code, 503)
        checkout.assert_not_called()

    def test_queued_renewal_warning_is_skipped_after_payment_recovers(self):
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
        event = AlertEvent.objects.get(kind='subscription_payment_failed')
        self.assertEqual(event.email_status, 'pending')
        paid = self.invoice(); paid['status'] = 'paid'
        self.deliver('invoice.paid', invoice=paid, provider=self.provider(status='active', invoice=paid))
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(len(mail.outbox), 0)

    def test_delayed_failure_is_skipped_at_deadline_and_only_current_expiry_is_sent(self):
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
        failed = AlertEvent.objects.get(kind='subscription_payment_failed')
        self.now += timedelta(days=7)
        deliver_alert_email(failed.pk)
        with self.captureOnCommitCallbacks(execute=True): expire_subscription_grace()
        failed.refresh_from_db()
        self.assertEqual(failed.email_status, 'skipped')
        self.assertEqual(AlertEvent.objects.get(kind='subscription_grace_ended').email_status, 'sent')
        self.assertEqual(len(mail.outbox), 1)

    def test_queued_expiry_notice_is_skipped_when_payment_recovers_before_delivery(self):
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
            self.now += timedelta(days=7)
            with self.captureOnCommitCallbacks(execute=True): expire_subscription_grace()
        paid = self.invoice(); paid['status'] = 'paid'
        self.deliver('invoice.paid', invoice=paid, provider=self.provider(status='active', invoice=paid))
        for event in AlertEvent.objects.all():
            deliver_alert_email(event.pk)
            event.refresh_from_db()
            self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(len(mail.outbox), 0)

    def test_queued_organization_warning_does_not_email_a_revoked_billing_admin(self):
        organization, admin, _chief = self.organization()
        self.sub.owner = None; self.sub.organization = organization
        self.sub.save(update_fields=['owner', 'organization'])
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
        event = AlertEvent.objects.get()
        OrganizationMembership.objects.filter(organization=organization, user=admin).update(role='CHIEF_ADMIN')
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(len(mail.outbox), 0)

    def test_warning_for_replaced_plan_or_missing_app_receipt_never_reaches_email(self):
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
        event = AlertEvent.objects.get()
        self.sub.stripe_subscription_id = 'sub_replacement'
        self.sub.save(update_fields=['stripe_subscription_id'])
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.sub.stripe_subscription_id = 'sub_grace'; self.sub.save(update_fields=['stripe_subscription_id'])
        event.notification.delete()
        AlertEvent.objects.filter(pk=event.pk).update(email_status='pending')
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(len(mail.outbox), 0)

    def test_authorization_read_failure_retries_before_smtp_but_never_marks_false_success(self):
        with patch('notifications.alerts.queue_alert_email'):
            self.deliver()
        event = AlertEvent.objects.get()
        with patch('billing.subscription_grace.authorize_renewal_alert', side_effect=RuntimeError('Temporary database outage')):
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'pending')
        self.assertEqual(len(mail.outbox), 0)
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'sent')
        self.assertEqual(len(mail.outbox), 1)
