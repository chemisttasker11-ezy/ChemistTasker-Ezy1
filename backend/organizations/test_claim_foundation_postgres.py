"""Real HTTP claim responses must recheck the locked parent and current owner."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.claims import PharmacyClaimViewSet
from organizations.models import Organization, Pharmacy, PharmacyClaim
from support.domain_history import public_action
from support.models import DomainAction
from users.models import User


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL claim/foundation contention')
class ClaimFoundationTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Claim foundation')
        self.organization = Organization.objects.create(name='Claim organization', slug=uuid4().hex)
        self.claim = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=self.organization)
        self.url = f'/api/v1/pharmacy-claims/{self.claim.pk}/'
        self.notifier = patch('organizations.claims._notify_org_of_claim_response')
        self.notifier.start()
        self.addCleanup(self.notifier.stop)

    def respond(self, actor=None, state='ACCEPTED'):
        return client_for(actor or self.owner).put(self.url, {'status': state}, format='json')

    def invoke(self, operation, attempted=None):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if attempted and f'FROM "{Organization._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql:
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                response = operation()
                return response.status_code, getattr(response, 'data', None)
        finally:
            connections.close_all()

    def while_first_request_has_cached_claim(self, concurrent_action):
        captured, release, mutex = Event(), Event(), Lock()
        original = PharmacyClaimViewSet.get_object
        first = True
        def observe(view):
            nonlocal first
            obj = original(view)
            with mutex:
                wait = first
                first = False
            if wait:
                captured.set()
                if not release.wait(15):
                    raise AssertionError('Claim snapshot release deadline exceeded')
            return obj
        with patch.object(PharmacyClaimViewSet, 'get_object', observe), ThreadPoolExecutor(max_workers=1) as pool:
            response = pool.submit(self.invoke, self.respond)
            try:
                self.assertTrue(captured.wait(10))
                concurrent_action()
            finally:
                release.set()
            return response.result(timeout=20)

    def test_an_actual_rejection_cannot_be_overwritten_by_a_stale_accept(self):
        def reject():
            response = self.respond(state='REJECTED')
            self.assertEqual(response.status_code, 200, response.data)
        code, data = self.while_first_request_has_cached_claim(reject)
        self.assertEqual(code, 400, data)
        self.claim.refresh_from_db()
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.claim.status, 'REJECTED')
        self.assertIsNone(self.pharmacy.organization_id)

    def test_a_changed_owner_cannot_be_replaced_by_the_captured_owner(self):
        replacement, replacement_pharmacy = make_owner_with_pharmacy('New owner')
        code, data = self.while_first_request_has_cached_claim(lambda: Pharmacy.objects.filter(
            pk=self.pharmacy.pk).update(owner_id=replacement_pharmacy.owner_id))
        self.assertEqual(code, 403, data)
        self.claim.refresh_from_db()
        self.assertEqual(self.claim.status, 'PENDING')

    def test_a_finally_inactive_owner_cannot_reply_using_cached_authentication(self):
        code, data = self.while_first_request_has_cached_claim(lambda: User.objects.filter(
            pk=self.owner.pk).update(is_active=False))
        self.assertEqual(code, 403, data)
        self.claim.refresh_from_db()
        self.assertEqual(self.claim.status, 'PENDING')

    def test_changed_organization_scope_is_not_silently_overwritten(self):
        other = Organization.objects.create(name='New scope', slug=uuid4().hex)
        code, data = self.while_first_request_has_cached_claim(lambda: Pharmacy.objects.filter(
            pk=self.pharmacy.pk).update(organization=other))
        self.assertEqual(code, 409, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.organization_id, other.pk)
        self.claim.refresh_from_db()
        self.assertEqual(self.claim.status, 'PENDING')

    def test_current_owner_accept_and_terminal_refusal_are_preserved(self):
        other_org = Organization.objects.create(name='Other pending', slug=uuid4().hex)
        other = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=other_org)
        response = self.respond()
        self.assertEqual(response.status_code, 200, response.data)
        self.claim.refresh_from_db()
        self.pharmacy.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(self.claim.status, 'ACCEPTED')
        self.assertEqual(self.claim.responded_by_id, self.owner.pk)
        self.assertEqual(self.pharmacy.organization_id, self.organization.pk)
        self.assertEqual(other.status, 'REJECTED')
        self.assertEqual(self.respond(state='REJECTED').status_code, 400)
        action = DomainAction.objects.get(category='foundation')
        self.assertEqual(action.operation, 'claim_accept')
        self.assertEqual(action.changed_fields, ['organization'])
        self.assertEqual(action.subject_references, [str(self.owner.pk)])
        shown = public_action(action, subject_reference=self.owner.pk)
        self.assertEqual(shown['actor'], 'pharmacy_owner')
        self.assertNotIn('owner_reference', shown['before'])
        self.assertNotIn('owner_reference', shown['after'])
        self.assertEqual(shown['after']['organization_reference'], str(self.organization.pk))
        self.assertNotIn(self.owner.email, str(shown))
        self.assertEqual(DomainAction.objects.count(), 1)

    def test_history_failure_rolls_back_claim_and_organization_together(self):
        from organizations.claim_history import record_claim_foundation_change
        def fail_after_history(*args):
            record_claim_foundation_change(*args)
            raise RuntimeError('Synthetic permanent-history failure')
        with patch('organizations.claims.record_claim_foundation_change', side_effect=fail_after_history):
            with self.assertRaisesMessage(RuntimeError, 'Synthetic permanent-history failure'):
                self.respond()
        self.claim.refresh_from_db()
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.claim.status, 'PENDING')
        self.assertIsNone(self.pharmacy.organization_id)
        self.assertFalse(DomainAction.objects.exists())

    def test_rejecting_an_existing_link_records_only_the_owners_scope_change(self):
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(organization=self.organization)
        response = self.respond(state='REJECTED')
        self.assertEqual(response.status_code, 200, response.data)
        action = DomainAction.objects.get(category='foundation')
        self.assertEqual(action.operation, 'claim_reject')
        self.assertEqual(action.before['organization_reference'], str(self.organization.pk))
        self.assertNotIn('organization_reference', action.after)
        self.assertEqual(action.subject_references, [str(self.owner.pk)])

    def test_owner_is_reread_after_a_real_organization_lock_wait(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update().get(pk=self.organization.pk)
                result = pool.submit(self.invoke, self.respond, attempted)
                self.assertTrue(attempted.wait(8))
                User.objects.filter(pk=self.owner.pk).update(is_active=False)
                self.assertFalse(result.done())
            code, data = result.result(timeout=20)
        self.assertEqual(code, 403, data)
        self.claim.refresh_from_db()
        self.assertEqual(self.claim.status, 'PENDING')
