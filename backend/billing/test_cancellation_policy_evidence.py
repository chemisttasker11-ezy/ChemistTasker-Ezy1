"""Regressions for legacy cancellation risks, through the approved M8 workflow.

Owner FEES/GM15-04 set lower boundaries and pharmacy cancellation pay.
GM16-Q14/GM17-Q05 require interparty invoicing, not platform penalty collection;
PR184 NOPEN prohibits monetary worker penalties. The former characterization
asserted known legacy defects. Keep their timezone, selection and duplicate-money
controls against real canonical HTTP requests, plus the legacy fail-closed route.
"""
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.test import override_settings
from django.utils import timezone

from billing import tests as fixtures
from billing.models import ShiftPayment
from client_profile.characterization_support import client_for
from invoicing.models import Invoice
from shifts.cancellation_models import BookingCancellation
from shifts.models import ShiftSlot, ShiftSlotAssignment
from worker_finance.models import Delivery


@override_settings(TIME_ZONE='UTC', CELERY_TASK_ALWAYS_EAGER=False)
class CancellationPolicyEvidence(fixtures.PenaltyMoneyContracts):
    # Preserve the inherited half-cent rounding controls. Only these historical
    # cancellation scenarios add the accepted public-booking snapshot.
    def freeze_booking(self, assignment):
        pharmacy = self.shift.pharmacy
        pharmacy.timezone = 'Australia/Brisbane'
        pharmacy.save(update_fields=['timezone'])
        slot = assignment.slot
        assignment.unit_rate = Decimal('100.00')
        assignment.engagement_terms_snapshot = {
            'booking_source': 'PUBLIC',
            'source_visibility': 'PLATFORM',
            'booking_timezone': pharmacy.timezone,
            'occurrences': [{
                'slot_id': slot.pk, 'date': str(assignment.slot_date),
                'start_time': str(slot.start_time), 'end_time': str(slot.end_time),
                'agreed_rate': '100.00',
            }],
        }
        assignment.engagement_terms_accepted_at = self.now
        assignment.save(update_fields=[
            'unit_rate', 'engagement_terms_snapshot', 'engagement_terms_accepted_at',
        ])

    def legacy_refused(self, now, data=None):
        with patch('django.utils.timezone.now', return_value=now):
            response = client_for(self.owner).post(self.url, data or {}, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'canonical_cancellation_required')
        self.assertEqual(response.data['cancellation_url'],
                         f'/dashboard/booking-cancellations?shift_id={self.shift.pk}')
        return response

    def preview(self, now, ids, *, status=200):
        with patch('django.utils.timezone.now', return_value=now):
            response = client_for(self.owner).post(
                f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/',
                {'assignment_ids': ids, 'kind': 'cancel'}, format='json')
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def record(self, now, ids, preview, *, key=None):
        with patch('django.utils.timezone.now', return_value=now):
            response = client_for(self.owner).post(
                f'/api/v1/shifts/{self.shift.pk}/cancellations/',
                {'assignment_ids': ids, 'kind': 'cancel', 'reason': 'Pharmacy cannot provide the booked work',
                 'request_key': str(key or uuid4()), 'preview_token': preview['preview_token']},
                format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def test_request_timezone_cannot_change_reviewed_pharmacy_fee(self):
        self.freeze_booking(self.assignment)
        start = datetime.combine(self.slot.date, self.slot.start_time,
                                 ZoneInfo('Australia/Brisbane'))
        now = start - timedelta(hours=20)
        previews = []
        with patch('billing.stripe_support.stripe.checkout.Session.create') as checkout, \
                patch('billing.stripe_support.stripe.Refund.create') as refund:
            for zone in ('UTC', 'Australia/Brisbane'):
                with timezone.override(zone):
                    self.legacy_refused(now)
                    previews.append(self.preview(now, [self.assignment.pk]))
            self.assertEqual([row['fee_amount'] for row in previews], ['7.50', '7.50'])
            self.assertEqual([row['occurrences'][0]['fee_percent'] for row in previews], [15, 15])
            self.assertEqual([row['occurrences'][0]['agreed_pay'] for row in previews], ['50.00', '50.00'])
            self.assertEqual(previews[0]['preview_token'], previews[1]['preview_token'])
            with timezone.override('UTC'):
                case = self.record(now, [self.assignment.pk], previews[1])
            self.assertEqual(case['fee_amount'], '7.50')
            self.assertEqual(case['snapshot']['fee_recipient'], 'worker')
            checkout.assert_not_called()
            refund.assert_not_called()
        self.assertFalse(ShiftPayment.objects.exists())

    def test_completed_first_occurrence_does_not_cancel_or_charge_unselected_later_work(self):
        self.freeze_booking(self.assignment)
        later_slot = ShiftSlot.objects.create(
            shift=self.shift, date=self.slot.date + timedelta(days=14),
            start_time=time(9), end_time=time(17))
        later = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=later_slot, slot_date=later_slot.date,
            user=self.assignment.user, unit_rate='100')
        self.freeze_booking(later)
        now = self.now + timedelta(days=2)
        with patch('billing.stripe_support.stripe.checkout.Session.create') as checkout, \
                patch('billing.stripe_support.stripe.Refund.create') as refund:
            self.legacy_refused(now, {'slot_ids': [self.slot.pk]})
            denied = self.preview(now, [self.assignment.pk], status=400)
            self.assertIn('Completed work cannot be cancelled', str(denied))
            self.assertFalse(BookingCancellation.objects.exists())
            for row in (self.assignment, later):
                row.refresh_from_db()
                self.assertIsNone(row.cover_released_at)
            # The future booking is cancellable only when explicitly selected.
            preview = self.preview(now, [later.pk])
            self.assertEqual(preview['fee_amount'], '0.00')
            case = self.record(now, [later.pk], preview)
            self.assertEqual([row['assignment_id'] for row in case['snapshot']['occurrences']], [later.pk])
            self.assertEqual(case['fee_amount'], '0.00')
            checkout.assert_not_called()
            refund.assert_not_called()
        self.assignment.refresh_from_db()
        later.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual(later.cover_released_at, now)
        self.assertFalse(Invoice.objects.exists())
        self.assertFalse(ShiftPayment.objects.exists())

    def test_started_selected_occurrence_uses_twenty_percent_without_later_work(self):
        self.freeze_booking(self.assignment)
        later_slot = ShiftSlot.objects.create(
            shift=self.shift, date=self.slot.date + timedelta(days=14),
            start_time=time(9), end_time=time(17))
        later = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=later_slot, slot_date=later_slot.date,
            user=self.assignment.user, unit_rate='100')
        self.freeze_booking(later)
        now = datetime.combine(self.slot.date, time(9, 15), ZoneInfo('Australia/Brisbane'))
        with patch('billing.stripe_support.stripe.checkout.Session.create') as checkout, \
                patch('billing.stripe_support.stripe.Refund.create') as refund:
            self.legacy_refused(now, {'slot_ids': [self.slot.pk]})
            preview = self.preview(now, [self.assignment.pk])
            self.assertEqual(preview['occurrences'][0]['fee_percent'], 20)
            self.assertEqual(preview['fee_amount'], '10.00')
            case = self.record(now, [self.assignment.pk], preview)
            self.assertEqual(case['fee_amount'], '10.00')
            self.assertEqual([row['assignment_id'] for row in case['snapshot']['occurrences']],
                             [self.assignment.pk])
            checkout.assert_not_called()
            refund.assert_not_called()
        later.refresh_from_db()
        self.assertIsNone(later.cover_released_at)
        self.assertFalse(ShiftPayment.objects.exists())

    def test_repeated_requests_create_one_case_and_one_interparty_invoice(self):
        self.freeze_booking(self.assignment)
        now = datetime.combine(self.slot.date, self.slot.start_time,
                               ZoneInfo('Australia/Brisbane')) - timedelta(hours=20)
        ids, key = [self.assignment.pk], uuid4()
        with patch('billing.stripe_support.stripe.checkout.Session.create') as checkout, \
                patch('billing.stripe_support.stripe.Refund.create') as refund:
            self.legacy_refused(now)
            self.legacy_refused(now)
            preview = self.preview(now, ids)
            first = self.record(now, ids, preview, key=key)
            second = self.record(now, ids, preview, key=key)
            self.assertEqual(first['id'], second['id'])
            self.assertEqual(BookingCancellation.objects.count(), 1)
            case = BookingCancellation.objects.get()
            self.assertEqual(case.fee_amount, Decimal('7.50'))
            self.assertEqual(case.actions.filter(kind='requested').count(), 1)
            body = {'action': 'invoice', 'request_key': str(uuid4())}
            for _ in range(2):
                response = client_for(self.assignment.user).post(
                    f'/api/v1/booking-cancellations/{case.pk}/', body, format='json')
                self.assertEqual(response.status_code, 200, response.data)
            case.refresh_from_db()
            self.assertEqual(Invoice.objects.count(), 1)
            self.assertEqual(case.invoice.user_id, self.assignment.user_id)
            self.assertEqual(case.invoice.total, Decimal('7.50'))
            self.assertEqual(case.invoice.super_amount, 0)
            self.assertEqual(case.invoice.revisions.count(), 1)
            self.assertEqual(case.invoice.source_snapshot['assignment_ids'], ids)
            self.assertEqual(case.actions.filter(kind='invoice_draft').count(), 1)
            self.assertFalse(Delivery.objects.exists())
            checkout.assert_not_called()
            refund.assert_not_called()
        self.assertFalse(ShiftPayment.objects.exists())
