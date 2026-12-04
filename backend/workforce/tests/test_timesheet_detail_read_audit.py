from datetime import date
from unittest.mock import patch

from django.db import transaction
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from organizations.models import PharmacyAdmin
from workforce.models import Timesheet, TimesheetComment, TimesheetDetailReadAudit, TimesheetPeriod
from workforce.timesheet_serialization import serialize_timesheet


class TimesheetDetailReadAuditTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.pharmacy = make_owner_with_pharmacy("Synthetic audited pharmacy")
        cls.other_owner, _ = make_owner_with_pharmacy("Synthetic unrelated pharmacy")
        cls.worker, worker_membership = make_staff_member(cls.pharmacy)
        cls.manager, manager_membership = make_staff_member(cls.pharmacy)
        cls.grant = PharmacyAdmin.objects.create(
            user=cls.manager, pharmacy=cls.pharmacy, membership=manager_membership,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
        )
        cls.period = TimesheetPeriod.objects.create(
            pharmacy=cls.pharmacy, start_date=date(2026, 10, 5), end_date=date(2026, 10, 11),
            created_by=cls.owner,
        )
        cls.sheet = Timesheet.objects.create(
            period=cls.period, user=cls.worker, membership=worker_membership, needs_rebuild=False,
        )
        cls.manager_sheet = Timesheet.objects.create(
            period=cls.period, user=cls.manager, membership=manager_membership, needs_rebuild=False,
        )
        for row in (cls.sheet, cls.manager_sheet):
            TimesheetComment.objects.create(
                timesheet=row, author=cls.owner, body="Synthetic manager-only note", worker_visible=False,
            )
            TimesheetComment.objects.create(
                timesheet=row, author=cls.owner, body="Synthetic worker-visible note",
            )

    @staticmethod
    def detail(sheet):
        return f"/api/v1/workforce/timesheets/{sheet.pk}/"

    def test_successful_owner_and_roster_manager_detail_gets_each_append_minimal_evidence(self):
        started_at = timezone.now()
        for reader in (self.owner, self.manager, self.manager):
            response = client_for(reader).get(self.detail(self.sheet))
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response["Cache-Control"], "private, no-store")
            self.assertEqual(response.data["id"], self.sheet.pk)
            self.assertEqual(len(response.data["comments"]), 2)
        rows = list(TimesheetDetailReadAudit.objects.order_by("pk").values())
        self.assertEqual([row["actor_id"] for row in rows], [self.owner.pk, self.manager.pk, self.manager.pk])
        for row in rows:
            self.assertEqual(set(row), {"id", "actor_id", "pharmacy_id", "timesheet_id", "created_at"})
            self.assertEqual(row["pharmacy_id"], self.pharmacy.pk)
            self.assertEqual(row["timesheet_id"], self.sheet.pk)
            self.assertLessEqual(started_at, row["created_at"])
            self.assertLessEqual(row["created_at"], timezone.now())

    def test_cross_pharmacy_platform_superuser_detail_is_audited_without_granting_staff_access(self):
        platform_admin = self.other_owner
        platform_admin.is_staff = True
        platform_admin.save(update_fields=["is_staff"])
        detail = self.detail(self.sheet)
        self.assertEqual(client_for(platform_admin).get(detail).status_code, 403)
        self.assertFalse(TimesheetDetailReadAudit.objects.exists())

        platform_admin.is_superuser = True
        platform_admin.save(update_fields=["is_superuser"])
        response = client_for(platform_admin).get(detail)
        self.assertEqual(response.status_code, 200, response.data)
        row = TimesheetDetailReadAudit.objects.get()
        self.assertEqual((row.actor_id, row.pharmacy_id, row.timesheet_id),
                         (platform_admin.pk, self.pharmacy.pk, self.sheet.pk))

    def test_worker_and_manager_own_only_reads_do_not_append(self):
        for reader, sheet, params in (
            (self.worker, self.sheet, {}),
            (self.worker, self.sheet, {"own_only": "1"}),
            (self.manager, self.manager_sheet, {"own_only": "1"}),
        ):
            response = client_for(reader).get(self.detail(sheet), params)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual([row["body"] for row in response.data["comments"]], ["Synthetic worker-visible note"])
        self.assertFalse(TimesheetDetailReadAudit.objects.exists())
        response = client_for(self.manager).get(self.detail(self.manager_sheet))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(TimesheetDetailReadAudit.objects.get().timesheet_id, self.manager_sheet.pk)

    def test_authorized_non_own_response_still_audits_if_authority_changes_after_serialization(self):
        def serialize_then_revoke(*args, **kwargs):
            payload = serialize_timesheet(*args, **kwargs)
            self.grant.is_active = False
            self.grant.save(update_fields=["is_active"])
            return payload

        with patch("workforce.views.serialize_timesheet", side_effect=serialize_then_revoke):
            response = client_for(self.manager).get(self.detail(self.sheet))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(TimesheetDetailReadAudit.objects.get().actor_id, self.manager.pk)
        self.assertEqual(client_for(self.manager).get(self.detail(self.sheet)).status_code, 403)
        self.assertEqual(TimesheetDetailReadAudit.objects.count(), 1)

    def test_denied_missing_head_list_and_hours_reads_do_not_append(self):
        detail = self.detail(self.sheet)
        for reader, expected in ((None, 401), (self.other_owner, 403)):
            self.assertEqual(client_for(reader).get(detail).status_code, expected)
        owner = client_for(self.owner)
        self.assertEqual(owner.get(detail, {"own_only": "1"}).status_code, 404)
        self.assertEqual(owner.get("/api/v1/workforce/timesheets/987654321/").status_code, 404)
        self.assertEqual(owner.head(detail).status_code, 200)
        self.assertEqual(owner.get("/api/v1/workforce/timesheets/", {"period_id": self.period.pk}).status_code, 200)
        self.assertEqual(client_for(self.worker).get("/api/v1/workforce/my-hours/").status_code, 200)
        self.grant.is_active = False
        self.grant.save(update_fields=["is_active"])
        self.assertEqual(client_for(self.manager).get(detail).status_code, 403)
        self.assertFalse(TimesheetDetailReadAudit.objects.exists())

    def test_audit_write_failure_does_not_disclose_the_report_or_database_error(self):
        manager = client_for(self.manager)
        original_create = TimesheetDetailReadAudit.objects.create

        def fail_insert(**kwargs):
            return original_create(**{**kwargs, "actor_id": None})

        with (
            patch.object(TimesheetDetailReadAudit.objects, "create", side_effect=fail_insert),
            self.assertLogs("workforce.views", level="ERROR") as captured,
        ):
            response = manager.get(self.detail(self.sheet))
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response.data, {"error": "We couldn't open this timesheet right now. Please try again."})
        self.assertEqual(captured.output, ["ERROR:workforce.views:Could not record a manager timesheet-detail read."])
        self.assertFalse(TimesheetDetailReadAudit.objects.exists())
        self.assertEqual(manager.get(self.detail(self.sheet)).status_code, 200)
        self.assertEqual(TimesheetDetailReadAudit.objects.count(), 1)

    def test_model_rows_cannot_be_edited_or_deleted_through_the_orm(self):
        self.assertEqual(client_for(self.manager).get(self.detail(self.sheet)).status_code, 200)
        event = TimesheetDetailReadAudit.objects.get()
        events = TimesheetDetailReadAudit.objects.filter(pk=event.pk)
        event.actor_id = self.owner.pk
        for mutation in (
            event.save, event.delete, events.delete, lambda: events.update(actor_id=self.owner.pk),
            lambda: TimesheetDetailReadAudit.objects.bulk_update([event], ["actor_id"]),
        ):
            # Django bulk_update enters an atomic(savepoint=False) block.
            # Catch the intended rejection outside a savepoint to retain readback.
            with self.assertRaises(ValueError), transaction.atomic():
                mutation()
        event.refresh_from_db()
        self.assertEqual(event.actor_id, self.manager.pk)
