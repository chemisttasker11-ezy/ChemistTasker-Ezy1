from dataclasses import replace
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from client_profile.characterization_support import client_for, make_user
from shifts.cancellation_port import cancellation_services
from shifts.cancellation_referrals import (referral_link, referral_preview, consent_to_referral, decide_replacement)
from shifts.booking_cancellation import cancellation_preview, request_cancellation, review_worker_cancellation
from shifts.models import ShiftInterest, ShiftOffer, ShiftSlotAssignment
from shifts.test_booking_cancellation import CancellationFixture


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class ReplacementReferralTests(CancellationFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.case = self.cancel()
        self.candidate = make_user('PHARMACIST')
        self.token = parse_qs(urlsplit(referral_link(self.case, self.worker)).query)['token'][0]
        # Only the injected cross-package boundary is replaced. The integrated
        # M13 current-audience implementation has its own permission cohort.
        self.visibility = patch('shifts.cancellation_referrals.cancellation_services', return_value=replace(
            cancellation_services(), referral_visible=lambda shift, actor: True))
        self.visibility.start()
        self.addCleanup(self.visibility.stop)

    def apply(self):
        return ShiftInterest.objects.create(shift=self.shift, slot=self.assignment.slot, user=self.candidate)

    def fill(self, assignment=None, status='ACCEPTED'):
        original = assignment or self.assignment
        offer = ShiftOffer.objects.create(shift=self.shift, slot=original.slot, user=self.candidate, status=status)
        return ShiftSlotAssignment.objects.create(shift=self.shift, slot=original.slot, slot_date=original.slot_date,
            user=self.candidate, source_offer=offer, unit_rate=original.unit_rate,
            engagement_terms_snapshot=original.engagement_terms_snapshot, engagement_terms_accepted_at=self.now)

    def test_consent_requires_existing_application_and_never_creates_booking_or_shares_case_evidence(self):
        data = referral_preview(self.candidate, self.token)
        self.assertEqual(set(data), {'shift_id', 'application_url', 'applied', 'already_suggested', 'can_consent'})
        self.assertFalse(data['applied'])
        with self.assertRaises(ValidationError):
            consent_to_referral(self.candidate, token=self.token, request_key=uuid4(), consent=True)
        self.apply()
        before = ShiftSlotAssignment.objects.count()
        key = uuid4()
        data = consent_to_referral(self.candidate, token=self.token, request_key=key, consent=True)
        consent_to_referral(self.candidate, token=self.token, request_key=key, consent=True)
        self.assertTrue(data['already_suggested'])
        self.assertEqual(ShiftSlotAssignment.objects.count(), before)
        self.assertEqual(self.case.actions.filter(kind='replacement_consented').count(), 1)
        self.assertEqual(client_for(self.candidate).get(f'/api/v1/booking-cancellations/{self.case.pk}/').status_code, 404)

    def test_current_audience_revocation_self_and_explorer_are_denied_even_with_valid_signed_token(self):
        for actor in (self.worker, make_user('EXPLORER')):
            with self.subTest(actor=actor.pk), self.assertRaises(NotFound):
                referral_preview(actor, self.token)
        self.apply()
        with patch('shifts.cancellation_referrals.cancellation_services', return_value=replace(
                cancellation_services(), referral_visible=lambda shift, actor: False)):
            with self.assertRaises(NotFound):
                referral_preview(self.candidate, self.token)
            with self.assertRaises(NotFound):
                consent_to_referral(self.candidate, token=self.token, request_key=uuid4(), consent=True)

    def test_other_party_must_confirm_actual_replacement_before_waiver(self):
        self.apply()
        consent_to_referral(self.candidate, token=self.token, request_key=uuid4(), consent=True)
        with self.assertRaises(PermissionDenied):
            decide_replacement(self.worker, case_id=self.case.pk, waive=True, request_key=uuid4())
        row = self.fill(status='ACCEPTED_AWAITING_PAYMENT')
        with self.assertRaises(ValidationError):
            decide_replacement(self.owner, case_id=self.case.pk, waive=True, request_key=uuid4())
        row.source_offer.status = 'ACCEPTED'
        row.source_offer.save(update_fields=['status'])
        case = decide_replacement(self.owner, case_id=self.case.pk, waive=True, request_key=uuid4())
        self.assertEqual((case.fee_amount, case.fee_state, case.incident_state), (0, 'waived', 'waived'))
        self.assertTrue(case.public_origin)
        self.assertTrue(case.occurrences.filter(original_assignment_id=self.assignment.pk).exists())

    def test_declined_suggestion_revokes_previous_link_and_cannot_be_silently_reclaimed(self):
        self.apply()
        consent_to_referral(self.candidate, token=self.token, request_key=uuid4(), consent=True)
        case = decide_replacement(self.owner, case_id=self.case.pk, waive=False, request_key=uuid4())
        self.assertIsNone(case.replacement_worker_id)
        with self.assertRaises(NotFound):
            consent_to_referral(self.candidate, token=self.token, request_key=uuid4(), consent=True)
        self.assertIsNotNone(referral_link(case, self.worker))

    def test_partial_multi_day_replacement_does_not_waive_all_cancellation_consequences(self):
        first = self.book(self.now + timedelta(days=2))
        second = self.book(self.now + timedelta(days=3))
        ids = [first.pk, second.pk]
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=ids, now=self.now)
        case = request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=ids, reason='Both dates',
            request_key=uuid4(), preview_token=preview['preview_token'], now=self.now)
        case = review_worker_cancellation(self.owner, case_id=case.pk, decision='approve', message='Approved both dates',
            request_key=uuid4(), now=self.now)
        token = parse_qs(urlsplit(referral_link(case, self.worker)).query)['token'][0]
        self.apply()
        consent_to_referral(self.candidate, token=token, request_key=uuid4(), consent=True)
        self.fill(first)
        with self.assertRaises(ValidationError):
            decide_replacement(self.owner, case_id=case.pk, waive=True, request_key=uuid4())
