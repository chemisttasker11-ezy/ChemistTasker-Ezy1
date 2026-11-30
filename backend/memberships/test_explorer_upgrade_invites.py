"""GM-24-Q27/decision31: direct invite, explicit consent, current scope and retry."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from unittest import skipUnless
from queue import Queue
from threading import Barrier, Thread

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.explorer_upgrade import ExplorerUpgradeConsent
from memberships.invites import activate_first_password_invites
from memberships.models import Membership
from memberships.serializers import MembershipSerializer
from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding
from organizations.models import Organization, PharmacyAdmin
from users.models import OrganizationMembership
from shifts.models import Shift


class ExplorerStaffInvitationTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.explorer = make_user('EXPLORER', mobile_number='0412345678')
        self.profile = ExplorerOnboarding.objects.create(user=self.explorer, resume='cv/synthetic.pdf', short_bio='Starting in pharmacy')
        self.client = client_for(self.explorer)

    def invite(self, **values):
        payload = {'pharmacy': self.pharmacy.pk, 'email': self.explorer.email,
                   'role': 'ASSISTANT', 'employment_type': 'CASUAL', **values}
        with self.captureOnCommitCallbacks(execute=False):
            response = client_for(self.owner).post('/api/v1/memberships/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.member = Membership.objects.get(user=self.explorer, pharmacy=self.pharmacy)
        self.receipt = ExplorerUpgradeConsent.objects.get(membership=self.member, invited_at=self.member.direct_invited_at)
        return response

    def accept(self, payload=None):
        if payload is None:
            payload = {'accept_upgrade': True, 'upgrade_consent_token': str(self.receipt.token)}
        with self.captureOnCommitCallbacks(execute=False):
            return self.client.post(f'/api/v1/my-memberships/{self.member.pk}/accept/', payload, format='json')

    def assert_unchanged(self):
        self.explorer.refresh_from_db(); self.member.refresh_from_db(); self.receipt.refresh_from_db()
        self.assertEqual(self.explorer.role, 'EXPLORER')
        self.assertEqual(self.member.status, 'PENDING')
        self.assertFalse(self.member.is_active)
        self.assertIsNone(self.receipt.accepted_at)
        self.assertFalse(OtherStaffOnboarding.objects.filter(user=self.explorer).exists())

    def test_inviter_cannot_activate_upgrade_and_password_setup_cannot_accept_it(self):
        response = self.invite(activate_immediately=True)
        self.assert_unchanged()
        self.assertIsNone(response.data['explorer_upgrade']['token'])
        self.assertIsNone(response.data['explorer_connection'])
        self.assertIn('administrator', response.data['explorer_upgrade']['notice'])
        activate_first_password_invites(self.explorer)
        self.assert_unchanged()

    def test_explicit_versioned_consent_is_required_and_wrong_account_denied(self):
        self.invite()
        for payload in ({}, {'accept_upgrade': False}, {'accept_upgrade': 'true', 'upgrade_consent_token': str(self.receipt.token)},
                        {'accept_upgrade': True, 'upgrade_consent_token': 'other-version'}):
            self.assertEqual(self.accept(payload).status_code, 400)
            self.assert_unchanged()
        other = client_for(make_user('EXPLORER'))
        self.assertEqual(other.post(f'/api/v1/my-memberships/{self.member.pk}/accept/', {}, format='json').status_code, 404)
        own = self.client.get('/api/v1/my-memberships/').json()
        row = (own if isinstance(own, list) else own['results'])[0]
        self.assertEqual(row['explorer_upgrade']['token'], str(self.receipt.token))

    def test_acceptance_uses_canonical_upgrade_preserves_cv_and_is_idempotent(self):
        self.invite()
        self.assertEqual(self.accept().status_code, 200)
        self.explorer.refresh_from_db(); self.member.refresh_from_db(); self.receipt.refresh_from_db()
        self.assertEqual(self.explorer.role, 'OTHER_STAFF')
        self.assertTrue(self.member.is_active)
        profile = OtherStaffOnboarding.objects.get(user=self.explorer)
        self.assertEqual(profile.resume.name, self.profile.resume.name)
        self.assertEqual(profile.role_type, 'ASSISTANT')
        self.assertFalse(profile.verified)
        self.assertFalse(PharmacyAdmin.objects.filter(user=self.explorer).exists())
        accepted_at = self.receipt.accepted_at
        self.assertEqual(self.accept().status_code, 200)
        self.receipt.refresh_from_db()
        self.assertEqual(self.receipt.accepted_at, accepted_at)
        self.assertEqual(ExplorerUpgradeConsent.objects.count(), 1)

    def test_expired_and_fourth_membership_never_partially_upgrade(self):
        self.invite()
        for _ in range(3):
            _, pharmacy = make_owner_with_pharmacy()
            Membership.objects.create(user=self.explorer, pharmacy=pharmacy, role='CONTACT', employment_type='CASUAL')
        self.assertEqual(self.accept().status_code, 400)
        self.assert_unchanged()
        Membership.objects.exclude(pk=self.member.pk).filter(user=self.explorer).delete()
        Membership.objects.filter(pk=self.member.pk).update(direct_invited_at=timezone.now() - timedelta(days=8))
        self.assertEqual(self.accept().status_code, 410)
        self.assert_unchanged()

    def test_upgrade_failure_rolls_back_role_profile_receipt_and_membership(self):
        self.invite()
        with patch.object(Membership, 'save', side_effect=RuntimeError('simulated interrupted acceptance')):
            with self.assertRaisesMessage(RuntimeError, 'simulated interrupted acceptance'):
                self.accept()
        self.assert_unchanged()
        self.assertEqual(self.accept().status_code, 200)

    def test_reissued_invitation_does_not_accept_an_old_consent(self):
        self.invite()
        old_token = str(self.receipt.token)
        Membership.objects.filter(pk=self.member.pk).update(direct_invited_at=timezone.now() - timedelta(days=8))
        self.invite(role='TECHNICIAN')
        self.assertEqual(ExplorerUpgradeConsent.objects.count(), 2)
        self.assertEqual(self.accept({'accept_upgrade': True, 'upgrade_consent_token': old_token}).status_code, 400)
        self.assert_unchanged()

    def test_contact_and_cv_only_revealed_to_current_connection_managers_after_consent(self):
        self.invite()
        def projection(actor):
            request = SimpleNamespace(user=actor, build_absolute_uri=lambda url: f'https://example.test{url}')
            return MembershipSerializer(self.member, context={'request': request}).data['explorer_connection']
        self.assertIsNone(projection(self.owner))
        self.assertEqual(self.accept().status_code, 200)
        self.member.refresh_from_db()
        profile = projection(self.owner)
        self.assertEqual(profile['email'], self.explorer.email)
        self.assertEqual(profile['mobile_number'], '0412345678')
        self.assertIn('synthetic.pdf', profile['resume'])
        self.assertIsNone(projection(make_user('OWNER')))
        Membership.objects.filter(pk=self.member.pk).update(is_active=False, status='LEFT')
        self.member.refresh_from_db()
        self.assertIsNone(projection(self.owner))

    def test_revoked_inviter_permission_prevents_upgrade(self):
        self.invite()
        _, other = make_owner_with_pharmacy()
        type(self.pharmacy).objects.filter(pk=self.pharmacy.pk).update(owner=other.owner)
        self.assertEqual(self.accept().status_code, 400)
        self.assert_unchanged()

    def test_deactivated_inviter_cannot_authorize_upgrade_through_owner_shortcut(self):
        self.invite()
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        self.assertEqual(self.accept().status_code, 400)
        self.assert_unchanged()

    def test_legacy_admin_assignment_at_another_pharmacy_added_after_invitation_cannot_revive(self):
        self.invite()
        _, pharmacy = make_owner_with_pharmacy()
        assignment = PharmacyAdmin.objects.create(user=make_user('PHARMACIST'), pharmacy=pharmacy, admin_level='MANAGER')
        PharmacyAdmin.objects.filter(pk=assignment.pk).update(user=self.explorer)
        before = PharmacyAdmin.objects.values().get(pk=assignment.pk)
        self.assertEqual(self.accept().status_code, 400)
        self.assert_unchanged()
        self.assertEqual(PharmacyAdmin.objects.values().get(pk=assignment.pk), before)

    def test_legacy_organization_assignment_after_invitation_cannot_revive(self):
        self.invite()
        organization = Organization.objects.create(name='Synthetic organization')
        membership = OrganizationMembership.objects.create(user=make_user('OWNER'), organization=organization,
                                                             role='ORG_ADMIN', admin_level='MANAGER')
        OrganizationMembership.objects.filter(pk=membership.pk).update(user=self.explorer)
        before = OrganizationMembership.objects.values().get(pk=membership.pk)
        self.assertEqual(self.accept().status_code, 400)
        self.assert_unchanged()
        self.assertEqual(OrganizationMembership.objects.values().get(pk=membership.pk), before)

    def test_legacy_explorer_admin_rows_are_unchanged_by_upgrade_invitation(self):
        assignment = PharmacyAdmin.objects.create(user=make_user('PHARMACIST'), pharmacy=self.pharmacy, admin_level='MANAGER')
        PharmacyAdmin.objects.filter(pk=assignment.pk).update(user=self.explorer)
        before = PharmacyAdmin.objects.values().get(pk=assignment.pk)
        response = client_for(self.owner).post('/api/v1/memberships/', {
            'pharmacy': self.pharmacy.pk, 'email': self.explorer.email, 'role': 'ASSISTANT', 'employment_type': 'CASUAL',
        }, format='json')
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(PharmacyAdmin.objects.values().get(pk=assignment.pk), before)
        self.assertFalse(ExplorerUpgradeConsent.objects.exists())

    def test_legacy_membership_does_not_give_explorer_community_shift_access(self):
        Membership.objects.create(user=self.explorer, pharmacy=self.pharmacy, role='CONTACT', employment_type='CASUAL')
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='EXPLORER',
                             employment_type='FULL_TIME', visibility='FULL_PART_TIME', min_hourly_rate=30, max_hourly_rate=35)
        response = self.client.get('/api/v1/community-shifts/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data if isinstance(data, list) else data['results'], [])
        self.assertEqual(self.client.get(f'/api/v1/community-shifts/{shift.pk}/').status_code, 404)
        self.assertEqual(self.client.post(f'/api/v1/community-shifts/{shift.pk}/claim-shift/', {}, format='json').status_code, 403)
        self.assertFalse(shift.offers.exists())
        self.assertFalse(shift.slot_assignments.exists())

    def test_upgrade_receipt_survives_membership_removal(self):
        self.invite(); self.accept()
        self.member.delete()
        self.receipt.refresh_from_db()
        self.assertIsNone(self.receipt.membership_id)
        self.assertIsNotNone(self.receipt.accepted_at)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL user/consent row locks')
class ConcurrentExplorerAcceptanceTests(TransactionTestCase):
    def test_duplicate_requests_commit_one_role_transition_and_one_consent(self):
        owner, pharmacy = make_owner_with_pharmacy()
        user = make_user('EXPLORER')
        with patch('memberships.invites.async_task'), patch('memberships.invites.notify_upgrade_inviter'):
            response = client_for(owner).post('/api/v1/memberships/', {
                'pharmacy': pharmacy.pk, 'email': user.email, 'role': 'ASSISTANT', 'employment_type': 'CASUAL',
            }, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        receipt = ExplorerUpgradeConsent.objects.get(subject_reference=user.pk)
        ready, results = Barrier(2), Queue()
        def accept():
            close_old_connections()
            try:
                ready.wait(timeout=10)
                results.put(client_for(user).post(f'/api/v1/my-memberships/{receipt.membership_id}/accept/', {
                    'accept_upgrade': True, 'upgrade_consent_token': str(receipt.token),
                }, format='json').status_code)
            except Exception as exc:
                results.put(exc)
            finally:
                close_old_connections()
        with patch('memberships.views._notify_membership_response') as notified:
            threads = [Thread(target=accept) for _ in range(2)]
            for thread in threads: thread.start()
            for thread in threads: thread.join(timeout=15)
            self.assertFalse(any(thread.is_alive() for thread in threads))
            self.assertEqual([results.get_nowait() for _ in threads], [200, 200])
            self.assertEqual(notified.call_count, 1)
        user.refresh_from_db(); receipt.refresh_from_db()
        self.assertEqual(user.role, 'OTHER_STAFF')
        self.assertIsNotNone(receipt.accepted_at)
        self.assertEqual(OtherStaffOnboarding.objects.filter(user=user).count(), 1)
