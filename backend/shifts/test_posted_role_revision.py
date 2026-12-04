"""GM-10-Q06: a posted vacancy cannot silently become a different role."""

from datetime import time, timedelta

from django.utils import timezone

from client_profile.characterization_support import client_for
from shifts.models import Shift, ShiftInterest, ShiftOffer
from shifts.test_shift_posting_contract import API, DAY, ShiftPostingFixture, queued_emails


class PostedRoleRevisionTests(ShiftPostingFixture):
    def patch(self, shift, **values):
        return client_for(self.owner).patch(f'{API}shifts/{shift.pk}/', values, format='json')

    def detail(self, shift, actor=None):
        response = client_for(actor or self.owner).get(f'{API}shifts/{shift.pk}/')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_new_role_requires_new_post_with_or_without_existing_interest_or_offer(self):
        worker = self.member('CASUAL', role='ASSISTANT', user_role='OTHER_STAFF')
        for prior in ('none', 'interest', 'offer', 'withdrawn', 'unpublished replacement'):
            with self.subTest(prior=prior):
                created, _ = self.post_shift(role_needed='ASSISTANT', employment_type='CASUAL',
                    slots=[{'date': str(DAY), 'start_time': '09:00', 'end_time': '17:00'}])
                self.assertEqual(created.status_code, 201, created.data)
                shift = Shift.objects.get(pk=created.data['id'])
                if prior == 'interest':
                    ShiftInterest.objects.create(shift=shift, user=worker)
                elif prior == 'offer':
                    ShiftOffer.objects.create(shift=shift, user=worker, status=ShiftOffer.Status.PENDING)
                if prior == 'withdrawn':
                    shift.withdrawn_at = timezone.now()
                    shift.save(update_fields=['withdrawn_at'])
                elif prior == 'unpublished replacement':
                    shift.slots.create(date=DAY + timedelta(days=1), start_time=time(9),
                                       end_time=time(17), unpublished_at=timezone.now())
                self.assertIs(self.detail(shift)['role_change_requires_new_post'], True)
                original_slots = set(shift.slots.values_list('pk', flat=True))
                with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
                    refused = self.patch(shift, role_needed='TECHNICIAN', description='Wrong-role edit')
                self.assertEqual(refused.status_code, 400, refused.data)
                self.assertIn('new post', str(refused.data['role_needed']).lower())
                shift.refresh_from_db()
                self.assertEqual((shift.role_needed, shift.description), ('ASSISTANT', 'Cover'))
                self.assertEqual(set(shift.slots.values_list('pk', flat=True)), original_slots)
                self.assertEqual(sent, [])
                if prior == 'offer':
                    self.assertEqual(shift.offers.get().status, ShiftOffer.Status.PENDING)
                if prior == 'interest':
                    self.assertTrue(shift.interests.filter(user=worker).exists())

    def test_same_role_and_description_edit_are_still_allowed(self):
        created, _ = self.post_shift()
        self.assertEqual(created.status_code, 201, created.data)
        shift = Shift.objects.get(pk=created.data['id'])
        worker = self.member('LOCUM')
        interest = ShiftInterest.objects.create(shift=shift, user=worker)
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            edited = self.patch(shift, role_needed=shift.role_needed, description='Updated cover')
        self.assertEqual(edited.status_code, 200, edited.data)
        shift.refresh_from_db()
        self.assertEqual((shift.role_needed, shift.description), ('PHARMACIST', 'Updated cover'))
        self.assertTrue(ShiftInterest.objects.filter(pk=interest.pk).exists())
        self.assertTrue(any(email['to'] == (worker.email,) for email in sent))

    def test_ordinary_role_guard_does_not_treat_a_roster_container_as_an_advertisement(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                     role_needed='PHARMACIST', visibility='LOCUM_CASUAL',
                                     is_roster_container=True)
        self.assertIs(self.detail(shift)['role_change_requires_new_post'], False)
        response = self.patch(shift, role_needed='ASSISTANT')
        self.assertEqual(response.status_code, 200, response.data)
        shift.refresh_from_db()
        self.assertEqual(shift.role_needed, 'ASSISTANT')

    def test_unpublished_work_stays_private_and_editable(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                     role_needed='ASSISTANT', employment_type='CASUAL',
                                     visibility='LOCUM_CASUAL')
        slot = shift.slots.create(date=DAY, start_time=time(9), end_time=time(17),
                                  unpublished_at=timezone.now())
        self.assertIs(self.detail(shift)['role_change_requires_new_post'], False)
        response = self.patch(shift, role_needed='TECHNICIAN')
        self.assertEqual(response.status_code, 200, response.data)
        shift.refresh_from_db()
        slot.refresh_from_db()
        self.assertEqual(shift.role_needed, 'TECHNICIAN')
        self.assertIsNotNone(slot.unpublished_at)

    def test_role_lock_projection_is_only_for_manager_detail_and_cannot_be_overridden(self):
        created, _ = self.post_shift()
        self.assertEqual(created.status_code, 201, created.data)
        shift = Shift.objects.get(pk=created.data['id'])
        worker = self.member('LOCUM')
        self.assertIs(self.detail(shift)['role_change_requires_new_post'], True)
        self.assertNotIn('role_change_requires_new_post', self.detail(shift, worker))
        listed = client_for(self.owner).get(f'{API}shifts/')
        self.assertEqual(listed.status_code, 200, listed.data)
        rows = listed.data['results'] if isinstance(listed.data, dict) else listed.data
        self.assertNotIn('role_change_requires_new_post', next(row for row in rows if row['id'] == shift.pk))
        refused = self.patch(shift, role_needed='ASSISTANT', role_change_requires_new_post=False)
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn('role_needed', refused.data)

    def test_dedicated_work_has_no_ordinary_advertisement_role_lock(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                     role_needed='ASSISTANT', employment_type='CASUAL',
                                     visibility='LOCUM_CASUAL',
                                     dedicated_user=self.member('CASUAL', role='ASSISTANT', user_role='OTHER_STAFF'))
        self.assertIs(self.detail(shift)['role_change_requires_new_post'], False)
