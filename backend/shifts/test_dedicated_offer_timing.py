from datetime import date, datetime, time, timedelta, timezone
from unittest.mock import patch

from notifications.models import Notification
from onboarding.models import PharmacistOnboarding
from shifts.models import Shift, ShiftOffer, ShiftSlot
from shifts.test_shift_posting_contract import ShiftPostingFixture


class DedicatedOfferTimingTests(ShiftPostingFixture):
    # NSW pharmacy at 09:00 AEDT. Still the previous UTC calendar date.
    now = datetime(2026, 12, 1, 22, tzinfo=timezone.utc)
    day = date(2026, 12, 2)

    def setUp(self):
        super().setUp()
        self.worker = self.member('LOCUM')
        PharmacistOnboarding.objects.create(user=self.worker, verified=True)

    def slot(self, start, *, offset=0, **overrides):
        return {
            'date': (self.day + timedelta(days=offset)).isoformat(),
            'start_time': start,
            'end_time': '17:00',
            'rate': '70.00',
            **overrides,
        }

    def post_dedicated(self, slots, *, grouped=False):
        with patch('django.utils.timezone.now', return_value=self.now):
            return self.post_shift(
                dedicated_user=self.worker.pk, slots=slots, single_user_only=grouped,
            )

    def test_started_individual_or_group_rolls_back_the_whole_private_post(self):
        for grouped in (False, True):
            for start in ('08:59', '09:00'):
                with self.subTest(grouped=grouped, start=start):
                    response, sent = self.post_dedicated(
                        [self.slot(start), self.slot('10:00', offset=1)], grouped=grouped,
                    )
                    self.assertEqual((
                        response.status_code,
                        Shift.objects.filter(dedicated_user=self.worker).count(),
                        ShiftSlot.objects.filter(shift__pharmacy=self.pharmacy).count(),
                        ShiftOffer.objects.filter(user=self.worker).count(),
                        Notification.objects.filter(user=self.worker).count(),
                        len(sent),
                    ), (400, 0, 0, 0, 0, 0))
                    self.assertIn('already started', str(response.data['slots']))

    def test_group_rejects_a_started_actual_recurring_occurrence(self):
        response, sent = self.post_dedicated([
            self.slot('09:00', is_recurring=True, recurring_days=[3, 4],
                      recurring_end_date=(self.day + timedelta(days=1)).isoformat()),
        ], grouped=True)
        self.assertEqual(response.status_code, 400)
        self.assertIn('already started', str(response.data['slots']))
        self.assertFalse(Shift.objects.filter(dedicated_user=self.worker).exists())
        self.assertFalse(ShiftOffer.objects.filter(user=self.worker).exists())
        self.assertEqual(sent, [])

    def test_future_individual_siblings_keep_exact_selected_date_and_cutoff(self):
        response, sent = self.post_dedicated([self.slot('09:01'), self.slot('10:00', offset=3)])
        self.assertEqual(response.status_code, 201, response.data)
        rows = ShiftOffer.objects.filter(shift_id=response.data['id']).order_by('offered_slot_date')
        self.assertEqual(
            list(rows.values_list('user_id', 'offered_slot_date', 'offered_start_time', 'expires_at')),
            [
                (self.worker.pk, self.day, time(9, 1), self.now + timedelta(minutes=1)),
                (self.worker.pk, self.day + timedelta(days=3), time(10), self.now + timedelta(hours=48)),
            ],
        )
        self.assertEqual([e['to'] for e in sent if e['template'] == 'emails/shift_offer.html'], [(self.worker.email,)])

    def test_future_group_keeps_one_offer_and_ignores_nonoccurrence_recurrence_anchor(self):
        response, sent = self.post_dedicated(
            [
                # Wednesday anchor has passed, but only Thursday is advertised.
                self.slot('08:59', is_recurring=True, recurring_days=[4],
                          recurring_end_date=(self.day + timedelta(days=1)).isoformat()),
                self.slot('09:01'),
            ],
            grouped=True,
        )
        self.assertEqual(response.status_code, 201, response.data)
        offer = ShiftOffer.objects.get(shift_id=response.data['id'], user=self.worker)
        self.assertIsNone(offer.slot_id)
        self.assertIsNone(offer.offered_slot_date)
        self.assertEqual(offer.expires_at, self.now + timedelta(minutes=1))
        self.assertEqual([e['to'] for e in sent if e['template'] == 'emails/shift_offer.html'], [(self.worker.email,)])
