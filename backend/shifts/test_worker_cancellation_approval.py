"""PR184 R04D/D04 and GM15-05/06/07; no providers or physical devices."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timedelta, timezone as utc
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connection, connections, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from client_profile.characterization_support import client_for, make_user
from notifications.models import AlertEvent
from organizations.models import PharmacyAdmin
from ratings.reliability import calendar_months, reliability_summary
from shifts.booking_cancellation import (account_booking_obligations, authorize_cancellation_alert,
    cancellation_preview, request_cancellation, review_worker_cancellation, resolve_cancellation_case,
    choose_platform_remedy, prepare_cancellation_invoice, submit_case_response, respond_to_pending_worker_request)
from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.cancellation_notifications import emit_pending_worker_request_notices
from shifts.cancellation_views import case_projection
from shifts.models import Shift
from shifts.test_booking_cancellation import CancellationFixture


class WorkerRequestFixture(CancellationFixture):
    def setUp(self):
        super().setUp()
        for target in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)

    def request(self, **kwargs):
        return self.cancel(approve=False, **kwargs)

    def decide(self, case, actor=None, decision='approve', **kwargs):
        return review_worker_cancellation(actor or self.owner, case_id=case.pk, decision=decision,
            message=kwargs.pop('message', 'Please use this reviewed decision'), request_key=kwargs.pop('request_key', uuid4()),
            now=kwargs.pop('now', self.now), **kwargs)

    def assert_confirmed(self, assignment=None):
        assignment = assignment or self.assignment
        assignment.refresh_from_db()
        assignment.source_offer.refresh_from_db()
        self.assertIsNone(assignment.cover_released_at)
        self.assertEqual(assignment.source_offer.status, 'ACCEPTED')


@override_settings(CELERY_TASK_ALWAYS_EAGER=False, BILLING_CANCELLATION_REFUNDS_ENABLED=False)
class WorkerCancellationApprovalTests(WorkerRequestFixture, TestCase):
    def test_actual_http_request_and_case_actions_use_server_permissions_and_keep_booking(self):
        worker, manager = client_for(self.worker), client_for(self.owner)
        selection = {'assignment_ids': [self.assignment.pk], 'party': 'worker', 'kind': 'cancel'}
        preview = worker.post(f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/', selection, format='json')
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertTrue(preview.data['manager_approval_required'])
        self.assertEqual(preview.data['approval_mode'], 'urgent')
        result = worker.post(f'/api/v1/shifts/{self.shift.pk}/cancellations/', {**selection,
            'preview_token': preview.data['preview_token'], 'request_key': str(uuid4()), 'reason': 'Please arrange release'}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual((result.data['state'], result.data['fee_amount']), ('awaiting_approval', '0.00'))
        self.assertTrue(result.data['can_withdraw_worker_request'])
        self.assertFalse(result.data['can_review_worker_request'])
        self.assertIsNone(result.data['referral_url'])
        self.assert_confirmed()
        self.assertIn(self.assignment.pk, [row['assignment_id'] for row in account_booking_obligations(self.worker)])
        url = f'/api/v1/booking-cancellations/{result.data["id"]}/'
        visible = manager.get(url).data
        self.assertTrue(visible['can_review_worker_request'])
        self.assertFalse(visible['approval_requires_attestation'])
        body = {'action': 'approve_worker', 'message': 'Manager agreed', 'request_key': str(uuid4())}
        self.assertEqual(worker.post(url, body, format='json').status_code, 403)
        approved = manager.post(url, body, format='json')
        self.assertEqual(approved.status_code, 200, approved.data)
        self.assertEqual(approved.data['state'], 'cancelled')
        self.assertFalse(approved.data['can_review_worker_request'])
        self.assertIsNotNone(approved.data['snapshot']['manager_approved_at'])

    def test_pending_request_keeps_paid_reservations_and_original_pills_without_provider_calls(self):
        from billing.models import ShiftPayment, FulfillmentCheckout, FulfillmentReservation
        from rewards.models import PillLedgerEntry
        from rewards.services import seed_default_reward_rules, _create_ledger_entry, spend_pills_for_shift_post, get_pill_balance
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='45.00', stripe_payment_intent_id='pi_request_synthetic')
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk, actor=self.owner,
            offer_ids=[self.assignment.source_offer_id], parameter_hash='synthetic-request', expected_amount_cents=4500,
            state='complete', payment=payment)
        FulfillmentReservation.objects.create(checkout=attempt,
            occurrence_key=f'{self.shift.pk}:{self.assignment.slot_id}:{self.assignment.slot_date}')
        seed_default_reward_rules()
        _create_ledger_entry(user=self.owner, rule=None, entry_type=PillLedgerEntry.EntryType.ADJUSTMENT,
            source=PillLedgerEntry.Source.MANUAL, amount=1000, idempotency_key='synthetic-request-pills')
        spend_pills_for_shift_post(user=self.owner, shift=self.shift, offer=self.assignment.source_offer)
        before_balance = get_pill_balance(self.owner)
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            case = self.request()
            for operation in (lambda: choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4()),
                              lambda: prepare_cancellation_invoice(self.owner, case_id=case.pk, request_key=uuid4())):
                with self.assertRaises(ValidationError):
                    operation()
            provider.assert_not_called()
        self.assertTrue(attempt.reservations.get().active)
        self.assertEqual(get_pill_balance(self.owner), before_balance)
        self.assertFalse(PillLedgerEntry.objects.filter(entry_type='REVERSAL').exists())
        self.assertEqual((case.incident_state, case.platform_remedy), ('none', 'not_requested'))
        self.assertEqual(reliability_summary(self.worker.pk, now=self.now)['qualifying_incidents'], 0)
        self.assert_confirmed()

    def test_approved_request_has_one_explicit_decision_and_retries_do_not_release_again(self):
        case = self.request()
        frozen = deepcopy(case.snapshot['occurrences'])
        key = uuid4()
        approved = self.decide(case, request_key=key)
        repeated = self.decide(case, request_key=key, now=self.now + timedelta(days=2))
        self.assertEqual(repeated.cancelled_at, self.now)
        self.assertEqual(repeated.snapshot['occurrences'], frozen)
        self.assertEqual(repeated.snapshot['requested_at'], self.now.isoformat())
        self.assertEqual((approved.fee_amount, approved.incident_state), (0, 'pending'))
        self.assertEqual(case.actions.count(), 2)
        action = case.actions.get(kind='worker_request_approved')
        self.assertEqual(action.actor_id, self.owner.pk)
        self.assertEqual((action.before['state'], action.after['state']), ('awaiting_approval', 'cancelled'))
        with self.assertRaises(ValidationError):
            self.decide(case, request_key=key, message='Different explanation')

    def test_worker_cannot_self_approve_even_with_manager_role(self):
        case = self.request()
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        with self.assertRaises(PermissionDenied):
            self.decide(case, actor=self.worker)
        self.assertFalse(case_projection(case, self.worker)['can_review_worker_request'])
        self.assert_confirmed()

    def test_dual_role_worker_cannot_self_release_by_choosing_the_pharmacy_party(self):
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        client = client_for(self.worker)
        entry = next(row for row in client.get('/api/v1/booking-cancellations/').data['bookings']
                     if row['assignment_id'] == self.assignment.pk)
        self.assertEqual(entry['parties'], ['worker'])
        self.assertFalse(entry['can_report_no_show'])
        selection = {'assignment_ids': [self.assignment.pk], 'party': 'pharmacy', 'kind': 'cancel'}
        result = client.post(f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/', selection, format='json')
        self.assertEqual(result.status_code, 403, result.data)
        # A stored pre-correction preview used to offer both roles. A valid old
        # preview is no authority to execute the now-forbidden self-release.
        with patch('shifts.booking_cancellation.actor_party', return_value='pharmacy'):
            legacy_preview = cancellation_preview(self.worker, shift_id=self.shift.pk, **selection, now=self.now)
        result = client.post(f'/api/v1/shifts/{self.shift.pk}/cancellations/', {**selection,
            'preview_token': legacy_preview['preview_token'], 'reason': 'Self-declared pharmacy cancellation',
            'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 403, result.data)
        self.assertFalse(BookingCancellation.objects.exists())
        self.assert_confirmed()
        case = self.request()
        self.assertEqual(case.state, 'awaiting_approval')
        self.decide(case)
        with self.assertRaises(PermissionDenied):
            choose_platform_remedy(self.worker, case_id=case.pk, remedy='repost', request_key=uuid4())

    def test_dual_role_worker_cannot_report_their_own_booking_as_pharmacy_no_show(self):
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        with patch('django.utils.timezone.now', return_value=self.now + timedelta(days=1)):
            result = client_for(self.worker).post(f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/',
                {'assignment_ids': [self.assignment.pk], 'party': 'pharmacy', 'kind': 'no_show'}, format='json')
        self.assertEqual(result.status_code, 403, result.data)
        self.assertFalse(BookingCancellation.objects.exists())
        self.assert_confirmed()

    def test_unrelated_revoked_or_inactive_manager_cannot_decide_or_replay(self):
        case = self.request()
        manager = make_user('PHARMACY_MANAGER')
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        with self.assertRaises(NotFound):
            self.decide(case, actor=self.other_owner)
        assignment.is_active = False
        assignment.save(update_fields=['is_active'])
        with self.assertRaises(NotFound):
            self.decide(case, actor=manager)
        key = uuid4()
        self.decide(case, request_key=key)
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        with self.assertRaises(NotFound):
            self.decide(case, request_key=key)

    def test_decline_and_worker_withdraw_retain_booking_and_allow_new_request(self):
        first = self.request()
        self.decide(first, decision='decline')
        first.refresh_from_db()
        self.assertEqual(first.state, 'declined')
        self.assertFalse(first.occurrences.filter(active=True).exists())
        second = self.request()
        self.assertNotEqual(first.pk, second.pk)
        with self.assertRaises(PermissionDenied):
            self.decide(second, decision='withdraw')
        self.decide(second, actor=self.worker, decision='withdraw')
        second.refresh_from_db()
        self.assertEqual(second.state, 'withdrawn')
        self.assertIsNone(second.support_due_at)
        self.assertEqual(self.request().state, 'awaiting_approval')
        self.assert_confirmed()

    def test_manager_reason_required_and_private_evidence_not_silently_dropped(self):
        case = self.request()
        for message in ('', ' ' * 3, 'x' * 4001):
            with self.subTest(message_length=len(message)), self.assertRaises(ValidationError):
                self.decide(case, message=message)
        result = client_for(self.owner).post(f'/api/v1/booking-cancellations/{case.pk}/',
            {'action': 'approve_worker', 'message': 'Reason', 'evidence': 'Private medical proof',
             'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 400)
        self.assertIn('evidence', result.data)
        self.assert_confirmed()

    def test_after_start_approval_requires_attestation_and_preserves_late_cancellation_kind(self):
        case = self.request()
        start = datetime.fromisoformat(case.snapshot['occurrences'][0]['start_at'])
        with patch('django.utils.timezone.now', return_value=start):
            self.assertTrue(case_projection(case, self.owner)['approval_requires_attestation'])
        with self.assertRaises(ValidationError):
            self.decide(case, now=start)
        approved = self.decide(case, attested=True, now=start + timedelta(days=1))
        self.assertEqual(approved.kind, 'cancel')
        self.assertIsNone(approved.response_due_at)
        self.assertEqual((approved.fee_amount, approved.incident_state), (0, 'pending'))
        self.assertTrue(approved.snapshot['manager_approval_attested'])
        self.assertEqual(approved.snapshot['requested_at'], self.now.isoformat())
        self.assertIn('has not been performed', case.actions.get(kind='worker_request_approved').summary)

    def test_no_show_preview_and_report_routes_link_the_existing_worker_request_after_start(self):
        case = self.request()
        start = datetime.fromisoformat(case.snapshot['occurrences'][0]['start_at'])
        client = client_for(self.owner)
        selection = {'assignment_ids': [self.assignment.pk], 'party': 'pharmacy', 'kind': 'no_show'}
        with patch('django.utils.timezone.now', return_value=start):
            preview = client.post(f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/', selection, format='json')
            report = client.post(f'/api/v1/shifts/{self.shift.pk}/cancellations/', {**selection,
                'preview_token': 'a-stale-preview-cannot-bypass-the-recorded-request',
                'reason': 'Absent after the start', 'request_key': str(uuid4())}, format='json')
        for result in (preview, report):
            with self.subTest(route=result):
                self.assertEqual(result.status_code, 400, result.data)
                self.assertIn('late cancellation', str(result.data['detail']))
                self.assertEqual(result.data['existing_cases'], [{'case_id': str(case.pk),
                    'case_url': f'/dashboard/booking-cancellations/{case.pk}'}])
        self.assertEqual(BookingCancellation.objects.count(), 1)
        self.assertEqual(case.actions.count(), 1)
        case.refresh_from_db()
        self.assertEqual((case.state, case.kind, case.incident_state), ('awaiting_approval', 'cancel', 'none'))
        self.assert_confirmed()

    def test_acceptance_changes_require_new_review_and_never_release_stale_occurrences(self):
        case = self.request()
        self.assignment.engagement_terms_snapshot['occurrences'][0]['agreed_rate'] = '75.00'
        self.assignment.save(update_fields=['engagement_terms_snapshot'])
        with self.assertRaisesMessage(ValidationError, 'changed'):
            self.decide(case)
        self.assert_confirmed()
        self.decide(case, decision='decline')
        self.assertEqual(self.request().state, 'awaiting_approval')

    def test_support_cannot_bypass_manager_approval_or_treat_withdrawal_as_cancellation(self):
        case = self.request()
        for outcome in ('uphold', 'waive', 'reject_no_show'):
            with self.subTest(outcome=outcome), self.assertRaises(ValidationError):
                resolve_cancellation_case(self.support, case_id=case.pk, outcome=outcome,
                    summary='Support cannot release this request', request_key=uuid4(), now=self.now)
        with self.assertRaises(ValidationError):
            submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Pending request',
                request_key=uuid4(), now=self.now)
        self.decide(case, actor=self.worker, decision='withdraw')
        with self.assertRaises(ValidationError):
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Cannot revive',
                request_key=uuid4(), now=self.now)
        self.assert_confirmed()

    def test_exact_seven_day_notice_uses_elapsed_instants_across_daylight_saving(self):
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        start = datetime(2027, 10, 5, 9, tzinfo=ZoneInfo('Australia/Sydney'))
        row = self.book(start)
        now = start.astimezone(utc.utc) - timedelta(days=7)
        values = dict(shift_id=self.shift.pk, assignment_ids=[row.pk])
        for request_time, expected in ((now, 'standard'), (now - timedelta(seconds=1), 'standard'),
                                       (now + timedelta(seconds=1), 'urgent')):
            self.assertEqual(cancellation_preview(self.worker, now=request_time, **values)['approval_mode'], expected)
            self.assertEqual(cancellation_preview(self.worker, now=request_time.astimezone(ZoneInfo('America/New_York')),
                **values)['approval_mode'], expected)

    def test_request_timestamp_does_not_make_preview_expire_every_second(self):
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk], now=self.now)
        case = request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk],
            preview_token=preview['preview_token'], reason='Later second', request_key=uuid4(), now=self.now + timedelta(seconds=1))
        self.assertEqual(case.snapshot['requested_at'], (self.now + timedelta(seconds=1)).isoformat())

    def test_manager_delay_cannot_reprice_the_frozen_notice_or_create_late_incident(self):
        first, second = self.book(self.now + timedelta(days=10)), self.book(self.now + timedelta(days=11))
        ids = [first.pk, second.pk]
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=ids, now=self.now)
        case = request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=ids,
            preview_token=preview['preview_token'], reason='Both dates', request_key=uuid4(), now=self.now)
        approved = self.decide(case, now=self.now + timedelta(days=9))
        self.assertEqual(approved.snapshot['approval_mode'], 'standard')
        self.assertEqual((approved.fee_amount, approved.incident_state), (0, 'none'))
        for row in (first, second):
            row.refresh_from_db()
            self.assertIsNotNone(row.cover_released_at)

    def test_late_incident_lookback_uses_request_time_not_delayed_manager_approval(self):
        self.now = datetime(2026, 11, 15, 12, tzinfo=utc.utc)
        self.assignment = self.book(self.now + timedelta(hours=23))
        case = self.request()
        after = self.now + timedelta(days=2)
        self.decide(case, now=after, attested=True)
        resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
            request_key=uuid4(), now=after)
        self.assertEqual(reliability_summary(self.worker.pk, now=after)['qualifying_incidents'], 1)
        observation = datetime(2027, 5, 15, 13, tzinfo=utc.utc)
        cutoff = calendar_months(observation, -6)
        self.assertLess(self.now, cutoff)
        self.assertLess(cutoff, after)
        self.assertEqual(reliability_summary(self.worker.pk, now=observation)['qualifying_incidents'], 0)

    def test_late_incident_month_end_lookback_uses_the_rolling_calendar_cutoff(self):
        self.now = datetime(2026, 11, 30, 23, 30, tzinfo=utc.utc)
        self.assignment = self.book(self.now + timedelta(hours=23))
        case = self.request()
        after = self.now + timedelta(days=2)
        self.decide(case, now=after, attested=True)
        resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
            request_key=uuid4(), now=after)

        # Adding and subtracting calendar months is not reversible when the day is clipped.
        observation = datetime(2027, 5, 31, 0, 30, tzinfo=utc.utc)
        self.assertEqual(calendar_months(observation, -6), datetime(2026, 11, 30, 0, 30, tzinfo=utc.utc))
        self.assertEqual(reliability_summary(self.worker.pk, now=observation)['qualifying_incidents'], 1)

        observation = datetime(2027, 6, 1, 0, 30, tzinfo=utc.utc)
        cutoff = calendar_months(observation, -6)
        self.assertLess(self.now, cutoff)
        self.assertLess(cutoff, after)
        self.assertEqual(reliability_summary(self.worker.pk, now=observation)['qualifying_incidents'], 0)

    def test_own_team_post_still_requires_manager_without_public_or_financial_consequences(self):
        row = self.book(self.now + timedelta(hours=12), source='STAFF', visibility='FULL_PART_TIME')
        case = self.request(assignment=row)
        self.assertEqual(case.state, 'awaiting_approval')
        self.assert_confirmed(row)
        approved = self.decide(case)
        self.assertEqual((approved.incident_state, approved.platform_remedy, approved.fee_amount), ('none', 'not_requested', 0))

    def test_urgent_and_start_reminders_are_once_currently_authorized_and_do_not_auto_cancel(self):
        row = self.book(self.now + timedelta(days=8))
        case = self.request(assignment=row)
        manager = make_user('PHARMACY_MANAGER')
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        urgent = self.now + timedelta(days=1, seconds=1)
        self.assertEqual(emit_pending_worker_request_notices(now=self.now + timedelta(days=1)), 0)
        self.assertEqual(emit_pending_worker_request_notices(now=urgent), 1)
        self.assertEqual(emit_pending_worker_request_notices(now=urgent), 0)
        action = case.actions.get(kind='worker_request_urgent')
        notices = AlertEvent.objects.filter(event_key=f'cancellation:{case.pk}:action:{action.pk}')
        self.assertSetEqual(set(notices.values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk, manager.pk})
        event = notices.select_related('user').get(user=manager)
        self.assertTrue(authorize_cancellation_alert(event))
        assignment.is_active = False
        assignment.save(update_fields=['is_active'])
        self.assertFalse(authorize_cancellation_alert(event))
        self.assertEqual(emit_pending_worker_request_notices(now=self.now + timedelta(days=8)), 1)
        self.assertEqual(emit_pending_worker_request_notices(now=self.now + timedelta(days=9)), 0)
        case.refresh_from_db()
        self.assertEqual(case.state, 'awaiting_approval')
        self.assertEqual(case.support_due_at, self.now + timedelta(days=13))
        self.assertEqual(case.incident_state, 'none')
        self.assertIsNone(case.cancelled_at)
        self.assert_confirmed(row)
        self.decide(case, actor=self.worker, decision='withdraw', now=self.now + timedelta(days=9))
        self.assertEqual(emit_pending_worker_request_notices(now=self.now + timedelta(days=15)), 0)

    def test_notification_failure_rolls_back_manager_release_without_erasing_original_request(self):
        case = self.request()
        with patch('notifications.alerts.emit_alert', side_effect=RuntimeError('Synthetic outbox failure')):
            with self.assertRaises(RuntimeError):
                self.decide(case)
        case.refresh_from_db()
        self.assertEqual(case.state, 'awaiting_approval')
        self.assertNotIn('manager_approved_at', case.snapshot)
        self.assertEqual(case.actions.count(), 1)
        self.assert_confirmed()

    def test_scheduler_recovery_does_not_extend_the_actual_support_response_deadline(self):
        case = self.request()
        start = datetime.fromisoformat(case.snapshot['occurrences'][0]['start_at'])
        recovered = start + timedelta(days=9)
        self.assertEqual(emit_pending_worker_request_notices(now=recovered), 1)
        case.refresh_from_db()
        self.assertEqual(case.support_due_at, start + timedelta(days=5))
        self.assertLess(case.support_due_at, recovered)
        self.assertEqual(case.state, 'awaiting_approval')
        self.assert_confirmed()

    def test_support_response_answers_deadline_and_notifies_both_parties_without_approving(self):
        from shifts.cancellation_notifications import emit_due_support_reminders
        case = self.request()
        start = datetime.fromisoformat(case.snapshot['occurrences'][0]['start_at'])
        emit_pending_worker_request_notices(now=start)
        case.refresh_from_db()
        before = (case.state, case.fee_amount, case.incident_state, case.platform_remedy, case.snapshot)
        key = uuid4()
        values = {'case_id': case.pk, 'summary': 'We contacted the pharmacy. The manager must still decide.', 'request_key': key}
        result = respond_to_pending_worker_request(self.support, **values)
        respond_to_pending_worker_request(self.support, **values)
        self.assertIsNone(result.support_due_at)
        self.assertEqual((result.state, result.fee_amount, result.incident_state, result.platform_remedy, result.snapshot), before)
        self.assertEqual(emit_due_support_reminders(now=start + timedelta(days=6)), 0)
        action = case.actions.get(kind='support_request_response')
        self.assertIsNotNone(action.before['support_due_at'])
        self.assertIsNone(action.after['support_due_at'])
        self.assertSetEqual(set(AlertEvent.objects.filter(event_key=f'cancellation:{case.pk}:action:{action.pk}')
            .values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk})
        with self.assertRaises(ValidationError):
            respond_to_pending_worker_request(self.support, **{**values, 'summary': 'Changed text'})
        self.assert_confirmed()

    def test_support_response_requires_current_permission_and_rolls_back_failed_delivery_receipt(self):
        case = self.request()
        values = {'case_id': case.pk, 'summary': 'Support response', 'request_key': uuid4()}
        with self.assertRaises(PermissionDenied):
            respond_to_pending_worker_request(self.worker, **values)
        with patch('notifications.alerts.emit_alert', side_effect=RuntimeError('Synthetic receipt failure')):
            with self.assertRaises(RuntimeError):
                respond_to_pending_worker_request(self.support, **values)
        self.assertFalse(case.actions.filter(kind='support_request_response').exists())
        type(self.support).objects.filter(pk=self.support.pk).update(is_staff=False, is_superuser=False)
        with self.assertRaises(PermissionDenied):
            respond_to_pending_worker_request(self.support, **values)
        self.assert_confirmed()

    def test_support_enabled_participants_and_managers_cannot_arbitrate_their_own_case(self):
        case = self.cancel()
        manager = make_user('PHARMACY_MANAGER', is_staff=True, is_superuser=True)
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        for actor in (self.worker, self.owner):
            type(actor).objects.filter(pk=actor.pk).update(is_staff=True, is_superuser=True)
            actor.refresh_from_db()
        for actor in (self.worker, self.owner, manager):
            with self.subTest(actor=actor.pk), self.assertRaises(PermissionDenied):
                resolve_cancellation_case(actor, case_id=case.pk, outcome='uphold', summary='My own decision',
                    request_key=uuid4(), now=self.now)
        result = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Independent reviewed decision',
            request_key=uuid4(), now=self.now)
        self.assertEqual(result.state, 'resolved')

    def test_support_reminders_require_current_independent_reviewer_and_never_legacy_explorer_admin(self):
        from shifts.cancellation_notifications import authorize_support_alert, due_key, emit_due_support_reminders
        case = self.cancel()
        type(self.worker).objects.filter(pk=self.worker.pk).update(is_staff=True, is_superuser=True)
        make_user('EXPLORER', is_staff=True, is_superuser=True)
        due = self.now + timedelta(days=5)
        with patch('django.utils.timezone.now', return_value=due):
            emit_due_support_reminders(now=due)
            events = AlertEvent.objects.select_related('user').filter(kind='booking_cancellation_support_due')
            expected_keys = {due_key(case)}
            if case.support_first_review_due_at is not None and case.support_first_review_due_at <= due:
                expected_keys.add(due_key(case, 'first-review'))
            self.assertSetEqual(set(events.values_list('event_key', flat=True)), expected_keys)
            self.assertEqual(set(events.values_list('user_id', flat=True)), {self.support.pk})
            self.assertTrue(all(map(authorize_support_alert, events)))
            PharmacyAdmin.objects.create(user=self.support, pharmacy=self.pharmacy,
                admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
            self.assertFalse(any(map(authorize_support_alert, events)))

    def test_frozen_original_owner_is_recused_after_ownership_transfer(self):
        case = self.cancel()
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_staff=True, is_superuser=True)
        self.owner.refresh_from_db()
        self.pharmacy.owner = self.other_pharmacy.owner
        self.pharmacy.save(update_fields=['owner'])
        with self.assertRaises(PermissionDenied):
            resolve_cancellation_case(self.owner, case_id=case.pk, outcome='uphold', summary='Former owner decision',
                request_key=uuid4(), now=self.now)

    def test_legacy_explorer_admin_has_no_pharmacy_or_support_authority_without_row_mutation(self):
        case = self.request()
        manager = make_user('PHARMACY_MANAGER', is_staff=True, is_superuser=True)
        legacy = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        type(manager).objects.filter(pk=manager.pk).update(role='EXPLORER')
        manager.refresh_from_db()
        client = client_for(manager)
        board = client.get('/api/v1/booking-cancellations/')
        self.assertEqual(board.status_code, 200)
        self.assertEqual((board.data['cases'], board.data['bookings']), ([], []))
        self.assertEqual(client.get(f'/api/v1/booking-cancellations/{case.pk}/').status_code, 404)
        preview = client.post(f'/api/v1/shifts/{self.shift.pk}/cancellation-preview/',
            {'assignment_ids': [self.assignment.pk], 'party': 'pharmacy', 'kind': 'cancel'}, format='json')
        self.assertEqual(preview.status_code, 403)
        with self.assertRaises(NotFound):
            self.decide(case, actor=manager)
        with self.assertRaises(PermissionDenied):
            respond_to_pending_worker_request(manager, case_id=case.pk, summary='Explorer cannot administer', request_key=uuid4())
        legacy.refresh_from_db()
        self.assertTrue(legacy.is_active)
        self.assertEqual(legacy.admin_level, PharmacyAdmin.AdminLevel.MANAGER)
        self.assert_confirmed()

    def test_explorer_keeps_access_to_their_own_historical_worker_case(self):
        case = self.cancel()
        type(self.worker).objects.filter(pk=self.worker.pk).update(role='EXPLORER')
        self.worker.refresh_from_db()
        result = client_for(self.worker).get(f'/api/v1/booking-cancellations/{case.pk}/')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertTrue(result.data['can_dispute'])
        self.assertFalse(result.data['can_review_worker_request'])
        self.assertFalse(result.data['can_request_remedy'])

    def test_public_repost_includes_current_audience_and_uses_existing_remedy_route(self):
        from billing.models import ShiftPayment, FulfillmentCheckout
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='45.00', stripe_payment_intent_id='pi_repost_synthetic')
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk, actor=self.owner,
            offer_ids=[self.assignment.source_offer_id], parameter_hash='synthetic-current-audience',
            expected_amount_cents=4500, state='complete', payment=payment)
        case = self.cancel()
        projection = case_projection(case, self.owner)
        self.assertEqual(projection['repost_audiences'], ['PLATFORM'])
        result = client_for(self.owner).post(f'/api/v1/booking-cancellations/{case.pk}/',
            {'action': 'repost', 'target_visibility': 'PLATFORM', 'notify_matches': False,
             'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.shift.refresh_from_db()
        self.assertTrue(self.shift.is_urgent)
        self.assertEqual(self.shift.visibility, 'PLATFORM')
        self.assertEqual(Shift.objects.count(), 1)

    def test_current_public_repost_enforces_revoked_verification_and_moderation_on_the_server(self):
        from shifts.models import SuspensionRepostCredit
        case = self.cancel()
        self.pharmacy.abn_verified = False
        self.pharmacy.save(update_fields=['abn_verified'])
        client = client_for(self.owner)
        url = f'/api/v1/booking-cancellations/{case.pk}/'
        for values in ({}, {'target_visibility': 'PLATFORM'}):
            result = client.post(url, {'action': 'repost', 'request_key': str(uuid4()), **values}, format='json')
            self.assertEqual(result.status_code, 400, result.data)
            self.assertIn('ABN', str(result.data))
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        self.shift.public_hidden_at = self.now
        self.shift.save(update_fields=['public_hidden_at'])
        result = client.post(url, {'action': 'repost', 'target_visibility': 'PLATFORM', 'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 400, result.data)
        self.assertIn('moderated', str(result.data))
        current = client.get(url).data
        self.assertEqual(current['repost_audiences'], [])
        self.assertNotIn('repost', current['available_remedies'])
        self.assertFalse(SuspensionRepostCredit.objects.exists())
        case.refresh_from_db()
        self.assertEqual(case.platform_remedy, 'choice_required')
        self.assertEqual(case.actions.count(), 2)

    def test_deleted_historical_posting_cannot_be_reposted_or_raise_a_server_error(self):
        case = self.cancel()
        case.shift = None  # Mirrors its nullable historical relation after an authorized deletion.
        case.save(update_fields=['shift', 'updated_at'])
        client = client_for(self.owner)
        url = f'/api/v1/booking-cancellations/{case.pk}/'
        projection = client.get(url)
        self.assertEqual(projection.status_code, 200, projection.data)
        self.assertNotIn('repost', projection.data['available_remedies'])
        result = client.post(url, {'action': 'repost', 'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 400, result.data)
        self.assertIn('historical', str(result.data))


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL manager decision contention')
class WorkerCancellationApprovalPostgresTests(WorkerRequestFixture, TransactionTestCase):
    def invoke(self, operation, entered):
        close_old_connections()
        def gate(execute, sql, params, many, context):
            if f'FROM "{Shift._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                entered.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(gate):
                result = operation()
                return result.status_code, result.data
        finally:
            connections.close_all()

    def http_action(self, case, actor, action, key=None):
        return client_for(actor).post(f'/api/v1/booking-cancellations/{case.pk}/',
            {'action': action, 'message': 'Concurrent reviewed decision', 'request_key': str(key or uuid4())}, format='json')

    def test_approval_and_withdrawal_have_one_winning_transition(self):
        case = self.request()
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                approved = self.http_action(case, self.owner, 'approve_worker')
                self.assertEqual(approved.status_code, 200, approved.data)
                future = pool.submit(self.invoke, lambda: self.http_action(case, self.worker, 'withdraw_worker'), entered)
                self.assertTrue(entered.wait(5))
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
        self.assertEqual(status, 400, data)
        case.refresh_from_db()
        self.assertEqual(case.state, 'cancelled')
        self.assertEqual(case.actions.count(), 2)

    def test_duplicate_approval_reuses_the_recorded_transition(self):
        case, key, entered = self.request(), uuid4(), Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                self.assertEqual(self.http_action(case, self.owner, 'approve_worker', key).status_code, 200)
                future = pool.submit(self.invoke, lambda: self.http_action(case, self.owner, 'approve_worker', key), entered)
                self.assertTrue(entered.wait(5))
            status, data = future.result(timeout=15)
        self.assertEqual(status, 200, data)
        self.assertEqual(case.actions.filter(kind='worker_request_approved').count(), 1)

    def test_manager_revoked_during_booking_wait_cannot_approve(self):
        case, entered = self.request(), Event()
        manager = make_user('PHARMACY_MANAGER')
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                future = pool.submit(self.invoke, lambda: self.http_action(case, manager, 'approve_worker'), entered)
                self.assertTrue(entered.wait(5))
                result = client_for(self.owner).delete(f'/api/v1/pharmacy-admins/{assignment.pk}/')
                self.assertEqual(result.status_code, 204, getattr(result, 'data', None))
            status, data = future.result(timeout=15)
        self.assertIn(status, (403, 404), data)
        self.assert_confirmed()
        self.assertEqual(case.actions.count(), 1)

    def test_state_migration_forward_and_back_preserves_case_and_permanent_actions(self):
        case = self.cancel(actor=self.owner)
        frozen = (deepcopy(case.snapshot), list(case.actions.values('id', 'summary', 'before', 'after')))
        executor = MigrationExecutor(connection)
        original_targets = executor.loader.graph.leaf_nodes()
        try:
            executor.migrate([('shifts', '0002_protect_cancellation_action_history')])
            old_state = executor.loader.project_state([('shifts', '0002_protect_cancellation_action_history')])
            old = old_state.apps.get_model('shifts', 'BookingCancellation')
            self.assertNotIn('awaiting_approval', dict(old._meta.get_field('state').choices))
            self.assertEqual(old.objects.get(pk=case.pk).snapshot, frozen[0])
        finally:
            executor = MigrationExecutor(connection)
            executor.migrate(original_targets)
        new_state = executor.loader.project_state([('shifts', '0004_worker_cancellation_approval')])
        new = new_state.apps.get_model('shifts', 'BookingCancellation')
        self.assertIn('awaiting_approval', dict(new._meta.get_field('state').choices))
        case.refresh_from_db()
        self.assertEqual((case.snapshot, list(case.actions.values('id', 'summary', 'before', 'after'))), frozen)
