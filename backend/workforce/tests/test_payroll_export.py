"""The downloadable payroll file is a projection of one frozen settlement manifest."""
import csv
import io

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from client_profile.characterization_support import make_user
from organizations.models import PharmacyAdmin
from shifts.models import ShiftSlotAssignment
from workforce.payroll_export import TimesheetPayrollExportView, spreadsheet_cell
from workforce.tests import test_timesheets as projection_fixtures
from workforce.tests import test_timesheet_state_machine as state_fixtures
from workforce.timesheets import correct_locked_period


class PayrollExportTests(TestCase):
    setUp = projection_fixtures.TimesheetProjectionTests.setUp
    lock_all = state_fixtures.TimesheetStateMachineTests.lock_all

    def request(self, user=None):
        request = APIRequestFactory().get('/payroll-export/')
        if user is not None:
            force_authenticate(request, user)
        return TimesheetPayrollExportView.as_view()(request, pk=self.period.pk)

    def freeze(self, channel="PAYROLL"):
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel=channel)
        if channel == "PAYROLL":
            projection_fixtures.create_dated_payroll_engagement(self.membership, self.period.start_date, self.owner)
        return self.lock_all()

    def rows(self, response):
        return list(csv.DictReader(io.StringIO(response.content.decode('utf-8-sig'))))

    def test_export_uses_frozen_name_minutes_and_settlement_after_source_change(self):
        self.worker.first_name = '=HYPERLINK("https://example.invalid")'
        self.worker.save(update_fields=["first_name"])
        manifest = self.freeze()
        self.worker.first_name = 'Renamed after approval'
        self.worker.save(update_fields=["first_name"])
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel='INVOICE')
        response = self.request(self.owner)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertEqual(response['X-Payroll-Manifest'], manifest.manifest_hash)
        self.assertIn(manifest.manifest_hash[:12], response['Content-Disposition'])
        rows = self.rows(response)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['assignment_id'], str(self.assignment.pk))
        self.assertEqual(rows[0]['worked_minutes'], '441')
        self.assertTrue(rows[0]['worker_name'].startswith("'=HYPERLINK"))
        self.assertNotIn('Renamed', rows[0]['worker_name'])
        self.assertEqual(self.request(self.owner).content, response.content)

    def test_invoice_only_and_timesheet_only_work_cannot_be_exported_as_payroll(self):
        for channel in ('INVOICE', 'TIMESHEET_ONLY'):
            with self.subTest(channel=channel):
                if channel == 'TIMESHEET_ONLY':
                    correct_locked_period(self.period, self.owner, 'Review settlement route')
                self.freeze(channel)
                response = self.request(self.owner)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(self.rows(response), [])

    def test_open_and_reopened_periods_refuse_export_until_relocked(self):
        self.assertEqual(self.request(self.owner).status_code, 409)
        original = self.freeze()
        original_hash = original.manifest_hash
        correct_locked_period(self.period, self.owner, 'Correct recorded time')
        self.assertEqual(self.request(self.owner).status_code, 409)
        adjustment = self.lock_all()
        response = self.request(self.owner)
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(adjustment.manifest_hash, original_hash)
        self.assertEqual(self.rows(response)[0]['supersedes_manifest_hash'], original_hash)

    def test_payroll_disabled_manifest_refuses_even_if_current_setting_changes(self):
        self.lock_all()
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        self.assertEqual(self.request(self.owner).status_code, 409)

    def test_manager_scope_and_revocation_are_rechecked_for_every_download(self):
        self.freeze()
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(
            user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
        )
        self.assertEqual(self.request(manager).status_code, 200)
        admin.is_active = False
        admin.save(update_fields=['is_active'])
        self.assertEqual(self.request(manager).status_code, 403)
        self.assertEqual(self.request(self.worker).status_code, 403)
        self.assertEqual(self.request(make_user('OWNER')).status_code, 403)
        self.assertIn(self.request().status_code, (401, 403))

    def test_spreadsheet_formula_and_control_prefixes_are_neutralized(self):
        for value in ('=1+1', '+SUM(A1)', '-1+1', '@SUM(A1)', '  =1+1', '\tvalue', '\rvalue', '\nvalue'):
            self.assertEqual(spreadsheet_cell(value), "'" + value)
        self.assertEqual(spreadsheet_cell('Normal, "name"'), 'Normal, "name"')
        self.assertEqual(spreadsheet_cell(441), '441')
