"""Real HTTP certification without payroll; fixture entitlement rates stay synthetic."""
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from workforce.leave_administration_models import LeaveAdministratorGrant
from workforce.leave_authority import LEAVE_ADMIN_OPERATIONS, record_leave_administrator, standalone_leave_authority
from workforce.leave_balance_models import LeaveBalanceAccount, LeaveBalanceEntry, LeaveBalanceImport
from workforce.leave_balance_policy import LeaveBalanceConflict
from workforce.leave_balance_authorization import require_write_authority
from workforce.tests.test_leave_balances import LeaveBalanceFixture


ROOT = '/api/v1/workforce/leave-balance-administration/'


class LeaveAdministrationFixture(LeaveBalanceFixture):
    def setUp(self):
        super().setUp()
        self.enterContext(override_settings(LEAVE_BALANCE_AUTHORITY_ADAPTER=None))
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        self.admin_user = make_user('OTHER_STAFF')
        self.admin_member = Membership.objects.create(user=self.admin_user, pharmacy=self.pharmacy,
            role='ASSISTANT', employment_type='PART_TIME', status='ACCEPTED', is_active=True)

    def designate(self, *, enabled=True, version=0, key='designation', operations=None):
        return record_leave_administrator(self.owner, self.pharmacy, user_id=self.admin_user.pk,
            expected_version=version, enabled=enabled,
            operations=(operations or ['READ_BALANCES', 'IMPORT_OPENINGS', 'CORRECT_BALANCE']) if enabled else [],
            request_key=key, reason='Synthetic owner-certified designation')

    def opening_payload(self, amount='0'):
        return {'pharmacy_id': self.pharmacy.pk, 'rows': self.opening_rows(amount),
            'source_reference': 'Synthetic certified employee statement, 2026-12-01',
            'cutover_policy': 'Exact certified opening date; accrue later periods once.'}

    def import_payload(self, actor=None, amount='0'):
        actor = actor or self.owner
        payload = self.opening_payload(amount)
        preview = client_for(actor).post(ROOT + 'opening-preview/', payload, format='json')
        self.assertEqual(preview.status_code, 200, preview.data)
        return {**payload, 'batch_key': 'certified-openings', 'preview_hash': preview.data['preview_hash']}


