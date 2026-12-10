"""Payroll settlement changes serialize with the reviewed timesheet-period freeze."""
import csv
from datetime import datetime, time, timedelta
from queue import Queue
from threading import Barrier, Event, Thread
from unittest import skipUnless
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from attendance.approvals import create_attendance_correction
from attendance.models import AttendanceEvent, AttendanceSession
from client_profile import test_membership_application_integrity as fixtures
from memberships.models import Membership
from onboarding.models import OwnerOnboarding
from organizations.models import Pharmacy
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from workforce import signals, timesheet_transitions
from workforce.models import EmploymentEngagement, RosterPeriod, Timesheet, TimesheetManifest, TimesheetPeriod
from workforce.payroll_export import payroll_csv
from workforce.tests.test_timesheets import create_dated_payroll_engagement
from workforce.timesheets import approve_timesheet, build_timesheet, correct_locked_period, decide_check, lock_period


class PayrollFreezeFixture:
    publish_roster = True

    def setUp(self):
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            fixtures.DeferredPayrollActivationTests.setUp(self)
            fixtures.DeferredPayrollActivationTests._complete_payroll_profile(self)
            self.pharmacy.owner = OwnerOnboarding.objects.create(
                user=self.manager, role="MANAGER", phone_number="0400000000",
            )
            self.pharmacy.timezone = "Australia/Brisbane"
            self.pharmacy.save(update_fields=["owner", "timezone"])
            membership = Membership.objects.create(
                pharmacy=self.pharmacy, user=self.worker, role="ASSISTANT", employment_type="CASUAL",
            )
            create_dated_payroll_engagement(membership, self.slot.date, self.manager)
            ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(is_rostered=True)
            if self.publish_roster:
                RosterPeriod.objects.create(
                    pharmacy=self.pharmacy,
                    week_start=self.slot.date - timedelta(days=self.slot.date.weekday()),
                    status=RosterPeriod.Status.PUBLISHED, created_by=self.manager,
                )
            self.period = TimesheetPeriod.objects.create(
                pharmacy=self.pharmacy, start_date=self.slot.date, end_date=self.slot.date,
                timezone=self.pharmacy.timezone, created_by=self.manager,
            )
            self.timesheet = Timesheet.objects.create(period=self.period, user=self.worker)
            tz = ZoneInfo(self.pharmacy.timezone)
            start = datetime.combine(self.slot.date, self.slot.start_time, tzinfo=tz)
            end = datetime.combine(self.slot.date, self.slot.end_time, tzinfo=tz)
            session = AttendanceSession.objects.create(
                pharmacy=self.pharmacy, user=self.worker, assignment=self.assignment,
                started_at=start, ended_at=end,
            )
            for kind, moment in (("CLOCK_IN", start), ("CLOCK_OUT", end)):
                AttendanceEvent.objects.create(
                    session=session, event_type=kind, occurred_at=moment, source="QR_KIOSK",
                )
            self.review()

    def activate(self, *, user_id=None, offer_id=None):
        client = APIClient()
        client.force_authenticate(get_user_model().objects.get(pk=user_id or self.manager.pk))
        return client.post(f"/api/v1/shift-offers/{offer_id or self.offer.pk}/activate-payroll/", {}, format="json")

    def review(self):
        revision = build_timesheet(self.timesheet.pk, actor=self.manager)
        approve_timesheet(self.timesheet, self.manager, revision.revision_number)
        return revision

    def freeze(self):
        return lock_period(TimesheetPeriod.objects.get(pk=self.period.pk), self.manager)

    def assert_not_activated(self):
        self.offer.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertEqual(self.offer.settlement_channel, "TIMESHEET_ONLY")
        self.assertEqual(self.assignment.settlement_channel, "TIMESHEET_ONLY")
        self.assertIsNone(self.offer.payroll_activated_at)
        self.assertIsNone(self.assignment.payroll_activated_at)


