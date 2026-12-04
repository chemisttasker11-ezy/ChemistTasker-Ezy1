"""Private future-work preferences, through real permissions and booking paths."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import monotonic, sleep
from unittest import mock, skipUnless

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase
from rest_framework.exceptions import NotFound

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from ratings.models import PharmacyWorkerBlock
from ratings.private_blocks import set_private_worker_block
from shifts import test_shift_actions_contract as actions
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftSaved, ShiftSlotAssignment
from shifts.private_blocks import filter_shift_opportunities, require_new_work_allowed


def block_url(pharmacy, worker):
    return f'/api/v1/ratings/pharmacy-worker-blocks/{pharmacy.pk}/{worker.pk}/'


class PrivateWorkerBlockTests(actions.ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.candidate = self.worker()
        self.url = block_url(self.pharmacy, self.candidate)

    def block(self, blocked=True, actor=None):
        result = client_for(actor or self.owner).put(self.url, {'blocked': blocked}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        return result

    def test_owner_can_read_confirm_retry_and_unblock_one_private_record(self):
        first = client_for(self.owner).get(self.url)
        self.assertEqual(first.status_code, 200)
        self.assertFalse(first.data['blocked'])
        self.block()
        self.block()
        self.assertEqual(PharmacyWorkerBlock.objects.count(), 1)
        self.assertEqual(PharmacyWorkerBlock.objects.get().updated_by_id, self.owner.pk)
        final = self.block(False)
        self.assertFalse(final.data['blocked'])
        self.assertEqual(PharmacyWorkerBlock.objects.count(), 1)
        self.assertEqual(final['Cache-Control'], 'private, no-store')
        self.assertIn('Authorization', final['Vary'])
        self.assertIn('Cookie', final['Vary'])

    def test_worker_stranger_and_other_owner_cannot_observe_or_change_private_setting(self):
        self.block()
        stranger = make_user('PHARMACIST')
        other_owner, _ = make_owner_with_pharmacy('Other pharmacy')
        for actor in (self.candidate, stranger, other_owner):
            client = client_for(actor)
            for response in (client.get(self.url), client.put(self.url, {'blocked': False}, format='json')):
                self.assertEqual(response.status_code, 404, response.data)
                self.assertNotIn('blocked', response.data)
                self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertTrue(PharmacyWorkerBlock.objects.get().blocked)
        self.assertIn(client_for().get(self.url).status_code, (401, 403))

    def test_roster_capability_is_pharmacy_scoped_and_revocation_is_current(self):
        manager = make_user('PHARMACY_MANAGER')
        assignment = PharmacyAdmin.objects.create(
            user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
        )
        self.block(actor=manager)
        assignment.is_active = False
        assignment.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(self.url).status_code, 404)
        self.assertEqual(client_for(manager).put(self.url, {'blocked': False}, format='json').status_code, 404)

    def test_invalid_payload_cannot_write_or_mass_assign_owner(self):
        for data in ({}, {'blocked': None}, {'blocked': True, 'updated_by': self.candidate.pk}, []):
            response = client_for(self.owner).put(self.url, data, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(PharmacyWorkerBlock.objects.exists())

    def test_owner_pharmacist_can_be_a_worker_but_manager_identity_is_not_a_worker(self):
        owner_worker, _ = make_owner_with_pharmacy('Owner pharmacist workplace')
        profile = owner_worker.owneronboarding
        profile.role = 'PHARMACIST'
        profile.save(update_fields=['role'])
        url = block_url(self.pharmacy, owner_worker)
        response = client_for(self.owner).put(url, {'blocked': True}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['blocked'])
        manager, _ = make_owner_with_pharmacy('Unrelated manager')
        self.assertEqual(client_for(self.owner).get(block_url(self.pharmacy, manager)).status_code, 404)
        # Existing preferences remain manageable if the worker changes persona.
        profile.role = 'MANAGER'
        profile.save(update_fields=['role'])
        response = client_for(self.owner).put(url, {'blocked': False}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data['blocked'])

    def test_hidden_only_for_that_worker_and_future_outside_work(self):
        public = self.shift(visibility='PLATFORM')
        internal = self.shift(is_roster_container=True)
        own_team = self.shift(visibility='FULL_PART_TIME')
        _, other_pharmacy = make_owner_with_pharmacy('Other pharmacy')
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(other_pharmacy)
        other = Shift.objects.create(pharmacy=other_pharmacy, role_needed='PHARMACIST', visibility='PLATFORM')
        self.block()
        visible = set(filter_shift_opportunities(Shift.objects.all(), self.candidate).values_list('pk', flat=True))
        self.assertNotIn(public.pk, visible)
        self.assertTrue({internal.pk, own_team.pk, other.pk}.issubset(visible))
        require_new_work_allowed(internal, self.candidate)
        require_new_work_allowed(own_team, self.candidate)
        with self.assertRaises(NotFound):
            require_new_work_allowed(public, self.candidate)
        self.block(False)
        self.assertTrue(filter_shift_opportunities(Shift.objects.all(), self.candidate).filter(pk=public.pk).exists())

    def test_existing_assignment_and_worker_accepted_offer_remain_readable(self):
        assigned = self.shift()
        slot = assigned.slots.get()
        assignment = ShiftSlotAssignment.objects.create(shift=assigned, slot=slot, slot_date=slot.date, user=self.candidate)
        accepted = self.shift()
        offer = ShiftOffer.objects.create(shift=accepted, user=self.candidate,
                                         status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.block()
        visible = filter_shift_opportunities(Shift.objects.all(), self.candidate, preserve_existing=True)
        self.assertTrue(visible.filter(pk=assigned.pk).exists())
        self.assertTrue(visible.filter(pk=accepted.pk).exists())
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.assertEqual(client_for(self.candidate).get(f'/api/v1/shift-offers/{offer.pk}/').status_code, 200)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_block_refuses_pending_offer_and_new_interest_without_disclosing_reason(self):
        shift = self.shift()
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate)
        self.block()
        for path in (f'shifts/{shift.pk}/express_interest/', f'shift-offers/{offer.pk}/accept/'):
            response, _ = self.post(self.candidate, path)
            self.assertEqual(response.status_code, 404, response.data)
            self.assertNotIn('block', str(response.data).lower())
        self.assertFalse(ShiftInterest.objects.exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.block(False)
        response, _ = self.post(self.candidate, f'shifts/{shift.pk}/express_interest/')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ShiftInterest.objects.filter(user=self.candidate).count(), 1)

    def test_dashboard_does_not_reintroduce_hidden_public_or_pending_opportunities(self):
        shift = self.shift(visibility='PLATFORM')
        ShiftOffer.objects.create(shift=shift, user=self.candidate)
        client = client_for(self.candidate)
        before = client.get('/api/v1/dashboard/pharmacist/?workspace=platform')
        self.assertEqual(before.status_code, 200, before.data)
        self.assertIn(shift.pk, [row['id'] for row in before.data['community_shifts']])
        self.block()
        after = client.get('/api/v1/dashboard/pharmacist/?workspace=platform')
        self.assertEqual(after.status_code, 200, after.data)
        self.assertEqual(after.data['community_shifts_count'], 0)
        for key in ('shifts', 'community_shifts', 'recommended_shifts'):
            self.assertNotIn(shift.pk, [row['id'] for row in after.data[key]], key)

    def test_block_after_worker_accepts_does_not_cancel_canonical_confirmation(self):
        shift = self.shift()
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate)
        with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=actions.booking_terms_for_contract):
            response, _ = self.post(self.candidate, f'shift-offers/{offer.pk}/accept/')
        self.assertEqual(response.status_code, 200, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.block()
        with actions.queued_emails():
            confirmed = actions.confirm_free_booking(self.owner, offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertEqual(ShiftSlotAssignment.objects.filter(shift=shift, user=self.candidate).count(), 1)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL row locks are required.')
class PrivateBlockConcurrencyTests(TransactionTestCase):
    worker = actions.ShiftActionFixture.worker
    shift = actions.ShiftActionFixture.shift

    def setUp(self):
        actions.ShiftActionFixture.setUp(self)
        self.candidate = self.worker()

    def test_concurrent_confirmed_block_requests_keep_one_record(self):
        barrier = Barrier(2)
        url = block_url(self.pharmacy, self.candidate)

        def send(blocked):
            close_old_connections()
            try:
                actor = type(self.owner).objects.get(pk=self.owner.pk)
                barrier.wait(timeout=10)
                response = client_for(actor).put(url, {'blocked': blocked}, format='json')
                return response.status_code, response.data
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(send, value) for value in (True, False)]
            results = [future.result(timeout=20) for future in futures]
        self.assertEqual([status for status, _ in results], [200, 200], results)
        self.assertEqual(PharmacyWorkerBlock.objects.count(), 1)

    def test_pending_acceptance_waits_for_block_and_rechecks_after_commit(self):
        shift = self.shift()
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate)
        entered = Event()

        def accept():
            close_old_connections()
            try:
                actor = type(self.candidate).objects.get(pk=self.candidate.pk)
                entered.set()
                return client_for(actor).post(f'/api/v1/shift-offers/{offer.pk}/accept/', {}, format='json')
            finally:
                connections.close_all()

        with actions.queued_emails(), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(self.candidate).objects.select_for_update(no_key=True).get(pk=self.candidate.pk)
                future = pool.submit(accept)
                self.assertTrue(entered.wait(5))
                sleep(.1)
                self.assertFalse(future.done(), 'Acceptance did not wait for the worker admission lock.')
                set_private_worker_block(actor=self.owner, pharmacy_id=self.pharmacy.pk,
                                         worker_id=self.candidate.pk, blocked=True)
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 404, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_save_waiting_for_shift_does_not_hold_worker_admission_lock(self):
        """A save and shift-first booking can both finish without lock inversion."""
        shift = self.shift()
        entered = Event()
        writer = {}

        def save_shift():
            close_old_connections()
            try:
                actor = type(self.candidate).objects.get(pk=self.candidate.pk)
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    writer['pid'] = cursor.fetchone()[0]
                entered.set()
                return client_for(actor).post('/api/v1/shift-saved/', {'shift': shift.pk}, format='json')
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=shift.pk)
                future = pool.submit(save_shift)
                self.assertTrue(entered.wait(5))
                deadline = monotonic() + 5
                waiting = False
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT pg_stat_clear_snapshot()')
                        cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s', [writer['pid']])
                        row = cursor.fetchone()
                    if row and row[0] == 'Lock':
                        waiting = True
                        break
                    sleep(.02)
                self.assertTrue(waiting, 'Save did not reach the contended shift lock.')
                with connection.cursor() as cursor:
                    cursor.execute("SET LOCAL lock_timeout = '2s'")
                # This succeeds only if the waiting save has not locked the worker.
                type(self.candidate).objects.select_for_update(no_key=True).get(pk=self.candidate.pk)
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ShiftSaved.objects.filter(shift=shift, user=self.candidate).count(), 1)
