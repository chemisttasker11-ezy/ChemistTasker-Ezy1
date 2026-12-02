from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings

from billing.checkout_release_proof import recorded_release_keys
from billing.checkout_reservations import release_cancelled_paid_work
from billing.models import FulfillmentCheckout, FulfillmentReservation, ShiftPayment
from client_profile.characterization_support import make_user
from shifts.booking_cancellation import (
    release_no_show_for_cover, resolve_cancellation_case, respond_to_mutual, review_worker_cancellation,
)
from shifts.cancellation import cancel_upcoming_assignments
from shifts.cancellation_policy import occurrence_time_facts
from shifts.models import Shift, ShiftOffer, SuspensionRepostCredit
from shifts.test_booking_cancellation import CancellationFixture


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class PaidBookingReleaseProofTests(CancellationFixture, TestCase):
    def paid_reservation(self, assignment=None, *, offer=None):
        assignment = assignment or self.assignment
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='30.00', paid_at=self.now - timedelta(hours=1),
            stripe_payment_intent_id=f'pi_release_evidence_{uuid4().hex}')
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[offer.pk if offer else assignment.source_offer_id], payment=payment,
            parameter_hash='synthetic-release-evidence', expected_amount_cents=3000,
            state=FulfillmentCheckout.State.COMPLETE)
        return FulfillmentReservation.objects.create(checkout=attempt,
            occurrence_key=f'{self.shift.pk}:{assignment.slot_id}:{assignment.slot_date}')

    def assert_active(self, hold, expected):
        hold.refresh_from_db()
        self.assertEqual(hold.active, expected)

    def test_worker_request_does_not_release_until_approved_exact_case(self):
        hold = self.paid_reservation()
        another = ShiftOffer.objects.create(shift=self.shift, user=make_user('PHARMACIST'),
            slot=self.assignment.slot, status=ShiftOffer.Status.ACCEPTED)
        another_hold = self.paid_reservation(offer=another)
        case = self.cancel(approve=False)
        self.assert_active(hold, True)
        reviewed = review_worker_cancellation(self.owner, case_id=case.pk, decision='approve',
            message='The assigned worker could not work the scheduled time.', request_key=uuid4(),
            now=self.now, attested=True)
        self.assertEqual(reviewed.state, 'cancelled')
        self.assert_active(hold, False)
        self.assert_active(another_hold, True)

    def test_mutual_proposal_and_agreed_release_are_distinct(self):
        hold = self.paid_reservation()
        case = self.cancel(kind='mutual')
        self.assert_active(hold, True)
        respond_to_mutual(self.owner, case_id=case.pk, agree=True, request_key=uuid4(), now=self.now)
        self.assert_active(hold, False)

    def test_attested_no_show_releases_work_without_deciding_outcome(self):
        hold = self.paid_reservation()
        start = datetime.fromisoformat(occurrence_time_facts(self.assignment)['start_at'])
        case = self.cancel(actor=self.owner, kind='no_show', now=start)
        self.assert_active(hold, True)
        released = release_no_show_for_cover(self.owner, case_id=case.pk, request_key=uuid4(),
                                             attested=True, now=start + timedelta(minutes=15))
        self.assertEqual(released.state, 'response_due')
        self.assert_active(hold, False)

    def test_reviewed_no_show_resolution_can_record_first_release(self):
        hold = self.paid_reservation()
        start = datetime.fromisoformat(occurrence_time_facts(self.assignment)['start_at'])
        case = self.cancel(actor=self.owner, kind='no_show', now=start)
        self.assert_active(hold, True)
        resolved = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
            summary='Reviewed the attendance evidence.', request_key=uuid4(), now=start + timedelta(days=3))
        self.assertEqual(resolved.state, 'resolved')
        self.assert_active(hold, False)

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_canonical_suspension_binds_actual_cancelled_offer_to_the_dated_credit(self):
        hold = self.paid_reservation()
        source_id = self.assignment.source_offer_id
        with patch('shifts.cancellation.booking_catalogue_handles_delivery', return_value=True), \
             patch('shifts.events.publish_active_shift_alert'):
            result = cancel_upcoming_assignments(self.worker)
        self.assertEqual(len(result['cancelled']), 1)
        credit = SuspensionRepostCredit.objects.get(cancelled_assignment_id=self.assignment.pk)
        self.assertEqual(credit.suspension_source_offer_id, source_id)
        self.assert_active(hold, True)  # The AHPRA writer does not acquire a shift lock.
        Shift.objects.select_for_update().get(pk=self.shift.pk)
        release_cancelled_paid_work(self.shift.pk)
        self.assert_active(hold, False)

    def test_legacy_fee_credit_without_original_offer_is_not_release_evidence(self):
        SuspensionRepostCredit.objects.create(cancelled_assignment_id=self.assignment.pk,
            pharmacy_id=self.pharmacy.pk, shift_id=self.shift.pk, slot_id=self.assignment.slot_id,
            work_date=self.assignment.slot_date)
        self.assertEqual(recorded_release_keys(
            self.shift.pk, self.pharmacy.pk, [self.assignment.source_offer_id]), set())