class MarketplacePayrollWithoutRoster(PayrollFreezeFixture, TestCase):
    publish_roster = False

    def test_activated_marketplace_day_shift_can_be_approved_locked_and_exported(self):
        self.assertIsNone(self.slot.roster_period_id)
        self.assertFalse(RosterPeriod.objects.filter(pharmacy=self.pharmacy).exists())
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            response = self.activate()
        self.assertEqual(response.status_code, 200, response.data)
        self.review()
        self.timesheet.refresh_from_db()
        self.assertEqual(self.timesheet.reviewed_minutes, 480)
        self.freeze()
        content, _, _ = payroll_csv(self.period.pk, self.manager)
        self.assertEqual(
            [(row["assignment_id"], row["worked_minutes"]) for row in csv.DictReader(content.splitlines())],
            [(str(self.assignment.pk), "480")],
        )

    def test_payroll_csv_locked_before_worked_bounds_keeps_its_exact_bytes(self):
        from workforce.tests.payroll_csv_main_20261210 import payroll_csv as main_payroll_csv
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            self.assertEqual(self.activate().status_code, 200)
        self.review()
        manifest = self.freeze()
        self.assertEqual(manifest.snapshot.get("payroll_csv_format"), 2)
        header = payroll_csv(self.period.pk, self.manager)[0].splitlines()[0]
        self.assertTrue(header.endswith(",worked_start,worked_end"))
        # A manifest locked before the format marker existed re-downloads byte-for-byte as main produced it.
        legacy = {key: value for key, value in manifest.snapshot.items() if key != "payroll_csv_format"}
        from workforce.timesheet_core import _hash
        TimesheetManifest.objects.filter(pk=manifest.pk).update(snapshot=legacy, manifest_hash=_hash(legacy))
        self.assertEqual(payroll_csv(self.period.pk, self.manager), main_payroll_csv(self.period.pk, self.manager))
        # Claude A P3-3: repeating the lock of such a period stays idempotent and keeps its bytes.
        lock_period(TimesheetPeriod.objects.get(pk=self.period.pk), self.manager)
        self.assertNotIn("payroll_csv_format", TimesheetManifest.objects.get(pk=manifest.pk).snapshot)


    def drop_staff_membership(self):
        EmploymentEngagement.objects.filter(membership__user=self.worker).delete()
        Membership.objects.filter(pharmacy=self.pharmacy, user=self.worker).delete()

    def test_tfn_marketplace_worker_without_a_dated_engagement_is_exported(self):
        # A marketplace TFN casual's agreement is the accepted offer: no engagement flag, no blocker.
        self.drop_staff_membership()
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            self.assertEqual(self.activate().status_code, 200)
        revision = self.review()
        self.assertFalse(revision.checks.filter(code__contains="ENGAGEMENT").exists())
        self.freeze()
        content, _, _ = payroll_csv(self.period.pk, self.manager)
        self.assertEqual(
            [(row["assignment_id"], row["worked_minutes"], row["employment_engagement_id"])
             for row in csv.DictReader(content.splitlines())],
            [(str(self.assignment.pk), "480", "")],
        )

    def test_abn_marketplace_booking_never_reaches_payroll(self):
        self.drop_staff_membership()
        # INVOICE is the real ABN routing; PAYROLL+ABN models a mis-routed legacy row.
        for channel in ("INVOICE", "PAYROLL"):
            with self.subTest(channel=channel):
                ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(
                    payment_preference_snapshot="ABN", settlement_channel=channel,
                    engagement_kind="INDEPENDENT_CONTRACTOR",
                )
                TimesheetManifest.objects.filter(period=self.period).delete()
                TimesheetPeriod.objects.filter(pk=self.period.pk).update(status=TimesheetPeriod.Status.OPEN)
                revision = self.review()
                self.assertEqual(revision.snapshot["roster"], [])
                self.assertFalse(revision.checks.filter(severity="BLOCKER").exists())
                self.assertFalse(revision.checks.filter(code__contains="ENGAGEMENT").exists())
                self.freeze()
                content, _, _ = payroll_csv(self.period.pk, self.manager)
                self.assertEqual(list(csv.DictReader(content.splitlines())), [])

    def test_deferred_tfn_hours_join_payroll_once_after_activation_and_correction(self):
        # Deferred activation: approved TIMESHEET_ONLY hours stay out until the manager activates payroll.
        self.drop_staff_membership()
        revision = self.review()
        self.assertFalse(revision.checks.filter(severity="BLOCKER").exists())
        original = self.freeze()
        content, _, _ = payroll_csv(self.period.pk, self.manager)
        self.assertEqual(list(csv.DictReader(content.splitlines())), [])
        self.assertEqual(self.activate().status_code, 409)
        correct_locked_period(self.period, self.manager, "Worker finished the TFN payroll profile")
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            self.assertEqual(self.activate().status_code, 200)
        self.review()
        self.freeze()
        content, _, _ = payroll_csv(self.period.pk, self.manager)
        self.assertEqual(
            [(row["assignment_id"], row["worked_minutes"], row["supersedes_manifest_hash"])
             for row in csv.DictReader(content.splitlines())],
            [(str(self.assignment.pk), "480", original.manifest_hash)],
        )


