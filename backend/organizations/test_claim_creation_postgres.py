"""Real claim creation refuses permissions or pharmacy scope changed while waiting."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.models import Notification
from organizations.models import Organization, Pharmacy, PharmacyAdmin, PharmacyClaim
from organizations.serializers import PharmacyClaimCreateSerializer
from users.authority_lock import lock_authority_users
from users.models import OrganizationMembership, User


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL claim creation contention')
class ClaimCreationPostgresTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Claim creation boundary')
        self.organization = Organization.objects.create(name='Requesting organization', slug=uuid4().hex)
        self.actor, self.revoker = make_user('ORG_STAFF'), make_user('ORG_STAFF')
        self.grant = OrganizationMembership.objects.create(user=self.actor,
            organization=self.organization, role='ORG_ADMIN')
        OrganizationMembership.objects.create(user=self.revoker,
            organization=self.organization, role='ORG_ADMIN')
        self.transport = patch('organizations.claims.async_task')
        self.delivery = self.transport.start()
        self.addCleanup(self.transport.stop)
        self.claim_transport = patch('organizations.claim_delivery.async_task')
        self.claim_delivery = self.claim_transport.start()
        self.addCleanup(self.claim_transport.stop)

    def create_claim(self):
        return client_for(self.actor).post('/api/v1/owner-onboarding/claim/', {
            'organization_id': self.organization.pk, 'pharmacy_id': self.pharmacy.pk,
            'message': 'Please review this synthetic pharmacy claim.',
        }, format='json')

    def invoke(self, operation, attempted=None):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if attempted and (
                (f'FROM "{Pharmacy._meta.db_table}"' in sql
                 and ('FOR UPDATE' in sql or 'FOR NO KEY UPDATE' in sql))
                or sql.lstrip().startswith(f'INSERT INTO "{PharmacyClaim._meta.db_table}"')
            ):
                # Observe the old INSERT/FK wait and the corrected explicit
                # Pharmacy lock. The other connection holds this exact parent.
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                response = operation()
                return response.status_code, getattr(response, 'data', None)
        finally:
            connections.close_all()

    def after_membership_was_read(self, concurrent_action):
        captured, release = Event(), Event()
        original = PharmacyClaimCreateSerializer.is_valid
        def observe(serializer, *args, **kwargs):
            result = original(serializer, *args, **kwargs)
            captured.set()
            if not release.wait(15):
                raise AssertionError('Claim validation release deadline exceeded')
            return result
        with patch.object(PharmacyClaimCreateSerializer, 'is_valid', observe), ThreadPoolExecutor(max_workers=1) as pool:
            result = pool.submit(self.invoke, self.create_claim)
            try:
                self.assertTrue(captured.wait(8))
                concurrent_action()
            finally:
                release.set()
            return result.result(timeout=20)

    def during_pharmacy_wait(self, concurrent_action):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                result = pool.submit(self.invoke, self.create_claim, attempted)
                self.assertTrue(attempted.wait(8))
                concurrent_action()
                self.assertFalse(result.done())
            return result.result(timeout=20)

    def assert_nothing_created(self):
        self.assertFalse(PharmacyClaim.objects.filter(pharmacy=self.pharmacy).exists())
        self.assertFalse(Notification.objects.filter(payload__pharmacy_id=self.pharmacy.pk).exists())
        self.delivery.assert_not_called()
        self.claim_delivery.assert_not_called()

    def test_actual_grant_revocation_invalidates_a_cached_claim_request(self):
        def revoke():
            response = client_for(self.revoker).delete(
                f'/api/v1/users/organization-memberships/{self.grant.pk}/')
            self.assertEqual(response.status_code, 204, getattr(response, 'data', None))
        code, data = self.after_membership_was_read(revoke)
        self.assertEqual(code, 403, data)
        self.assert_nothing_created()

    def test_inactive_requester_cannot_create_using_cached_authentication(self):
        def deactivate():
            with transaction.atomic():
                lock_authority_users([self.actor.pk])
                User.objects.filter(pk=self.actor.pk).update(is_active=False)
        code, data = self.after_membership_was_read(deactivate)
        self.assertEqual(code, 403, data)
        self.assert_nothing_created()

    def test_reparented_pharmacy_is_refused_after_the_database_wait(self):
        other = Organization.objects.create(name='Current different organization', slug=uuid4().hex)
        code, data = self.during_pharmacy_wait(lambda: Pharmacy.objects.filter(
            pk=self.pharmacy.pk).update(organization=other))
        self.assertEqual(code, 409, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.organization_id, other.pk)
        self.assert_nothing_created()

    def test_changed_owner_is_refused_after_the_database_wait(self):
        _, replacement = make_owner_with_pharmacy('Current replacement owner')
        code, data = self.during_pharmacy_wait(lambda: Pharmacy.objects.filter(
            pk=self.pharmacy.pk).update(owner_id=replacement.owner_id))
        self.assertEqual(code, 409, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.owner_id, replacement.owner_id)
        self.assert_nothing_created()

    def test_inactive_owner_receives_no_claim_or_notification_after_wait(self):
        def deactivate():
            lock_authority_users([self.owner.pk])
            User.objects.filter(pk=self.owner.pk).update(is_active=False)
        code, data = self.during_pharmacy_wait(deactivate)
        self.assertEqual(code, 400, data)
        self.assert_nothing_created()

    def test_current_authorized_claim_and_repeat_preserve_one_receipt(self):
        first = self.create_claim()
        again = self.create_claim()
        self.assertEqual((first.status_code, again.status_code), (201, 200), (first.data, again.data))
        self.assertEqual(first.data['id'], again.data['id'])
        claim = PharmacyClaim.objects.get(pharmacy=self.pharmacy)
        self.assertEqual((claim.organization_id, claim.requested_by_id, claim.status),
                         (self.organization.pk, self.actor.pk, 'PENDING'))
        notice = Notification.objects.get(payload__pharmacy_id=self.pharmacy.pk)
        self.assertEqual(notice.user_id, self.owner.pk)
        self.delivery.assert_not_called()
        self.claim_delivery.assert_called_once_with('organizations.tasks.deliver_claim_email',
            claim.pk, self.owner.pk, response=False)

    def bootstrap_email(self, email):
        return client_for(self.actor).post('/api/v1/owner-onboarding/claim/', {
            'organization_id': self.organization.pk, 'pharmacy_email': email,
        }, format='json')

    def assert_bootstrap_rows(self, response, email):
        self.assertEqual(response.status_code, 201, response.data)
        pharmacy = Pharmacy.objects.get(pk=response.data['pharmacy']['id'])
        account = User.objects.get(pk=response.data['user_id'])
        self.assertEqual((pharmacy.organization_id, pharmacy.email, account.email, account.role),
                         (self.organization.pk, email, email, 'PHARMACY_MANAGER'))
        self.assertTrue(Membership.objects.filter(pk=response.data['pharmacy_membership_id'],
            pharmacy=pharmacy, user=account).exists())
        self.assertTrue(PharmacyAdmin.objects.filter(pk=response.data['pharmacy_admin_id'],
            pharmacy=pharmacy, user=account).exists())
        self.assertIsNone(response.data['organization_membership_id'])
        return pharmacy.pk, account.pk

    def test_bootstrap_invitation_is_queued_only_after_the_outer_commit(self):
        email = f'commit-bootstrap-{uuid4().hex}@example.test'
        with transaction.atomic():
            response = self.bootstrap_email(email)
            pharmacy_id, account_id = self.assert_bootstrap_rows(response, email)
            self.delivery.assert_not_called()
        self.delivery.assert_called_once()
        self.assertEqual(self.delivery.call_args.kwargs['recipient_list'], [email])
        self.assertTrue(Pharmacy.objects.filter(pk=pharmacy_id).exists())
        self.assertTrue(User.objects.filter(pk=account_id).exists())

    def test_bootstrap_outer_rollback_discards_invitation_and_all_new_rows(self):
        email = f'rollback-bootstrap-{uuid4().hex}@example.test'
        with transaction.atomic():
            response = self.bootstrap_email(email)
            pharmacy_id, account_id = self.assert_bootstrap_rows(response, email)
            self.delivery.assert_not_called()
            transaction.set_rollback(True)
        self.delivery.assert_not_called()
        self.assertFalse(Pharmacy.objects.filter(pk=pharmacy_id).exists())
        self.assertFalse(User.objects.filter(pk=account_id).exists())
        self.assertFalse(Membership.objects.filter(pk=response.data['pharmacy_membership_id']).exists())
        self.assertFalse(PharmacyAdmin.objects.filter(pk=response.data['pharmacy_admin_id']).exists())
