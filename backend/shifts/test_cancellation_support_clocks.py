from datetime import datetime, timedelta, timezone
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.exceptions import PermissionDenied, ValidationError

from client_profile.characterization_support import client_for
from notifications.models import AlertEvent
from shifts.booking_cancellation import record_first_support_review, resolve_cancellation_case, submit_case_response
from shifts.support_deadlines import BRISBANE
from shifts.test_booking_cancellation import CancellationFixture


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationSupportClockTests(CancellationFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.reported = datetime(2026, 12, 4, 10, 30, tzinfo=BRISBANE).astimezone(timezone.utc)

    def no_show(self, reported=None):
        reported = reported or self.reported
        return self.cancel(actor=self.owner, assignment=self.book(reported - timedelta(hours=1)),
                           kind='no_show', now=reported)

    def test_first_review_preserves_no_show_rights_and_records_once(self):
        case = self.no_show()
        self.assertEqual(case.response_due_at, self.reported + timedelta(hours=48))
        self.assertEqual(case.support_due_at, self.reported + timedelta(days=5))
        self.assertEqual(case.support_first_review_opened_at, self.reported)
        self.assertEqual(case.support_first_review_due_at, self.reported + timedelta(days=4))
        self.assertIsNone(case.support_first_reviewed_at)

        initial_alerts = AlertEvent.objects.count()
        before = (case.fee_amount, case.fee_state, case.incident_state, case.state, case.platform_remedy,
                  case.response_due_at, case.appeal_until, case.support_due_at)
        key = uuid4()
        early = self.reported + timedelta(hours=2)
        with self.assertRaises(PermissionDenied):
            record_first_support_review(self.worker, case_id=case.pk, request_key=uuid4(),
                                        summary='Worker response is not support review.', now=early)
        kwargs = {'case_id': case.pk, 'request_key': key, 'summary': 'We reviewed the reported shift details.'}
        record_first_support_review(self.support, **kwargs, now=early)
        record_first_support_review(self.support, **kwargs, now=early + timedelta(hours=1))
        self.assertEqual(AlertEvent.objects.count(), initial_alerts)
        case.refresh_from_db()
        self.assertEqual(case.support_first_reviewed_at, early)
        self.assertEqual(before, (case.fee_amount, case.fee_state, case.incident_state, case.state, case.platform_remedy,
                                 case.response_due_at, case.appeal_until, case.support_due_at))
        self.assertEqual(case.actions.filter(kind='support_first_review').count(), 1)
        with self.assertRaises(ValidationError):
            record_first_support_review(self.support, **{**kwargs, 'request_key': uuid4()}, now=early)
        with self.assertRaises(ValidationError):
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                                      summary='Too early', request_key=uuid4(), now=early)
        case = submit_case_response(self.worker, case_id=case.pk, kind='response', message='My one timely reply',
                                    request_key=uuid4(), now=case.response_due_at)
        self.assertEqual(case.support_first_reviewed_at, early)
        self.assertEqual(case.actions.filter(kind='response').count(), 1)

    def test_final_independent_disposition_can_be_first_review_and_be_late(self):
        case = self.no_show()
        at = case.support_first_review_due_at + timedelta(minutes=1)
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                                         summary='Reviewed the report', request_key=uuid4(), now=at)
        self.assertEqual(case.support_first_reviewed_at, at)
        receipt = case.actions.get(kind='resolution_uphold')
        self.assertNotIn('support_first_reviewed_at', receipt.before)
        self.assertEqual(receipt.after['support_first_reviewed_at'], str(at))

    def test_appeal_waves_preserve_earliest_answer_and_original_filing_window(self):
        # Uncontested pharmacy cancellation is not initial support intake.
        booking = self.book(self.reported + timedelta(days=8))
        case = self.cancel(actor=self.owner, assignment=booking, now=self.reported)
        original_filing_limit = case.appeal_until
        self.assertIsNone(case.support_first_review_opened_at)

        # Old finance clock and an appeal from a participant are separate.
        BookingCancellation = type(case)
        old_due = self.reported + timedelta(days=1)
        BookingCancellation.objects.filter(pk=case.pk).update(support_due_at=old_due)
        petition = self.reported + timedelta(days=2)
        case = submit_case_response(self.worker, case_id=case.pk, kind='appeal', message='Review the cancellation',
                                    request_key=uuid4(), now=petition)
        first_answer_due = petition + timedelta(days=5)
        self.assertEqual(case.support_first_review_opened_at, petition)
        self.assertEqual(case.appeal_response_due_at, first_answer_due)
        self.assertEqual(case.support_due_at, old_due)
        self.assertEqual(case.appeal_until, original_filing_limit)

        case = submit_case_response(self.owner, case_id=case.pk, kind='appeal', message='Supplementary submission',
                                    request_key=uuid4(), now=petition + timedelta(hours=4))
        self.assertEqual(case.appeal_response_due_at, first_answer_due)
        case = record_first_support_review(self.support, case_id=case.pk, summary='Read both submissions.',
                                           request_key=uuid4(), now=petition + timedelta(hours=6))
        self.assertIsNone(case.appeal_responded_at)
        answer_at = first_answer_due - timedelta(hours=1)
        case = resolve_cancellation_case(self.support, case_id=case.pk, summary='Independent appeal outcome',
                                         outcome='uphold', request_key=uuid4(), now=answer_at)
        self.assertEqual(case.appeal_responded_at, answer_at)
        self.assertEqual(case.appeal_response_due_at, first_answer_due)
        later = answer_at + timedelta(hours=3)
        case = submit_case_response(self.owner, case_id=case.pk, kind='appeal', message='New appeal',
                                    request_key=uuid4(), now=later)
        self.assertIsNone(case.appeal_responded_at)
        self.assertEqual(case.appeal_response_due_at, later + timedelta(days=5))
        self.assertEqual(case.actions.filter(kind='resolution_uphold').get().after['appeal_responded_at'], str(answer_at))

    def test_unconfigured_intake_is_reviewable_and_has_no_fabricated_due_time(self):
        stamp = datetime(2027, 12, 31, 8, tzinfo=BRISBANE).astimezone(timezone.utc)
        case = self.no_show(stamp)
        self.assertEqual(case.support_first_review_opened_at, stamp)
        self.assertIsNone(case.support_first_review_due_at)
        case = record_first_support_review(self.support, case_id=case.pk, summary='Reviewed manually',
                                           request_key=uuid4(), now=stamp)
        self.assertEqual(case.support_first_reviewed_at, stamp)
        self.assertIsNone(case.support_first_review_due_at)

    def test_overdue_clocks_keep_distinct_receipts_and_reauthorize_at_delivery(self):
        from unittest.mock import patch
        from shifts.cancellation_notifications import authorize_support_alert, due_key, emit_due_support_reminders

        case = self.no_show()
        due = case.support_first_review_due_at
        # Exercise an exact deadline collision without relying on business
        # calendar arithmetic or billing support policy to force one.
        type(case).objects.filter(pk=case.pk).update(support_due_at=due, appeal_response_due_at=due)
        case.refresh_from_db()
        before_due = due - timedelta(microseconds=1)
        alerts = AlertEvent.objects.filter(kind='booking_cancellation_support_due').select_related('user')
        self.assertEqual(emit_due_support_reminders(now=before_due), 0)
        self.assertFalse(alerts.exists())
        self.assertEqual(emit_due_support_reminders(now=due), 3)
        self.assertEqual(emit_due_support_reminders(now=due), 3)
        events = {clock: alerts.get(event_key=due_key(case, clock)) for clock in
                  ('operational', 'first-review', 'appeal-answer')}
        self.assertEqual(alerts.count(), 3)
        self.assertEqual({event.user_id for event in events.values()}, {self.support.pk})
        with patch('django.utils.timezone.now', return_value=before_due):
            self.assertFalse(any(map(authorize_support_alert, events.values())))
        with patch('django.utils.timezone.now', return_value=due):
            self.assertTrue(all(map(authorize_support_alert, events.values())))
            record_first_support_review(self.support, case_id=case.pk, summary='Human review recorded.',
                                        request_key=uuid4(), now=due)
            self.assertFalse(authorize_support_alert(events['first-review']))
            self.assertTrue(authorize_support_alert(events['appeal-answer']))
            self.assertTrue(authorize_support_alert(events['operational']))
            case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                                             summary='Reviewed and answered', request_key=uuid4(), now=due)
            self.assertFalse(authorize_support_alert(events['appeal-answer']))
            # Restore a still-pending operational clock, then revoke the actor.
            type(case).objects.filter(pk=case.pk).update(support_due_at=due)
            self.assertTrue(authorize_support_alert(events['operational']))
            type(self.support).objects.filter(pk=self.support.pk).update(is_staff=False)
            old_event = alerts.get(pk=events['operational'].pk)
            self.assertFalse(authorize_support_alert(old_event))

    def test_old_appeal_receipt_stays_stale_when_later_appeal_is_open(self):
        from unittest.mock import patch
        from shifts.cancellation_notifications import authorize_support_alert, due_key, emit_due_support_reminders

        case = self.cancel(actor=self.owner, assignment=self.book(self.reported + timedelta(days=8)), now=self.reported)
        case = submit_case_response(self.worker, case_id=case.pk, kind='appeal', message='Initial appeal',
                                    request_key=uuid4(), now=self.reported)
        old_due = case.appeal_response_due_at
        emit_due_support_reminders(now=old_due)
        old_event = AlertEvent.objects.select_related('user').get(event_key=due_key(case, 'appeal-answer'))
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                                         summary='Support answer', request_key=uuid4(), now=old_due)
        case = submit_case_response(self.worker, case_id=case.pk, kind='appeal', message='Later appeal',
                                    request_key=uuid4(), now=old_due + timedelta(days=1))
        new_due = case.appeal_response_due_at
        emit_due_support_reminders(now=new_due)
        new_event = AlertEvent.objects.select_related('user').get(event_key=due_key(case, 'appeal-answer'))
        with patch('django.utils.timezone.now', return_value=new_due):
            self.assertFalse(authorize_support_alert(old_event))
            self.assertTrue(authorize_support_alert(new_event))


    def test_participant_case_history_keeps_first_review_rationale_internal(self):
        case = self.no_show()
        rationale = 'Synthetic internal reason only support may see.'
        worker_response = 'This shareable worker reply remains visible.'
        decision = 'This shareable support decision remains visible.'
        record_first_support_review(self.support, case_id=case.pk, summary=rationale,
                                    request_key=uuid4(), now=self.reported + timedelta(hours=1))
        submit_case_response(self.worker, case_id=case.pk, kind='response', message=worker_response,
                             request_key=uuid4(), now=self.reported + timedelta(hours=2))
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold',
                                         summary=decision, request_key=uuid4(), now=self.reported + timedelta(hours=49))
        self.assertEqual(case.actions.get(kind='support_first_review').summary, rationale)
        path = '/api/v1/booking-cancellations/'
        for party in (self.worker, self.owner):
            with self.subTest(party=party.pk):
                client = client_for(party)
                detail = client.get(f'{path}{case.pk}/')
                listing = client.get(path)
                self.assertEqual(detail.status_code, 200)
                self.assertEqual(listing.status_code, 200)
                self.assertNotIn(rationale, detail.content.decode())
                self.assertNotIn(rationale, listing.content.decode())
                listed = next(item for item in listing.data['cases'] if item['id'] == str(case.pk))
                for data in (detail.data, listed):
                    summaries = {action['kind']: action['summary'] for action in data['actions']}
                    self.assertEqual(summaries['support_first_review'], 'Support recorded an initial review.')
                    self.assertEqual(summaries['response'], worker_response)
                    self.assertEqual(summaries['resolution_uphold'], decision)
