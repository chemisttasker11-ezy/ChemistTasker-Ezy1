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
    submit_case_response, resolve_cancellation_case, choose_platform_remedy, account_booking_obligations,
    review_worker_cancellation)
from ratings.reliability import reliability_summary, calendar_months


class CancellationFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Cancellation pharmacy')
        self.pharmacy.timezone = 'Australia/Brisbane'
        # These fixtures represent a confirmed public posting, which canonical
        # M1 publication permits only for a verified pharmacy.
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['timezone', 'abn_verified'])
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

    def cancel(self, actor=None, assignment=None, kind='cancel', now=None, key=None, approve=True):
        actor, assignment, now = actor or self.worker, assignment or self.assignment, now or self.now
        preview = cancellation_preview(actor, shift_id=self.shift.pk, assignment_ids=[assignment.pk], kind=kind, now=now)
        case = request_cancellation(actor, shift_id=self.shift.pk, assignment_ids=[assignment.pk],
            preview_token=preview['preview_token'], reason='Unable to attend', kind=kind,
            request_key=key or uuid4(), now=now)
        # Tests of completed cancellation consequences explicitly take both
        # canonical steps. Pending-request tests pass approve=False or use HTTP.
        if approve and case.state == 'awaiting_approval':
            case = review_worker_cancellation(self.owner, case_id=case.pk, decision='approve',
                message='Synthetic manager approves release of the unperformed work', attested=True,
                request_key=uuid4(), now=now)
        return case


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationTests(CancellationFixture, TestCase):
    def test_scoped_owner_reports_contractor_at_booked_start_without_clock_in_evidence(self):
        from attendance.models import AttendanceSession

        start = self.now + timedelta(hours=23)
        other_shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='PLATFORM')
        with patch.object(self, 'shift', other_shift):
            self.book(start)
        board = f'/api/v1/booking-cancellations/?shift_id={self.shift.pk}&intent=report_no_show'
        preview = f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/'
        report = f'/api/v1/shifts/{self.shift.pk}/cancellations/'
        selection = {'assignment_ids': [self.assignment.pk], 'kind': 'no_show', 'party': 'pharmacy'}
        client = client_for(self.owner)
        with patch('django.utils.timezone.now', return_value=start - timedelta(seconds=1)):
            self.assertEqual(client.get(board).data['bookings'], [])
            self.assertEqual(client.post(preview, selection, format='json').status_code, 400)
        with patch('django.utils.timezone.now', return_value=start):
            self.assertFalse(AttendanceSession.objects.filter(assignment=self.assignment).exists())
            for ineligible in (self.worker, self.other_owner):
                self.assertEqual(client_for(ineligible).get(board).data['bookings'], [])
            rows = client.get(board).data['bookings']
            self.assertEqual([row['assignment_id'] for row in rows], [self.assignment.pk])
            self.assertTrue(rows[0]['can_report_no_show'])
            self.assertFalse(rows[0]['can_cancel'])
            self.assertFalse(BookingCancellation.objects.exists())
            reviewed = client.post(preview, selection, format='json')
            self.assertEqual(reviewed.status_code, 200, reviewed.data)
            self.assertFalse(BookingCancellation.objects.exists())
            recorded = client.post(report, {**selection, 'preview_token': reviewed.data['preview_token'],
                'request_key': str(uuid4()), 'reason': 'Synthetic manager confirmed the reported absence.'}, format='json')
            self.assertEqual(recorded.status_code, 201, recorded.data)
            self.assertEqual(recorded.data['state'], 'response_due')
            case = BookingCancellation.objects.get()
            self.assertEqual((case.response_due_at, case.support_due_at),
                (start + timedelta(hours=48), start + timedelta(days=5)))
            self.assertEqual((case.fee_amount, case.incident_state), (Decimal('0.00'), 'none'))
            self.assertIsNone(case.cancelled_at)
            self.assertIsNone(case.invoice_id)
            self.assertFalse(AttendanceSession.objects.filter(assignment=self.assignment).exists())
            self.assertIsNone(ShiftSlotAssignment.objects.get(pk=self.assignment.pk).cover_released_at)
            self.assertEqual(client.get(board).data['bookings'], [])
            self.assertEqual(len(client.get(board).data['cases']), 1)

    def test_all_exact_cutoffs_and_commencement_use_owner_policy(self):
        start = datetime(2027, 1, 3, 9, tzinfo=ZoneInfo('Australia/Brisbane'))
        for hours, expected in [(73, 0), (72, 0), (71.999, 5), (48, 5), (47.999, 10), (24, 10),
                                (23.999, 15), (0.001, 15), (0, 20), (-1, 20)]:
            with self.subTest(hours=hours):
                self.assertEqual(fee_percent(start, start - timedelta(hours=hours)), expected)

    def test_reviewable_public_incident_counts_only_inside_72_hours(self):
        for notice, eligible, worker_fee_band in [
            (timedelta(hours=72), False, 0),
            (timedelta(hours=72) - timedelta(seconds=1), True, 5),
        ]:
            with self.subTest(notice=notice):
                assignment = self.book(self.now + notice)
                preview = cancellation_preview(self.owner, shift_id=self.shift.pk,
                    assignment_ids=[assignment.pk], now=self.now)
                self.assertEqual(preview['occurrences'][0]['fee_percent'], worker_fee_band)
                case = self.cancel(assignment=assignment)
                self.assertIs(case.snapshot['occurrences'][0]['within_72_hours'], eligible)
                self.assertEqual(case.incident_state, 'pending' if eligible else 'none')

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
        self.assertEqual(case.fee_amount, Decimal('0.00'))  # PR184 NOPEN; worker consequences are non-monetary.
        self.assertEqual(case.snapshot['fee_recipient'], 'none')
        self.assertEqual(case.snapshot['pharmacy_owner_user_id'], self.owner.pk)
        self.assertEqual(case.incident_state, 'pending')
        self.assertEqual(case.snapshot['super_amount'], '0.00')
        self.assertEqual(case.actions.get(kind='requested').before, {'state': 'confirmed'})
        approved = case.actions.get(kind='worker_request_approved')
        self.assertEqual(approved.before['state'], 'awaiting_approval')
        self.assertEqual(approved.after['incident_state'], 'pending')
        with self.assertRaisesMessage(Exception, 'cannot be rewritten'):
            action = approved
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

    def test_revoked_stale_actor_cannot_replay_a_successful_request(self):
        key = uuid4()
        self.cancel(key=key)
        type(self.worker).objects.filter(pk=self.worker.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk],
                request_key=key, preview_token='old-token', reason='Unable to attend', now=self.now)

    def test_own_team_post_has_no_fee_or_incident_for_either_party_or_mutual(self):
        for index, (actor, kind) in enumerate(((self.worker, 'cancel'), (self.owner, 'cancel'), (self.worker, 'mutual'))):
            with self.subTest(actor=actor.pk, kind=kind):
                row = self.book(self.now + timedelta(hours=1 + index), source='STAFF', visibility='FULL_PART_TIME')
                row.engagement_terms_snapshot['acceptance_required'] = False
                row.engagement_kind = 'STAFF_EMPLOYMENT'
                row.save(update_fields=['engagement_terms_snapshot', 'engagement_kind'])
                case = self.cancel(actor=actor, assignment=row, kind=kind)
                if kind == 'mutual':
                    case = respond_to_mutual(self.owner, case_id=case.pk, agree=True, request_key=uuid4(), now=self.now)
                row.refresh_from_db()
                self.assertIsNotNone(row.cover_released_at)
                self.assertEqual(case.fee_amount, 0)
                self.assertIn(case.incident_state, ('none', 'waived'))
                self.assertFalse(case.public_origin)
                self.assertEqual(case.platform_remedy, 'not_requested')
                self.assertEqual(case.snapshot['occurrences'][0]['booking_kind'], 'OWN_TEAM_POSTING')
                with self.assertRaises(ValidationError):
                    choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())

    def test_finished_occurrence_is_reportable_for_current_manager_only(self):
        row = self.book(self.now - timedelta(days=2))
        manager = client_for(self.owner).get('/api/v1/booking-cancellations/').data
        worker = client_for(self.worker).get('/api/v1/booking-cancellations/').data
        entry = next(item for item in manager['bookings'] if item['assignment_id'] == row.pk)
        self.assertFalse(entry['can_cancel'])
        self.assertTrue(entry['can_report_no_show'])
        self.assertNotIn(row.pk, [item['assignment_id'] for item in worker['bookings']])

    def test_manager_can_release_reported_no_show_for_cover_while_response_and_money_stay_under_review(self):
        from shifts.booking_cancellation import release_no_show_for_cover, prepare_cancellation_invoice
        after = self.now + timedelta(hours=24)
        case = self.cancel(actor=self.owner, kind='no_show', now=after)
        deadline, due = case.response_due_at, case.support_due_at
        with self.assertRaises(ValidationError):
            release_no_show_for_cover(self.owner, case_id=case.pk, request_key=uuid4(), attested=False, now=after)
        case = release_no_show_for_cover(self.owner, case_id=case.pk, request_key=uuid4(), attested=True, now=after)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.cover_released_at)
        self.assertEqual((case.state, case.fee_state, case.incident_state), ('response_due', 'review', 'pending'))
        self.assertEqual((case.response_due_at, case.support_due_at), (deadline, due))
        with self.assertRaises(ValidationError):
            prepare_cancellation_invoice(self.owner, case_id=case.pk, request_key=uuid4())
        with self.assertRaises(ValidationError):
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
        case = submit_case_response(self.worker, case_id=case.pk, kind='response', message='I attended; please review',
            request_key=uuid4(), now=after + timedelta(hours=1))
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='reject_no_show',
            summary='Report rejected after review', request_key=uuid4(), now=after + timedelta(hours=2))
        self.assertEqual((case.fee_amount, case.incident_state, case.platform_remedy), (0, 'waived', 'no_show_review'))
        self.assertIsNotNone(case.support_due_at)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.cover_released_at)

    def test_account_preflight_uses_agreed_amended_overnight_end(self):
        row = self.book(self.now - timedelta(hours=7), duration=6)
        row.engagement_terms_snapshot['agreed_booking_changes'] = {
            'start_time': str(row.slot.start_time),
            'end_time': (self.now + timedelta(hours=4)).astimezone(ZoneInfo(self.pharmacy.timezone)).time().isoformat(),
        }
        row.save(update_fields=['engagement_terms_snapshot'])
        result = account_booking_obligations(self.worker)
        self.assertIn(row.pk, [item['assignment_id'] for item in result])

    def test_action_queryset_cannot_rewrite_or_delete_and_retention_keeps_minimal_history(self):
        from shifts.booking_cancellation import redact_case_evidence
        case = self.cancel()
        submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Please review',
                             evidence='Private supporting proof', request_key=uuid4(), now=self.now)
        actions = case.actions.all()
        for mutate in (lambda: actions.update(summary='rewritten'), lambda: actions.delete(),
                       lambda: actions.update(private_evidence='changed')):
            with self.assertRaisesMessage(Exception, 'history'):
                mutate()
        with self.assertRaises(PermissionDenied):
            redact_case_evidence(self.worker, case_id=case.pk, retention_cleared=True, request_key=uuid4())
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                         request_key=uuid4(), now=self.now)
        key = uuid4()
        with self.assertRaisesMessage(ValidationError, 'allow its appeal window to close'):
            redact_case_evidence(self.support, case_id=case.pk, retention_cleared=True, request_key=key,
                                 now=case.appeal_until)
        after_appeal = case.appeal_until + timedelta(seconds=1)
        with self.assertRaisesMessage(ValidationError, 'no active hold'):
            redact_case_evidence(self.support, case_id=case.pk, retention_cleared=False, request_key=key,
                                 now=after_appeal)
        before = list(actions.values('id', 'summary', 'before', 'after'))
        for _ in range(2):
            redact_case_evidence(self.support, case_id=case.pk, retention_cleared=True, request_key=key,
                                 now=after_appeal)
        self.assertEqual(case.actions.filter(kind='evidence_redacted').count(), 1)
        self.assertFalse(case.actions.exclude(private_evidence='').exists())
        self.assertEqual(list(case.actions.exclude(kind='evidence_redacted').values('id', 'summary', 'before', 'after')), before)

    def test_changed_fee_boundary_requires_new_preview(self):
        start = datetime.fromisoformat(cancellation_preview(self.worker, shift_id=self.shift.pk,
            assignment_ids=[self.assignment.pk], now=self.now)['occurrences'][0]['start_at'])
        now = start - timedelta(hours=24)
        preview = cancellation_preview(self.owner, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], now=now)
        with self.assertRaisesMessage(ValidationError, 'changed'):
            request_cancellation(self.owner, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk],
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

    def test_pharmacy_dispute_leaves_workers_one_reply_and_same_request_replay(self):
        occurred = self.book(self.now - timedelta(hours=1))
        case = self.cancel(actor=self.owner, assignment=occurred, kind='no_show')
        url = f'/api/v1/booking-cancellations/{case.pk}/'
        worker, owner = client_for(self.worker), client_for(self.owner)
        self.assertTrue(worker.get(url).data['can_respond'])
        wrong_party = owner.post(url, {'action': 'response', 'message': 'Not the worker',
            'request_key': str(uuid4())}, format='json')
        self.assertEqual(wrong_party.status_code, 400)
        disputed = owner.post(url, {'action': 'dispute', 'message': 'Synthetic disputed facts',
            'request_key': str(uuid4())}, format='json')
        self.assertEqual((disputed.status_code, disputed.data['state']), (200, 'disputed'))
        self.assertTrue(worker.get(url).data['can_respond'])
        with self.assertRaises(ValidationError):
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                summary='Still inside the reply window', request_key=uuid4(), now=self.now)
        reply = {'action': 'response', 'message': 'Synthetic worker reply', 'request_key': str(uuid4())}
        responded = worker.post(url, reply, format='json')
        self.assertEqual(responded.status_code, 200, responded.data)
        self.assertFalse(responded.data['can_respond'])
        with patch('shifts.booking_cancellation.timezone.now', return_value=case.response_due_at + timedelta(seconds=1)):
            self.assertEqual(worker.post(url, reply, format='json').status_code, 200)
            self.assertEqual(worker.post(url, {**reply, 'request_key': str(uuid4())}, format='json').status_code, 400)
        self.assertEqual(case.actions.filter(kind='response').count(), 1)

    def test_disputed_no_show_does_not_accept_a_first_reply_after_deadline(self):
        case = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=1)), kind='no_show')
        url = f'/api/v1/booking-cancellations/{case.pk}/'
        owner, worker = client_for(self.owner), client_for(self.worker)
        self.assertEqual(owner.post(url, {'action': 'dispute', 'message': 'Synthetic dispute',
            'request_key': str(uuid4())}, format='json').status_code, 200)
        with patch('shifts.booking_cancellation.timezone.now', return_value=case.response_due_at + timedelta(seconds=1)):
            self.assertFalse(worker.get(url).data['can_respond'])
            self.assertEqual(worker.post(url, {'action': 'response', 'message': 'Too late',
                'request_key': str(uuid4())}, format='json').status_code, 400)
        self.assertFalse(case.actions.filter(kind='response').exists())

    def test_appeal_after_early_dismissal_does_not_reopen_original_no_show_reply(self):
        case = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=1)), kind='no_show')
        resolve_cancellation_case(self.support, case_id=case.pk, outcome='reject_no_show',
            summary='Synthetic early dismissal', request_key=uuid4(), now=self.now)
        url = f'/api/v1/booking-cancellations/{case.pk}/'
        owner, worker = client_for(self.owner), client_for(self.worker)
        appeal = owner.post(url, {'action': 'appeal', 'message': 'Synthetic appeal',
            'request_key': str(uuid4())}, format='json')
        self.assertEqual((appeal.status_code, appeal.data['state']), (200, 'disputed'))
        self.assertFalse(worker.get(url).data['can_respond'])
        self.assertEqual(worker.post(url, {'action': 'response', 'message': 'Original reply still closed',
            'request_key': str(uuid4())}, format='json').status_code, 400)

    def test_post_end_no_show_preserves_work_until_support_review(self):
        now = self.now + timedelta(days=2)
        with self.assertRaisesMessage(ValidationError, 'Completed work'):
            self.cancel(actor=self.owner, now=now)
        case = self.cancel(actor=self.owner, kind='no_show', now=now)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual(case.state, 'response_due')
        self.assertEqual(case.fee_amount, Decimal('0.00'))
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
        preview = cancellation_preview(self.owner, shift_id=self.shift.pk,
            assignment_ids=[self.assignment.pk, later.pk], now=self.now)
        self.assertEqual(preview['fee_amount'], '72.00')
        case = self.cancel(assignment=later)
        self.assertEqual(case.fee_amount, 0)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_worker_and_no_show_never_create_money_penalty_even_at_commencement(self):
        for index, hours in enumerate((73, 72, 48, 24, 23, 0, -1)):
            with self.subTest(hours=hours):
                row = self.book(self.now + timedelta(hours=hours))
                preview = cancellation_preview(self.worker, shift_id=self.shift.pk,
                    assignment_ids=[row.pk], now=self.now)
                self.assertEqual((preview['fee_amount'], preview['fee_recipient']), ('0.00', 'none'))
                self.assertEqual(preview['occurrences'][0]['fee_percent'], 0)
        now = self.now + timedelta(hours=24)
        report = self.cancel(actor=self.owner, kind='no_show', now=now)
        reviewed = resolve_cancellation_case(self.support, case_id=report.pk, outcome='uphold',
            summary='Absence reviewed after both sides had their response window.', request_key=uuid4(),
            now=now + timedelta(hours=48))
        self.assertEqual(reviewed.fee_amount, 0)
        self.assertEqual(reviewed.incident_state, 'counted')

    def test_worker_release_does_not_require_pricing_a_monetary_penalty(self):
        self.assignment.unit_rate = None
        self.assignment.engagement_terms_snapshot['occurrences'][0].pop('agreed_rate')
        self.assignment.save(update_fields=['unit_rate', 'engagement_terms_snapshot'])
        case = self.cancel()
        self.assertEqual(case.fee_amount, 0)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.cover_released_at)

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
        case = review_worker_cancellation(self.owner, case_id=case.pk, decision='approve', message='Approved',
            request_key=uuid4(), now=self.now)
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
        from shifts.cancellation_notifications import due_key, emit_due_support_reminders, authorize_support_alert
        case = self.cancel()
        due = self.now + timedelta(days=5)
        with patch('django.utils.timezone.now', return_value=due):
            emit_due_support_reminders(now=due)
            emit_due_support_reminders(now=due)
            event = AlertEvent.objects.get(kind='booking_cancellation_support_due', event_key=due_key(case))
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

    def test_public_reliability_is_separate_from_reviews_and_never_includes_pending_private_proof(self):
        case = self.cancel()
        submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Review the case',
            evidence='Private medical proof', request_key=uuid4(), now=self.now)
        response = client_for(self.other_owner).get('/api/v1/ratings/summary/',
            {'target_type': 'worker', 'target_id': self.worker.pk})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['reliability'], {'qualifying_incidents': 0, 'warning_active': False, 'completed_bookings': 0})
        self.assertNotIn('pending_reviews', response.data['reliability'])
        self.assertNotIn('Private medical proof', str(response.data))
        self.assertEqual(response.data['count'], 0)

    def test_three_reviewed_cases_emit_one_private_warning_receipt(self):
        from notifications.models import AlertEvent
        from ratings.reliability import notify_reliability_warning, authorize_reliability_warning
        for days in (20, 10, 0):
            when = self.now - timedelta(days=days)
            row = self.book(when + timedelta(hours=20))
            case = self.cancel(assignment=row, now=when)
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                     request_key=uuid4(), now=when)
        notify_reliability_warning(self.worker.pk)
        event = AlertEvent.objects.get(kind='booking_reliability_warning')
        self.assertEqual(event.user_id, self.worker.pk)
        self.assertTrue(authorize_reliability_warning(event))
        with patch('django.utils.timezone.now', return_value=calendar_months(self.now, 6)):
            self.assertFalse(authorize_reliability_warning(event))