class PayrollOnlyChecksSkipAbnAndTimesheetOnlyWork(PayrollFreezeFixture, TestCase):
    """Each payroll-only check fires for TFN payroll work and never for ABN or timesheet-only work."""
    publish_roster = False
    # (payment preference, settlement channel, pharmacy uses ChemistTasker payroll)
    NOT_PAYROLL = (
        ("ABN", "INVOICE", True),
        ("ABN", "PAYROLL", True),  # mis-routed legacy ABN row
        ("TFN", "TIMESHEET_ONLY", True),  # deferred activation
        ("TFN", "PAYROLL", False),  # pharmacy switched payroll off after booking
    )

    def route(self, preference, channel, *, payroll=True, offer=True):
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(
            payment_preference_snapshot=preference, settlement_channel=channel,
            engagement_kind="INDEPENDENT_CONTRACTOR" if preference == "ABN" else "SHIFT_EMPLOYMENT",
            source_offer=self.offer if offer else None,
        )
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(use_chemisttasker_payroll=payroll)
        return build_timesheet(self.timesheet.pk, actor=self.manager)

    def assert_only_tfn_payroll_raises(self, code, cases=NOT_PAYROLL, **route):
        self.assertTrue(self.route("TFN", "PAYROLL", **route).checks.filter(code=code).exists())
        for preference, channel, payroll in cases:
            with self.subTest(preference=preference, channel=channel, payroll=payroll):
                revision = self.route(preference, channel, payroll=payroll, **route)
                self.assertFalse(revision.checks.filter(code=code).exists())

    def test_marketplace_booking_without_clock_in_blocks_only_tfn_payroll(self):
        # Attendance evidence cannot be deleted; detaching it leaves the booking with no clock-in.
        AttendanceSession.objects.filter(assignment=self.assignment).update(user=self.manager, assignment=None)
        self.assert_only_tfn_payroll_raises("ROSTER_WITHOUT_ATTENDANCE")

    def test_unlinked_payroll_attendance_blocks_only_tfn_payroll(self):
        # A staff roster row in an unpublished week: its attendance has no published payroll assignment.
        self.assert_only_tfn_payroll_raises("UNLINKED_PAYROLL_CARRYOVER", offer=False)
        check = self.route("TFN", "PAYROLL", offer=False).checks.get(code="UNLINKED_PAYROLL_CARRYOVER")
        self.assertIn("Publish that roster week", check.message)  # linking cannot clear it; publishing does

    def test_abn_row_marked_payroll_fails_closed_in_both_roster_states(self):
        # Contradictory legacy routing (ABN preference, PAYROLL channel) must never be frozen into payroll.
        week = self.slot.date - timedelta(days=self.slot.date.weekday())
        for published in (False, True):
            with self.subTest(published=published):
                if published:
                    RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=week,
                                                status=RosterPeriod.Status.PUBLISHED, created_by=self.manager)
                revision = self.route("ABN", "PAYROLL")
                contradictions = revision.checks.filter(code="CONTRADICTORY_PAYROLL_ROUTING")
                if not published:
                    # Unpublished: the row never reaches the roster, so it cannot reach payroll.
                    self.assertEqual(revision.snapshot["roster"], [])
                    self.assertFalse(contradictions.exists())
                    continue
                check = contradictions.get()
                self.assertEqual(check.severity, "BLOCKER")
                with self.assertRaises(ValidationError):
                    approve_timesheet(self.timesheet, self.manager, revision.revision_number)
                with self.assertRaises(ValidationError):
                    decide_check(check, self.manager, "WAIVED", "Pay it anyway")
                with self.assertRaises(ValidationError):
                    lock_period(TimesheetPeriod.objects.get(pk=self.period.pk), self.manager)

    def test_lock_itself_refuses_an_abn_row_routed_to_payroll_approved_while_payroll_was_off(self):
        # Claude A P2-2: approval with payroll off adds no blocker; the payroll lock must still fail closed.
        week = self.slot.date - timedelta(days=self.slot.date.weekday())
        RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=week,
                                    status=RosterPeriod.Status.PUBLISHED, created_by=self.manager)
        revision = self.route("ABN", "PAYROLL", payroll=False)
        approve_timesheet(self.timesheet, self.manager, revision.revision_number)
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(use_chemisttasker_payroll=True)
        with self.assertRaisesMessage(ValidationError, "ABN (invoiced) booking"):
            lock_period(TimesheetPeriod.objects.get(pk=self.period.pk), self.manager)
        self.assertFalse(TimesheetManifest.objects.filter(period=self.period).exists())

    def test_blank_preference_payroll_booking_is_paid_without_an_unclearable_blocker(self):
        # A legacy PAYROLL booking with no saved preference is still payroll work (only ABN is invoiced).
        revision = self.route("", "PAYROLL")
        self.assertFalse(revision.checks.filter(code="UNLINKED_PAYROLL_CARRYOVER").exists())
        self.assertEqual([row["assignment_id"] for row in revision.snapshot["roster"]], [self.assignment.pk])

    def test_missing_engagement_warns_only_for_employee_payroll_days(self):
        RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=self.slot.date - timedelta(days=self.slot.date.weekday()),
            status=RosterPeriod.Status.PUBLISHED, created_by=self.manager,
        )
        EmploymentEngagement.objects.filter(membership__user=self.worker).delete()
        self.assert_only_tfn_payroll_raises(
            "MISSING_EMPLOYMENT_ENGAGEMENT", cases=(("ABN", "INVOICE", True), ("TFN", "PAYROLL", False)),
        )
        # An external TFN worker on deferred activation has no staff membership, so no employee terms apply.
        Membership.objects.filter(pharmacy=self.pharmacy, user=self.worker).delete()
        revision = self.route("TFN", "TIMESHEET_ONLY")
        self.assertFalse(revision.checks.filter(code__contains="ENGAGEMENT").exists())


