"""Protect the exact slot referenced by current interest or an open offer."""

from datetime import timedelta

from notifications.models import Notification
from shifts.models import ShiftCounterOffer, ShiftInterest, ShiftOffer
from shifts.test_shift_actions_contract import API, DAY, ShiftActionFixture, queued_emails


class PostedSlotRevisionTests(ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.posted = self.shift(single_user_only=False)
        self.slot = self.posted.slots.get()
        self.candidate = self.worker()
        self.url = f'{API}shifts/{self.posted.pk}/'
        self.replacement = {
            'description': 'Revised cover',
            'slots': [{'date': str(DAY + timedelta(days=1)), 'start_time': '10:00',
                       'end_time': '17:00', 'rate': '85.00'}],
        }

    def assert_slots_refused_without_side_effects(self, *relations):
        before_shift = type(self.posted).objects.values().get(pk=self.posted.pk)
        before_slots = list(self.posted.slots.values())
        before_relations = [(type(row), row.pk, type(row).objects.values().get(pk=row.pk)) for row in relations]
        before_notification_count = Notification.objects.count()
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True) as callbacks:
            response = self.owner_client.patch(self.url, self.replacement, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('existing slot', str(response.data['slots']))
        self.assertEqual(type(self.posted).objects.values().get(pk=self.posted.pk), before_shift)
        self.assertEqual(list(self.posted.slots.values()), before_slots)
        for model, pk, before in before_relations:
            self.assertEqual(model.objects.values().get(pk=pk), before)
        self.assertEqual(Notification.objects.count(), before_notification_count)
        self.assertEqual((callbacks, sent), ([], []))

    def test_slot_with_an_application_cannot_be_replaced(self):
        applied, _ = self.post(self.candidate, f'shifts/{self.posted.pk}/express_interest/',
                               {'slot_id': self.slot.pk})
        self.assertEqual(applied.status_code, 201, applied.data)
        self.assert_slots_refused_without_side_effects(self.posted.interests.get(slot=self.slot))

    def test_pending_counter_offer_keeps_its_exact_slot_even_without_a_current_application(self):
        # Isolate the counter relation; an API-created counter normally also generates an application.
        counter = ShiftCounterOffer.objects.create(shift=self.posted, user=self.candidate, message='Can do')
        proposed = counter.slots.create(slot=self.slot, slot_date=self.slot.date,
                                       proposed_start_time=self.slot.start_time, proposed_end_time=self.slot.end_time,
                                       proposed_rate='75.00')
        self.assertFalse(self.posted.interests.exists())
        self.assert_slots_refused_without_side_effects(counter, proposed)

    def test_pending_offer_keeps_its_exact_slot_and_original_terms(self):
        offered, _ = self.post(self.owner, f'shifts/{self.posted.pk}/accept_user/',
                               {'slot_id': self.slot.pk, 'user_id': self.candidate.pk})
        self.assertEqual(offered.status_code, 200, offered.data)
        offer = self.posted.offers.get(pk=offered.data['offer_id'], slot=self.slot, status=ShiftOffer.Status.PENDING)
        self.assertFalse(self.posted.interests.exists())
        self.assert_slots_refused_without_side_effects(offer)

    def test_cosmetic_edit_notifies_a_slot_applicant_without_replacing_slots(self):
        interest = ShiftInterest.objects.create(shift=self.posted, slot=self.slot, user=self.candidate)
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.patch(self.url, {'description': 'Updated cover'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.posted.slots.get().pk, self.slot.pk)
        interest.refresh_from_db()
        self.assertEqual(interest.slot_id, self.slot.pk)
        self.assertTrue(any(row['to'] == [self.candidate.email] for row in sent))

    def test_unencumbered_slot_can_still_be_replaced(self):
        # Ordinary shift-level interest has no foreign key to the replaced slot.
        interest = ShiftInterest.objects.create(shift=self.posted, user=self.candidate)
        with queued_emails(), self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.patch(self.url, self.replacement, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertNotEqual(self.posted.slots.get().pk, self.slot.pk)
        interest.refresh_from_db()
        self.assertIsNone(interest.slot_id)
