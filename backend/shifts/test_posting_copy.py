from datetime import datetime, time
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from attendance.approvals import approve_provisional_attendance
from attendance.models import AttendanceSession, ProvisionalAttendance
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftPostingDraft, ShiftSlot, ShiftSlotAssignment


class PostingCopySeedTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Copy source site')
        self.other, self.other_pharmacy = make_owner_with_pharmacy('Separate site')
        self.manager = make_user('OWNER')
        self.manager_access = PharmacyAdmin.objects.create(
            user=self.manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
            is_active=True,
        )
        PharmacyAdmin.objects.create(
            user=self.manager, pharmacy=self.other_pharmacy, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
            is_active=True,
        )
        self.now = datetime(2026, 6, 15, 1, 0, tzinfo=ZoneInfo('Australia/Brisbane'))
        self.shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST', employment_type='LOCUM',
            visibility='PLATFORM', payment_status='PAID', fixed_rate='84.00', payment_preference='ABN',
            description='Saturday dispensary cover', workload_tags=['DISPENSING'],
            support_on_shift=[{'role': 'ASSISTANT', 'count': 1}], single_user_only=True,
            post_anonymously=True, has_travel=True, has_accommodation=True, is_urgent=True,
            escalate_to_platform=self.now,
        )
        # Even a legacy malformed support row cannot expose actor/credential metadata.
        Shift.objects.filter(pk=self.shift.pk).update(support_on_shift=[
            {'role': 'ASSISTANT', 'count': 1, 'worker_id': self.manager.pk, 'private': 'not a job field'},
        ])
        self.slot = self.make_slot(datetime(2026, 6, 13), time(9), time(17))

    def make_slot(self, day, start, end, **extra):
        return ShiftSlot.objects.create(
            shift=self.shift, date=day.date(), start_time=start, end_time=end, rate='84.00', **extra,
        )

    def open_seed(self, actor, pharmacy=None):
        with patch('shifts.posting_copy.timezone.now', return_value=self.now):
            return client_for(actor).get(f'/api/v1/shifts/{self.shift.pk}/copy-seed/', {
                'pharmacy_id': (pharmacy or self.pharmacy).pk,
            })

    def history(self, actor, path='/api/v1/shifts/history/'):
        with patch('django.utils.timezone.now', return_value=self.now):
            response = client_for(actor).get(path)
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        return response.data.get('results', response.data) if isinstance(response.data, dict) else response.data

    def test_history_marks_only_exact_copyable_rows_without_changing_sources(self):
        worker = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=worker)
        ongoing = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                       role_needed='PHARMACIST', employment_type='LOCUM')
        historical_slot = ShiftSlot.objects.create(shift=ongoing, date=datetime(2026, 6, 13).date(),
                                                   start_time=time(9), end_time=time(17))
        ShiftSlot.objects.create(shift=ongoing, date=datetime(2026, 6, 14).date(),
                                 start_time=time(22), end_time=time(3))
        ShiftSlotAssignment.objects.create(shift=ongoing, slot=historical_slot, slot_date=historical_slot.date, user=worker)
        before = list(Shift.objects.order_by('pk').values())

        from shifts.posting_copy import copy_clock_windows

        def no_row_queries(shift, *, now):
            with self.assertNumQueries(0):
                return copy_clock_windows(shift, now=now)

        with patch('shifts.posting_copy.copy_clock_windows', side_effect=no_row_queries) as check:
            data = self.history(self.manager)
        self.assertEqual(check.call_count, 2)
        rows = {row['id']: row for row in data}
        self.assertIs(rows[self.shift.pk]['can_copy_for_new_post'], True)
        self.assertIs(rows[ongoing.pk]['can_copy_for_new_post'], False)
        self.assertNotIn('clock_windows', rows[self.shift.pk])
        self.assertNotIn('draft', rows[self.shift.pk])
        self.assertEqual(list(Shift.objects.order_by('pk').values()), before)
        self.assertFalse(ShiftPostingDraft.objects.exists())

    def test_history_copy_bit_rechecks_authority_even_on_visible_creator_row(self):
        worker = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=worker)
        detail = f'/api/v1/shifts/history/{self.shift.pk}/'
        self.assertIs(self.history(self.manager, detail)['can_copy_for_new_post'], True)
        self.assertFalse(any(row['id'] == self.shift.pk for row in self.history(self.other)))
        worker_rows = self.history(worker, '/api/v1/my-history-shifts/')
        self.assertIn(self.shift.pk, {row['id'] for row in worker_rows})
        self.assertTrue(all('can_copy_for_new_post' not in row for row in worker_rows))
        same_row = Shift.objects.filter(pk=self.shift.pk)
        for updates in ({'is_roster_container': True}, {'dedicated_user_id': worker.pk},
                        {'withdrawn_at': self.now}, {'public_hidden_at': self.now}):
            with self.subTest(updates=updates):
                same_row.update(**updates)
                self.assertIs(self.history(self.manager, detail)['can_copy_for_new_post'], False)
                same_row.update(is_roster_container=False, dedicated_user=None, withdrawn_at=None, public_hidden_at=None)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(unpublished_at=self.now)
        self.assertIs(self.history(self.manager, detail)['can_copy_for_new_post'], False)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(unpublished_at=None)
        same_row.update(created_by=self.manager, visibility='LOCUM_CASUAL')
        self.manager_access.is_active = False
        self.manager_access.save(update_fields=['is_active'])
        self.assertIs(self.history(self.manager, detail)['can_copy_for_new_post'], False)
        self.assertEqual(self.open_seed(self.manager).status_code, 404)

    def test_approved_attendance_backfill_stays_in_history_but_is_never_a_copy_source(self):
        worker = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=worker)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=worker, is_provisional=True,
            started_at=self.now.replace(day=12, hour=9), ended_at=self.now.replace(day=12, hour=17),
        )
        review = ProvisionalAttendance.objects.create(
            session=session, cover_type=ProvisionalAttendance.CoverType.UNBOOKED_LOCUM_COVER,
        )
        with patch('attendance.approvals.timezone.now', return_value=self.now):
            approved = approve_provisional_attendance(self.owner, review.pk)
        backfill = approved.backfill_shift
        recorded_assignment = approved.backfill_assignment
        self.assertEqual(approved.status, ProvisionalAttendance.Status.APPROVED)
        self.assertFalse(backfill.is_roster_container)
        self.assertIsNone(backfill.dedicated_user_id)
        self.assertIsNone(backfill.marketplace_posted_at)
        self.assertIsNone(self.shift.marketplace_posted_at)

        with self.captureOnCommitCallbacks() as callbacks:
            rows = {row['id']: row for row in self.history(self.manager)}
            eligible = self.open_seed(self.manager)
            with patch('shifts.posting_copy.timezone.now', return_value=self.now):
                refused = client_for(self.manager).get(f'/api/v1/shifts/{backfill.pk}/copy-seed/', {
                    'pharmacy_id': self.pharmacy.pk,
                })
        self.assertIs(rows[self.shift.pk]['can_copy_for_new_post'], True)
        self.assertEqual(eligible.status_code, 200, eligible.data)
        self.assertIsInstance(rows[backfill.pk]['can_copy_for_new_post'], bool)
        self.assertEqual((rows[backfill.pk]['can_copy_for_new_post'], refused.status_code), (False, 404))
        self.assertNotIn('draft', refused.data)
        self.assertEqual(callbacks, [])
        session.refresh_from_db()
        review.refresh_from_db()
        self.assertEqual((review.backfill_shift_id, review.backfill_assignment_id, session.assignment_id),
                         (backfill.pk, recorded_assignment.pk, recorded_assignment.pk))
        self.assertFalse(ShiftPostingDraft.objects.exists())

    def test_current_owner_and_roster_manager_receive_only_new_form_seed_and_do_not_write(self):
        previous = Shift.objects.filter(pk=self.shift.pk).values().get()
        for actor in (self.owner, self.manager):
            with (
                self.subTest(actor=actor.pk),
                CaptureQueriesContext(connection) as queries,
                self.captureOnCommitCallbacks() as callbacks,
            ):
                response = self.open_seed(actor)
                self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
                self.assertEqual(response['Cache-Control'], 'private, no-store')
                self.assertEqual(response.data, {
                    'pharmacy_id': self.pharmacy.pk,
                    'draft': {
                        'roleNeeded': 'PHARMACIST', 'employmentType': 'LOCUM',
                        'description': 'Saturday dispensary cover', 'workloadTags': ['DISPENSING'],
                        'supportOnShift': [{'role': 'ASSISTANT', 'count': 1}], 'mustHave': [], 'niceToHave': [],
                        'singleUserOnly': True, 'flexibleTiming': False,
                    },
                    'clock_windows': [{'start_time': '09:00', 'end_time': '17:00'}],
                })
            self.assertFalse(any(q['sql'].split()[0].upper() in {'INSERT', 'UPDATE', 'DELETE'} for q in queries))
            self.assertEqual(callbacks, [])
        self.assertEqual(Shift.objects.filter(pk=self.shift.pk).values().get(), previous)
        self.assertEqual(Shift.objects.count(), 1)
        self.assertFalse(ShiftPostingDraft.objects.exists())

    def test_same_pharmacy_is_required_and_old_creation_is_not_current_authority(self):
        self.assertEqual(self.open_seed(self.manager, self.other_pharmacy).status_code, 404)
        self.assertEqual(self.open_seed(self.other).status_code, 404)
        self.assertIn(self.open_seed(None).status_code, (401, 403))
        Shift.objects.filter(pk=self.shift.pk).update(created_by=self.manager)
        self.manager_access.is_active = False
        self.manager_access.save(update_fields=['is_active'])
        denied = self.open_seed(self.manager)
        self.assertEqual(denied.status_code, 404)
        self.assertEqual(denied['Cache-Control'], 'private, no-store')
        self.assertNotIn('draft', denied.data)

    def test_ordinary_historical_post_with_no_marketplace_marker_is_eligible(self):
        with patch('django.utils.timezone.now', return_value=self.now.replace(day=1)):
            created = client_for(self.owner).post('/api/v1/shifts/', {
                'pharmacy': self.pharmacy.pk, 'role_needed': 'PHARMACIST', 'employment_type': 'LOCUM',
                'rate_type': 'FLEXIBLE', 'visibility': 'LOCUM_CASUAL', 'description': 'Ordinary historical ad',
                'slots': [{'date': '2026-06-12', 'start_time': '08:00', 'end_time': '16:00', 'rate': '76.00'}],
            }, format='json')
        self.assertEqual(created.status_code, 201, getattr(created, 'data', None))
        self.shift = Shift.objects.get(pk=created.data['id'])
        self.assertIsNone(self.shift.marketplace_posted_at)
        response = self.open_seed(self.owner)
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        self.assertEqual(response.data['draft']['description'], 'Ordinary historical ad')
        self.assertEqual(response.data['clock_windows'], [{'start_time': '08:00', 'end_time': '16:00'}])
        history = {row['id']: row for row in self.history(self.manager)}
        self.assertIs(history[self.shift.pk]['can_copy_for_new_post'], True)
        self.assertFalse(any(row['id'] == self.shift.pk for row in self.history(self.other)))

    def test_released_booking_is_not_a_never_booked_history_card(self):
        worker = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=worker, cover_released_at=self.now,
        )
        self.assertFalse(any(row['id'] == self.shift.pk for row in self.history(self.manager)))

    def test_nonadvertised_or_moderated_sources_are_not_reposted(self):
        for updates in (
            {'is_roster_container': True}, {'dedicated_user': self.manager},
            {'withdrawn_at': self.now}, {'public_hidden_at': self.now},
        ):
            with self.subTest(updates=updates):
                shifts = Shift.objects.filter(pk=self.shift.pk)
                shifts.update(**updates)
                self.assertEqual(self.open_seed(self.owner).status_code, 404)
                shifts.update(is_roster_container=False, dedicated_user=None, withdrawn_at=None, public_hidden_at=None)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(unpublished_at=self.now)
        self.assertEqual(self.open_seed(self.owner).status_code, 404)
        self.slot.delete()
        Shift.objects.filter(pk=self.shift.pk).update(employment_type='FULL_TIME')
        self.assertEqual(self.open_seed(self.owner).status_code, 404)

    def test_mixed_future_and_open_windows_deny_source_even_with_past_slot(self):
        # Sunday 22:00 to Monday 03:00 is still running at local Monday 01:00.
        overnight = self.make_slot(datetime(2026, 6, 14), time(22), time(3))
        self.assertEqual(self.open_seed(self.owner).status_code, 404)
        overnight.delete()
        future = self.make_slot(datetime(2026, 6, 16), time(8), time(16))
        self.assertEqual(self.open_seed(self.owner).status_code, 404)
        future.delete()
        # Last Sunday occurrence is still running even though the series began last week.
        self.make_slot(datetime(2026, 6, 7), time(22), time(2), is_recurring=True,
                       recurring_days=[0], recurring_end_date=datetime(2026, 6, 14).date())
        self.assertEqual(self.open_seed(self.owner).status_code, 404)

    def test_ended_recurring_template_clock_only_and_malformed_source_denial(self):
        # The series ends on Tuesday, but its last scheduled Saturday is already over.
        series = self.make_slot(datetime(2026, 6, 6), time(10), time(18), is_recurring=True,
                                recurring_days=[6], recurring_end_date=datetime(2026, 6, 16).date())
        self.make_slot(datetime(2026, 6, 12), time(9), time(17))
        response = self.open_seed(self.owner)
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        self.assertCountEqual(response.data['clock_windows'], [
            {'start_time': '09:00', 'end_time': '17:00'}, {'start_time': '10:00', 'end_time': '18:00'},
        ])
        self.assertNotIn('slots', response.data['draft'])
        self.assertNotIn('2026-06', response.content.decode())
        ShiftSlot.objects.filter(pk=series.pk).update(recurring_days=['not-a-day'])
        self.assertEqual(self.open_seed(self.owner).status_code, 404)
