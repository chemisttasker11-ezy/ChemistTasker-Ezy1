"""Independent recovery regressions through the actual recruitment HTTP routes."""
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase

from billing import test_recruitment_policy as fixtures
from billing import test_recruitment_fulfillment as http_fixtures
from billing import test_subscription_grace_postgres as concurrency
from billing.models import (
    FulfillmentCheckout, LocumFeeConfirmation, PostedTrialUsage,
    RecruitmentVacancyClaim, ShiftPayment,
)
from client_profile.characterization_support import client_for, make_user
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment


class RecruitmentReplayReviewTests(fixtures.ApprovedRecruitmentFixture, TestCase):
    send_and_accept = http_fixtures.RecruitmentFulfillmentHTTPTests.send_and_accept
    body = http_fixtures.RecruitmentFulfillmentHTTPTests.body
    confirm = http_fixtures.RecruitmentFulfillmentHTTPTests.confirm

    def setUp(self):
        super().setUp()
        self.posting['single_user_only'] = False

    def internal_offer(self):
        created = self.client.post('/api/v1/shifts/',
            {**self.posting, 'visibility': 'FULL_PART_TIME'}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        return self.send_and_accept(Shift.objects.get(pk=created.data['id']), employee=True)

    def test_internal_confirmation_lost_response_replays_without_effects(self):
        offer = self.internal_offer()
        with patch('shifts.emails.send_shift_payment_finalized_notifications') as notify:
            with self.captureOnCommitCallbacks(execute=True):
                confirmed = self.confirm(offer, 'internal_recruitment')
            self.assertEqual(confirmed.status_code, 200, confirmed.data)
            with self.captureOnCommitCallbacks(execute=True):
                replay = self.confirm(offer, 'internal_recruitment')
            self.assertEqual(replay.status_code, 200, replay.data)
            self.assertTrue(replay.data['replayed'])
            self.assertEqual(replay.data['confirmation_method'], 'internal_recruitment')
            self.assertEqual(replay.data['finalized_offers'], 1)
            self.assertEqual(notify.call_count, 1)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        for model in (ShiftPayment, FulfillmentCheckout, RecruitmentVacancyClaim,
                      PostedTrialUsage, LocumFeeConfirmation, ShiftSlotAssignment):
            self.assertFalse(model.objects.exists(), model.__name__)
        self.provider_create.assert_not_called()

    def test_internal_replay_cannot_bypass_current_owner_account_state(self):
        offer = self.internal_offer()
        confirmed = self.confirm(offer, 'internal_recruitment')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        refused = self.confirm(offer, 'internal_recruitment')
        self.assertIn(refused.status_code, (400, 403), refused.data)
        self.assertFalse(FulfillmentCheckout.objects.exists())

    def test_purchased_replay_refuses_conflicting_candidate_slot_and_date_selectors(self):
        purchase, shift = self.paid_post()
        offer = self.send_and_accept(shift)
        confirmed = self.confirm(offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        other = make_user('ASSISTANT')
        for changes in (
            {'candidate_id': other.pk},
            {'slot_ids': [999999]},
            {'occurrence_ids': {str(offer.pk): ['999999:2026-12-08']}},
        ):
            with self.subTest(changes=changes):
                response = self.client.post(f'/api/v1/billing/charge-fulfillment/{shift.pk}/',
                    {**self.body(offer, 'posting_purchase'), **changes}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(RecruitmentVacancyClaim.objects.filter(purchase=purchase).count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertFalse(FulfillmentCheckout.objects.exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
class RecruitmentReplayPostgresReviewTests(fixtures.ApprovedRecruitmentFixture, TransactionTestCase):
    send_and_accept = http_fixtures.RecruitmentFulfillmentHTTPTests.send_and_accept
    body = http_fixtures.RecruitmentFulfillmentHTTPTests.body
    internal_offer = RecruitmentReplayReviewTests.internal_offer
    worker = concurrency.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrency.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def setUp(self):
        super().setUp()
        self.posting['single_user_only'] = False

    def test_simultaneous_internal_confirmation_retries_finalize_once(self):
        offer = self.internal_offer()
        body = self.body(offer, 'internal_recruitment')
        jobs = []
        with patch('shifts.emails.send_shift_payment_finalized_notifications') as notify:
            try:
                with transaction.atomic():
                    Shift.objects.select_for_update().get(pk=offer.shift_id)
                    jobs = [self.worker(lambda: client_for(self.owner).post(
                        f'/api/v1/billing/charge-fulfillment/{offer.shift_id}/',
                        body, format='json')) for _ in range(2)]
                    for _, pid, _ in jobs:
                        self.assert_waiting_for_lock(pid)
            finally:
                for thread, _, _ in jobs:
                    thread.join(15)
            responses = []
            for thread, _, results in jobs:
                self.assertFalse(thread.is_alive(), 'Internal replay must not deadlock.')
                kind, response = results.get(timeout=2)
                self.assertEqual(kind, 'ok', response)
                self.assertEqual(response.status_code, 200, response.data)
                responses.append(response)
            self.assertEqual(sorted(bool(row.data.get('replayed')) for row in responses), [False, True])
            self.assertEqual(notify.call_count, 1)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        for model in (ShiftPayment, FulfillmentCheckout, RecruitmentVacancyClaim,
                      PostedTrialUsage, LocumFeeConfirmation, ShiftSlotAssignment):
            self.assertFalse(model.objects.exists(), model.__name__)
        self.provider_create.assert_not_called()