class PayrollFreezeContracts(PayrollFreezeFixture, TestCase):
    def test_locked_work_refuses_activation_and_preserves_reviewed_evidence(self):
        manifest = self.freeze()
        snapshot, digest = manifest.snapshot, manifest.manifest_hash
        response = self.activate()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data["code"], "locked_payroll_period")
        self.assertEqual(response.data["period_ids"], [self.period.pk])
        self.assert_not_activated()
        manifest.refresh_from_db()
        self.timesheet.refresh_from_db()
        self.assertEqual((manifest.snapshot, manifest.manifest_hash), (snapshot, digest))
        self.assertFalse(self.timesheet.needs_rebuild)

    def test_explicit_correction_allows_activation_review_and_adjustment_export(self):
        original = self.freeze()
        self.assertEqual(original.snapshot["payroll_export"], [])
        self.assertEqual(self.activate().status_code, 409)
        correct_locked_period(self.period, self.manager, "Activate the reviewed external employee for payroll")
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            self.assertEqual(self.activate().status_code, 200)
        self.review()
        adjustment = self.freeze()
        self.assertEqual(adjustment.snapshot["adjustment"]["supersedes_manifest_hash"], original.manifest_hash)
        self.assertEqual(adjustment.snapshot["payroll_export"][0]["assignment_ids"], [self.assignment.pk])
        self.assertEqual(len(adjustment.snapshot["corrections"]), 1)

    def test_unchanged_activation_retry_after_lock_is_still_successful(self):
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            first = self.activate()
        self.assertEqual(first.status_code, 200, first.data)
        self.review()
        original = self.freeze()
        second = self.activate()
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data, first.data)
        self.assertEqual(TimesheetManifest.objects.get(pk=original.pk).manifest_hash, original.manifest_hash)

    def test_another_pharmacys_locked_period_does_not_block_activation(self):
        pharmacy = Pharmacy.objects.create(name="Unrelated pharmacy")
        TimesheetPeriod.objects.create(
            pharmacy=pharmacy, start_date=self.slot.date, end_date=self.slot.date,
            created_by=self.manager, status=TimesheetPeriod.Status.LOCKED,
        )
        self.assertEqual(self.activate().status_code, 200)

    def test_foreign_worker_cannot_activate_payroll(self):
        self.assertEqual(self.activate(user_id=self.worker.pk).status_code, 403)
        self.assert_not_activated()

    def test_pending_offer_cannot_activate_future_assignment_in_locked_period(self):
        self.freeze()
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.manager, role_needed="ASSISTANT", employment_type="LOCUM",
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=self.slot.date, start_time=self.slot.start_time, end_time=self.slot.end_time,
        )
        for whole_shift in (False, True):
            with self.subTest(whole_shift=whole_shift):
                offer = ShiftOffer.objects.create(
                    shift=shift, slot=None if whole_shift else slot, user=self.worker,
                    status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                    payment_preference_snapshot="TFN", engagement_kind="SHIFT_EMPLOYMENT",
                    settlement_channel="TIMESHEET_ONLY",
                    engagement_terms_snapshot={"occurrences": [{"slot_id": slot.pk, "date": str(slot.date)}]},
                )
                response = self.activate(offer_id=offer.pk)
                self.assertEqual(response.status_code, 409, response.data)
                offer.refresh_from_db()
                self.assertIsNone(offer.payroll_activated_at)

    def test_slot_offer_does_not_include_unselected_recurrence_in_lock_check(self):
        self.freeze()
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.manager, role_needed="ASSISTANT", employment_type="LOCUM",
        )
        selected = self.slot.date + timedelta(days=1)
        slot = ShiftSlot.objects.create(
            shift=shift, date=self.slot.date, start_time=self.slot.start_time, end_time=self.slot.end_time,
            is_recurring=True, recurring_days=list(range(7)), recurring_end_date=selected,
        )
        offer = ShiftOffer.objects.create(
            shift=shift, slot=slot, user=self.worker, offered_slot_date=selected,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            payment_preference_snapshot="TFN", engagement_kind="SHIFT_EMPLOYMENT",
            settlement_channel="TIMESHEET_ONLY",
            engagement_terms_snapshot={"occurrences": [{"slot_id": slot.pk, "date": str(selected)}]},
        )
        response = self.activate(offer_id=offer.pk)
        self.assertEqual(response.status_code, 200, response.data)

    def test_whole_shift_offer_checks_later_recurrences_even_with_first_date_snapshot(self):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.manager, role_needed="ASSISTANT", employment_type="LOCUM",
        )
        first = self.slot.date + timedelta(days=1)
        last = first + timedelta(days=1)
        slot = ShiftSlot.objects.create(
            shift=shift, date=first, start_time=self.slot.start_time, end_time=self.slot.end_time,
            is_recurring=True, recurring_days=list(range(7)), recurring_end_date=last,
        )
        TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=last, end_date=last, created_by=self.manager,
            status=TimesheetPeriod.Status.LOCKED,
        )
        offer = ShiftOffer.objects.create(
            shift=shift, user=self.worker, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            payment_preference_snapshot="TFN", engagement_kind="SHIFT_EMPLOYMENT",
            settlement_channel="TIMESHEET_ONLY",
            engagement_terms_snapshot={"occurrences": [{"slot_id": slot.pk, "date": str(first)}]},
        )
        response = self.activate(offer_id=offer.pk)
        self.assertEqual(response.status_code, 409, response.data)


    def overnight_finishing_period(self, *, locked=True, end=time(6)):
        # Set up an overnight fixture; published-roster editing is a separate contract.
        ShiftSlot.objects.filter(pk=self.slot.pk).update(start_time=time(22), end_time=end)
        self.slot.refresh_from_db()
        next_day = self.slot.date + timedelta(days=1)
        return TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=next_day, end_date=next_day,
            timezone=self.pharmacy.timezone, created_by=self.manager,
            status=TimesheetPeriod.Status.LOCKED if locked else TimesheetPeriod.Status.OPEN,
        )

    def test_overnight_finishing_lock_refuses_activation_without_partial_writes(self):
        finishing = self.overnight_finishing_period()
        response = self.activate()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data["period_ids"], [finishing.pk])
        self.assert_not_activated()

    def test_midnight_finishing_lock_matches_ordinary_assignment_guard(self):
        finishing = self.overnight_finishing_period(end=time(0))
        response = self.activate()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data["period_ids"], [finishing.pk])
        self.assert_not_activated()

    def test_unlocked_overnight_activation_succeeds(self):
        self.overnight_finishing_period(locked=False)
        with patch("workforce.signals.rebuild_timesheet_task.delay"):
            response = self.activate()
        self.assertEqual(response.status_code, 200, response.data)

    def test_activation_refuses_locked_period_touched_only_by_corrected_attendance(self):
        extra_day = self.slot.date + timedelta(days=2)
        clock_out = AttendanceEvent.objects.get(session__assignment=self.assignment, event_type="CLOCK_OUT")
        create_attendance_correction(
            self.manager, clock_out.pk, corrected_timestamp=clock_out.occurred_at + timedelta(days=2),
            reason="Confirmed finish",
        )
        extra_period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=extra_day, end_date=extra_day,
            created_by=self.manager, status=TimesheetPeriod.Status.LOCKED,
        )
        response = self.activate()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data["period_ids"], [extra_period.pk])
        self.assert_not_activated()

    def test_pending_overnight_slot_and_whole_offer_check_finishing_lock(self):
        finishing = self.overnight_finishing_period()
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.manager, role_needed="ASSISTANT", employment_type="LOCUM",
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=self.slot.date, start_time=time(22), end_time=time(6),
        )
        for whole_shift in (False, True):
            with self.subTest(whole_shift=whole_shift):
                offer = ShiftOffer.objects.create(
                    shift=shift, slot=None if whole_shift else slot, user=self.worker,
                    status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                    payment_preference_snapshot="TFN", engagement_kind="SHIFT_EMPLOYMENT",
                    settlement_channel="TIMESHEET_ONLY",
                    engagement_terms_snapshot={"occurrences": [{"slot_id": slot.pk, "date": str(slot.date)}]},
                )
                response = self.activate(offer_id=offer.pk)
                self.assertEqual(response.status_code, 409, response.data)
                self.assertEqual(response.data["period_ids"], [finishing.pk])
                offer.refresh_from_db()
                self.assertIsNone(offer.payroll_activated_at)
                self.assertEqual(offer.settlement_channel, "TIMESHEET_ONLY")
                self.assertFalse(ShiftSlotAssignment.objects.filter(source_offer=offer).exists())


