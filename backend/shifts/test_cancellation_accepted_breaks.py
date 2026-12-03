"""Cancellation pay uses the terms actually accepted through the booking API."""
from copy import deepcopy
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from shifts.agreements import record_booking_agreement
from shifts.booking_cancellation import cancellation_preview, request_cancellation, prepare_cancellation_invoice
from shifts.engagement import build_shift_engagement_terms, shift_engagement_terms_version
from shifts.models import BookingAgreement, Shift, ShiftOffer, ShiftSlot
from shifts.test_shift_actions_contract import confirm_free_booking


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class AcceptedBreakCancellationTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Accepted breaks pharmacy')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['timezone', 'abn_verified'])
        self.worker = make_user('PHARMACIST')
        PharmacistOnboarding.objects.create(user=self.worker, verified=True, payment_preference='ABN',
            abn='53004085616', abn_verified=True, abn_entity_confirmed=True)
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='LOCUM', status=Membership.Status.ACCEPTED, is_active=True)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=True)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=timezone.localdate() + timedelta(days=4),
            start_time=time(9), end_time=time(17), rate='60.00', planned_break_minutes=30)
        self.offer = ShiftOffer.objects.create(shift=self.shift, user=self.worker)

    def accept(self, *, exact_slot=False):
        if exact_slot:
            self.offer.slot = self.slot
            self.offer.save(update_fields=['slot'])
        terms = build_shift_engagement_terms(shift=self.shift, user=self.worker, offer=self.offer)
        result = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
            'terms_version': shift_engagement_terms_version(terms),
        }, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.offer.refresh_from_db()
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.offer.refresh_from_db()
        return self.offer.slot_assignments.get()

    def preview(self, assignment):
        when = datetime.combine(self.slot.date, time(8), ZoneInfo(self.pharmacy.timezone))
        return cancellation_preview(self.owner, shift_id=self.shift.pk,
            assignment_ids=[assignment.pk], now=when), when

    def test_real_whole_post_acceptance_freezes_unpaid_break_and_invoice_amount(self):
        assignment = self.accept()
        self.assertEqual(assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'], 30)
        agreement = BookingAgreement.objects.get(offer=self.offer)
        self.assertEqual(agreement.snapshot['occurrences'][0]['unpaid_break_minutes'], 30)
        before = deepcopy(agreement.snapshot)
        # A later template edit is not worker consent and cannot reprice history.
        ShiftSlot.objects.filter(pk=self.slot.pk).update(planned_break_minutes=0, rate='900.00')
        preview, when = self.preview(assignment)
        self.assertEqual(preview['occurrences'][0]['agreed_pay'], '450.00')
        case = request_cancellation(self.owner, shift_id=self.shift.pk, assignment_ids=[assignment.pk],
            preview_token=preview['preview_token'], reason='Pharmacy no longer needs this work', request_key=uuid4(), now=when)
        case = prepare_cancellation_invoice(self.worker, case_id=case.pk, request_key=uuid4())
        self.assertEqual(case.fee_amount, Decimal('67.50'))
        self.assertEqual(case.invoice.total, Decimal('67.50'))
        agreement.refresh_from_db()
        self.assertEqual(agreement.snapshot, before)

    def test_exact_slot_acceptance_freezes_explicit_zero_despite_later_plan(self):
        self.slot.planned_break_minutes = 0
        self.slot.save(update_fields=['planned_break_minutes'])
        assignment = self.accept(exact_slot=True)
        self.assertEqual(assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'], 0)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(planned_break_minutes=60)
        preview, _ = self.preview(assignment)
        self.assertEqual(preview['occurrences'][0]['agreed_pay'], '480.00')

    def test_paid_breaks_are_not_deducted_from_the_accepted_pay(self):
        self.slot.planned_breaks = [{'kind': 'PAID', 'minutes': 10, 'start_time': '11:00'},
                                   {'kind': 'UNPAID', 'minutes': 30, 'start_time': '13:00'}]
        self.slot.save()
        assignment = self.accept(exact_slot=True)
        preview, _ = self.preview(assignment)
        self.assertEqual(preview['occurrences'][0]['agreed_pay'], '450.00')

    def test_actual_accepted_zero_break_amendment_overrides_original_break(self):
        assignment = self.accept()
        original = BookingAgreement.objects.get(offer=self.offer)
        base = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        proposed = client_for(self.owner).post(f'{base}/propose-amendment/', {'break_minutes': 0}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        result = client_for(self.worker).post(f'{base}/decide-amendment/',
            {'version': proposed.data['proposal']['version'], 'decision': 'accept'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.engagement_terms_snapshot['agreed_booking_changes']['break_minutes'], 0)
        preview, _ = self.preview(assignment)
        self.assertEqual(preview['occurrences'][0]['agreed_pay'], '480.00')
        amended = record_booking_agreement(self.offer, assignment=assignment)
        self.assertEqual(amended.snapshot['occurrences'][0]['unpaid_break_minutes'], 0)
        self.assertNotIn('manager_cancellation_acknowledgement', amended.snapshot)
        self.assertNotEqual(amended.version, original.version)
        self.assertEqual(record_booking_agreement(self.offer, assignment=assignment).pk, amended.pk)
        self.assertEqual(BookingAgreement.objects.filter(offer=self.offer).count(), 2)
        original.refresh_from_db()
        self.assertEqual(original.snapshot['occurrences'][0]['unpaid_break_minutes'], 30)

    def test_legacy_missing_break_does_not_guess_from_current_slot(self):
        assignment = self.accept()
        terms = deepcopy(assignment.engagement_terms_snapshot)
        terms['occurrences'][0].pop('unpaid_break_minutes', None)
        assignment.engagement_terms_snapshot = terms
        assignment.save(update_fields=['engagement_terms_snapshot'])
        preview, _ = self.preview(assignment)
        self.assertEqual(preview['occurrences'][0]['agreed_pay'], '480.00')

    def test_corrupt_accepted_break_requires_review(self):
        assignment = self.accept()
        terms = deepcopy(assignment.engagement_terms_snapshot)
        terms['occurrences'][0]['unpaid_break_minutes'] = 480
        assignment.engagement_terms_snapshot = terms
        assignment.save(update_fields=['engagement_terms_snapshot'])
        with self.assertRaisesMessage(ValidationError, 'accepted break'):
            self.preview(assignment)
