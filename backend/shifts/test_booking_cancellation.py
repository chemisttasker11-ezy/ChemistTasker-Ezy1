from datetime import datetime, time, timedelta, timezone as utc
from decimal import Decimal
from uuid import uuid4
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment, ShiftOffer
from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.cancellation_policy import fee_percent
from shifts.booking_cancellation import (cancellation_preview, request_cancellation, respond_to_mutual,
    submit_case_response, resolve_cancellation_case, choose_platform_remedy, account_booking_obligations)
from ratings.reliability import reliability_summary, calendar_months


class CancellationFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Cancellation pharmacy')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST')
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy('Unrelated pharmacy')
        self.support = make_user('OWNER', is_staff=True, is_superuser=True)
        self.now = timezone.now().astimezone(utc.utc).replace(microsecond=0)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, visibility='PLATFORM',
                                          role_needed='PHARMACIST', employment_type='LOCUM')
        self.assignment = self.book(self.now + timedelta(hours=23))

    def book(self, start, *, source='PUBLIC', visibility='PLATFORM', duration=8):
        local = start.astimezone(ZoneInfo(self.pharmacy.timezone))
        end = local + timedelta(hours=duration)
        slot = ShiftSlot.objects.create(shift=self.shift, date=local.date(), start_time=local.time().replace(tzinfo=None),
                                       end_time=end.time().replace(tzinfo=None), rate='60.00')
        terms = {'booking_source': source, 'source_visibility': visibility, 'booking_timezone': self.pharmacy.timezone,
                 'occurrences': [{'slot_id': slot.pk, 'date': str(slot.date), 'start_time': str(slot.start_time),
                                  'end_time': str(slot.end_time), 'agreed_rate': '60.00'}]}
        offer = ShiftOffer.objects.create(shift=self.shift, slot=slot, user=self.worker, status='ACCEPTED',
                                          engagement_terms_snapshot=terms, engagement_terms_accepted_at=self.now)
        return ShiftSlotAssignment.objects.create(shift=self.shift, slot=slot, slot_date=slot.date,
            user=self.worker, source_offer=offer, unit_rate='60.00', engagement_kind='INDEPENDENT_CONTRACTOR',
            settlement_channel='INVOICE', engagement_terms_snapshot=terms, engagement_terms_accepted_at=self.now)

    def cancel(self, actor=None, assignment=None, kind='cancel', now=None, key=None):
        actor, assignment, now = actor or self.worker, assignment or self.assignment, now or self.now
        preview = cancellation_preview(actor, shift_id=self.shift.pk, assignment_ids=[assignment.pk], kind=kind, now=now)
        return request_cancellation(actor, shift_id=self.shift.pk, assignment_ids=[assignment.pk],
            preview_token=preview['preview_token'], reason='Unable to attend', kind=kind,
            request_key=key or uuid4(), now=now)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationTests(CancellationFixture, TestCase):
    def test_all_exact_cutoffs_and_commencement_use_owner_policy(self):
        start = datetime(2027, 1, 3, 9, tzinfo=ZoneInfo('Australia/Brisbane'))
        for hours, expected in [(73, 0), (72, 0), (71.999, 5), (48, 5), (47.999, 10), (24, 10),
                                (23.999, 15), (0.001, 15), (0, 20), (-1, 20)]:
            with self.subTest(hours=hours):
                self.assertEqual(fee_percent(start, start - timedelta(hours=hours)), expected)

    def test_dst_cutoff_compares_elapsed_instants_and_request_zone_does_not_change_fee(self):
        start = datetime(2027, 10, 4, 9, tzinfo=ZoneInfo('Australia/Sydney'))
        now = start.astimezone(utc.utc) - timedelta(hours=48)
        self.assertEqual(fee_percent(start, now), 5)
        self.assertEqual(fee_percent(start, now.astimezone(ZoneInfo('America/New_York'))), 5)

    def test_cancel_retains_assignments_terms_and_immutable_action_history(self):
        original = self.assignment.engagement_terms_snapshot.copy()
        case = self.cancel()
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.engagement_terms_snapshot, original)
        self.assertEqual(self.assignment.cover_released_at, self.now)
        self.assertEqual(case.fee_amount, Decimal('72.00'))
        self.assertEqual(case.incident_state, 'pending')
        self.assertEqual(case.snapshot['super_amount'], '0.00')
        self.assertEqual(case.actions.get().before, {'state': 'confirmed'})
        self.assertEqual(case.actions.get().after['incident_state'], 'pending')
        with self.assertRaisesMessage(Exception, 'cannot be rewritten'):
            action = case.actions.get()
            action.summary = 'rewrite'
            action.save()
        self.assertEqual(account_booking_obligations(self.worker), [])

    def test_same_request_is_idempotent_changed_request_key_payload_is_rejected(self):
        key = uuid4()
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], now=self.now)
        kwargs = dict(shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], request_key=key,
                      preview_token=preview['preview_token'], reason='Unable to attend', now=self.now)
        first = request_cancellation(self.worker, **kwargs)
        self.assertEqual(request_cancellation(self.worker, **kwargs).pk, first.pk)
        with self.assertRaises(ValidationError):
            request_cancellation(self.worker, **{**kwargs, 'reason': 'Different request'})
        self.assertEqual(BookingCancellation.objects.count(), 1)
        self.assertEqual(CancellationAction.objects.count(), 1)

    def test_changed_fee_boundary_requires_new_preview(self):
        start = datetime.fromisoformat(cancellation_preview(self.worker, shift_id=self.shift.pk,
            assignment_ids=[self.assignment.pk], now=self.now)['occurrences'][0]['start_at'])
        now = start - timedelta(hours=24)
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], now=now)
        with self.assertRaisesMessage(ValidationError, 'changed'):
            request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk],
                request_key=uuid4(), preview_token=preview['preview_token'], reason='Reason', now=now + timedelta(seconds=1))
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_mutual_requires_distinct_other_party_and_has_no_fee_or_incident(self):
        case = self.cancel(kind='mutual')
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        with self.assertRaises(PermissionDenied):
            respond_to_mutual(self.worker, case_id=case.pk, agree=True, request_key=uuid4(), now=self.now)
        case = respond_to_mutual(self.owner, case_id=case.pk, agree=True, request_key=uuid4(), now=self.now)
        self.assertEqual(case.fee_amount, 0)
        self.assertEqual(case.incident_state, 'waived')
        self.assertEqual(case.actions.count(), 2)

    def test_declined_mutual_allows_a_new_reviewed_cancellation(self):
        case = self.cancel(kind='mutual')
        respond_to_mutual(self.owner, case_id=case.pk, agree=False, request_key=uuid4(), now=self.now)
        second = self.cancel()
        self.assertNotEqual(case.pk, second.pk)

    def test_current_pharmacy_authority_and_internal_roster_are_enforced(self):
        with self.assertRaises(NotFound):
            cancellation_preview(self.other_owner, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], now=self.now)
        self.shift.is_roster_container = True
        self.shift.save(update_fields=['is_roster_container'])
        with self.assertRaises(ValidationError):
            self.cancel()

    def test_public_origin_is_frozen_not_recomputed_from_memberships(self):
        self.shift.visibility = 'LOCUM_CASUAL'
        self.shift.save(update_fields=['visibility'])
        case = self.cancel()
        self.assertTrue(case.public_origin)
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                         request_key=uuid4(), now=self.now)
        self.assertEqual(case.incident_state, 'counted')
        other = self.book(self.now + timedelta(hours=22), visibility='LOCUM_CASUAL', source='FAVOURITE')
        self.assertFalse(self.cancel(assignment=other).public_origin)

    def test_no_show_has_48h_reply_and_support_cannot_waive_procedural_window(self):
        now = self.now + timedelta(hours=24)
        case = self.cancel(actor=self.owner, kind='no_show', now=now)
        self.assertEqual(case.response_due_at, now + timedelta(hours=48))
        with self.assertRaises(ValidationError):
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Too early',
                                      request_key=uuid4(), now=now)
        case = submit_case_response(self.worker, case_id=case.pk, kind='response', message='I attended',
                                     request_key=uuid4(), now=now + timedelta(hours=48))
        self.assertEqual(case.state, 'disputed')
        self.assertEqual(case.support_due_at, now + timedelta(days=5))
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='reject_no_show', summary='Attendance confirmed',
                                         request_key=uuid4(), now=now + timedelta(hours=48))
        self.assertEqual(case.incident_state, 'waived')
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_post_end_no_show_preserves_work_until_support_review(self):
        now = self.now + timedelta(days=2)
        with self.assertRaisesMessage(ValidationError, 'Completed work'):
            self.cancel(actor=self.owner, now=now)
        case = self.cancel(actor=self.owner, kind='no_show', now=now)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual(case.state, 'response_due')
        self.assertEqual(case.fee_amount, Decimal('96.00'))
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
            summary='Both responses and attendance history reviewed.', request_key=uuid4(), now=now + timedelta(hours=48))
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.cover_released_at, now + timedelta(hours=48))
        self.assertEqual(case.incident_state, 'counted')

    def test_dispute_evidence_private_and_appeal_exact_14_day_boundary(self):
        case = self.cancel()
        case = submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Review requested',
                                     evidence='PRIVATE MEDICAL EVIDENCE', request_key=uuid4(), now=self.now)
        response = client_for(self.owner).get(f'/api/v1/booking-cancellations/{case.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('PRIVATE MEDICAL EVIDENCE', str(response.data))
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertEqual(client_for(self.other_owner).get(f'/api/v1/booking-cancellations/{case.pk}/').status_code, 404)
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='waive', summary='Evidence supports waiver',
                                         request_key=uuid4(), now=self.now)
        self.assertEqual(case.fee_amount, 0)
        case = submit_case_response(self.owner, case_id=case.pk, kind='appeal', message='Please reconsider',
                                     request_key=uuid4(), now=self.now + timedelta(days=14))
        with self.assertRaises(ValidationError):
            submit_case_response(self.owner, case_id=case.pk, kind='appeal', message='Late', request_key=uuid4(),
                                 now=self.now + timedelta(days=14, seconds=1))

    def test_multiday_selection_prices_only_selected_occurrences_and_overnight(self):
        later = self.book(self.now + timedelta(days=10), duration=10)
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk,
            assignment_ids=[self.assignment.pk, later.pk], now=self.now)
        self.assertEqual(preview['fee_amount'], '72.00')
        case = self.cancel(assignment=later)
        self.assertEqual(case.fee_amount, 0)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_published_posted_booking_cancels_without_editing_published_roster_history(self):
        from workforce.models import RosterPeriod
        day = self.assignment.slot.date
        period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=day - timedelta(days=day.weekday()),
                                             created_by=self.owner)
        slot = self.assignment.slot
        slot.roster_period = period
        slot.save(update_fields=['roster_period'])
        self.assignment.is_rostered = True
        self.assignment.save(update_fields=['is_rostered'])
        period.status = 'PUBLISHED'
        period.save(update_fields=['status'])
        before = ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk)
        self.cancel()
        after = ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk)
        self.assertIsNotNone(after.pop('cover_released_at'))
        before.pop('cover_released_at')
        self.assertEqual(before, after)
        period.refresh_from_db()
        self.assertEqual(period.status, 'PUBLISHED')

    def test_notification_failure_rolls_back_booking_case_and_audit_together(self):
        with patch('notifications.alerts.emit_alert', side_effect=RuntimeError('synthetic storage failure')):
            with self.assertRaises(RuntimeError):
                self.cancel()
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertFalse(BookingCancellation.objects.exists())
        self.assertFalse(CancellationAction.objects.exists())

    def test_mixed_origins_cannot_borrow_another_occurrence_late_window(self):
        self.assignment.engagement_terms_snapshot['source_visibility'] = 'LOCUM_CASUAL'
        self.assignment.save(update_fields=['engagement_terms_snapshot'])
        later = self.book(self.now + timedelta(days=10))
        ids = [self.assignment.pk, later.pk]
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=ids, now=self.now)
        case = request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=ids, request_key=uuid4(),
            reason='Dates no longer available', preview_token=preview['preview_token'], now=self.now)
        self.assertTrue(case.public_origin)
        self.assertEqual(case.incident_state, 'none')
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                         request_key=uuid4(), now=self.now)
        self.assertEqual(case.incident_state, 'none')

    def test_participants_cannot_arbitrate_and_repeat_disputes_do_not_extend_support_deadline(self):
        case = self.cancel()
        with self.assertRaises(PermissionDenied):
            resolve_cancellation_case(self.owner, case_id=case.pk, outcome='uphold', summary='I decide', request_key=uuid4())
        first_due = case.support_due_at
        case = submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Review', request_key=uuid4(),
                                     now=self.now + timedelta(days=1))
        case = submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Further detail', request_key=uuid4(),
                                     now=self.now + timedelta(days=2))
        self.assertEqual(case.support_due_at, first_due)

    def test_support_deadline_emits_one_current_reviewer_receipt_and_revocation_hides_it(self):
        from notifications.models import AlertEvent
        from shifts.cancellation_notifications import emit_due_support_reminders, authorize_support_alert
        case = self.cancel()
        due = self.now + timedelta(days=5)
        with patch('django.utils.timezone.now', return_value=due):
            emit_due_support_reminders(now=due)
            emit_due_support_reminders(now=due)
            event = AlertEvent.objects.get(kind='booking_cancellation_support_due')
            self.assertEqual(event.user_id, self.support.pk)
            self.assertTrue(authorize_support_alert(event))
            self.assertNotIn(case.reason, event.notification.body)
            self.support.is_staff = False
            self.support.save(update_fields=['is_staff'])
            event = AlertEvent.objects.select_related('user').get(pk=event.pk)
            self.assertFalse(authorize_support_alert(event))

    def test_warning_requires_three_reviewed_public_cases_and_six_clear_months(self):
        cases = []
        for days in (0, 10, 20):
            when = self.now + timedelta(days=days)
            assignment = self.assignment if days == 0 else self.book(when + timedelta(hours=20))
            case = self.cancel(assignment=assignment, now=when)
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                      request_key=uuid4(), now=when)
            cases.append(case)
        current = self.now + timedelta(days=20)
        self.assertTrue(reliability_summary(self.worker.pk, now=current)['warning_active'])
        # Dropping below three in the rolling window does not clear the warning.
        self.assertTrue(reliability_summary(self.worker.pk, now=calendar_months(self.now, 6) + timedelta(days=1))['warning_active'])
        self.assertFalse(reliability_summary(self.worker.pk, now=calendar_months(current, 6))['warning_active'])
