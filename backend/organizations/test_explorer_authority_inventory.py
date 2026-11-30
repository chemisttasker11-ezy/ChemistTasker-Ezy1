"""The legacy inventory exposes identifiers only and cannot become a remediation path."""
import json
from io import StringIO
from django.core.management import call_command, CommandError
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from organizations.models import Chain, Organization, PharmacyAdmin
from users.models import OrganizationMembership, User


class ExplorerAuthorityInventoryTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private inventory pharmacy')
        self.organization = Organization.objects.create(name='Private inventory organization')
        self.legacy = make_user('ORG_STAFF', first_name='Private Inventory Name')
        self.grant = PharmacyAdmin.objects.create(user=self.legacy, pharmacy=self.pharmacy,
            admin_level='MANAGER', is_active=False)
        self.organization_grant = OrganizationMembership.objects.create(user=self.legacy,
            organization=self.organization, role='REGION_ADMIN', region='Private Inventory Region')
        self.organization_grant.pharmacies.add(self.pharmacy)
        User.objects.filter(pk=self.legacy.pk).update(role='EXPLORER', is_staff=True, is_superuser=True)
        self.ordinary = make_user('EXPLORER')

    def report(self, **options):
        output = StringIO()
        call_command('report_explorer_authority', stdout=output, **options)
        return json.loads(output.getvalue()), output.getvalue()

    def test_reads_all_retained_scopes_without_identity_text_or_writes(self):
        before = (User.objects.values().get(pk=self.legacy.pk), PharmacyAdmin.objects.values().get(pk=self.grant.pk),
                  OrganizationMembership.objects.values().get(pk=self.organization_grant.pk))
        with CaptureQueriesContext(connection) as captured:
            report, text = self.report()
        self.assertTrue(report['read_only'])
        self.assertEqual(report['total_matching_accounts'], 1)
        row = report['accounts'][0]
        self.assertEqual(row['user_id'], self.legacy.pk)
        self.assertFalse(row['runtime_authority_allowed'])
        self.assertEqual(row['organization_grants'][0]['pharmacy_ids'], [self.pharmacy.pk])
        self.assertFalse(row['pharmacy_grants'][0]['is_active'])
        for value in (self.legacy.email, 'Private Inventory Name', self.organization.name, self.pharmacy.name, 'Private Inventory Region'):
            self.assertNotIn(value, text)
        self.assertTrue(captured.captured_queries)
        self.assertTrue(all(query['sql'].lstrip().upper().startswith('SELECT') for query in captured.captured_queries))
        self.assertEqual(before, (User.objects.values().get(pk=self.legacy.pk), PharmacyAdmin.objects.values().get(pk=self.grant.pk),
            OrganizationMembership.objects.values().get(pk=self.organization_grant.pk)))

    def test_owner_only_residue_is_included_and_pagination_is_stable(self):
        chain = Chain.objects.create(name='Private chain', owner=self.pharmacy.owner)
        User.objects.filter(pk=self.owner.pk).update(role='EXPLORER')
        report, _ = self.report(limit=1)
        self.assertEqual(report['total_matching_accounts'], 2)
        first = report['accounts'][0]
        self.assertEqual(first['owned_pharmacy_ids'], [self.pharmacy.pk])
        self.assertEqual(first['owned_chain_ids'], [chain.pk])
        second, _ = self.report(limit=1, after_user_id=report['next_after_user_id'])
        self.assertEqual([row['user_id'] for row in second['accounts']], [self.legacy.pk])
        self.assertIsNone(second['next_after_user_id'])
        scoped, _ = self.report(user_id=self.ordinary.pk)
        self.assertEqual(scoped['accounts'], [])

    def test_invalid_limits_and_absent_write_mode_fail_without_changes(self):
        for options in ({'limit': 0}, {'limit': 1001}, {'after_user_id': -1}, {'user_id': 0}):
            with self.subTest(options=options), self.assertRaises(CommandError):
                self.report(**options)
        with self.assertRaises(CommandError):
            call_command('report_explorer_authority', '--apply', stdout=StringIO())