@skipUnless(connection.vendor == "postgresql", "Real PostgreSQL row locks and independent connections required")
class PayrollFreezePostgresContracts(PayrollFreezeFixture, TransactionTestCase):
    def parallel(self, *jobs):
        results = Queue()

        def runner(name, job):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SET statement_timeout = '20s'")
                results.put((name, "ok", job()))
            except Exception as exc:
                results.put((name, "error", repr(exc)))
            finally:
                connection.close()

        threads = [Thread(target=runner, args=job, daemon=True) for job in jobs]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
        self.assertFalse(any(thread.is_alive() for thread in threads), "A real database operation did not finish")
        rows = [results.get(timeout=2) for _ in jobs]
        self.assertFalse([row for row in rows if row[1] != "ok"], rows)
        return {name: result for name, _, result in rows}

    def observe_period_lock(self, event):
        def observe(execute, sql, params, many, context):
            if '"workforce_timesheetperiod"' in sql and "FOR " in sql:
                event.set()
            return execute(sql, params, many, context)
        return connection.execute_wrapper(observe)

    def test_activation_wins_then_freeze_requires_recalculation(self):
        activation_locked, freeze_attempted = Event(), Event()
        enqueue = signals._enqueue

        def pause_invalidation(*args, **kwargs):
            activation_locked.set()
            self.assertTrue(freeze_attempted.wait(10))
            return enqueue(*args, **kwargs)

        def freeze():
            self.assertTrue(activation_locked.wait(10))
            with self.observe_period_lock(freeze_attempted):
                try:
                    self.freeze()
                except ValidationError as exc:
                    return exc.messages
            return "unexpectedly locked"

        with patch("workforce.signals._enqueue", side_effect=pause_invalidation), patch(
            "workforce.signals.rebuild_timesheet_task.delay"
        ):
            rows = self.parallel(("activation", lambda: self.activate().status_code), ("freeze", freeze))
        self.assertEqual(rows["activation"], 200, rows)
        self.assertIn("Recalculate all timesheets before locking this period.", rows["freeze"], rows)
        self.assertFalse(TimesheetManifest.objects.filter(period=self.period).exists())
        self.timesheet.refresh_from_db()
        self.assertTrue(self.timesheet.needs_rebuild)

    def test_freeze_wins_then_activation_is_rolled_back(self):
        freeze_locked, activation_attempted = Event(), Event()
        ensure = timesheet_transitions.ensure_period_timesheets

        def pause_freeze(period):
            freeze_locked.set()
            self.assertTrue(activation_attempted.wait(10))
            return ensure(period)

        def activate():
            self.assertTrue(freeze_locked.wait(10))
            with self.observe_period_lock(activation_attempted):
                return self.activate().status_code

        with patch("workforce.timesheet_transitions.ensure_period_timesheets", side_effect=pause_freeze), patch(
            "workforce.signals.rebuild_timesheet_task.delay"
        ):
            rows = self.parallel(("freeze", lambda: self.freeze().manifest_hash), ("activation", activate))
        self.assertEqual(rows["activation"], 409, rows)
        self.assertEqual(TimesheetManifest.objects.get(period=self.period).manifest_hash, rows["freeze"])
        self.assert_not_activated()

    def test_two_activation_requests_keep_one_timestamp_and_one_rebuild(self):
        barrier = Barrier(2)

        def activate():
            barrier.wait(timeout=10)
            response = self.activate()
            return response.status_code, response.data

        with patch("workforce.signals.rebuild_timesheet_task.delay") as rebuild:
            rows = self.parallel(("first", activate), ("second", activate))
        self.assertEqual(rows["first"][0], 200, rows)
        self.assertEqual(rows["first"], rows["second"])
        rebuild.assert_called_once_with(self.period.pk, self.worker.pk)
