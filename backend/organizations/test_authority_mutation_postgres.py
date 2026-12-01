"""Real parent mutation/revocation interleavings, with no provider operations."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization, Pharmacy
from shifts.models import Shift
from users.models import OrganizationMembership, User
from users.authority_lock import lock_authority_users


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL foundation authority contention')
class FoundationAuthorityMutationTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Foundation authority test')
        self.organization = Organization.objects.create(name='Synthetic authority', slug=f'authority-{uuid4().hex}')
        self.pharmacy.organization = self.organization
        self.pharmacy.save(update_fields=['organization'])
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST')
        self.actor, self.revoker = make_user('ORG_STAFF'), make_user('ORG_STAFF')
        self.authority = OrganizationMembership.objects.create(user=self.actor, organization=self.organization, role='ORG_ADMIN')
        OrganizationMembership.objects.create(user=self.revoker, organization=self.organization, role='ORG_ADMIN')
        self.pharmacy_url = f'/api/v1/pharmacies/{self.pharmacy.pk}/'
        self.organization_url = f'/api/v1/organizations/{self.organization.pk}/'
        self.authority_url = f'/api/v1/users/organization-memberships/{self.authority.pk}/'

    def invoke(self, operation, attempted, table):
        close_old_connections()
        def gate(execute, sql, params, many, context):
            if ((f'FROM "{table}"' in sql and ('FOR UPDATE' in sql or 'FOR NO KEY UPDATE' in sql))
                    or sql.lstrip().startswith(f'UPDATE "{table}"')):
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(gate):
                response = operation()
                return response.status_code, getattr(response, 'data', None)
        finally:
            connections.close_all()

    def assert_revoked_during_booking_wait(self, operation, *, organization_wait=False):
        attempted = Event()
        blocker = self.organization if organization_wait else self.shift
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(blocker).objects.select_for_update().get(pk=blocker.pk)
                future = pool.submit(self.invoke, operation, attempted, blocker._meta.db_table)
                self.assertTrue(attempted.wait(5))
                revoked = client_for(self.revoker).delete(self.authority_url)
                self.assertEqual(revoked.status_code, 204, getattr(revoked, 'data', None))
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
            self.assertEqual(status, 403, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.name, 'Foundation authority test')
        self.assertTrue(Organization.objects.filter(pk=self.organization.pk).exists())
        self.assertTrue(Shift.objects.filter(pk=self.shift.pk).exists())

    def test_pharmacy_update_rechecks_authority_after_booking_wait(self):
        self.assert_revoked_during_booking_wait(lambda: client_for(self.actor).patch(self.pharmacy_url,
            {'name': 'Unauthorized changed name'}, format='json'))

    def test_pharmacy_delete_rechecks_authority_after_booking_wait(self):
        self.assert_revoked_during_booking_wait(lambda: client_for(self.actor).delete(self.pharmacy_url))

    def test_organization_delete_rechecks_view_permission_after_parent_wait(self):
        # Organization deletion now shares its earliest parent with the API
        # revocation. Do not construct a synthetic Shift -> Organization cycle.
        self.assert_revoked_during_booking_wait(
            lambda: client_for(self.actor).delete(self.organization_url), organization_wait=True)

    def test_organization_delete_rechecks_fresh_actor_after_booking_wait(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.actor).delete(self.organization_url),
                    attempted, Shift._meta.db_table)
                self.assertTrue(attempted.wait(5))
                # Account deactivation can commit while deletion waits below its
                # Organization lock; it uses the same real affected-User mutex.
                lock_authority_users([self.actor.pk])
                User.objects.filter(pk=self.actor.pk).update(is_active=False)
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
            self.assertEqual(status, 403, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.name, 'Foundation authority test')
        self.assertTrue(Organization.objects.filter(pk=self.organization.pk).exists())
        self.assertTrue(Shift.objects.filter(pk=self.shift.pk).exists())
        self.assertTrue(OrganizationMembership.objects.filter(pk=self.authority.pk).exists())

    def test_organization_update_rechecks_revocation_after_parent_wait(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update().get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.actor).patch(self.organization_url,
                    {'name': 'Revoked organization edit'}, format='json'), attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                revoked = client_for(self.revoker).delete(self.authority_url)
                self.assertEqual(revoked.status_code, 204, getattr(revoked, 'data', None))
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
        self.assertEqual(status, 403, data)
        self.organization.refresh_from_db()
        self.assertEqual(self.organization.name, 'Synthetic authority')

    def test_organization_update_rechecks_inactive_actor_after_parent_wait(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update().get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.actor).patch(self.organization_url,
                    {'name': 'Inactive organization edit'}, format='json'), attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                lock_authority_users([self.actor.pk])
                User.objects.filter(pk=self.actor.pk).update(is_active=False)
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
        self.assertEqual(status, 403, data)
        self.organization.refresh_from_db()
        self.assertEqual(self.organization.name, 'Synthetic authority')

    def test_current_organization_admin_update_remains_allowed(self):
        response = client_for(self.actor).patch(self.organization_url,
            {'name': 'Current authorized organization edit'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.organization.refresh_from_db()
        self.assertEqual(self.organization.name, 'Current authorized organization edit')

    def test_create_checks_current_staff_status_instead_of_cached_request_user(self):
        self.actor.is_staff = True
        self.actor.save(update_fields=['is_staff'])
        allowed = client_for(self.actor).post('/api/v1/organizations/', {'name': 'Authorized new organization'}, format='json')
        self.assertEqual(allowed.status_code, 201, allowed.data)
        User.objects.filter(pk=self.actor.pk).update(is_staff=False)
        refused = client_for(self.actor).post('/api/v1/organizations/', {'name': 'Stale staff creation'}, format='json')
        self.assertEqual(refused.status_code, 403, refused.data)
        self.assertFalse(Organization.objects.filter(name='Stale staff creation').exists())

    def test_revocation_waits_until_already_authorized_pharmacy_update_commits(self):
        from organizations import views
        checked, finish, attempted = Event(), Event(), Event()
        original = views.user_can_edit_pharmacy_record
        def policy(actor, pharmacy, *args, **kwargs):
            answer = original(actor, pharmacy, *args, **kwargs)
            if answer and actor.pk == self.actor.pk and connection.in_atomic_block:
                checked.set()
                if not finish.wait(10):
                    raise AssertionError('Foundation policy release deadline exceeded')
            return answer
        with patch.object(views, 'user_can_edit_pharmacy_record', side_effect=policy), ThreadPoolExecutor(max_workers=2) as pool:
            update = pool.submit(self.invoke, lambda: client_for(self.actor).patch(self.pharmacy_url,
                {'name': 'Authorized name'}, format='json'), Event(), Shift._meta.db_table)
            try:
                self.assertTrue(checked.wait(5))
                revoke = pool.submit(self.invoke, lambda: client_for(self.revoker).delete(self.authority_url),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(revoke.done())
            finally:
                finish.set()
            status, data = update.result(timeout=15)
            self.assertEqual(status, 200, data)
            status, data = revoke.result(timeout=15)
            self.assertEqual(status, 204, data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.name, 'Authorized name')
        denied = client_for(self.actor).patch(self.pharmacy_url, {'name': 'Denied'}, format='json')
        self.assertIn(denied.status_code, (403, 404))
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.name, 'Authorized name')
