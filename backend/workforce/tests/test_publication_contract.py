"""Actual HTTP contracts for one revision-aware roster publication authority."""
from datetime import date, time, timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
from queue import Queue
from threading import Barrier, Thread
from unittest import mock, skipUnless
from uuid import uuid4

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from client_profile.characterization_support import make_owner_with_pharmacy
from shifts.models import Shift, ShiftSlot
from workforce.models import RosterAcknowledgement, RosterOperation, RosterPeriod, RosterPublicationAudit, RosterRevisionState
from workforce.roster.revisions import bump_roster_revision, get_revision_state, warning_key


BASES = (
    '/api/v1/workforce/roster/',
    '/api/v1/attendance/roster/',
)


class PublicationFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Publication Contract')
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy('Other Publication Contract')
        self.period = RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=date(2026, 10, 5), created_by=self.owner,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def payload(self, period=None, operation_id=None):
        period = period or self.period
        return {
            'period_id': period.pk,
            'expected_revision': get_revision_state(period).draft_revision,
            'operation_id': operation_id or str(uuid4()),
            'acknowledged_warning_keys': [],
        }


class PublicationHttpContracts(PublicationFixture, TestCase):
    def test_worker_acknowledgement_expires_after_roster_republication(self):
        worker = get_user_model().objects.create(
            username="publication_ack_worker", email="publication-ack@example.invalid", role="PHARMACIST",
        )
        from shifts.models import ShiftSlotAssignment
        shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed="PHARMACIST", is_roster_container=True)
        slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start,
                                        start_time=time(9), end_time=time(17))
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
                                           user=worker, is_rostered=True)
        self.period.status = RosterPeriod.Status.PUBLISHED
        self.period.published_at = timezone.now()
        self.period.save(update_fields=["status", "published_at"])
        acknowledgement = RosterAcknowledgement.objects.create(roster_period=self.period, user=worker)
        before = self.period.published_at - timedelta(hours=1)
        RosterAcknowledgement.objects.filter(pk=acknowledgement.pk).update(acknowledged_at=before)
        self.client.force_authenticate(worker)
        response = self.client.get(BASES[1] + "worker/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data["shifts"][0]["is_acknowledged"])
        self.assertTrue(response.data["shifts"][0]["can_acknowledge"])
        self.assertEqual(response.data["shifts"][0]["published_at"], self.period.published_at.isoformat())
        RosterAcknowledgement.objects.filter(pk=acknowledgement.pk).update(
            acknowledged_at=self.period.published_at + timedelta(seconds=1),
        )
        refreshed = self.client.get(BASES[1] + "worker/")
        self.assertTrue(refreshed.data["shifts"][0]["is_acknowledged"])

        from workforce.roster.publication import get_worker_published_roster
        with self.assertNumQueries(1):
            row = get_worker_published_roster(worker)[0]
            self.assertTrue(row.roster_week_acknowledged)
            self.assertEqual(row.roster_week_published_at, self.period.published_at)
            self.assertIsNone(row.source_offer)
            self.assertEqual(row.slot.shift.pharmacy.pk, self.pharmacy.pk)

    def test_worker_acknowledgement_requires_current_whole_week_publication(self):
        from client_profile.characterization_support import make_user
        from shifts.models import ShiftSlotAssignment

        worker = make_user("PHARMACIST")
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, role_needed="PHARMACIST", created_by=self.owner, is_roster_container=True,
        )
        slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start,
                                        start_time=time(9), end_time=time(17))
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
                                           user=worker, is_rostered=True)
        self.period.status = RosterPeriod.Status.PUBLISHED
        self.period.published_at = timezone.now() - timedelta(days=1)
        self.period.save(update_fields=["status", "published_at"])
        worker_client = APIClient()
        worker_client.force_authenticate(worker)
        url = BASES[1] + "acknowledge/"

        def displayed():
            response = worker_client.get(BASES[1] + "worker/")
            self.assertEqual(response.status_code, 200, response.data)
            self.assertIn("private", response["Cache-Control"])
            self.assertIn("no-store", response["Cache-Control"])
            self.assertEqual(response.data["total_shifts"], 1)
            row = response.data["shifts"][0]
            self.assertEqual(row["period_id"], self.period.pk)
            self.assertTrue(row["can_acknowledge"])
            return row

        partial = worker_client.get(BASES[1] + "worker/", {"start_date": self.period.week_start,
                                                         "end_date": self.period.week_start})
        self.assertEqual(partial.status_code, 200, partial.data)
        self.assertFalse(partial.data["shifts"][0]["can_acknowledge"])
        self.assertIsNone(partial.data["shifts"][0]["published_at"])
        self.assertEqual(worker_client.get(BASES[1] + "worker/", {"start_date": "invalid"}).status_code, 400)

        old_version = displayed()["published_at"]
        missing = worker_client.post(url, {"period_id": self.period.pk}, format="json")
        self.assertEqual(missing.status_code, 409, missing.data)
        self.assertFalse(RosterAcknowledgement.objects.exists())

        # Persist a newer publication before the worker submits the older screen.
        self.period.published_at += timedelta(hours=1)
        self.period.save(update_fields=["published_at"])
        stale = worker_client.post(url, {"period_id": self.period.pk, "published_at": old_version}, format="json")
        self.assertEqual(stale.status_code, 409, stale.data)
        self.assertEqual(stale.data["code"], "ROSTER_ACK_PUBLICATION_CHANGED")
        self.assertFalse(RosterAcknowledgement.objects.exists())

        current = displayed()
        self.assertNotEqual(current["published_at"], old_version)
        payload = {"period_id": self.period.pk, "published_at": current["published_at"], "notes": "Seen"}
        accepted = worker_client.post(url, payload, format="json")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(accepted.data["status"], "ACKNOWLEDGED")
        self.assertIn("no-store", accepted["Cache-Control"])
        replay = worker_client.post(url, {**payload, "notes": "Retry"}, format="json")
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, accepted.data)
        self.assertEqual(RosterAcknowledgement.objects.count(), 1)
        self.assertTrue(displayed()["is_acknowledged"])

    def test_both_http_adapters_require_the_reviewed_revision_and_operation_id(self):
        for base in BASES:
            with self.subTest(base=base):
                response = self.client.post(base + 'publish/', {
                    'period_id': self.period.pk, 'force_warnings': True,
                }, format='json')
                self.assertEqual(response.status_code, 400, response.data)
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, RosterPeriod.Status.DRAFT)
        self.assertFalse(RosterPublicationAudit.objects.exists())
        self.assertFalse(RosterOperation.objects.exists())

    def test_cross_adapter_retry_returns_one_result_and_one_publication_audit(self):
        body = self.payload()
        with mock.patch('workforce.roster.publication.notify_roster_publication') as notify:
            with self.captureOnCommitCallbacks(execute=True):
                first = self.client.post(BASES[0] + 'publish/', body, format='json')
                retry = self.client.post(BASES[1] + 'publish/', body, format='json')
            self.assertEqual(first.status_code, 200, first.data)
            self.assertEqual(retry.status_code, 200, retry.data)
            self.assertEqual(first.data, retry.data)
            self.assertEqual(notify.call_count, 1)
        self.assertEqual(RosterOperation.objects.count(), 1)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_live_week_reconciliation_uses_the_same_staff_audience_as_initial_publication(self):
        from client_profile.characterization_support import make_user
        from memberships.models import Membership
        from shifts.models import ShiftOffer, ShiftSlotAssignment

        staff = make_user('PHARMACIST')
        offered_staff = make_user('PHARMACIST')
        contractor = make_user('PHARMACIST')
        external_employee = make_user('PHARMACIST')
        for worker in (staff, offered_staff):
            Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                      employment_type='FULL_TIME', status=Membership.Status.ACCEPTED,
                                      is_active=True)
        for index, (worker, kind) in enumerate((
            (staff, ''), (offered_staff, 'STAFF_EMPLOYMENT'),
            (contractor, 'INDEPENDENT_CONTRACTOR'), (external_employee, 'SHIFT_EMPLOYMENT'),
        )):
            shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed='PHARMACIST',
                                         created_by=self.owner, is_roster_container=not kind)
            slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start + timedelta(days=index),
                                           start_time=time(9), end_time=time(17))
            offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=worker,
                                              status=ShiftOffer.Status.ACCEPTED, engagement_kind=kind) if kind else None
            ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
                                               user=worker, is_rostered=True, source_offer=offer,
                                               engagement_kind=kind)

        with mock.patch('notifications.alerts.emit_alert') as emit:
            first = self.client.post(BASES[0] + 'publish/', self.payload(), format='json')
            self.assertEqual(first.status_code, 200, first.data)
            bump_roster_revision(self.period.pk)
            command = self.payload()
            reconciled = self.client.post(BASES[1] + 'publish/', command, format='json')
            self.assertEqual(reconciled.status_code, 200, reconciled.data)
            self.assertGreater(reconciled.data['published_revision'], first.data['published_revision'])
            self.assertGreater(reconciled.data['published_at'], first.data['published_at'])
            retry = self.client.post(BASES[0] + 'publish/', command, format='json')
            self.assertEqual(retry.status_code, 200, retry.data)
            self.assertEqual(retry.data, reconciled.data)

        self.assertCountEqual(
            [(notice.kwargs['kind'], notice.kwargs['recipient_ids'], notice.kwargs['event_key'])
             for notice in emit.call_args_list],
            [(kind, [worker.pk], f'roster:{self.period.pk}:publication:{revision}')
             for kind, revision in (('roster_published', 1), ('roster_republished', 2))
             for worker in (staff, offered_staff)],
        )
        self.assertEqual(RosterPublicationAudit.objects.count(), 2)

    def test_stale_revision_rejected_without_publication_or_reserved_operation(self):
        body = self.payload()
        bump_roster_revision(self.period.pk)
        for base in BASES:
            response = self.client.post(base + 'publish/', body, format='json')
            self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(RosterOperation.objects.exists())
        self.assertFalse(RosterPublicationAudit.objects.exists())

    def test_missing_or_malformed_command_fields_are_stable_400s(self):
        valid = self.payload()
        variants = [
            {**valid, 'expected_revision': True},
            {**valid, 'expected_revision': 1.5},
            {**valid, 'expected_revision': -1},
            {**valid, 'operation_id': 'not-a-uuid'},
            {**valid, 'acknowledged_warning_keys': 'all'},
            {**valid, 'acknowledged_warning_keys': [{}]},
            {**valid, 'force_warnings': True},
            {key: value for key, value in valid.items() if key != 'operation_id'},
        ]
        for base in BASES:
            for body in variants:
                with self.subTest(base=base, body=body):
                    response = self.client.post(base + 'publish/', body, format='json')
                    self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(RosterPublicationAudit.objects.exists())

    def test_wrong_pharmacy_owner_cannot_validate_or_publish(self):
        self.client.force_authenticate(self.other_owner)
        valid = self.payload()
        for base in BASES:
            for action in ('validate', 'publish'):
                body = valid if action == 'publish' else {key: valid[key] for key in ('period_id', 'expected_revision')}
                response = self.client.post(base + action + '/', body, format='json')
                self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(RosterPublicationAudit.objects.exists())

    def test_actual_warning_keys_must_be_reviewed_not_a_force_boolean(self):
        warning = {'type': 'AVAILABILITY_CONFLICT', 'assignment_id': 71, 'message': 'Review changed availability.'}
        validation = {'is_valid': True, 'errors': [], 'warnings': [warning], 'total_assignments': 0, 'total_workers': 0}
        with mock.patch('workforce.roster.revisions.validate_roster_period', return_value=validation), \
                mock.patch('workforce.roster.publication.validate_roster_period', return_value=validation):
            body = self.payload()
            review = self.client.post(BASES[1] + 'validate/', {
                'period_id': body['period_id'], 'expected_revision': body['expected_revision'],
            }, format='json')
            self.assertEqual(review.status_code, 200, review.data)
            self.assertEqual(review.data['draft_revision'], body['expected_revision'])
            self.assertEqual(review.data['warnings'][0]['warning_key'], warning_key(warning))
            refused = self.client.post(BASES[1] + 'publish/', body, format='json')
            self.assertEqual(refused.status_code, 409, refused.data)
            self.assertFalse(RosterOperation.objects.exists())
            body['acknowledged_warning_keys'] = [warning_key(warning)]
            published = self.client.post(BASES[1] + 'publish/', body, format='json')
            self.assertEqual(published.status_code, 200, published.data)
            self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_reused_operation_id_with_another_period_or_payload_is_rejected(self):
        first = self.payload()
        self.assertEqual(self.client.post(BASES[0] + 'publish/', first, format='json').status_code, 200)
        other_period = RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=self.period.week_start + timedelta(days=7), created_by=self.owner,
        )
        different_period = self.payload(other_period, first['operation_id'])
        response = self.client.post(BASES[1] + 'publish/', different_period, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        response = self.client.post(BASES[1] + 'publish/', {**first, 'acknowledged_warning_keys': ['different']}, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(RosterOperation.objects.count(), 1)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_period_get_reports_revision_without_creating_revision_rows(self):
        response = self.client.get(BASES[1] + 'period/', {
            'pharmacy_id': self.pharmacy.pk, 'week_start': str(self.period.week_start),
        })
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['draft_revision'], 1)
        self.assertEqual(response.data['published_revision'], 0)
        self.assertFalse(RosterRevisionState.objects.exists())

    def test_withdrawing_publication_invalidates_a_previously_reviewed_revision(self):
        from workforce.roster.publication import unpublish_roster_period
        command = self.payload()
        published = self.client.post(BASES[0] + 'publish/', command, format='json')
        self.assertEqual(published.status_code, 200, published.data)
        unpublish_roster_period(self.period, self.owner)
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, RosterPeriod.Status.DRAFT)
        revision = get_revision_state(self.period).draft_revision
        self.assertGreater(revision, command['expected_revision'])
        unpublish_roster_period(self.period, self.owner)
        self.assertEqual(get_revision_state(self.period).draft_revision, revision)
        stale = {**command, 'operation_id': str(uuid4())}
        refused = self.client.post(BASES[1] + 'publish/', stale, format='json')
        self.assertEqual(refused.status_code, 409, refused.data)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_whole_week_publish_requires_explicit_republish_of_individually_unpublished_shift(self):
        from workforce.roster.publication import unpublish_roster_shift

        shift = Shift.objects.create(
            pharmacy=self.pharmacy, role_needed='PHARMACIST', created_by=self.owner, is_roster_container=True,
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=self.period.week_start,
            start_time=time(9),
            end_time=time(17),
            roster_period=self.period,
        )

        first = self.client.post(BASES[0] + 'publish/', self.payload(), format='json')
        self.assertEqual(first.status_code, 200, first.data)
        first_published_revision = first.data['published_revision']

        unpublish_roster_shift(slot, self.owner)
        slot.refresh_from_db()
        self.assertIsNotNone(slot.unpublished_at)

        command = self.payload()
        review = self.client.post(BASES[1] + 'validate/', {
            'period_id': command['period_id'],
            'expected_revision': command['expected_revision'],
        }, format='json')
        self.assertEqual(review.status_code, 200, review.data)
        refused = self.client.post(BASES[1] + 'publish/', command, format='json')
        self.assertEqual(refused.status_code, 409, refused.data)
        self.assertEqual(refused.data['code'], 'ROSTER_SHIFT_REPUBLISH_REQUIRED')
        self.assertEqual(refused.data['unpublished_slot_ids'], [slot.pk])
        state = get_revision_state(self.period)
        self.assertEqual(state.published_revision, first_published_revision)
        self.assertGreater(state.draft_revision, first_published_revision)
        self.assertEqual(RosterOperation.objects.count(), 1)

        republished = self.client.post(BASES[1] + 'shift/republish/', {
            'slot_id': slot.pk,
            'notify': 'none',
        }, format='json')
        self.assertEqual(republished.status_code, 200, republished.data)
        slot.refresh_from_db()
        self.assertIsNone(slot.unpublished_at)

        command = self.payload()
        review = self.client.post(BASES[1] + 'validate/', {
            'period_id': command['period_id'],
            'expected_revision': command['expected_revision'],
        }, format='json')
        self.assertEqual(review.status_code, 200, review.data)
        reconciled = self.client.post(BASES[1] + 'publish/', command, format='json')
        self.assertEqual(reconciled.status_code, 200, reconciled.data)
        self.assertEqual(reconciled.data['published_revision'], reconciled.data['draft_revision'])

    def test_withdraw_edit_and_republish_whole_week_restores_individual_shift(self):
        from client_profile.characterization_support import make_user
        from memberships.models import Membership
        from shifts.models import ShiftSlotAssignment
        from workforce.roster.publication import (
            get_worker_published_roster, unpublish_roster_period, unpublish_roster_shift,
        )

        workers = [make_user('PHARMACIST'), make_user('PHARMACIST')]
        slots, assignments = [], []
        for index, worker in enumerate(workers):
            Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                      employment_type='FULL_TIME', status=Membership.Status.ACCEPTED,
                                      is_active=True)
            shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed='PHARMACIST',
                                         created_by=self.owner, is_roster_container=True)
            slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start + timedelta(days=index),
                                           start_time=time(9), end_time=time(17), roster_period=self.period)
            slots.append(slot)
            assignments.append(ShiftSlotAssignment.objects.create(
                shift=shift, slot=slot, slot_date=slot.date, user=worker, is_rostered=True,
            ))
        published = self.client.post(BASES[0] + 'publish/', self.payload(), format='json')
        self.assertEqual(published.status_code, 200, published.data)
        unpublish_roster_shift(slots[0], self.owner)
        self.assertEqual(get_worker_published_roster(workers[0]), [])
        self.assertEqual([row.pk for row in get_worker_published_roster(workers[1])], [assignments[1].pk])

        unpublish_roster_period(self.period, self.owner)
        self.assertEqual(get_worker_published_roster(workers[1]), [])
        slots[0].refresh_from_db()
        self.assertIsNotNone(slots[0].unpublished_at)
        # Use the same targeted editor request as the clients. Assignment identity
        # and the other worker's shift must survive the whole-week withdrawal.
        edited = self.client.patch(f'/api/v1/roster-shifts/{slots[0].shift_id}/',
                                  {'slots': [{'id': slots[0].pk, 'end_time': '18:00'}]}, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        republished = self.client.post(BASES[1] + 'publish/', self.payload(), format='json')
        self.assertEqual(republished.status_code, 200, republished.data)
        slots[0].refresh_from_db()
        slots[1].refresh_from_db()
        self.assertIsNone(slots[0].unpublished_at)
        self.assertEqual(slots[0].end_time, time(18))
        self.assertEqual(slots[1].end_time, time(17))
        for worker, assignment in zip(workers, assignments):
            self.assertEqual([row.pk for row in get_worker_published_roster(worker)], [assignment.pk])
        self.assertEqual(RosterPublicationAudit.objects.count(), 2)

    def test_invalid_whole_week_republication_keeps_individual_withdrawal(self):
        from workforce.roster.publication import unpublish_roster_period, unpublish_roster_shift

        shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed='PHARMACIST',
                                     created_by=self.owner, is_roster_container=True)
        slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start,
                                       start_time=time(9), end_time=time(17), roster_period=self.period)
        self.assertEqual(self.client.post(BASES[0] + 'publish/', self.payload(), format='json').status_code, 200)
        unpublish_roster_shift(slot, self.owner)
        unpublish_roster_period(self.period, self.owner)
        validation = {'is_valid': False, 'errors': [{'type': 'OVERLAP', 'message': 'Overlap'}],
                      'warnings': [], 'total_assignments': 0, 'total_workers': 0}
        with mock.patch('workforce.roster.publication.validate_roster_period', return_value=validation):
            refused = self.client.post(BASES[1] + 'publish/', self.payload(), format='json')
        self.assertEqual(refused.status_code, 409, refused.data)
        self.period.refresh_from_db()
        slot.refresh_from_db()
        self.assertEqual(self.period.status, RosterPeriod.Status.DRAFT)
        self.assertIsNotNone(slot.unpublished_at)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_invalid_commands_and_actual_blockers_create_no_durable_operation(self):
        validation = {'is_valid': False, 'errors': [{'type': 'OVERLAP', 'message': 'Overlap'}],
                      'warnings': [], 'total_assignments': 0, 'total_workers': 0}
        with mock.patch('workforce.roster.publication.validate_roster_period', return_value=validation):
            response = self.client.post(BASES[0] + 'publish/', self.payload(), format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'ROSTER_BLOCKING_ERRORS')
        self.assertFalse(RosterOperation.objects.exists())
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, RosterPeriod.Status.DRAFT)

    def test_warning_key_changes_when_the_reviewed_warning_facts_change(self):
        old = {'type': 'AVAILABILITY_CONFLICT', 'assignment_id': 7, 'message': 'Unavailable after 12:00'}
        new = {**old, 'message': 'Unavailable after 10:00'}
        self.assertNotEqual(warning_key(old), warning_key(new))
        self.assertEqual(warning_key(old), warning_key(dict(reversed(list(old.items())))))


