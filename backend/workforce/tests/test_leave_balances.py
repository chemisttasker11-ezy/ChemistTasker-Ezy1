"""Synthetic policy fixtures; none of these quantities is a deployed entitlement rule."""
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import Client, RequestFactory, SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from workforce.models import EmploymentEngagement, RosterActionAudit, WorkforceLeaveRequest
from workforce.leave_service import create_leave, decide_leave, serialize_leave
from workforce.leave_staffing import staffing_preview
from workforce.leave_balance_models import (LeaveBalanceAccount, LeaveBalanceEntry,
                                            LeaveBalanceImport, LeaveBalancePolicy)
from workforce.leave_balance_policy import LeaveBalanceConflict, calculate, quantity, validate_policy
from workforce.leave_balance_ledger import aware_time, balance, configure_policy, policy_date
from workforce.leave_balance_imports import preview_openings, import_openings
from workforce.leave_balance_posting import post_accrual, post_adjustment, reverse_entry
from workforce.tests.test_leave_pay_treatment import LeaveTreatmentFixture


def fixture_authority(*, actor, pharmacy, operation):
    return {'allowed': actor.pk in settings.LEAVE_BALANCE_TEST_ACTORS
            and pharmacy.pk in settings.LEAVE_BALANCE_TEST_PHARMACIES
            and operation in settings.LEAVE_BALANCE_TEST_OPERATIONS,
            'authority_reference': 'SYNTHETIC_TEST_AUTHORITY_NOT_A_PRODUCTION_GRANT'}


def fixture_database_grant_authority(*, actor, pharmacy, operation):
    result = fixture_authority(actor=actor, pharmacy=pharmacy, operation=operation)
    result['allowed'] = result['allowed'] and PharmacyAdmin.objects.filter(
        user=actor, pharmacy=pharmacy, is_active=True).exists()
    return result


def fixture_work_source(*, leave, policy):
    engagement = EmploymentEngagement.objects.filter(membership_id=leave.membership_id).order_by('pk').first()
    return {'source': 'SYNTHETIC_ORDINARY_WORK_SOURCE',
            'revision': settings.LEAVE_BALANCE_TEST_WORK_REVISION,
            'work_unit': 'fixture-work-hours', 'segments': [
                {'start_at': leave.start_at.isoformat(), 'end_at': leave.end_at.isoformat(),
                 'basis_quantity': settings.LEAVE_BALANCE_TEST_QUANTITY,
                 'engagement_id': engagement.pk if engagement else None}]}