class LeaveAdministrationContracts(LeaveAdministrationFixture, TestCase):
    def test_designated_writer_gets_scoped_account_choices_without_balance_quantities(self):
        self.open_account('10')
        self.designate(operations=['POST_ACCRUAL'])
        response = client_for(self.admin_user).get(ROOT, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['accounts'], [])
        self.assertEqual(response.data['account_choices'][0]['account_id'], self.account.pk)
        self.assertNotIn('posted', response.data['account_choices'][0])
        self.assertNotIn('available', response.data['account_choices'][0])
        self.assertEqual(client_for(self.admin_user).get(ROOT + f'accounts/{self.account.pk}/history/').status_code, 403)

    def test_current_designation_revision_does_not_depend_on_the_history_page(self):
        first = self.designate()
        second = self.designate(enabled=False, version=1, key='revoked-for-history')
        response = client_for(self.owner).get(ROOT, {'pharmacy_id': self.pharmacy.pk, 'before_grant_id': second.pk})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['administrator_history'][0]['id'], first.pk)
        current = next(row for row in response.data['administrator_current'] if row['user_id'] == self.admin_user.pk)
        self.assertEqual((current['version'], current['enabled']), (2, False))
        administrator = make_user('OTHER_STAFF')
        PharmacyAdmin.objects.create(user=administrator, pharmacy=self.pharmacy, is_active=True, admin_level='MANAGER')
        response = client_for(self.owner).get(ROOT, {'pharmacy_id': self.pharmacy.pk})
        self.assertIn(administrator.pk, [row['user_id'] for row in response.data['administrator_candidates']])

    def test_owner_certifies_known_zero_without_payroll_and_retains_exact_import_receipt(self):
        state = client_for(self.owner).get(ROOT, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(state.status_code, 200, state.data)
        self.assertEqual(state.data['capabilities'], sorted(LEAVE_ADMIN_OPERATIONS))
        unknown = next(row for row in state.data['accounts'] if row['membership_id'] == self.member.pk)
        self.assertEqual((unknown['status'], unknown['available']), ('UNINITIALIZED', None))
        payload = self.import_payload()
        first = client_for(self.owner).post(ROOT + 'opening-import/', payload, format='json')
        second = client_for(self.owner).post(ROOT + 'opening-import/', payload, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.data, first.data)
        self.assertEqual(LeaveBalanceImport.objects.count(), 1)
        self.assertEqual(LeaveBalanceEntry.objects.get().quantity, 0)
        self.assertEqual(first['Cache-Control'], 'no-store, private')
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)

    def test_roster_manager_superuser_worker_and_foreign_owner_do_not_gain_certification(self):
        PharmacyAdmin.objects.create(user=self.admin_user, pharmacy=self.pharmacy,
            is_active=True, admin_level='MANAGER')
        foreign, _ = make_owner_with_pharmacy('Foreign leave owner')
        superuser = make_user('OWNER', is_staff=True, is_superuser=True)
        for actor in (self.admin_user, self.worker, foreign, superuser):
            with self.subTest(actor=actor.pk):
                response = client_for(actor).post(ROOT + 'opening-preview/', self.opening_payload(), format='json')
                self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(LeaveBalanceAccount.objects.exists())

    def test_designation_has_explicit_capabilities_revocation_and_immutable_history(self):
        first = self.designate()
        self.assertEqual(self.designate().pk, first.pk)
        self.assertTrue(standalone_leave_authority(actor=self.admin_user, pharmacy=self.pharmacy,
            operation='IMPORT_OPENINGS')['allowed'])
        self.assertFalse(standalone_leave_authority(actor=self.admin_user, pharmacy=self.pharmacy,
            operation='CONFIGURE_POLICY')['allowed'])
        payload = self.import_payload(self.admin_user)
        second = self.designate(enabled=False, version=1, key='revoke')
        self.assertEqual(second.supersedes_id, first.pk)
        response = client_for(self.admin_user).post(ROOT + 'opening-import/', payload, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(LeaveAdministratorGrant.objects.count(), 2)
        with self.assertRaises(ValidationError):
            LeaveAdministratorGrant.objects.filter(pk=first.pk).update(enabled=False)
        self.assertFalse(LeaveBalanceEntry.objects.exists())

    def test_designated_actor_cannot_delegate_or_cross_pharmacy_and_membership_removal_revokes_access(self):
        self.designate()
        _, other = make_owner_with_pharmacy('Unrelated leave pharmacy')
        self.assertFalse(standalone_leave_authority(actor=self.admin_user, pharmacy=other,
            operation='IMPORT_OPENINGS')['allowed'])
        with self.assertRaises(PermissionDenied):
            record_leave_administrator(self.admin_user, self.pharmacy, user_id=self.worker.pk,
                expected_version=0, enabled=True, operations=['IMPORT_OPENINGS'],
                request_key='self-delegate', reason='Not owner-authorized')
        self.admin_member.is_active = False
        self.admin_member.save(update_fields=['is_active'])
        self.assertFalse(standalone_leave_authority(actor=self.admin_user, pharmacy=self.pharmacy,
            operation='IMPORT_OPENINGS')['allowed'])

    def test_changed_request_stale_revision_and_owner_change_do_not_reuse_a_grant(self):
        self.designate()
        with self.assertRaises(LeaveBalanceConflict):
            self.designate(operations=['READ_BALANCES'])
        with self.assertRaises(LeaveBalanceConflict):
            self.designate(key='stale-new-request')
        _, replacement = make_owner_with_pharmacy('New pharmacy owner')
        self.pharmacy.owner = replacement.owner
        self.pharmacy.save(update_fields=['owner'])
        self.assertFalse(standalone_leave_authority(actor=self.admin_user, pharmacy=self.pharmacy,
            operation='READ_BALANCES')['allowed'])

    def test_import_is_atomic_changed_replay_conflicts_and_raw_decimal_float_is_rejected(self):
        body = self.opening_payload('3.25')
        body['rows'].append({**body['rows'][0], 'membership_id': 999999})
        response = client_for(self.owner).post(ROOT + 'opening-preview/', body, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(LeaveBalanceAccount.objects.exists())
        payload = self.import_payload(amount='3.25')
        self.assertEqual(client_for(self.owner).post(ROOT + 'opening-import/', payload, format='json').status_code, 200)
        payload['rows'][0]['quantity'] = '4'
        self.assertEqual(client_for(self.owner).post(ROOT + 'opening-import/', payload, format='json').status_code, 409)
        body = self.opening_payload()
        body['rows'][0]['quantity'] = 0.5
        self.assertEqual(client_for(self.owner).post(ROOT + 'opening-preview/', body, format='json').status_code, 400)
        self.assertEqual(LeaveBalanceEntry.objects.count(), 1)

    def test_adjustment_replay_and_linked_reversal_keep_history_and_scope(self):
        self.open_account('10')
        body = {'pharmacy_id': self.pharmacy.pk, 'account_id': self.account.pk,
            'source_key': 'certified-correction', 'source_version': '1', 'expected_revision': 1,
            'amount': '2.5', 'effective_at': self.now.isoformat(), 'reason': 'Certified opening reconciliation',
            'source_reference': 'Synthetic employee record'}
        first = client_for(self.owner).post(ROOT + 'adjustments/', body, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(client_for(self.owner).post(ROOT + 'adjustments/', body, format='json').data, first.data)
        _, other = make_owner_with_pharmacy('Wrong posted scope')
        body['pharmacy_id'] = other.pk
        self.assertEqual(client_for(self.owner).post(ROOT + 'adjustments/', body, format='json').status_code, 403)
        reversal = {'pharmacy_id': self.pharmacy.pk, 'entry_id': first.data['entry_id'],
            'source_key': 'correction-reversal', 'source_version': '1', 'reason': 'Superseded certified statement',
            'source_reference': 'Synthetic revised record'}
        result = client_for(self.owner).post(ROOT + 'reversals/', reversal, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['reverses_id'], first.data['entry_id'])
        self.assertEqual(LeaveBalanceEntry.objects.count(), 3)

    def test_strict_api_and_private_export_do_not_adopt_unknown_fields_or_numeric_coercion(self):
        body = {'pharmacy_id': self.pharmacy.pk, 'user_id': self.admin_user.pk,
            'expected_version': 0, 'enabled': True, 'operations': ['READ_BALANCES'],
            'request_key': 'grant-api', 'reason': 'Owner designation'}
        for bad in ({**body, 'enabled': 'true'}, {**body, 'expected_version': False},
                    {**body, 'owner_override': True}):
            self.assertEqual(client_for(self.owner).post(ROOT + 'grants/', bad, format='json').status_code, 400)
        self.assertEqual(client_for(self.owner).post(ROOT + 'grants/', body, format='json').status_code, 200)
        self.open_account('10')
        response = client_for(self.admin_user).get(ROOT + 'export/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Cache-Control'], 'no-store, private')
        self.assertTrue(response.streaming)
        self.assertIn(b'10.000000', b''.join(response.streaming_content))
        self.assertEqual(client_for(self.worker).get(ROOT + 'export/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)

    def test_csv_formula_controls_and_complete_streamed_history_are_bounded(self):
        from workforce.leave_administration_api import _csv_cell
        from workforce.leave_balance_ledger import balance
        from workforce.leave_balance_posting import post_adjustment
        for value in (' =SUM(1,2)', '\t@SUM(1,2)', '\x01+cmd', '\r=cmd', '   -cmd'):
            self.assertTrue(_csv_cell(value).startswith("'"), value)
        for value in ('', '   ', '\t', '-1.25', '+1.25', '0.000000', 'ordinary reference'):
            self.assertEqual(_csv_cell(value), value)
        self.assertEqual(_csv_cell(None), '')
        self.open_account('10')
        for index in range(3):
            self.account.refresh_from_db()
            post_adjustment(self.owner, self.account.pk, source_key=f'adjust-{index}', source_version='1',
                expected_revision=self.account.revision, amount='1', effective_at=self.account.opening_as_of,
                reason='Synthetic correction', source_reference='Certified statement')
        self.account.refresh_from_db()
        page = balance(self.account, history=True, history_limit=2)
        self.assertEqual(len(page['history']), 2)
        self.assertTrue(page['history_has_more'])
        earlier = balance(self.account, history=True, history_before=page['history_before'], history_limit=2)
        self.assertEqual(len(earlier['history']), 2)
        self.assertFalse(earlier['history_has_more'])
        self.assertEqual(page['available'], '13.000000')
        response = client_for(self.owner).get(ROOT + 'export/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(len(b''.join(response.streaming_content).decode().splitlines()), 5)

    def test_stream_rechecks_a_revoked_designation_before_emitting_an_account(self):
        self.designate()
        self.open_account('10')
        response = client_for(self.admin_user).get(ROOT + 'export/', {'pharmacy_id': self.pharmacy.pk})
        stream = iter(response.streaming_content)
        self.assertIn(b'pharmacy_id', next(stream))
        self.designate(enabled=False, version=1, key='revoke-open-export')
        with self.assertRaises(PermissionDenied):
            next(stream)
