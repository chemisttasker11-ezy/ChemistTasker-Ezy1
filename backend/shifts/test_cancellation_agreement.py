from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import ValidationError

from shifts.cancellation_agreement import (
    manager_cancellation_consent,
    manager_cancellation_review,
    record_worker_cancellation_consent,
    worker_cancellation_review,
)
from shifts.cancellation_policy import POLICY_VERSION
from shifts.engagement import freeze_accepted_terms, shift_engagement_terms_version
from shifts.models import ShiftOffer


@override_settings(SECRET_KEY='synthetic-cancellation-agreement-tests')
class CancellationAgreementPrototypeTests(SimpleTestCase):
    def setUp(self):
        self.shift = SimpleNamespace(pk=1, pharmacy_id=2, employment_type='LOCUM', is_roster_container=False)
        self.manager = SimpleNamespace(pk=3)
        self.worker = SimpleNamespace(id=4)
        self.terms = {
            'acceptance_required': True, 'booking_source': 'PUBLIC',
            'shift_id': self.shift.pk, 'pharmacy_id': self.shift.pharmacy_id, 'worker_id': self.worker.id,
            'accepted_by_user_id': None, 'accepted_at': None,
            'pharmacy_name': 'Synthetic private pharmacy name',
            'worker_name': 'Synthetic private worker name',
            'occurrences': [
                {'slot_id': 10, 'date': '2027-02-01', 'agreed_rate': '75.00'},
                {'slot_id': 10, 'date': '2027-02-02', 'agreed_rate': '85.00'},
            ],
        }
        self.now = datetime(2026, 12, 2, 15, tzinfo=timezone.utc)

    def _accept(self, terms=None, *, offer_id=7, worker=None, now=None):
        terms = terms or self.terms
        worker = worker or self.worker
        terms = {**terms, 'worker_id': worker.id}
        review = worker_cancellation_review(shift=self.shift, offer_id=offer_id, terms=terms)
        accepted = record_worker_cancellation_consent(shift=self.shift, offer_id=offer_id, terms=terms, data={
            'terms_version': review['terms_version'], 'cancellation_policy_accepted': True,
        })
        with patch('shifts.engagement.timezone.now', return_value=now or self.now):
            snapshot, accepted_at = freeze_accepted_terms(terms=accepted, user=worker)
        snapshot['booking_occurrence_ids'] = [f"{row['slot_id']}:{row['date']}" for row in terms['occurrences']]
        return SimpleNamespace(pk=offer_id, shift_id=self.shift.pk, user_id=worker.id,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, engagement_terms_snapshot=snapshot,
            engagement_terms_accepted_at=accepted_at)

    def _manager_review(self, offer, tender='card', **overrides):
        return manager_cancellation_review(**{
            'shift': self.shift, 'actor': self.manager, 'offers': [offer],
            'dated_offer_ids': {offer.pk}, 'tender': tender, **overrides,
        })

    def _manager_accept(self, offer, token, tender='card', **overrides):
        return manager_cancellation_consent(**{
            'shift': self.shift, 'actor': self.manager, 'offers': [offer], 'tender': tender,
            'dated_offer_ids': {offer.pk},
            'data': {'cancellation_agreement_token': token, 'cancellation_policy_accepted': True}, **overrides,
        })

    def test_worker_covers_current_bands_in_digest_and_requires_explicit_new_ack(self):
        baseline = deepcopy(self.terms)
        review = worker_cancellation_review(shift=self.shift, offer_id=7, terms=self.terms)
        self.assertEqual(review['cancellation_compensation'], {
            'policy_version': POLICY_VERSION,
            'notice_bands': [
                {'minimum_notice_hours': 72, 'percent': 0},
                {'minimum_notice_hours': 48, 'percent': 5},
                {'minimum_notice_hours': 24, 'percent': 10},
            ],
            'before_start_percent': 15, 'at_or_after_start_percent': 20,
        })
        for supplied in ({'terms_version': shift_engagement_terms_version(self.terms),
                          'cancellation_policy_accepted': True},
                         {'terms_version': review['terms_version']},
                         {'terms_version': review['terms_version'], 'cancellation_policy_accepted': 'true'}):
            with self.assertRaises(ValidationError):
                record_worker_cancellation_consent(shift=self.shift, offer_id=7, terms=self.terms, data=supplied)
        with self.assertRaises(ValidationError):
            record_worker_cancellation_consent(shift=self.shift, offer_id=8, terms=self.terms, data={
                'terms_version': review['terms_version'], 'cancellation_policy_accepted': True,
            })
        self.assertEqual(self.terms, baseline)

    def test_same_policy_receipt_for_positive_and_waived_tenders_without_writes(self):
        offer = self._accept()
        old_snapshot = deepcopy(offer.engagement_terms_snapshot)
        for tender in ('card', 'pills', 'trial', 'pre_live', 'covered_days', 'suspension_repost'):
            with self.subTest(tender=tender):
                review = self._manager_review(offer, tender)
                self.assertEqual(review['status'], 'ready')
                self.assertEqual(review['policy'], old_snapshot['cancellation_compensation'])
                receipt = self._manager_accept(offer, review['token'], tender)
                self.assertEqual(receipt['tender'], tender)
                self.assertEqual(receipt['offers'][0]['occurrence_ids'], ['10:2027-02-01', '10:2027-02-02'])
                self.assertEqual(receipt['policy'], review['policy'])
                self.assertNotIn('Synthetic private', str(review))
        self.assertEqual(offer.engagement_terms_snapshot, old_snapshot)

    def test_stale_manager_review_cannot_be_used_for_another_user_site_tender_or_selection(self):
        offer = self._accept()
        token = self._manager_review(offer)['token']
        reduced = {**self.terms, 'occurrences': self.terms['occurrences'][:1]}
        other = SimpleNamespace(**{**vars(self.shift), 'pharmacy_id': 51})
        for scope in ({'actor': SimpleNamespace(pk=55)}, {'shift': other},
                      {'offers': [self._accept(reduced)]},
                      {'offers': [self._accept(now=self.now + timedelta(seconds=1))]},
                      {'offers': [self._accept(offer_id=8)]}, {'tender': 'pills'}):
            with self.subTest(scope=scope), self.assertRaises(ValidationError):
                self._manager_accept(offer, token, **scope)
        with self.assertRaises(ValidationError):
            self._manager_accept(offer, token, data={'cancellation_agreement_token': token})

    def test_multiple_offer_selection_reordering_is_stable_but_dropping_an_offer_is_not(self):
        one = self._accept()
        two = self._accept({**self.terms, 'occurrences': [
            {'slot_id': 11, 'date': '2027-02-03', 'agreed_rate': '85.00'},
        ]}, offer_id=8, worker=SimpleNamespace(id=6))
        token = self._manager_review(one, offers=[one, two])['token']
        receipt = self._manager_accept(one, token, offers=[two, one])
        self.assertEqual([row['offer_id'] for row in receipt['offers']], [7, 8])
        with self.assertRaises(ValidationError):
            self._manager_accept(one, token)

    def test_old_acceptance_or_retained_proof_for_different_dates_cannot_issue_new_consent(self):
        offer = self._accept()
        offer.engagement_terms_snapshot.pop('cancellation_policy_worker_consent')
        review = self._manager_review(offer)
        self.assertEqual(review['status'], 'worker_review_required')
        self.assertNotIn('token', review)
        with self.assertRaises(ValidationError) as caught:
            self._manager_accept(offer, 'old-token')
        self.assertEqual(caught.exception.detail['code'], 'worker_cancellation_review_required')
        offer = self._accept()
        offer.engagement_terms_snapshot['booking_occurrence_ids'].pop()
        offer.engagement_terms_snapshot['occurrences'] = offer.engagement_terms_snapshot['occurrences'][:1]
        self.assertEqual(self._manager_review(offer)['status'], 'worker_review_required')

    def test_new_site_does_not_mint_a_fresh_manager_review_against_old_site_proof(self):
        offer = self._accept()
        moved = SimpleNamespace(**{**vars(self.shift), 'pharmacy_id': 51})
        preview = self._manager_review(offer, shift=moved)
        self.assertEqual(preview['status'], 'worker_review_required')
        self.assertNotIn('token', preview)
        self.assertNotIn('Synthetic private', str(preview))

    def test_previously_issued_token_expires_and_needs_fresh_review_to_start(self):
        offer = self._accept()
        with patch('django.core.signing.time.time', return_value=1000):
            token = self._manager_review(offer)['token']
        with patch('django.core.signing.time.time', return_value=1901), self.assertRaises(ValidationError):
            self._manager_accept(offer, token)

    def test_roster_own_team_and_slotless_absent_from_prototype_agreement_scope(self):
        for shift, terms in (
            (SimpleNamespace(**{**vars(self.shift), 'is_roster_container': True}), self.terms),
            (self.shift, {**self.terms, 'booking_source': 'STAFF'}),
            (SimpleNamespace(**{**vars(self.shift), 'employment_type': 'FULL_TIME'}),
             {**self.terms, 'occurrences': []}),
        ):
            legacy = SimpleNamespace(pk=7, shift_id=shift.pk, user_id=4,
                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, engagement_terms_snapshot=terms,
                engagement_terms_accepted_at=None)
            self.assertEqual(worker_cancellation_review(shift=shift, offer_id=7, terms=terms), {})
            self.assertIs(record_worker_cancellation_consent(shift=shift, offer_id=7, terms=terms, data={}), terms)
            self.assertIsNone(self._manager_review(legacy, shift=shift))
            self.assertIsNone(self._manager_accept(legacy, None, shift=shift))

    def test_historical_dated_missing_evidence_is_not_a_real_exemption(self):
        offer = self._accept()
        offer.engagement_terms_snapshot = {}
        review = self._manager_review(offer)
        self.assertEqual(review['status'], 'worker_review_required')
        self.assertNotIn('token', review)
