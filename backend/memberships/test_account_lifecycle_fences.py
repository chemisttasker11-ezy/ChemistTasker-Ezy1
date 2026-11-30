"""Real PostgreSQL coordination between new connections and account pause."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.explorer_upgrade import ExplorerUpgradeConsent
from memberships.models import Membership
from users.lifecycle import change_account_state
from users.models import User
from users.test_lifecycle_support import LifecycleTestBindings


class MembershipLifecycleConcurrencyTests(LifecycleTestBindings, TransactionTestCase):
    def setUp(self):
        super().setUp()
        if connection.vendor != 'postgresql': self.skipTest('Real PostgreSQL User row locking required.')
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.explorer = make_user('EXPLORER')

    def invitation(self, target=None):
        return {'pharmacy': self.pharmacy.pk, 'email': (target or self.explorer).email,
                'role': 'ASSISTANT', 'employment_type': 'CASUAL'}

    def paused_while_waiting(self, command):
        waiting = Event()
        def request():
            close_old_connections()
            def observed(execute, sql, params, many, context):
                if f'FROM "{User._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                    waiting.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observed): return command()
            finally: close_old_connections()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.owner.pk)
                result = pool.submit(request)
                self.assertTrue(waiting.wait(5))
                self.assertFalse(result.done())
                change_account_state(self.owner, 'pause')
            return result.result(timeout=10)

    def test_invite_rechecks_the_inviter_after_waiting_on_the_lifecycle_lock(self):
        response = self.paused_while_waiting(lambda: client_for(self.owner).post('/api/v1/memberships/', self.invitation(), format='json'))
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(Membership.objects.filter(user=self.explorer).exists())
        self.assertFalse(ExplorerUpgradeConsent.objects.exists())

    def test_acceptance_rechecks_inviter_pause_before_upgrading_or_connecting(self):
        response = client_for(self.owner).post('/api/v1/memberships/', self.invitation(), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        receipt = ExplorerUpgradeConsent.objects.get(subject_reference=self.explorer.pk)
        response = self.paused_while_waiting(lambda: client_for(self.explorer).post(
            f'/api/v1/my-memberships/{receipt.membership_id}/accept/',
            {'accept_upgrade': True, 'upgrade_consent_token': str(receipt.token)}, format='json'))
        self.assertEqual(response.status_code, 403, response.data)
        self.explorer.refresh_from_db(); receipt.refresh_from_db()
        self.assertEqual(self.explorer.role, 'EXPLORER')
        self.assertIsNone(receipt.accepted_at)
        self.assertFalse(Membership.objects.get(pk=receipt.membership_id).is_active)

    def test_reciprocal_connections_lock_users_in_one_order_without_deadlock(self):
        other, pharmacy = make_owner_with_pharmacy()
        barrier = Barrier(2)
        def invite(values):
            actor, target, place = values
            close_old_connections()
            try:
                barrier.wait(5)
                return client_for(actor).post('/api/v1/memberships/', {'pharmacy': place.pk, 'email': target.email,
                    'role': 'CONTACT', 'employment_type': 'CASUAL'}, format='json').status_code
            finally: close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(invite, (self.owner, other, self.pharmacy))
            two = pool.submit(invite, (other, self.owner, pharmacy))
            self.assertEqual([one.result(timeout=10), two.result(timeout=10)], [201, 201])
