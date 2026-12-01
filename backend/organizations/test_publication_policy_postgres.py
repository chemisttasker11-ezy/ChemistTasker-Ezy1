"""Real PostgreSQL contention controls for current publication authority."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest import skipUnless

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization, Pharmacy, PharmacyProprietor
from organizations.regional_escalation import set_organization_policy
from organizations.test_publication_policy import verified_proprietor
from shifts.models import Shift, ShiftSlot
from users.models import OrganizationMembership


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
class PublicationPolicyPostgresTests(TransactionTestCase):
    def setUp(self):
        self.assertEqual(connection.vendor, 'postgresql', 'Run the publication race controls on PostgreSQL.')
        self.owner, self.pharmacy = make_owner_with_pharmacy('Publication race controls')
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        self.day = timezone.localdate() + timedelta(days=7)
        self.proprietor = verified_proprietor(self.pharmacy, self.owner)

    def threaded_post(self):
        close_old_connections()
        try:
            return client_for(type(self.owner).objects.get(pk=self.owner.pk)).post('/api/v1/shifts/', {
                'pharmacy': self.pharmacy.pk, 'role_needed': 'PHARMACIST', 'employment_type': 'LOCUM',
                'visibility': 'PLATFORM', 'rate_type': 'FIXED', 'fixed_rate': '80.00',
                'slots': [{'date': str(self.day), 'start_time': '09:00', 'end_time': '17:00', 'rate': '80.00'}],
            }, format='json').status_code
        finally:
            close_old_connections()

    def test_inflight_provider_revocation_refuses_contention_then_current_invalid_record(self):
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                record = PharmacyProprietor.objects.select_for_update().get(pk=self.proprietor.pk)
                record.ahpra_registration_status = 'Suspended'
                record.ahpra_verified = False
                record.save(update_fields=['ahpra_registration_status', 'ahpra_verified'])
                self.assertEqual(executor.submit(self.threaded_post).result(timeout=10), 409)
                self.assertFalse(Shift.objects.exists())
            self.assertEqual(executor.submit(self.threaded_post).result(timeout=10), 400)
            self.assertFalse(Shift.objects.exists())
            record.ahpra_registration_status = 'Registered'
            record.ahpra_verified = True
            record.save(update_fields=['ahpra_registration_status', 'ahpra_verified'])
            self.assertEqual(executor.submit(self.threaded_post).result(timeout=10), 201)
            self.assertEqual(Shift.objects.count(), 1)

    def test_nominee_replacement_cannot_reuse_the_pre_wait_verified_identity(self):
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                Pharmacy.objects.select_for_update(no_key=True).get(pk=self.pharmacy.pk)
                self.proprietor.delete()
                replacement = verified_proprietor(self.pharmacy, self.owner, first_name='Replacement', confirmed_at=None)
                self.assertEqual(executor.submit(self.threaded_post).result(timeout=10), 409)
            self.assertEqual(executor.submit(self.threaded_post).result(timeout=10), 400)
            self.assertEqual(PharmacyProprietor.objects.get(pharmacy=self.pharmacy).pk, replacement.pk)
            self.assertFalse(Shift.objects.exists())

    def region_shift(self):
        org = Organization.objects.create(name='Region race', regional_escalation_enabled=True, regional_escalation_revision=1)
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=['organization'])
        admin = make_user('ORG_ADMIN')
        membership = OrganizationMembership.objects.create(user=admin, organization=org, role='REGION_ADMIN', region='north')
        membership.pharmacies.add(self.pharmacy)
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='ASSISTANT',
            employment_type='CASUAL', visibility='LOCUM_CASUAL', escalation_region='north')
        ShiftSlot.objects.create(shift=shift, date=self.day, start_time='09:00', end_time='17:00')
        return org, shift

    def threaded_escalation(self, shift_id, barrier=None):
        close_old_connections()
        try:
            if barrier: barrier.wait(timeout=10)
            return client_for(type(self.owner).objects.get(pk=self.owner.pk)).post(
                f'/api/v1/shifts/{shift_id}/escalate/', {'target_visibility': 'REGION'}, format='json').status_code
        finally:
            close_old_connections()

    def test_region_switch_change_inflight_blocks_stale_escalation(self):
        org, shift = self.region_shift()
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                current = Organization.objects.select_for_update(no_key=True).get(pk=org.pk)
                current.regional_escalation_enabled = False
                current.regional_escalation_revision += 1
                current.save(update_fields=['regional_escalation_enabled', 'regional_escalation_revision'])
                self.assertEqual(executor.submit(self.threaded_escalation, shift.pk).result(timeout=10), 409)
            self.assertEqual(executor.submit(self.threaded_escalation, shift.pk).result(timeout=10), 400)
            shift.refresh_from_db()
            self.assertEqual(shift.visibility, 'LOCUM_CASUAL')

    def test_two_stale_escalations_make_one_transition_without_skipping_region(self):
        _, shift = self.region_shift()
        barrier = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = [executor.submit(self.threaded_escalation, shift.pk, barrier) for _ in range(2)]
            self.assertEqual(sorted(result.result(timeout=15) for result in results), [200, 400])
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'REGION')
        self.assertIsNotNone(shift.escalate_to_region)
        self.assertIsNone(shift.escalate_to_org_chain)
        self.assertIsNone(shift.escalate_to_platform)
