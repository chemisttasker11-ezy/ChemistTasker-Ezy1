"""Actual PostgreSQL lock races for one entitlement, payment and publication."""
from copy import deepcopy
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, transaction
from django.test import TransactionTestCase

from billing.models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest, ShiftPayment
from billing.posting_purchase_publication import publish_paid_purchase
from billing.test_posting_purchases import PostingPurchaseFixtures
from billing.tests import _StripeObject as ProviderObject
from billing import test_subscription_grace_postgres as concurrency
from client_profile.characterization_support import client_for
from shifts.models import Shift


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row locks and independent connections.')
class PostingPurchaseConcurrencyTests(PostingPurchaseFixtures, TransactionTestCase):
    worker = concurrency.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrency.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def race_under_pharmacy_lock(self, actions):
        workers = []
        try:
            with transaction.atomic():
                type(self.pharmacy).objects.select_for_update().get(pk=self.pharmacy.pk)
                workers = [self.worker(action) for action in actions]
                for _, pid, _ in workers:
                    self.assert_waiting_for_lock(pid)
        finally:
            for thread, _, _ in workers:
                thread.join(15)
        outputs = []
        for thread, _, results in workers:
            self.assertFalse(thread.is_alive())
            result = results.get(timeout=2)
            self.assertEqual(result[0], 'ok', result)
            outputs.append(result[1])
        return outputs

    def submit(self, body):
        actor = type(self.owner).objects.get(pk=self.owner.pk)
        result = client_for(actor).post(self.path, body, format='json')
        return result.status_code, result.data.get('id'), result.data.get('attempt', {}).get('id')

    def test_same_request_key_uses_one_durable_receipt_under_real_competing_transactions(self):
        body = self.request_data()
        results = self.race_under_pharmacy_lock([lambda: self.submit(body), lambda: self.submit(body)])
        self.assertTrue(all(result[0] == 201 for result in results), results)
        self.assertEqual(results[0], results[1])
        self.assertEqual(PostingPurchaseRequest.objects.count(), 1)
        self.assertEqual(PostingPurchase.objects.count(), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)
        self.provider_create.assert_not_called()

    def test_different_keys_for_one_draft_revision_share_one_purchase_and_attempt(self):
        body = self.request_data()
        other = {**body, 'request_key': str(uuid4())}
        results = self.race_under_pharmacy_lock([lambda: self.submit(body), lambda: self.submit(other)])
        self.assertTrue(all(result[0] == 201 for result in results), results)
        self.assertEqual(results[0], results[1])
        self.assertEqual(PostingPurchaseRequest.objects.count(), 2)
        self.assertEqual(PostingPurchase.objects.count(), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)

    def test_attempt_and_original_parameters_are_committed_before_provider_mutation(self):
        self.prepare()
        observations = []
        def create_after_read(**parameters):
            def inspect():
                row = PostingPurchaseAttempt.objects.get()
                return str(row.pk), row.state, row.parameters
            thread, _, results = self.worker(inspect)
            thread.join(5)
            self.assertFalse(thread.is_alive())
            result = results.get(timeout=2)
            self.assertEqual(result[0], 'ok', result)
            observations.append(result[1])
            return self.create_session(**parameters)
        self.provider_create.side_effect = create_after_read
        response = self.resume()
        self.assertEqual(response.status_code, 200, response.data)
        attempt = PostingPurchaseAttempt.objects.get()
        self.assertEqual(observations, [(str(attempt.pk), 'prepared', attempt.parameters)])

    def test_account_revocation_wins_while_prepare_waits_on_the_shared_authority_mutex(self):
        body = self.request_data()
        thread = None
        try:
            with transaction.atomic():
                actor = type(self.owner).objects.select_for_update(no_key=True).get(pk=self.owner.pk)
                thread, pid, results = self.worker(lambda: self.submit(body))
                self.assert_waiting_for_lock(pid)
                actor.is_active = False
                actor.save(update_fields=['is_active'])
        finally:
            if thread:
                thread.join(15)
        self.assertFalse(thread.is_alive())
        result = results.get(timeout=2)
        self.assertEqual(result[0], 'ok', result)
        self.assertEqual(result[1][0], 403, result)
        self.assertFalse(PostingPurchase.objects.exists())
        self.assertFalse(PostingPurchaseAttempt.objects.exists())
        self.provider_create.assert_not_called()

    def test_original_actor_revocation_wins_before_another_authority_opens_checkout(self):
        from client_profile.characterization_support import make_user
        from organizations.models import PharmacyAdmin
        from shifts.models import ShiftPostingDraft

        manager = make_user('PHARMACY_MANAGER')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        self.draft = ShiftPostingDraft.objects.create(user=manager, pharmacy=self.pharmacy,
            payload={'employmentType': 'FULL_TIME', 'roleNeeded': 'ASSISTANT'})
        self.client = client_for(manager)
        self.prepare({**self.request_data(), 'surface': 'admin'})
        purchase = PostingPurchase.objects.get()
        attempt = purchase.attempts.get()
        thread = None
        def resume_as_owner():
            owner = type(self.owner).objects.get(pk=self.owner.pk)
            response = client_for(owner).post(self.path + str(purchase.pk) + '/resume/',
                {'attempt_id': str(attempt.pk)}, format='json')
            return response.status_code, bool(response.data.get('attempt', {}).get('checkout_url'))
        try:
            with transaction.atomic():
                type(manager).objects.select_for_update(no_key=True).get(pk=manager.pk)
                thread, pid, results = self.worker(resume_as_owner)
                self.assert_waiting_for_lock(pid)
                type(grant).objects.filter(pk=grant.pk).update(is_active=False)
        finally:
            if thread:
                thread.join(15)
        self.assertFalse(thread.is_alive())
        result = results.get(timeout=2)
        self.assertEqual(result, ('ok', (403, False)), result)
        self.provider_create.assert_not_called()
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, 'prepared')
        self.assertFalse(ShiftPayment.objects.exists())

    def test_different_signed_events_for_the_same_intent_commit_one_payment_and_one_post(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        session = self.paid_session()
        workers = []
        try:
            with transaction.atomic():
                PostingPurchase.objects.select_for_update().get()
                workers = [self.worker(lambda key=key: self.send('checkout.session.completed', session, key).status_code)
                           for key in ('evt_postingraceone', 'evt_postingracetwo')]
                for _, pid, _ in workers:
                    self.assert_waiting_for_lock(pid)
        finally:
            for thread, _, _ in workers:
                thread.join(15)
        for thread, _, results in workers:
            self.assertFalse(thread.is_alive())
            self.assertEqual(results.get(timeout=2), ('ok', 200))
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(Shift.objects.count(), 1)
        self.assertEqual(PostingPurchase.objects.get().publication_state, 'published')
        self.announce.assert_called_once()

    def test_two_recovery_workers_publish_the_same_paid_entitlement_once(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        with patch('billing.posting_purchase_publication.publish_paid_purchase'):
            self.assertEqual(self.send('checkout.session.completed', self.paid_session()).status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertTrue(purchase.payment_id)
        self.assertFalse(Shift.objects.exists())
        results = self.race_under_pharmacy_lock([
            lambda: publish_paid_purchase(purchase.pk).original_published_shift_id,
            lambda: publish_paid_purchase(purchase.pk).original_published_shift_id])
        self.assertEqual(results[0], results[1])
        self.assertIsNotNone(results[0])
        self.assertEqual(Shift.objects.count(), 1)
        self.announce.assert_called_once()

    def test_competing_explicit_replacements_share_one_child_after_confirmed_unpaid_expiry(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        purchase, old = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get()
        url = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(url + '/expire/', {'attempt_id': str(old.pk)}, format='json').status_code, 200)
        def replace(key):
            result = client_for(type(self.owner).objects.get(pk=self.owner.pk)).post(url + '/attempts/',
                {'expired_attempt_id': str(old.pk), 'request_key': key, 'reviewed_policy_hash': purchase.policy_hash}, format='json')
            return result.status_code, result.data.get('attempt', {}).get('id')
        keys = [str(uuid4()), str(uuid4())]
        results = self.race_under_pharmacy_lock([lambda key=key: replace(key) for key in keys])
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0][0], 201)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 2)
        self.assertEqual(PostingPurchaseAttempt.objects.filter(state='prepared').count(), 1)

    def test_late_expired_payment_wins_against_waiting_publication_and_stays_on_hold(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        purchase, old = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get()
        root = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(root + '/expire/', {'attempt_id': str(old.pk)}, format='json').status_code, 200)
        response = self.client.post(root + '/attempts/', {'expired_attempt_id': str(old.pk),
            'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        new = purchase.attempts.get(pk=response.data['attempt']['id'])
        self.assertEqual(self.resume(purchase, new).status_code, 200)
        old.refresh_from_db()
        new.refresh_from_db()
        with patch('billing.posting_purchase_publication.publish_paid_purchase'):
            self.assertEqual(self.send('checkout.session.completed', self.paid_session(new)).status_code, 200)
        thread = None
        try:
            with transaction.atomic():
                PostingPurchase.objects.select_for_update().get(pk=purchase.pk)
                thread, pid, results = self.worker(lambda: publish_paid_purchase(purchase.pk).publication_state)
                self.assert_waiting_for_lock(pid)
                self.assertEqual(self.send('checkout.session.completed', self.paid_session(old)).status_code, 200)
        finally:
            if thread:
                thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', 'reconciliation'))
        self.assertFalse(Shift.objects.exists())
        purchase.refresh_from_db()
        reason = purchase.reconciliation_reason
        self.assertEqual(reason, 'POSTING_PAID_AFTER_CONFIRMED_EXPIRY')
        publish_paid_purchase(purchase.pk)
        purchase.refresh_from_db()
        self.assertEqual(purchase.reconciliation_reason, reason)
        self.assertEqual(ShiftPayment.objects.filter(reconciliation_required=True).count(), 2)
        self.assertFalse(Shift.objects.exists())
        self.announce.assert_not_called()

    def test_refund_committed_before_waiting_recovery_cannot_publish(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        session = self.paid_session()
        with patch('billing.posting_purchase_publication.publish_paid_purchase'):
            self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        purchase = PostingPurchase.objects.get()
        thread = None
        try:
            with transaction.atomic():
                PostingPurchase.objects.select_for_update().get(pk=purchase.pk)
                thread, pid, results = self.worker(lambda: publish_paid_purchase(purchase.pk).publication_state)
                self.assert_waiting_for_lock(pid)
                refund = ProviderObject(payment_intent=session.payment_intent, currency='aud',
                    amount=12345, amount_refunded=1000)
                self.assertEqual(self.send('charge.refunded', refund).status_code, 200)
        finally:
            if thread:
                thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', 'reconciliation'))
        self.assertFalse(Shift.objects.exists())
        self.assertEqual(ShiftPayment.objects.get().status, 'partially_refunded')
        self.assertEqual(PostingPurchase.objects.get().reconciliation_reason, 'POSTING_REFUND_POLICY_REVIEW')
        self.announce.assert_not_called()

    def test_late_payment_after_publication_and_paid_resume_do_not_reverse_shift_purchase_locks(self):
        from threading import Event
        from billing.posting_purchase_events import _validate_paid_session

        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        purchase, old = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get()
        url = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(url + '/expire/', {'attempt_id': str(old.pk)}, format='json').status_code, 200)
        replaced = self.client.post(url + '/attempts/', {'expired_attempt_id': str(old.pk),
            'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(replaced.status_code, 201, replaced.data)
        new = purchase.attempts.get(pk=replaced.data['attempt']['id'])
        self.assertEqual(self.resume(purchase, new).status_code, 200)
        old.refresh_from_db()
        new.refresh_from_db()
        self.assertEqual(self.send('checkout.session.completed', self.paid_session(new)).status_code, 200)
        purchase.refresh_from_db()
        published_id = purchase.original_published_shift_id
        self.assertIsNotNone(published_id)
        late_session = self.paid_session(old)
        holds_purchase, continue_callback = Event(), Event()

        def validate_after_purchase_lock(attempt, session):
            result = _validate_paid_session(attempt, session)
            if attempt.pk == old.pk:
                holds_purchase.set()
                if not continue_callback.wait(6):
                    raise AssertionError('The peer did not reach its real PostgreSQL lock wait.')
            return result

        def late_callback():
            event = ProviderObject(id='evt_publishedlock_' + uuid4().hex, type='checkout.session.completed',
                data=ProviderObject(object=late_session))
            client = client_for()
            # Concurrent Django clients otherwise rethrow the other request's
            # exception signal. Preserve each actual HTTP result independently.
            client.raise_request_exception = False
            with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event):
                return client.post('/api/v1/billing/webhook/', b'{}', content_type='application/json').status_code

        def paid_resume():
            client = client_for(type(self.owner).objects.get(pk=self.owner.pk))
            client.raise_request_exception = False
            return client.post(url + '/resume/', {'attempt_id': str(new.pk)}, format='json').status_code

        workers = []
        try:
            with patch('billing.posting_purchase_events._validate_paid_session', side_effect=validate_after_purchase_lock):
                workers.append(self.worker(late_callback))
                self.assertTrue(holds_purchase.wait(5))
                workers.append(self.worker(paid_resume))
                self.assert_waiting_for_lock(workers[1][1])
                continue_callback.set()
                for thread, _, _ in workers:
                    thread.join(15)
        finally:
            continue_callback.set()
            for thread, _, _ in workers:
                thread.join(15)
        self.assertTrue(all(not thread.is_alive() for thread, _, _ in workers))
        self.assertEqual([results.get(timeout=2) for _, _, results in workers], [('ok', 200), ('ok', 409)])
        purchase.refresh_from_db()
        old.refresh_from_db()
        self.assertEqual(purchase.original_published_shift_id, published_id)
        self.assertEqual(purchase.payment.shift_id, published_id)
        self.assertIsNotNone(old.payment_id)
        self.assertNotEqual(old.payment_id, purchase.payment_id)
        self.assertEqual(purchase.reconciliation_reason, 'POSTING_PAID_AFTER_CONFIRMED_EXPIRY')
        self.assertEqual(ShiftPayment.objects.filter(reconciliation_required=True).count(), 2)
        self.assertEqual(ShiftPayment.objects.count(), 2)
        self.assertEqual(Shift.objects.count(), 1)