class LeaveBalanceFixture(LeaveTreatmentFixture):
    def setUp(self):
        super().setUp()
        self.now = timezone.now()
        self.opening_at = self.now - timedelta(days=100)
        self.day = (self.now + timedelta(days=30)).date()
        self.day += timedelta(days=(-self.day.weekday()) % 7)
        self.start = datetime.combine(self.day, time(9), self.zone)
        self.end = datetime.combine(self.day, time(17), self.zone)
        self.terms.effective_from = (self.opening_at - timedelta(days=1)).date()
        self.terms.save(update_fields=['effective_from'])
        self.enterContext(patch('workforce.leave_service.async_task'))
        self.enterContext(override_settings(
            LEAVE_BALANCE_AUTHORITY_ADAPTER='workforce.tests.test_leave_balances.fixture_authority',
            LEAVE_BALANCE_WORK_EVIDENCE_ADAPTER='workforce.tests.test_leave_balances.fixture_work_source',
            LEAVE_BALANCE_TEST_ACTORS=[self.owner.pk], LEAVE_BALANCE_TEST_PHARMACIES=[self.pharmacy.pk],
            LEAVE_BALANCE_TEST_OPERATIONS=['CONFIGURE_POLICY', 'IMPORT_OPENINGS', 'POST_ACCRUAL',
                'CORRECT_BALANCE', 'REVERSE_APPROVED_COMMITMENT'],
            LEAVE_BALANCE_TEST_QUANTITY='7.5', LEAVE_BALANCE_TEST_WORK_REVISION='fixture-work-v1'))
        self.inputs = {'source': 'synthetic://test-entitlement/v1', 'unit': 'fixture-hours',
            'leave_types': ['ANNUAL'], 'employment_types': ['FULL_TIME', 'PART_TIME'],
            'membership_statuses': ['ACCEPTED'], 'require_active_membership': True,
            'approval_basis': 'POSTED_AS_OF_APPROVAL', 'work_unit': 'fixture-work-hours',
            'charge_factor': '1', 'accrual_numerator': '1', 'accrual_denominator': '10', 'rounding': 'HALF_EVEN'}
        self.policy = configure_policy(self.owner, self.pharmacy, 'FIXTURE_ANNUAL', expected_version=0,
            effective_from=self.opening_at.date(), effective_to=None, inputs=self.inputs)
        self.scope = self.policy.scope

    def opening_rows(self, amount='10', **changes):
        return [{'membership_id': self.member.pk, 'account_code': self.scope.account_code,
                 'policy_version': 1, 'expected_revision': 0, 'quantity': amount,
                 'unit': 'fixture-hours', 'as_of': self.opening_at.isoformat(), **changes}]

    def open_account(self, amount='10'):
        rows = self.opening_rows(amount)
        preview = preview_openings(self.owner, self.pharmacy, rows,
            source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER')
        self.batch = import_openings(self.owner, self.pharmacy, 'fixture-opening', rows,
            source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER',
            preview_hash=preview['preview_hash'])
        self.account = LeaveBalanceAccount.objects.get(pk=self.batch.receipts[0]['account_id'])
        return self.account

    def quote(self, row):
        row.refresh_from_db()
        return serialize_leave(row)['leave_balance']

    def approve_balance(self, row, *, actor=None, token=None):
        token = self.quote(row)['approval_token'] if token is None else token
        choices = [{key: r[key] for key in ('assignment_id', 'start_at', 'end_at')} | {'action': 'KEEP'}
                   for r in staffing_preview(row)]
        return decide_leave(actor or self.owner, row.pk, 'APPROVED', staffing_decisions=choices, balance_token=token)

    def accrue(self, **changes):
        return post_accrual(self.owner, self.account.pk, **{
            'source_key': 'synthetic-period-1', 'source_version': '1', 'policy_version': 1,
            'period_start': self.now - timedelta(days=10), 'period_end': self.now - timedelta(days=9),
            'basis_quantity': '80', 'work_unit': 'fixture-work-hours', 'engagement_id': self.terms.pk,
            'source_reference': 'SYNTHETIC_WORK_PERIOD', **changes})


class LeaveBalanceQuantityContracts(SimpleTestCase):
    def test_exact_decimal_and_explicit_rounding(self):
        policy = {'accrual_numerator': '1', 'accrual_denominator': '3', 'charge_factor': '1', 'rounding': 'HALF_EVEN'}
        self.assertEqual(calculate(policy, '1', accrual=True), Decimal('0.333333'))
        self.assertEqual(calculate(policy, '7.500001'), Decimal('7.500001'))
        for bad in [True, 0.1, 'NaN', 'Infinity', '-1', '0.0000001', '1000000000000']:
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                quantity(bad)

    def test_malformed_dates_fail_as_controlled_validation(self):
        for value in ['2026-02-30T01:00:00Z', '2026-12-01T25:00:00Z', '2026-12-01T01:00:00']:
            with self.subTest(value=value), self.assertRaises(ValidationError):
                aware_time(value, 'Fixture source')
        for value in ['2026-02-30', '', None]:
            with self.subTest(value=value), self.assertRaises(ValidationError):
                policy_date(value, 'Fixture policy')


class LeaveBalanceContracts(LeaveBalanceFixture, TestCase):
    def test_missing_inputs_never_invent_policy_or_import_authority(self):
        # An explicit disabled adapter still fails closed. None now selects the
        # owner-approved standalone authority without enabling any policy.
        with override_settings(LEAVE_BALANCE_AUTHORITY_ADAPTER=''):
            with self.assertRaises(LeaveBalanceConflict):
                self.open_account()
        with override_settings(LEAVE_BALANCE_TEST_ACTORS=[]):
            with self.assertRaises(PermissionDenied):
                self.open_account()
        for key in self.inputs:
            with self.subTest(key=key), self.assertRaises(ValidationError):
                validate_policy({k: v for k, v in self.inputs.items() if k != key})
        self.assertEqual(LeaveBalanceAccount.objects.count(), 0)

    def test_uninitialized_is_unknown_and_explicit_zero_is_known(self):
        row = self.leave()
        unknown = self.quote(row)
        self.assertEqual(unknown['status'], 'LEAVE_BALANCE_UNINITIALIZED')
        self.assertIsNone(unknown['requested_quantity'])
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row)
        self.open_account('0')
        known = self.quote(row)
        self.assertEqual(known['status'], 'INSUFFICIENT')
        self.assertEqual(known['account']['available'], '0.000000')
        self.assertEqual(known['requested_quantity'], '7.500000')

    def test_covered_worker_sees_unknown_balance_before_any_request_without_creating_account(self):
        url = '/api/v1/workforce/leave-balances/'
        for actor, query in [(self.worker, {}), (self.owner, {'pharmacy_id': self.pharmacy.pk})]:
            with self.subTest(actor=actor.pk):
                response = client_for(actor).get(url, query)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(len(response.data), 1)
                value = response.data[0]
                self.assertEqual((value['membership_id'], value['status']), (self.member.pk, 'UNINITIALIZED'))
                self.assertIsNone(value['account_id'])
                self.assertIsNone(value['available'])
                self.assertIsNone(value['posted'])
                self.assertEqual(value['history'], [])
                self.assertIn('Mia', value['worker_name'])
        self.assertFalse(LeaveBalanceAccount.objects.exists())
        self.assertFalse(WorkforceLeaveRequest.objects.exists())
        self.member.is_active = False
        self.member.save(update_fields=['is_active'])
        self.assertEqual(client_for(self.worker).get(url).data, [])

    def test_opening_import_exact_replay_and_changed_replay(self):
        self.open_account()
        rows = self.opening_rows()
        from workforce.leave_balance_imports import normalized_import
        from workforce.leave_balance_policy import fingerprint
        payload = normalized_import(rows, source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER')
        again = import_openings(self.owner, self.pharmacy, 'fixture-opening', rows,
            source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER', preview_hash=fingerprint(payload))
        self.assertEqual(again.pk, self.batch.pk)
        self.account.refresh_from_db()
        self.assertEqual(self.account.revision, 1)
        changed = self.opening_rows('11')
        payload = normalized_import(changed, source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER')
        with self.assertRaises(LeaveBalanceConflict):
            import_openings(self.owner, self.pharmacy, 'fixture-opening', changed,
                source_reference='SYNTHETIC_CERTIFIED_OPENING', cutover_policy='SYNTHETIC_CUTOVER', preview_hash=fingerprint(payload))
        self.assertEqual(LeaveBalanceEntry.objects.count(), 1)

    def test_entire_import_is_validated_before_any_post(self):
        foreign, pharmacy = make_owner_with_pharmacy('Foreign opening fixture')
        member = Membership.objects.create(user=foreign, pharmacy=pharmacy, role='PHARMACIST', status='ACCEPTED', is_active=True)
        rows = self.opening_rows() + self.opening_rows(membership_id=member.pk)
        with self.assertRaises(ValidationError):
            preview_openings(self.owner, self.pharmacy, rows, source_reference='fixture', cutover_policy='fixture')
        self.assertEqual((LeaveBalanceAccount.objects.count(), LeaveBalanceEntry.objects.count(), LeaveBalanceImport.objects.count()), (0, 0, 0))

    def test_accrual_replays_source_and_requires_linked_revision_correction(self):
        self.open_account()
        entry = self.accrue()
        self.assertEqual(self.accrue().pk, entry.pk)
        with self.assertRaises(LeaveBalanceConflict):
            self.accrue(basis_quantity='81')
        with self.assertRaises(LeaveBalanceConflict):
            self.accrue(source_version='2', basis_quantity='81')
        reverse_entry(self.owner, entry.pk, source_key='correct-period', source_version='1', reason='Synthetic correction', source_reference='fixture')
        revised = self.accrue(source_version='2', basis_quantity='81')
        self.assertEqual(revised.quantity, Decimal('8.100000'))
        self.account.refresh_from_db()
        self.assertEqual(balance(self.account)['available'], '18.100000')

    def test_overlapping_period_wrong_unit_future_source_and_wrong_policy_are_rejected(self):
        self.open_account()
        self.accrue()
        for changes in [{'source_key': 'duplicate-window'}, {'work_unit': 'guessed-days'},
                        {'policy_version': 2}, {'period_end': self.now + timedelta(days=1)}]:
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                self.accrue(**changes)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 1)

    def test_exact_accrual_retry_returns_original_fact_after_current_terms_change(self):
        self.open_account()
        entry = self.accrue()
        EmploymentEngagement.objects.filter(pk=self.terms.pk).update(employment_type='CASUAL')
        configure_policy(self.owner, self.pharmacy, self.scope.account_code, expected_version=1,
            effective_from=self.opening_at.date(), effective_to=None,
            inputs={**self.inputs, 'accrual_numerator': '2'})
        self.assertEqual(self.accrue().pk, entry.pk)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 1)

    def test_account_identity_cannot_move_certified_facts_to_another_worker(self):
        self.open_account()
        other = Membership.objects.create(user=self.owner, pharmacy=self.pharmacy, role='PHARMACIST', status='ACCEPTED', is_active=True)
        self.account.membership = other
        with self.assertRaises(ValidationError):
            self.account.save(update_fields=['membership'])
        with self.assertRaises(ValidationError):
            LeaveBalanceAccount.objects.filter(pk=self.account.pk).update(membership=other)
        with self.assertRaises(ValidationError):
            LeaveBalanceAccount.objects.bulk_update([self.account], ['membership'])
        self.account.refresh_from_db()
        self.assertEqual(self.account.membership_id, self.member.pk)

    def test_approval_charges_explicit_work_quantity_not_elapsed_duration(self):
        self.open_account()
        row = self.leave()
        self.assertEqual((row.end_at - row.start_at).total_seconds() / 3600, 8)
        self.assertEqual(self.quote(row)['requested_quantity'], '7.500000')
        row = self.approve_balance(row)
        self.account.refresh_from_db()
        result = balance(self.account)
        self.assertEqual((result['posted'], result['approved_commitments'], result['available']), ('10.000000', '7.500000', '2.500000'))
        self.assertEqual(row.pay_treatment_snapshot['classification'], 'PAID')
        self.terms.refresh_from_db()
        self.assertEqual(self.terms.rate_weekday, Decimal('50'))

    def test_insufficient_approval_rolls_back_staffing_classification_and_notice(self):
        self.open_account('1')
        self.assignment()
        row = self.leave()
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            with self.assertRaises(LeaveBalanceConflict):
                self.approve_balance(row)
        row.refresh_from_db()
        self.assertEqual((row.status, row.staffing_decisions, row.pay_treatment_snapshot), ('PENDING', [], {}))
        self.assertEqual(RosterActionAudit.objects.count(), 0)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count(), 0)
        self.assertEqual(callbacks, [])

    def test_stale_balance_request_policy_and_work_revision_require_review(self):
        self.open_account('100')
        row = self.leave()
        original = self.quote(row)['approval_token']
        post_adjustment(self.owner, self.account.pk, source_key='correction', source_version='1', expected_revision=1,
            amount='1', effective_at=self.now, reason='Certified fixture correction', source_reference='fixture')
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=original)
        token = self.quote(row)['approval_token']
        with override_settings(LEAVE_BALANCE_TEST_WORK_REVISION='changed-source'):
            with self.assertRaises(LeaveBalanceConflict):
                self.approve_balance(row, token=token)
        row.end_at += timedelta(minutes=1)
        row.save(update_fields=['end_at', 'updated_at'])
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=token)
        token = self.quote(row)['approval_token']
        configure_policy(self.owner, self.pharmacy, self.scope.account_code, expected_version=1,
            effective_from=self.opening_at.date(), effective_to=None, inputs={**self.inputs, 'charge_factor': '2'})
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=token)

    def test_membership_and_employment_evidence_are_rechecked(self):
        self.open_account()
        row = self.leave()
        token = self.quote(row)['approval_token']
        self.member.is_active = False
        self.member.save(update_fields=['is_active'])
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=token)
        self.member.is_active = True
        self.member.save(update_fields=['is_active'])
        self.terms.employment_type = 'CASUAL'
        self.terms.save(update_fields=['employment_type'])
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=token)

    def test_ambiguous_current_employment_evidence_cannot_use_a_previously_ready_token(self):
        self.open_account()
        row = self.leave()
        token = self.quote(row)['approval_token']
        self.engagement('CASUAL', self.day - timedelta(days=1))
        self.assertIsNone(self.quote(row)['approval_token'])
        with self.assertRaises(LeaveBalanceConflict):
            self.approve_balance(row, token=token)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())
        row.refresh_from_db()
        self.assertEqual((row.status, row.pay_treatment_snapshot), ('PENDING', {}))

    def test_http_scope_unknown_state_and_untrusted_quantity_are_not_bypassed(self):
        self.open_account()
        row = self.leave()
        foreign, _ = make_owner_with_pharmacy('Foreign balance reader')
        url = '/api/v1/workforce/leave-balances/'
        self.assertEqual(client_for(self.worker).get(url).data[0]['available'], '10.000000')
        self.assertEqual(client_for(foreign).get(url, {'pharmacy_id': self.pharmacy.pk}).data, [])
        self.assertEqual(client_for(self.owner).get(url, {'pharmacy_id': ''}).status_code, 400)
        decision = f'/api/v1/workforce/leave/{row.pk}/decision/'
        body = {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': 'forged', 'requested_quantity': '0'}
        self.assertEqual(client_for(self.owner).post(decision, body, format='json').status_code, 409)
        for actor in (self.worker, foreign):
            self.assertEqual(client_for(actor).post(decision, body, format='json').status_code, 403)
        body['balance_token'] = self.quote(row)['approval_token']
        self.assertEqual(client_for(self.owner).post(decision, body, format='json').status_code, 200)
        self.account.refresh_from_db()
        self.assertEqual(balance(self.account)['available'], '2.500000')

    def test_facts_are_append_only_and_reversal_is_a_single_linked_receipt(self):
        self.open_account()
        row = self.approve_balance(self.leave())
        entry = row.balance_entries.get(kind='COMMITMENT')
        for mutate in [lambda: entry.save(), lambda: entry.delete(),
                       lambda: LeaveBalanceEntry.objects.filter(pk=entry.pk).update(quantity=0),
                       lambda: LeaveBalanceEntry.objects.filter(pk=entry.pk).delete(),
                       lambda: LeaveBalancePolicy.objects.filter(pk=self.policy.pk).update(inputs={})]:
            with self.assertRaises(ValidationError):
                mutate()
        kwargs = {'source_key': 'authorized-reversal', 'source_version': '1', 'reason': 'Synthetic authorized event', 'source_reference': 'fixture'}
        reverse = reverse_entry(self.owner, entry.pk, **kwargs)
        self.assertEqual(reverse_entry(self.owner, entry.pk, **kwargs).pk, reverse.pk)
        with self.assertRaises(LeaveBalanceConflict):
            reverse_entry(self.owner, entry.pk, **{**kwargs, 'source_key': 'another-reversal'})
        self.account.refresh_from_db()
        self.assertEqual(balance(self.account)['available'], '10.000000')
        row.refresh_from_db()
        self.assertEqual(row.status, 'APPROVED', 'Balance correction does not invent approved-leave cancellation authority.')

    def test_void_unused_opening_returns_unknown_not_known_zero(self):
        self.open_account()
        opening = self.account.entries.get(kind='OPENING')
        reverse_entry(self.owner, opening.pk, source_key='void-opening', source_version='1', reason='Synthetic void', source_reference='fixture')
        self.account.refresh_from_db()
        value = balance(self.account)
        self.assertEqual(value['status'], 'UNINITIALIZED')
        self.assertIsNone(value['available'])

    def test_unconfigured_category_keeps_explicit_unknown_without_inventing_entitlement(self):
        row = self.leave('OTHER')
        self.assertEqual(self.quote(row)['status'], 'NOT_CONFIGURED')
        self.assertIsNone(self.quote(row)['requested_quantity'])


class LeaveBalanceAdminContracts(LeaveBalanceFixture, TestCase):
    """The resolved OTP admin must not offer a second leave-decision workflow."""

    def setUp(self):
        super().setUp()
        from django_otp import DEVICE_ID_SESSION_KEY
        from django_otp.plugins.otp_totp.models import TOTPDevice

        self.owner.is_staff = self.owner.is_superuser = True
        self.owner.save(update_fields=['is_staff', 'is_superuser'])
        self.open_account('1')
        self.row = self.leave()
        self.admin_client = Client(enforce_csrf_checks=True)
        self.admin_client.force_login(self.owner, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=self.owner, name='Administration', confirmed=True)
        session = self.admin_client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        self.change_url = reverse('otpadmin:workforce_workforceleaverequest_change', args=[self.row.pk])
        self.assertEqual(self.admin_client.get(self.change_url).status_code, 200)
        self.csrf = {'csrfmiddlewaretoken': self.admin_client.cookies['csrftoken'].value}

    def form_data(self):
        start, end = timezone.localtime(self.row.start_at), timezone.localtime(self.row.end_at)
        return {**self.csrf, 'pharmacy': self.pharmacy.pk, 'membership': self.member.pk,
                'user': self.worker.pk, 'slot_assignment': '', 'leave_type': 'ANNUAL',
                'start_at_0': start.date().isoformat(), 'start_at_1': start.time().isoformat(),
                'end_at_0': end.date().isoformat(), 'end_at_1': end.time().isoformat(),
                'status': 'APPROVED', 'note': '', 'manager_note': 'Synthetic attempted override',
                'staffing_decisions': '[]', 'decided_by': self.owner.pk,
                'decided_at_0': '', 'decided_at_1': '', 'legacy_leave': '', '_save': 'Save'}

    def assert_pending_without_commitment(self):
        self.row.refresh_from_db()
        self.assertEqual((self.row.status, self.row.staffing_decisions,
                          self.row.pay_treatment_snapshot), ('PENDING', [], {}))
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())

    def test_superuser_can_view_history_but_has_no_mutation_permissions_or_actions(self):
        from core.admin_site import otp_admin_site

        model_admin = otp_admin_site._registry[WorkforceLeaveRequest]
        request = RequestFactory().get(self.change_url)
        request.user = self.owner
        self.assertTrue(model_admin.has_view_permission(request, self.row))
        self.assertFalse(model_admin.has_add_permission(request))
        self.assertFalse(model_admin.has_change_permission(request, self.row))
        self.assertFalse(model_admin.has_delete_permission(request, self.row))
        self.assertEqual(model_admin.get_actions(request), {})
        self.assertTrue({field.name for field in WorkforceLeaveRequest._meta.fields}.issubset(
            model_admin.get_readonly_fields(request, self.row)))
        for route, args in [('changelist', []), ('history', [self.row.pk])]:
            response = self.admin_client.get(reverse(
                f'otpadmin:workforce_workforceleaverequest_{route}', args=args))
            self.assertEqual(response.status_code, 200)

    def test_existing_view_permission_allows_read_without_granting_change(self):
        from django.contrib.auth.models import Permission

        self.owner.is_superuser = False
        self.owner.save(update_fields=['is_superuser'])
        self.assertEqual(self.admin_client.get(self.change_url).status_code, 403)
        self.owner.user_permissions.add(Permission.objects.get(
            content_type__app_label='workforce', codename='view_workforceleaverequest'))
        self.assertEqual(self.admin_client.get(self.change_url).status_code, 200)
        self.assertEqual(self.admin_client.post(self.change_url, self.form_data()).status_code, 403)
        self.assert_pending_without_commitment()

    def test_actual_valid_csrf_admin_approval_is_rejected_and_canonical_decision_is_enforced(self):
        response = self.admin_client.post(self.change_url, self.form_data())
        self.row.refresh_from_db()
        observed = {'response_status': response.status_code, 'leave_status': self.row.status,
                    'pay_snapshot': self.row.pay_treatment_snapshot,
                    'commitments': LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count()}
        self.assertEqual(response.status_code, 403, observed)
        self.assert_pending_without_commitment()

        url = f'/api/v1/workforce/leave/{self.row.pk}/decision/'
        body = {'decision': 'APPROVED', 'staffing_decisions': [],
                'balance_token': self.quote(self.row)['approval_token']}
        self.assertEqual(client_for(self.owner).post(url, body, format='json').status_code, 409)
        self.assert_pending_without_commitment()
        post_adjustment(self.owner, self.account.pk, source_key='certified-admin-test-topup',
            source_version='1', expected_revision=1, amount='10', effective_at=self.now,
            reason='Synthetic certified correction', source_reference='fixture')
        body['balance_token'] = self.quote(self.row)['approval_token']
        response = client_for(self.owner).post(url, body, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.row.refresh_from_db()
        self.assertEqual((self.row.status, self.row.pay_treatment_snapshot['classification']),
                         ('APPROVED', 'PAID'))
        self.assertEqual(LeaveBalanceEntry.objects.get(kind='COMMITMENT').quantity, Decimal('-7.5'))

    def test_actual_admin_add_cannot_create_an_already_approved_leave(self):
        url = reverse('otpadmin:workforce_workforceleaverequest_add')
        response = self.admin_client.post(url, self.form_data())
        observed = {'response_status': response.status_code,
                    'leave_statuses': list(WorkforceLeaveRequest.objects.values_list('status', flat=True))}
        self.assertEqual(response.status_code, 403, observed)
        self.assertEqual(WorkforceLeaveRequest.objects.count(), 1)
        self.assert_pending_without_commitment()

    def test_actual_admin_delete_cannot_remove_leave_history(self):
        url = reverse('otpadmin:workforce_workforceleaverequest_delete', args=[self.row.pk])
        response = self.admin_client.post(url, {**self.csrf, 'post': 'yes'})
        self.assertEqual(response.status_code, 403)
        self.assert_pending_without_commitment()

    def test_actual_admin_bulk_delete_action_cannot_remove_leave_history(self):
        url = reverse('otpadmin:workforce_workforceleaverequest_changelist')
        response = self.admin_client.post(url, {**self.csrf, 'action': 'delete_selected',
            '_selected_action': [str(self.row.pk)], 'select_across': '0', 'index': '0', 'post': 'yes'})
        self.assertIn(response.status_code, (200, 302))
        self.assertTrue(WorkforceLeaveRequest.objects.filter(pk=self.row.pk).exists())
        self.assert_pending_without_commitment()
