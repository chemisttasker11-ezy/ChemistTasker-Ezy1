"""A retained roster record grants history access, not a new work exception."""
from django.utils import timezone

from client_profile.characterization_support import client_for, make_staff_member
from memberships.models import Membership
from ratings.private_blocks import set_private_worker_block
from shifts import test_shift_actions_contract as actions
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftSaved, ShiftSlotAssignment
from shifts.private_blocks import filter_shift_opportunities


def response_rows(response):
    return response.data.get('results', []) if isinstance(response.data, dict) else response.data


class PrivateBlockCoverHistoryTests(actions.ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.candidate = self.worker()

    def block(self, worker=None):
        return set_private_worker_block(
            actor=self.owner, pharmacy_id=self.pharmacy.pk,
            worker_id=(worker or self.candidate).pk, blocked=True,
        )

    def released_cover(self, visibility='PLATFORM'):
        shift = self.shift(visibility='FULL_PART_TIME', is_roster_container=True)
        slot = shift.slots.get()
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=slot.date, user=self.candidate,
            is_rostered=True, unit_rate='60.00', rate_reason={'source': 'original roster'},
        )
        response = self.owner_client.post(
            f'/api/v1/roster-shifts/{shift.pk}/escalate/',
            {'target_visibility': visibility, 'fixed_rate': '70.00'}, format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertIsNotNone(assignment.cover_released_at)
        # Publish the already prepared occurrence; publication/notification contracts
        # are covered separately. Discovery below uses real persisted state.
        slot.refresh_from_db()
        slot.unpublished_at = None
        slot.save(update_fields=['unpublished_at'])
        shift.refresh_from_db()
        return shift, slot, assignment

    def test_released_history_does_not_restore_a_blocked_opportunity(self):
        shift, _, assignment = self.released_cover()
        self.block()
        visible = filter_shift_opportunities(Shift.objects.all(), self.candidate, preserve_existing=True)
        self.assertFalse(visible.filter(pk=shift.pk).exists())
        for route in ('public-shifts', 'shifts'):
            with self.subTest(route=route):
                response = client_for(self.candidate).get(f'/api/v1/{route}/')
                self.assertEqual(response.status_code, 200, response.data)
                self.assertNotIn(shift.pk, [row['id'] for row in response_rows(response)])
                self.assertNotIn('blocked', str(response.data).lower())
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())

    def test_history_detail_survives_membership_removal_without_granting_stranger_access(self):
        shift, _, assignment = self.released_cover('LOCUM_CASUAL')
        shift.dedicated_user = self.worker()
        shift.save(update_fields=['dedicated_user'])
        Membership.objects.filter(user=self.candidate).delete()
        self.block()
        worker_client = client_for(self.candidate)
        detail = worker_client.get(f'/api/v1/shifts/{shift.pk}/')
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertNotIn('blocked', str(detail.data).lower())
        roster = worker_client.get(f'/api/v1/roster-worker/{assignment.pk}/')
        self.assertEqual(roster.status_code, 200, roster.data)
        self.assertEqual(roster.data['user'], self.candidate.pk)
        self.assertIsNotNone(roster.data['cover_released_at'])
        self.assertEqual(str(roster.data['unit_rate']), '60.00')
        stranger = self.worker(employment_type=None)
        for path in (f'shifts/{shift.pk}', f'roster-worker/{assignment.pk}'):
            self.assertEqual(client_for(stranger).get(f'/api/v1/{path}/').status_code, 404)

    def test_history_access_cannot_apply_save_or_accept_new_work(self):
        shift, _, assignment = self.released_cover()
        pending = ShiftOffer.objects.create(shift=shift, user=self.candidate)
        self.block()
        worker_client = client_for(self.candidate)
        self.assertEqual(worker_client.get(f'/api/v1/shifts/{shift.pk}/').status_code, 200)
        for path, data in (
            (f'shifts/{shift.pk}/express_interest/', {}),
            ('shift-saved/', {'shift': shift.pk}),
            (f'shift-offers/{pending.pk}/accept/', {}),
        ):
            with self.subTest(path=path), actions.queued_emails():
                response = worker_client.post(f'/api/v1/{path}', data, format='json')
                self.assertEqual(response.status_code, 404, response.data)
                self.assertNotIn('block', str(response.data).lower())
        response = self.owner_client.post(f'/api/v1/shifts/{shift.pk}/accept_user/',
                                          {'user_id': self.candidate.pk}, format='json')
        self.assertEqual(response.status_code, 404, response.data)
        self.assertFalse(ShiftInterest.objects.filter(shift=shift, user=self.candidate).exists())
        self.assertFalse(ShiftSaved.objects.filter(shift=shift, user=self.candidate).exists())
        pending.refresh_from_db()
        self.assertEqual(pending.status, ShiftOffer.Status.PENDING)
        self.assertEqual(list(shift.slot_assignments.values_list('pk', flat=True)), [assignment.pk])

    def test_current_booking_and_accepted_offer_survive_an_unrelated_released_record(self):
        shift, slot, retained = self.released_cover()
        replacement = self.worker()
        confirmed_offer = ShiftOffer.objects.create(
            shift=shift, slot=slot, offered_slot_date=slot.date, user=replacement,
            status=ShiftOffer.Status.ACCEPTED,
        )
        current = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=slot.date, user=replacement, source_offer=confirmed_offer,
        )
        awaiting = self.shift(visibility='PLATFORM')
        offer = ShiftOffer.objects.create(
            shift=awaiting, user=replacement, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        )
        self.block()
        self.block(replacement)
        for worker, count in ((self.candidate, 0), (replacement, 1)):
            response = client_for(worker).get('/api/v1/dashboard/pharmacist/?workspace=platform')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data['confirmed_shifts_count'], count)
            self.assertNotIn('blocked', str(response.data).lower())
        client = client_for(replacement)
        self.assertEqual(client.get(f'/api/v1/shifts/{shift.pk}/').status_code, 200)
        self.assertEqual(client.get(f'/api/v1/shift-offers/{offer.pk}/').status_code, 200)
        self.assertEqual(set(shift.slot_assignments.values_list('pk', flat=True)), {retained.pk, current.pk})

    def test_community_dashboard_excludes_current_assignments_not_retained_history(self):
        for role, path in (('PHARMACIST', 'pharmacist'), ('ASSISTANT', 'otherstaff')):
            with self.subTest(role=role):
                if role == 'PHARMACIST':
                    worker = self.candidate
                else:
                    worker, member = make_staff_member(self.pharmacy, role=role)
                    member.employment_type = 'CASUAL'
                    member.save(update_fields=['employment_type'])
                shift = self.shift(visibility='LOCUM_CASUAL')
                Shift.objects.filter(pk=shift.pk).update(role_needed=role)
                slot = shift.slots.get()
                retained = ShiftSlotAssignment.objects.create(
                    shift=shift, slot=slot, slot_date=slot.date, user=worker,
                    cover_released_at=timezone.now(), is_rostered=True,
                )
                # Another worker's current row must not combine with this worker's
                # retained row in an exclusion across a multi-valued relation.
                replacement = self.worker()
                ShiftSlotAssignment.objects.create(
                    shift=shift, slot=slot, slot_date=slot.date, user=replacement,
                )
                response = client_for(worker).get(
                    f'/api/v1/dashboard/{path}/?workspace=internal&pharmacy_id={self.pharmacy.pk}',
                )
                self.assertEqual(response.status_code, 200, response.data)
                self.assertIn(shift.pk, [row['id'] for row in response.data['community_shifts']])
                self.assertEqual(response.data['confirmed_shifts_count'], 0)
                self.assertTrue(ShiftSlotAssignment.objects.filter(pk=retained.pk).exists())
                blocked = set_private_worker_block(
                    actor=self.owner, pharmacy_id=self.pharmacy.pk, worker_id=worker.pk, blocked=True,
                )
                self.assertTrue(blocked['blocked'])
                hidden = client_for(worker).get(
                    f'/api/v1/dashboard/{path}/?workspace=internal&pharmacy_id={self.pharmacy.pk}',
                )
                self.assertEqual(hidden.status_code, 200, hidden.data)
                self.assertNotIn(shift.pk, [row['id'] for row in hidden.data['community_shifts']])
