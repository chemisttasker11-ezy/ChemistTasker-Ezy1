"""Regression controls for reviewed commercial bypass and reconciliation defects."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from django.test import TestCase
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import APIException
from billing.checkout_prices import fulfillment_line_items, fulfillment_amount_cents
from billing.models import PostingPurchase, PostingPurchaseAttempt, ShiftPayment
from billing.posting_purchase_publication import recover_paid_postings
from billing.test_posting_purchases import PostingPurchaseFixtures
from billing.tests import _StripeObject as ProviderObject
from client_profile.models import Pharmacy
from shifts.models import Shift, ShiftPostingDraft

class PostingPurchaseLifecycleTests(PostingPurchaseFixtures, TestCase):

    def paid_post(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.send('checkout.session.completed', self.paid_session()).status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertEqual(purchase.publication_state, 'published', purchase.reconciliation_reason)
        return (purchase, purchase.published_shift)

    def test_http_locum_conversion_requires_purchase(self):
        locum = {'pharmacy': self.pharmacy.pk, 'employment_type': 'LOCUM', 'role_needed': 'ASSISTANT', 'visibility': 'LOCUM_CASUAL', 'slots': [{'date': str(timezone.localdate() + timedelta(days=7)), 'start_time': '09:00', 'end_time': '17:00', 'rate': '40.00'}]}
        created = self.client.post('/api/v1/shifts/', locum, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        result = self.client.patch(f"/api/v1/shifts/{created.data['id']}/", {'employment_type': 'FULL_TIME', 'min_hourly_rate': '31.00', 'max_hourly_rate': '37.00'}, format='json')
        current = Shift.objects.get(pk=created.data['id'])
        self.assertEqual(result.status_code, 409, 'LOCUM-to-FTPT conversion must not bypass enabled purchase requirement')
        self.assertEqual(current.employment_type, 'LOCUM')
        self.assertFalse(PostingPurchase.objects.exists())

    def test_paid_material_edit_needs_lifecycle_authority(self):
        purchase, shift = self.paid_post()
        result = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'employment_type': 'PART_TIME', 'min_hourly_rate': '41.00', 'max_hourly_rate': '47.00'}, format='json')
        shift.refresh_from_db()
        self.assertEqual(result.status_code, 409, 'Material paid-post edits need an executable approved lifecycle rule')
        self.assertEqual(shift.employment_type, purchase.posting_payload['employment_type'])

    def test_paid_move_needs_lifecycle_authority(self):
        purchase, shift = self.paid_post()
        other = Pharmacy.objects.create(name='Synthetic Second Pharmacy', owner=self.pharmacy.owner, abn='51824753556', state='QLD')
        result = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'pharmacy': other.pk}, format='json')
        shift.refresh_from_db()
        self.assertEqual(result.status_code, 409, 'The original posting entitlement must not silently move pharmacies')
        self.assertEqual(shift.pharmacy_id, purchase.original_pharmacy_id)

    def test_paid_reopen_needs_lifecycle_authority(self):
        purchase, shift = self.paid_post()
        path = f'/api/v1/shifts/{shift.pk}/posting-state/'
        withdrawn = self.client.post(path, {'action': 'withdraw', 'expected_revision': 0, 'request_id': str(uuid4())}, format='json')
        self.assertEqual(withdrawn.status_code, 200, withdrawn.data)
        result = self.client.post(path, {'action': 'reopen', 'expected_revision': 1, 'request_id': str(uuid4())}, format='json')
        shift.refresh_from_db()
        self.assertEqual(result.status_code, 409, 'Unknown reopening entitlement must fail closed')
        self.assertIsNotNone(shift.withdrawn_at)

    def test_paid_escalation_needs_lifecycle_authority(self):
        purchase, shift = self.paid_post()
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        result = self.client.post(f'/api/v1/shifts/{shift.pk}/escalate/', {'target_visibility': 'PLATFORM'}, format='json')
        shift.refresh_from_db()
        self.assertEqual(result.status_code, 409, 'Unknown audience entitlement must fail closed')
        self.assertEqual(shift.visibility, purchase.posting_payload['visibility'])

    def test_auto_escalation_keeps_unapproved_paid_audience_and_continues_other_posts(self):
        from shifts.escalation import auto_escalate_due_shifts
        purchase, shift = self.paid_post()
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        now = timezone.now()
        Shift.objects.filter(pk=shift.pk).update(escalate_to_platform=now - timedelta(minutes=1))
        other = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            # The unrelated control is locum work. A new internal FT/PT post
            # now deliberately requires a purchase before external escalation.
            role_needed='ASSISTANT', employment_type='LOCUM', visibility='FULL_PART_TIME',
            min_hourly_rate='31.00', max_hourly_rate='37.00',
            escalate_to_platform=now - timedelta(minutes=1))
        from shifts.models import ShiftSlot
        ShiftSlot.objects.create(shift=other, date=timezone.localdate() + timedelta(days=7),
                                 start_time='09:00', end_time='17:00', rate='40.00')
        auto_escalate_due_shifts(now)
        shift.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(shift.visibility, purchase.posting_payload['visibility'])
        self.assertEqual(other.visibility, 'PLATFORM')

    def test_free_and_provider_checkout_services_share_the_commercial_guard(self):
        from billing.posted_trial import claim_free_confirmation
        from billing.shift_payments import charge_shift_fulfillment
        from billing.utils import resolve_billing_account
        from django.db import transaction
        purchase, shift = self.paid_post()
        account = resolve_billing_account(self.pharmacy, acting_user=self.owner)
        for preview in (True, False):
            with self.subTest(preview=preview), self.assertRaises(APIException):
                charge_shift_fulfillment(self.owner, shift, shift.pk, account, 'FREE_TRIAL',
                    {'confirmation_method': 'trial'}, preview_only=preview)
        with transaction.atomic(), self.assertRaises(APIException):
            claim_free_confirmation(shift, [], 'trial')
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.provider_create.assert_called_once()

    def test_disabled_collection_does_not_remove_historical_lifecycle_guard(self):
        purchase, shift = self.paid_post()
        with override_settings(BILLING_POSTING_PURCHASE_ENABLED=False):
            result = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'description': 'Unapproved replacement text.'}, format='json')
        self.assertEqual(result.status_code, 409)
        shift.refresh_from_db()
        self.assertEqual(shift.description, purchase.posting_payload['description'])

    def test_later_fee_does_not_default_to_legacy_additive_price(self):
        purchase, shift = self.paid_post()
        try:
            lines = fulfillment_line_items(shift, [SimpleNamespace(user_id=777)], is_subscriber=False)
        except APIException:
            return
        self.fail('A purchased FTPT post reached a legacy later fee despite unresolved commercial interaction')

    def test_multiple_payment_hard_stop_survives_recovery(self):
        self.prepare()
        purchase = PostingPurchase.objects.get()
        old = purchase.attempts.get()
        self.assertEqual(self.resume(purchase, old).status_code, 200)
        root = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(root + '/expire/', {'attempt_id': str(old.pk)}, format='json').status_code, 200)
        replacement = self.client.post(root + '/attempts/', {'expired_attempt_id': str(old.pk), 'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(replacement.status_code, 201, replacement.data)
        new = purchase.attempts.get(pk=replacement.data['attempt']['id'])
        self.assertEqual(self.resume(purchase, new).status_code, 200)
        old.refresh_from_db()
        new.refresh_from_db()
        self.assertEqual(self.send('checkout.session.completed', self.paid_session(new)).status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.paid_session(old)).status_code, 200)
        purchase.refresh_from_db()
        before = purchase.reconciliation_reason
        self.assertFalse(Shift.objects.exists())
        self.assertEqual(ShiftPayment.objects.count(), 2)
        recover_paid_postings()
        purchase.refresh_from_db()
        after_first = purchase.reconciliation_reason
        recover_paid_postings()
        purchase.refresh_from_db()
        self.assertFalse(Shift.objects.exists(), 'Retry must never turn an unresolved multi-payment hard stop into publication authority')
        self.assertEqual(before, after_first)
        self.assertEqual(before, purchase.reconciliation_reason)
        self.assertEqual(ShiftPayment.objects.filter(reconciliation_required=True).count(), 2)


class PostingPublicationActorTests(PostingPurchaseFixtures, TestCase):
    def manager_purchase(self):
        from client_profile.characterization_support import client_for, make_user
        from organizations.models import PharmacyAdmin
        from shifts.models import ShiftPostingDraft

        self.manager = make_user('PHARMACY_MANAGER')
        self.grant = PharmacyAdmin.objects.create(user=self.manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        self.draft = ShiftPostingDraft.objects.create(user=self.manager, pharmacy=self.pharmacy,
            payload={'employmentType': 'FULL_TIME', 'roleNeeded': 'ASSISTANT'})
        self.client = client_for(self.manager)
        response = self.prepare({**self.request_data(), 'surface': 'admin'})
        purchase = PostingPurchase.objects.get(pk=response.data['id'])
        self.client = client_for(self.owner)
        return purchase, purchase.attempts.get()

    def revoke_manager(self):
        type(self.grant).objects.filter(pk=self.grant.pk).update(is_active=False)

    def test_current_owner_cannot_open_a_purchase_with_a_revoked_original_actor(self):
        purchase, attempt = self.manager_purchase()
        self.revoke_manager()
        response = self.resume(purchase, attempt)
        self.assertEqual(response.status_code, 403)
        self.provider_create.assert_not_called()
        self.assertEqual(self.client.get(self.path + str(purchase.pk) + '/').status_code, 200)
        self.assertFalse(ShiftPayment.objects.exists())

    def test_original_actor_revoked_during_provider_call_retains_identity_without_url(self):
        purchase, attempt = self.manager_purchase()
        def create_then_revoke(**parameters):
            session = self.create_session(**parameters)
            self.revoke_manager()
            return session
        self.provider_create.side_effect = create_then_revoke
        response = self.resume(purchase, attempt)
        self.assertEqual(response.status_code, 403)
        self.assertNotIn('checkout_url', str(response.data))
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, 'open')
        self.assertTrue(attempt.stripe_session_id)
        self.provider_create.assert_called_once()

    def test_original_actor_revoked_during_preflight_cannot_receive_existing_url(self):
        purchase, attempt = self.manager_purchase()
        self.assertEqual(self.resume(purchase, attempt).status_code, 200)
        with patch('billing.posting_purchase_provider.verify_saved_invoice_configuration',
                   side_effect=lambda _parameters: self.revoke_manager()):
            response = self.resume(purchase, attempt)
        self.assertEqual(response.status_code, 403)
        self.assertNotIn('checkout_url', str(response.data))
        self.provider_create.assert_called_once()

    def test_original_actor_revocation_blocks_replacement_but_not_confirmed_expiry_cleanup(self):
        purchase, attempt = self.manager_purchase()
        self.assertEqual(self.resume(purchase, attempt).status_code, 200)
        self.revoke_manager()
        expired = self.client.post(self.path + str(purchase.pk) + '/expire/',
            {'attempt_id': str(attempt.pk)}, format='json')
        self.assertEqual(expired.status_code, 200)
        replaced = self.client.post(self.path + str(purchase.pk) + '/attempts/',
            {'expired_attempt_id': str(attempt.pk), 'request_key': str(uuid4()),
             'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(replaced.status_code, 403)
        self.assertEqual(purchase.attempts.count(), 1)
        self.assertFalse(ShiftPayment.objects.exists())

    def test_current_owner_can_resume_eligible_frozen_actor_without_transferring_it(self):
        purchase, attempt = self.manager_purchase()
        self.assertEqual(self.resume(purchase, attempt).status_code, 200)
        attempt.refresh_from_db()
        with self.captureOnCommitCallbacks(execute=True):
            paid = self.send('checkout.session.completed', self.paid_session(attempt))
        self.assertEqual(paid.status_code, 200)
        purchase.refresh_from_db()
        self.assertEqual(purchase.original_actor_id, self.manager.pk)
        self.assertEqual(attempt.parameters['metadata']['actor_user_id'], str(self.manager.pk))
        self.assertEqual(purchase.publication_state, 'published')
        self.assertIsNotNone(purchase.original_published_shift_id)


class PostingRecoveryQueueTests(PostingPurchaseFixtures, TestCase):
    def paid_unpublished(self):
        prepared = self.prepare()
        purchase = PostingPurchase.objects.get(pk=prepared.data['id'])
        attempt = purchase.attempts.get()
        self.assertEqual(self.resume(purchase, attempt).status_code, 200)
        attempt.refresh_from_db()
        session = self.paid_session(attempt)
        self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        purchase.refresh_from_db()
        self.assertIsNone(purchase.original_published_shift_id)
        return purchase, session

    def test_hard_reconciliation_does_not_starve_later_eligible_purchase(self):
        old, session = self.paid_unpublished()
        refund = ProviderObject(id='ch_reviewrefund', payment_intent=session.payment_intent,
            amount=old.amount_cents, amount_refunded=old.amount_cents, currency='aud')
        self.assertEqual(self.send('charge.refunded', refund).status_code, 200)
        old.refresh_from_db()
        self.assertEqual(old.reconciliation_reason, 'POSTING_REFUND_POLICY_REVIEW')
        self.draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.pharmacy,
            payload={'employmentType': 'FULL_TIME', 'roleNeeded': 'ASSISTANT'})
        new, _ = self.paid_unpublished()
        now = timezone.now()
        held_at = now - timedelta(minutes=2)
        PostingPurchase.objects.filter(pk=old.pk).update(updated_at=held_at)
        PostingPurchase.objects.filter(pk=new.pk).update(updated_at=now - timedelta(minutes=1))
        self.assertEqual(recover_paid_postings(limit=1), 1)
        self.assertEqual(recover_paid_postings(limit=1), 0)
        new.refresh_from_db()
        old.refresh_from_db()
        self.assertEqual(old.reconciliation_reason, 'POSTING_REFUND_POLICY_REVIEW')
        self.assertEqual(old.updated_at, held_at)
        self.assertIsNone(old.original_published_shift_id)
        self.assertIsNotNone(new.original_published_shift_id)
        discovered = self.client.get(self.path, {'pharmacy_id': self.pharmacy.pk})
        self.assertIn(str(old.pk), [row['id'] for row in discovered.data['results']])
        self.assertEqual(Shift.objects.count(), 1)