@skipUnless(connection.vendor == 'postgresql', 'Actual PostgreSQL uniqueness/row-lock concurrency is required.')
class PublicationConcurrencyContracts(PublicationFixture, TransactionTestCase):
    def concurrent(self, commands):
        gate = Barrier(2)
        results = Queue()
        def run(body):
            close_old_connections()
            try:
                from users.models import User
                client = APIClient()
                client.force_authenticate(User.objects.get(pk=self.owner.pk))
                gate.wait(timeout=10)
                response = client.post(BASES[0] + 'publish/', body, format='json')
                results.put((response.status_code, response.data))
            except Exception as exc:
                results.put(('exception', type(exc).__name__))
            finally:
                close_old_connections()
        threads = [Thread(target=run, args=(body,), daemon=True) for body in commands]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=25)
            self.assertFalse(thread.is_alive(), 'Publication concurrency did not finish.')
        return [results.get_nowait(), results.get_nowait()]

    def test_same_operation_and_period_publish_once_under_concurrency(self):
        body = self.payload()
        outcomes = self.concurrent([body, dict(body)])
        self.assertEqual(sorted(status for status, _ in outcomes), [200, 200], outcomes)
        self.assertEqual(outcomes[0][1], outcomes[1][1])
        self.assertEqual(RosterOperation.objects.count(), 1)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

    def test_global_operation_collision_is_a_conflict_not_a_500_or_second_publication(self):
        other = RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=self.period.week_start + timedelta(days=7), created_by=self.owner,
        )
        first = self.payload()
        second = self.payload(other, first['operation_id'])
        outcomes = self.concurrent([first, second])
        self.assertEqual(sorted(status for status, _ in outcomes), [200, 409], outcomes)
        self.assertEqual(RosterOperation.objects.count(), 1)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)

