"""A leave approval and legacy roster insertion share the same worker lock."""
from datetime import datetime, time, timedelta
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from shifts.models import ShiftSlotAssignment
from workforce.leave_service import decide_leave, record_staffing_decisions
from workforce.models import WorkforceLeaveRequest, EmploymentEngagement
from workforce.roster.admission import lock_roster_workers
from workforce.tests.leave_classification_support import classification_balance_token


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL worker row locks and independent connections.')
class LeaveRosterAdmissionRaceTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Leave race')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST')
        member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', is_active=True, status=Membership.Status.ACCEPTED)
        self.member = member
        EmploymentEngagement.objects.create(membership=member, employment_type='FULL_TIME',
            effective_from=timezone.now().date() - timedelta(days=1), role='PHARMACIST',
            pay_basis='ABOVE_AWARD', rate_weekday='50', rate_saturday='60',
            rate_sunday='70', rate_public_holiday='100', created_by=self.owner, updated_by=self.owner)
        self.day = timezone.localdate() + timedelta(days=10)
        self.leave = WorkforceLeaveRequest.objects.create(user=self.worker, pharmacy=self.pharmacy, membership=member,
            leave_type='ANNUAL', start_at=datetime.combine(self.day, time(9), ZoneInfo('Australia/Brisbane')),
            end_at=datetime.combine(self.day, time(17), ZoneInfo('Australia/Brisbane')))
        self.payload = {'pharmacy_id': self.pharmacy.pk, 'user_id': self.worker.pk, 'role_needed': 'PHARMACIST',
                        'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00'}
        self.balance_token = classification_balance_token(self, self.leave)

    def threaded(self, call, results):
        def run():
            close_old_connections()
            try:
                results.put(call())
            except Exception as exc:
                results.put(exc)
            finally:
                connection.close()
        thread = Thread(target=run, daemon=True)
        thread.start()
        return thread

    def approve(self):
        try:
            return decide_leave(self.owner, self.leave.pk, 'APPROVED', staffing_decisions=[],
                                balance_token=self.balance_token).status
        except ValidationError:
            return 'REFUSED'

    def insert(self):
        return client_for(self.owner).post('/api/v1/roster/create-and-assign-shift/', self.payload, format='json').status_code

    def test_approval_holding_worker_lock_refuses_simultaneous_legacy_insert(self):
        holding, release = Event(), Event()
        results = Queue()
        def pause_after_worker_lock(*args):
            holding.set()
            if not release.wait(10):
                raise AssertionError('Approval test barrier timed out')
            return record_staffing_decisions(*args)
        with patch('workforce.leave_service.record_staffing_decisions', side_effect=pause_after_worker_lock):
            approval = self.threaded(self.approve, results)
            try:
                self.assertTrue(holding.wait(10))
                self.assertEqual(self.insert(), 400)
                self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.worker).exists())
            finally:
                release.set()
                approval.join(15)
        self.assertFalse(approval.is_alive())
        self.assertEqual(results.get(timeout=2), 'APPROVED')
        self.leave.refresh_from_db()
        self.assertEqual(self.leave.staffing_decisions, [])

    def test_writer_holding_worker_lock_makes_old_empty_approval_preview_stale(self):
        holding, release = Event(), Event()
        insert_results, approval_results = Queue(), Queue()
        def pause_after_worker_lock(*args):
            result = lock_roster_workers(*args)
            holding.set()
            if not release.wait(10):
                raise AssertionError('Insertion test barrier timed out')
            return result
        with patch('workforce.roster.admission.lock_roster_workers', side_effect=pause_after_worker_lock):
            insertion = self.threaded(self.insert, insert_results)
            self.assertTrue(holding.wait(10))
            approval = self.threaded(self.approve, approval_results)
            release.set()
            insertion.join(15)
            approval.join(15)
        self.assertFalse(insertion.is_alive() or approval.is_alive())
        self.assertEqual(insert_results.get(timeout=2), 201)
        self.assertEqual(approval_results.get(timeout=2), 'REFUSED')
        self.leave.refresh_from_db()
        self.assertEqual(self.leave.status, 'PENDING')
        self.assertEqual(ShiftSlotAssignment.objects.filter(user=self.worker).count(), 1)

    def test_approved_leave_blocks_legacy_new_assignment_after_commit(self):
        self.assertEqual(self.approve(), 'APPROVED')
        self.assertEqual(self.insert(), 400)
        self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.worker).exists())
