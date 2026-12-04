"""GM-24-Q22/Q23: tokens never widen an audience or reveal member-only data."""
from datetime import date, time, timedelta

from django.contrib.auth.models import AnonymousUser
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import Chain, Organization, Pharmacy
from shifts.models import Shift, ShiftSlot
from shifts.shared_access import shared_shift_visible_to_user


class SharedShiftAudienceTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private pharmacy')
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.worker = make_user('PHARMACIST')
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='FULL_PART_TIME', fixed_rate=80)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=date.today() + timedelta(days=7),
                                             start_time=time(9), end_time=time(17), rate=80)
        self.url = f'/api/v1/view-shared-shift/?token={self.shift.share_token}'

    def member(self, user=None, pharmacy=None, **values):
        return Membership.objects.create(user=user or self.worker, pharmacy=pharmacy or self.pharmacy,
            role='PHARMACIST', employment_type=values.pop('employment_type', 'FULL_TIME'),
            status=values.pop('status', Membership.Status.ACCEPTED), is_active=values.pop('is_active', True), **values)

    def test_anonymous_private_link_requests_sign_in_without_details(self):
        response = client_for().get(self.url)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data['code'], 'shared_shift_login_required')
        self.assertNotIn('id', response.data)
        self.assertNotIn('Private pharmacy', str(response.data))
        self.assertIn('no-store', response['Cache-Control'])

    def test_current_membership_status_is_rechecked_on_each_request(self):
        membership = self.member(status=Membership.Status.PENDING, is_active=False)
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 404)
        membership.status, membership.is_active = Membership.Status.ACCEPTED, True
        membership.save(update_fields=['status', 'is_active'])
        allowed = client_for(self.worker).get(self.url)
        self.assertEqual(allowed.status_code, 200, allowed.data)
        # Passing request identity also applies the existing M4 own-staff pay restriction.
        self.assertFalse(allowed.data['published_rates_visible'])
        self.assertNotIn('fixed_rate', allowed.data)
        self.assertNotIn('rate', allowed.data['slots'][0])
        membership.is_active = False
        membership.save(update_fields=['is_active'])
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 404)
        self.assertEqual(client_for(make_user('PHARMACIST')).get(self.url).status_code, 404)

    def test_public_sharing_is_free_but_internal_and_hidden_rows_are_never_shared(self):
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        self.assertEqual(client_for().get(self.url).status_code, 200)
        self.assertTrue(shared_shift_visible_to_user(self.shift, AnonymousUser()))
        for field, value in [('public_hidden_at', timezone.now()), ('is_roster_container', True)]:
            with self.subTest(field=field):
                Shift.objects.filter(pk=self.shift.pk).update(**{field: value})
                self.assertFalse(shared_shift_visible_to_user(self.shift, self.owner))
                self.assertEqual(client_for().get(self.url).status_code, 404)
                Shift.objects.filter(pk=self.shift.pk).update(**{field: None if field == 'public_hidden_at' else False})
        self.slot.unpublished_at = timezone.now()
        self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(client_for(self.owner).get(self.url).status_code, 404)

    def test_withdrawn_post_revokes_sharing_for_every_audience_including_manager(self):
        self.member()
        for audience in ('FULL_PART_TIME', 'PLATFORM'):
            Shift.objects.filter(pk=self.shift.pk).update(visibility=audience, withdrawn_at=timezone.now())
            for viewer in (None, self.worker, self.owner):
                with self.subTest(audience=audience, viewer=getattr(viewer, 'pk', None)):
                    self.assertFalse(shared_shift_visible_to_user(self.shift, viewer or AnonymousUser()))
                    self.assertEqual(client_for(viewer).get(self.url).status_code, 404)

    def test_dedicated_link_is_only_for_its_current_worker_and_manager(self):
        self.shift.visibility, self.shift.dedicated_user = 'PLATFORM', self.worker
        self.shift.save(update_fields=['visibility', 'dedicated_user'])
        self.member(user=make_user('PHARMACIST'))
        for viewer, expected in [(None, 403), (self.worker, 200), (self.owner, 200), (make_user(), 404)]:
            with self.subTest(viewer=getattr(viewer, 'pk', None)):
                self.assertEqual(client_for(viewer).get(self.url).status_code, expected)
        Shift.objects.filter(pk=self.shift.pk).update(dedicated_user=make_user('PHARMACIST'))
        self.assertFalse(shared_shift_visible_to_user(self.shift, self.worker))

    def test_explorer_legacy_membership_cannot_open_community_link_even_if_dedicated(self):
        explorer = make_user('EXPLORER')
        self.member(explorer)
        Shift.objects.filter(pk=self.shift.pk).update(role_needed='EXPLORER', dedicated_user=explorer)
        self.assertEqual(client_for(explorer).get(self.url).status_code, 404)

    def test_inactive_or_deleted_actor_and_unknown_audience_fail_closed(self):
        for field, value in [('is_active', False), ('deleted_at', timezone.now())]:
            with self.subTest(field=field):
                setattr(self.owner, field, value)
                self.assertFalse(shared_shift_visible_to_user(self.shift, self.owner))
                setattr(self.owner, field, True if field == 'is_active' else None)
        Shift.objects.filter(pk=self.shift.pk).update(visibility='INVALID')
        self.assertEqual(client_for(self.owner).get(self.url).status_code, 404)

    def test_cumulative_owner_and_organization_audiences_use_current_membership(self):
        same_owner = Pharmacy.objects.create(name='Same owner', owner=self.pharmacy.owner)
        chain = Chain.objects.create(name='Active chain', owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, same_owner)
        membership = self.member(pharmacy=same_owner)
        Shift.objects.filter(pk=self.shift.pk).update(visibility='OWNER_CHAIN')
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 200)
        organization = Organization.objects.create(name='Shared organization')
        _, different_owner = make_owner_with_pharmacy()
        Pharmacy.objects.filter(pk__in=[self.pharmacy.pk, different_owner.pk]).update(organization=organization)
        membership.pharmacy = different_owner
        membership.save(update_fields=['pharmacy'])
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 404)
        Shift.objects.filter(pk=self.shift.pk).update(visibility='ORG_CHAIN')
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 200)
        Pharmacy.objects.filter(pk=different_owner.pk).update(organization=None)
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 404)

    def test_share_projection_does_not_disclose_internal_identity_or_documents(self):
        self.pharmacy.sops = 'private/sop.pdf'
        self.pharmacy.save(update_fields=['sops'])
        response = client_for(self.owner).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse({'created_by', 'dedicated_user', 'slot_assignments', 'payment_options'} & response.data.keys())
        self.assertFalse({'email', 'owner', 'sops', 'abn', 'organization'} & response.data['pharmacy_detail'].keys())

    def test_management_handoff_is_bound_to_this_pharmacy_and_current_authority(self):
        from organizations.models import PharmacyAdmin
        from users.models import OrganizationMembership
        Shift.objects.filter(pk=self.shift.pk).update(visibility='PLATFORM')
        unrelated_owner, other = make_owner_with_pharmacy()
        manager = make_user('PHARMACY_MANAGER')
        unrelated_org = make_user('ORG_ADMIN')
        for viewer in [None, self.worker, unrelated_owner, manager, unrelated_org]:
            response = client_for(viewer).get(self.url)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertIsNone(response.data['management_context'])
        response = client_for(self.owner).get(self.url)
        self.assertEqual(response.data['management_context'], {'pharmacy_id': self.pharmacy.pk, 'persona': 'owner'})
        PharmacyAdmin.objects.create(user=manager, pharmacy=other, admin_level='ROSTER_MANAGER')
        self.assertIsNone(client_for(manager).get(self.url).data['management_context'])
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level='ROSTER_MANAGER')
        self.assertEqual(client_for(manager).get(self.url).data['management_context'], {'pharmacy_id': self.pharmacy.pk, 'persona': 'admin'})
        assignment.is_active = False; assignment.save(update_fields=['is_active'])
        self.assertIsNone(client_for(manager).get(self.url).data['management_context'])
        org = Organization.objects.create(name='Target organization')
        self.pharmacy.organization = org; self.pharmacy.save(update_fields=['organization'])
        membership = OrganizationMembership.objects.create(user=unrelated_org, organization=org, role='ORG_ADMIN')
        self.assertEqual(client_for(unrelated_org).get(self.url).data['management_context'], {'pharmacy_id': self.pharmacy.pk, 'persona': 'organization'})
        membership.delete()
        self.assertIsNone(client_for(unrelated_org).get(self.url).data['management_context'])

    def test_legacy_explorer_admin_row_never_returns_a_manager_handoff(self):
        from organizations.models import PharmacyAdmin
        Shift.objects.filter(pk=self.shift.pk).update(visibility='PLATFORM', role_needed='EXPLORER')
        explorer = make_user('EXPLORER')
        PharmacyAdmin.objects.bulk_create([PharmacyAdmin(user=explorer, pharmacy=self.pharmacy, admin_level='ROSTER_MANAGER')])
        response = client_for(explorer).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(response.data['management_context'])
        self.assertEqual(PharmacyAdmin.objects.filter(user=explorer).count(), 1)
