"""Actual competing PostgreSQL transactions for approved recruitment facts."""
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4
from threading import Event

from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase
from rest_framework.exceptions import APIException

from billing.models import PostingPublicationRefund, PostingPurchase, RecruitmentVacancyClaim, ShiftPayment
from billing.recruitment_refunds import prepare_publication_refund
from billing.posting_purchase_publication import publish_paid_purchase
from billing.test_recruitment_policy import ApprovedRecruitmentFixture
from billing import test_subscription_grace_postgres as concurrency
from shifts.models import Shift, ShiftOffer


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
class RecruitmentPostgresContracts(ApprovedRecruitmentFixture, TransactionTestCase):
    captureOnCommitCallbacks = TestCase.captureOnCommitCallbacks
    worker = concurrency.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrency.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def compete(self, locked_row, actions):
        threads = []
        try:
            with transaction.atomic():
                type(locked_row).objects.select_for_update().get(pk=locked_row.pk)
                threads = [self.worker(action) for action in actions]
                for _, pid, _ in threads:
                    self.assert_waiting_for_lock(pid)
        finally:
            for thread, _, _ in threads:
                thread.join(20)
        outcomes = []
        for thread, _, results in threads:
            self.assertFalse(thread.is_alive())
            result = results.get(timeout=2)
            self.assertEqual(result[0], 'ok', result)
            outcomes.append(result[1])
        return outcomes

    def confirm_result(self, shift_id, offer_id):
        try:
            receipts = self.confirm_candidates(Shift.objects.get(pk=shift_id), [ShiftOffer.objects.get(pk=offer_id)])
            return ('confirmed', receipts)
        except APIException as exc:
            return ('refused', str(exc.detail.get('code', '')))

    def test_two_candidates_cannot_consume_the_same_paid_vacancy(self):
        purchase, shift = self.paid_post()
        first, second = self.candidate(shift), self.candidate(shift)
        outcomes = self.compete(shift, [lambda: self.confirm_result(shift.pk, first.pk),
                                       lambda: self.confirm_result(shift.pk, second.pk)])
        self.assertEqual([row[0] for row in outcomes].count('confirmed'), 1, outcomes)
        self.assertEqual([row[0] for row in outcomes].count('refused'), 1, outcomes)
        self.assertEqual(RecruitmentVacancyClaim.objects.filter(purchase=purchase).count(), 1)
        self.assertEqual(shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)

    def test_duplicate_same_candidate_confirmation_keeps_one_immutable_claim(self):
        purchase, shift = self.paid_post()
        offer = self.candidate(shift)
        outcomes = self.compete(shift, [lambda: self.confirm_result(shift.pk, offer.pk),
                                       lambda: self.confirm_result(shift.pk, offer.pk)])
        self.assertEqual(outcomes[0], outcomes[1], outcomes)
        self.assertEqual(outcomes[0][0], 'confirmed')
        self.assertEqual(RecruitmentVacancyClaim.objects.filter(purchase=purchase).count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)

    def test_competing_refund_requests_keep_one_durable_instruction(self):
        purchase, _ = self.paid_post(failure=True)
        body = self.refund_command(purchase)
        def prepare(key):
            return str(prepare_publication_refund(actor=self.owner, purchase_id=purchase.pk,
                                                  data={**body, 'request_key': key}).pk)
        outcomes = self.compete(self.pharmacy, [lambda: prepare(body['request_key']), lambda: prepare(body['request_key'])])
        self.assertEqual(outcomes[0], outcomes[1])
        self.assertEqual(PostingPublicationRefund.objects.count(), 1)
        self.assertFalse(Shift.objects.exists())

    def test_refund_preparation_wins_before_waiting_publication_and_money_is_preserved(self):
        purchase, _ = self.paid_post(failure=True)
        recorded, release = Event(), Event()
        original_create = PostingPublicationRefund.objects.create
        threads = []
        def pause_after_recording(**values):
            row = original_create(**values)
            recorded.set()
            if not release.wait(20):
                raise AssertionError('The competing publication did not reach the held lock.')
            return row
        try:
            with patch('billing.recruitment_refunds.PostingPublicationRefund.objects.create',
                       side_effect=pause_after_recording):
                threads.append(self.worker(lambda: str(prepare_publication_refund(
                    actor=self.owner, purchase_id=purchase.pk, data=self.refund_command(purchase)).pk)))
                self.assertTrue(recorded.wait(20), 'The refund transaction did not record its instruction.')
                publication = self.worker(lambda: str(publish_paid_purchase(purchase.pk).pk))
                threads.append(publication)
                _, pid, _ = publication
                self.assert_waiting_for_lock(pid)
                # The service owns its durable transaction. The other connection
                # demonstrably waits on that domain until the refund commits.
                release.set()
                for thread, _, _ in threads:
                    thread.join(20)
        finally:
            release.set()
            for thread, _, _ in threads:
                thread.join(20)
        for thread, _, results in threads:
            self.assertFalse(thread.is_alive())
            self.assertEqual(results.get(timeout=2)[0], 'ok')
        purchase.refresh_from_db()
        self.assertIsNone(purchase.published_shift_id)
        self.assertEqual(purchase.reconciliation_reason, 'PUBLICATION_REFUND_PENDING')
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(purchase.payment.status, 'paid')
