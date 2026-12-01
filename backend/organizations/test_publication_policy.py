"""Owner-approved publication policy through real routes and audience services."""
from datetime import timedelta
from unittest.mock import patch
import uuid

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member, make_user
from organizations.models import Chain, Organization, PharmacyProprietor
from organizations.proprietor_publication import ProprietorPublicationRequired, publication_status
from organizations.regional_escalation import set_organization_policy
from shifts.escalation import allowed_tiers, auto_escalate_due_shifts, escalate_shift
from shifts.models import Shift, ShiftSlot
from shifts.selectors import community_membership_q
from users.models import OrganizationMembership


def current_staff(pharmacy):
    user, membership = make_staff_member(pharmacy)
    membership.employment_type = 'FULL_TIME'
    membership.save(update_fields=['employment_type'])
    return user, membership


def verified_proprietor(pharmacy, owner, **changes):
    values = dict(nominated_by=owner, first_name='Synthetic', last_name='Proprietor',
        mobile_number='0400000000', ahpra_number='PHA0000000001', confirmed_at=timezone.now(),
        ahpra_verified=True, ahpra_registration_type='General', ahpra_registration_status='Registered',
        ahpra_expiry_date=timezone.localdate() + timedelta(days=180))
    values.update(changes)
    return PharmacyProprietor.objects.create(pharmacy=pharmacy, **values)


class PublicationFixture(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Publication controls')
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        self.client = client_for(self.owner)
        self.day = timezone.localdate() + timedelta(days=7)

    def payload(self, **changes):
        result = dict(pharmacy=self.pharmacy.pk, role_needed='PHARMACIST', employment_type='LOCUM',
            visibility='PLATFORM', rate_type='FIXED', fixed_rate='80.00',
            slots=[dict(date=str(self.day), start_time='09:00', end_time='17:00', rate='80.00')])
        result.update(changes)
        return result

    def post(self, **changes):
        return self.client.post('/api/v1/shifts/', self.payload(**changes), format='json')

    def shift(self, **changes):
        fields = dict(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                      employment_type='LOCUM', visibility='LOCUM_CASUAL', rate_type='FIXED', fixed_rate=80)
        fields.update(changes)
        if fields['role_needed'] != 'PHARMACIST':
            fields['rate_type'] = fields['fixed_rate'] = None
        shift = Shift.objects.create(**fields)
        ShiftSlot.objects.create(shift=shift, date=self.day, start_time='09:00', end_time='17:00', rate=80)
        return shift


class ProprietorPublicationTests(PublicationFixture):
    def test_public_pharmacist_requires_current_nomination_and_creates_nothing(self):
        response = self.post()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'PROPRIETOR_VERIFICATION_REQUIRED')
        self.assertEqual(response.data['proprietor_state'], 'MISSING')
        self.assertFalse(Shift.objects.exists())

    def test_current_sms_and_registration_are_both_required(self):
        record = verified_proprietor(self.pharmacy, self.owner)
        for changes, state in [({'confirmed_at': None}, 'PENDING'),
            ({'ahpra_verified': False}, 'PENDING'),
            ({'ahpra_expiry_date': self.day - timedelta(days=9)}, 'EXPIRED'),
            ({'ahpra_registration_status': 'Suspended'}, 'REVOKED'),
            ({'ahpra_verified': False, 'ahpra_verification_note': 'Rejected: contradictory registration'}, 'REJECTED')]:
            with self.subTest(state=state, changes=changes):
                original = {key: getattr(record, key) for key in changes}
                for key, value in changes.items(): setattr(record, key, value)
                record.save()
                response = self.post()
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(response.data['proprietor_state'], state)
                self.assertFalse(Shift.objects.exists())
                for key, value in original.items(): setattr(record, key, value)
                record.save()
        response = self.post()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(Shift.objects.count(), 1)

    def test_internal_and_other_roles_are_not_subject_to_proprietor_gate(self):
        self.assertEqual(self.post(visibility='FULL_PART_TIME').status_code, 201)
        response = self.post(role_needed='ASSISTANT', employment_type='CASUAL', rate_type=None, fixed_rate=None)
        self.assertEqual(response.status_code, 201, response.data)

    def test_paid_posting_validation_refuses_before_checkout_and_keeps_internal_draft_available(self):
        from billing.posting_purchase_validation import validate_posting_payload
        payload = self.payload(employment_type='FULL_TIME', min_hourly_rate='80.00', max_hourly_rate='90.00')
        with self.assertRaises(ProprietorPublicationRequired) as refusal:
            validate_posting_payload(self.owner, self.pharmacy, payload)
        self.assertEqual(refusal.exception.detail['code'], 'PROPRIETOR_VERIFICATION_REQUIRED')
        self.assertFalse(Shift.objects.exists())
        internal, _ = validate_posting_payload(self.owner, self.pharmacy, {**payload, 'visibility': 'FULL_PART_TIME'})
        self.assertEqual(internal['visibility'], 'FULL_PART_TIME')
        verified_proprietor(self.pharmacy, self.owner)
        public, _ = validate_posting_payload(self.owner, self.pharmacy, payload)
        self.assertEqual(public['visibility'], 'PLATFORM')
        self.assertFalse(Shift.objects.exists())

    def test_fully_booked_and_past_public_work_still_allows_owner_description_management(self):
        from shifts.models import ShiftSlotAssignment
        shift = self.shift(visibility='PLATFORM')
        ShiftSlotAssignment.objects.create(shift=shift, slot=shift.slots.get(), slot_date=self.day,
                                           user=make_user('PHARMACIST'))
        response = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'description': 'Booked work notes'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        past = self.shift(visibility='PLATFORM')
        past.slots.update(date=timezone.localdate() - timedelta(days=2))
        response = self.client.patch(f'/api/v1/shifts/{past.pk}/', {'description': 'Past work notes'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(PharmacyProprietor.objects.exists())

    def test_status_and_private_details_do_not_leak_to_other_manager(self):
        record = verified_proprietor(self.pharmacy, self.owner)
        data = self.client.get(f'/api/v1/pharmacies/{self.pharmacy.pk}/').data
        self.assertTrue(data['public_pharmacist_advertising']['ready'])
        self.assertEqual(data['proprietor']['public_pharmacist_advertising']['state'], 'VERIFIED')
        other, _ = make_owner_with_pharmacy('Other tenant')
        response = client_for(other).get(f'/api/v1/pharmacies/{self.pharmacy.pk}/')
        self.assertIn(response.status_code, [403, 404])
        record.delete()
        response = client_for(other).post('/api/v1/shifts/', self.payload(), format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertNotIn('proprietor_state', response.data)
        self.assertEqual(publication_status(None)['state'], 'MISSING')

    def test_edit_manual_and_automatic_public_escalation_cannot_bypass(self):
        shift = self.shift(escalate_to_platform=timezone.now() - timedelta(minutes=1))
        for url, data in [(f'/api/v1/shifts/{shift.pk}/', {'visibility': 'PLATFORM'}),
                          (f'/api/v1/shifts/{shift.pk}/escalate/', {'target_visibility': 'PLATFORM'})]:
            response = self.client.patch(url, data, format='json') if url.endswith(f'{shift.pk}/') else self.client.post(url, data, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        auto_escalate_due_shifts(timezone.now())
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
        verified_proprietor(self.pharmacy, self.owner)
        auto_escalate_due_shifts(timezone.now())
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'PLATFORM')

    def test_roster_open_route_cannot_publish_without_proprietor(self):
        data = dict(pharmacy_id=self.pharmacy.pk, role_needed='PHARMACIST', visibility='PLATFORM',
                    slot_date=str(self.day), start_time='09:00', end_time='17:00')
        response = self.client.post('/api/v1/roster-shifts/create-open-shift/', data, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(Shift.objects.exists())
        verified_proprietor(self.pharmacy, self.owner)
        response = self.client.post('/api/v1/roster-shifts/create-open-shift/', data, format='json')
        self.assertEqual(response.status_code, 201, response.data)

    def test_cover_can_be_prepared_privately_but_only_current_verification_publishes(self):
        from django.db import transaction
        from rest_framework.exceptions import ValidationError
        from shifts.roster_cover import prepare_roster_cover, publish_prepared_roster_cover
        shift = self.shift(is_roster_container=True, visibility='FULL_PART_TIME')
        slot = shift.slots.get()
        with transaction.atomic():
            prepare_roster_cover(shift, slot, visibility='PLATFORM', fixed_rate=80)
        slot.refresh_from_db()
        self.assertIsNotNone(slot.unpublished_at)
        self.assertIsNone(shift.marketplace_posted_at)
        with self.assertRaises(ProprietorPublicationRequired), transaction.atomic():
            slot.unpublished_at = None
            slot.save(update_fields=['unpublished_at'])
            publish_prepared_roster_cover(shift, slot)
        slot.refresh_from_db()
        self.assertIsNotNone(slot.unpublished_at)
        verified_proprietor(self.pharmacy, self.owner)
        with transaction.atomic():
            slot.unpublished_at = None
            slot.save(update_fields=['unpublished_at'])
            publish_prepared_roster_cover(shift, slot)
        shift.refresh_from_db()
        self.assertIsNotNone(shift.marketplace_posted_at)

    def test_withdrawn_private_edit_remains_available_but_reopening_rechecks(self):
        from shifts.post_lifecycle import change_post
        from rest_framework.exceptions import ValidationError
        shift = self.shift(visibility='PLATFORM', withdrawn_at=timezone.now())
        response = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'description': 'Private revision'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        with self.assertRaises(ProprietorPublicationRequired):
            change_post(shift_id=shift.pk, actor=self.owner, action='reopen', expected_revision=0, request_id=uuid.uuid4())
        verified_proprietor(self.pharmacy, self.owner)
        result = change_post(shift_id=shift.pk, actor=self.owner, action='reopen', expected_revision=0, request_id=uuid.uuid4())
        self.assertEqual(result['state'], 'OPEN')

    def test_expired_ad_discovery_and_new_admission_close_without_hiding_bookings_or_management(self):
        from django.db import transaction
        from rest_framework.exceptions import NotFound
        from shifts.models import ShiftOffer, ShiftSlotAssignment
        from shifts.private_blocks import filter_shift_opportunities, require_new_work_allowed
        from shifts.shared_access import shared_shift_for_user
        record = verified_proprietor(self.pharmacy, self.owner)
        shift = self.shift(visibility='PLATFORM')
        worker = make_user('PHARMACIST')
        outsider = make_user('PHARMACIST')
        self.assertTrue(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), outsider).exists())
        record.ahpra_expiry_date = timezone.localdate() - timedelta(days=1)
        record.save(update_fields=['ahpra_expiry_date'])
        self.assertFalse(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), outsider).exists())
        self.assertIsNone(shared_shift_for_user(shift, outsider))
        with self.assertRaises(NotFound), transaction.atomic():
            require_new_work_allowed(shift, outsider)
        self.assertTrue(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), self.owner, preserve_existing=True).exists())
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=shift.slots.get(), slot_date=self.day, user=worker)
        self.assertTrue(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), worker, preserve_existing=True).exists())
        assignment.cover_released_at = timezone.now()
        assignment.save(update_fields=['cover_released_at'])
        self.assertTrue(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), worker, preserve_assignment_history=True).exists())
        record.ahpra_expiry_date = self.day
        record.save(update_fields=['ahpra_expiry_date'])
        self.assertTrue(filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), outsider).exists())
        shift.refresh_from_db()
        self.assertIsNone(shift.withdrawn_at)

    def test_private_draft_keeps_region_and_unverified_public_intent_without_publishing(self):
        key = str(uuid.uuid4())
        response = self.client.post('/api/v1/shift-posting-drafts/', {
            'id': key, 'pharmacy_id': self.pharmacy.pk, 'expected_revision': 0,
            'payload': {'roleNeeded': 'PHARMACIST', 'visibility': 'PLATFORM', 'escalationRegion': 'north',
                        'escalationDates': {'REGION': timezone.now().isoformat()}},
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['payload']['escalationRegion'], 'north')
        self.assertFalse(Shift.objects.exists())


class RegionalEscalationTests(PublicationFixture):
    def setUp(self):
        super().setUp()
        self.org = Organization.objects.create(name='Synthetic organization')
        self.pharmacy.organization = self.org
        self.pharmacy.save(update_fields=['organization'])
        self.admin = make_user('ORG_ADMIN')
        OrganizationMembership.objects.create(user=self.admin, organization=self.org, role='ORG_ADMIN')
        self.region_admin = make_user('ORG_ADMIN')
        self.assignment = OrganizationMembership.objects.create(user=self.region_admin, organization=self.org,
                                                                role='REGION_ADMIN', region=' North ')
        self.assignment.pharmacies.add(self.pharmacy)
        _, self.peer = make_owner_with_pharmacy('Regional peer')
        self.peer.organization = self.org
        self.peer.save(update_fields=['organization'])
        self.assignment.pharmacies.add(self.peer)
        _, self.outside = make_owner_with_pharmacy('Other region')
        self.outside.organization = self.org
        self.outside.save(update_fields=['organization'])

    def enable(self):
        return set_organization_policy(self.org.pk, self.admin, enabled=True, expected_revision=0)

    def region_shift(self, **changes):
        return self.shift(role_needed='ASSISTANT', employment_type='CASUAL',
                          visibility=changes.pop('visibility', 'REGION'), escalation_region='north', **changes)

    def visible(self, user, shift):
        return Shift.objects.filter(community_membership_q(user), pk=shift.pk).exists()

    def test_disabled_default_and_only_current_org_wide_admin_can_enable(self):
        self.assertNotIn('REGION', allowed_tiers(self.pharmacy))
        path = f'/api/v1/organizations/{self.org.pk}/regional-escalation/'
        for user in [self.owner, self.region_admin, make_user('ORG_ADMIN')]:
            response = client_for(user).post(path, {'enabled': True, 'expected_revision': 0}, format='json')
            self.assertIn(response.status_code, [403, 404], response.data)
        response = client_for(self.admin).post(path, {'enabled': True, 'expected_revision': 0}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['regions'], ['north'])
        self.assertEqual(allowed_tiers(self.pharmacy), ['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION', 'ORG_CHAIN', 'PLATFORM'])
        stale = client_for(self.admin).post(path, {'enabled': False, 'expected_revision': 0}, format='json')
        self.assertEqual(stale.status_code, 409)

    def test_current_region_is_explicit_and_server_validated(self):
        self.enable()
        for region in ['', 'foreign']:
            response = self.post(role_needed='ASSISTANT', employment_type='CASUAL', visibility='REGION', escalation_region=region)
            self.assertEqual(response.status_code, 400, response.data)
        response = self.post(role_needed='ASSISTANT', employment_type='CASUAL', visibility='REGION', escalation_region=' NORTH ')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['escalation_region'], 'north')
        self.assignment.pharmacies.remove(self.pharmacy)
        response = self.post(role_needed='ASSISTANT', employment_type='CASUAL', visibility='REGION', escalation_region='north')
        self.assertEqual(response.status_code, 400, response.data)

    def test_cumulative_audiences_current_memberships_and_cross_org_isolation(self):
        self.enable()
        staff, _ = current_staff(self.pharmacy)
        peer, peer_membership = current_staff(self.peer)
        outside, _ = current_staff(self.outside)
        shift = self.region_shift()
        self.assertTrue(self.visible(staff, shift))
        self.assertTrue(self.visible(peer, shift))
        self.assertFalse(self.visible(outside, shift))
        self.assertFalse(self.visible(self.region_admin, shift))
        peer_membership.is_active = False
        peer_membership.save(update_fields=['is_active'])
        self.assertFalse(self.visible(peer, shift))
        peer_membership.is_active = True
        peer_membership.save(update_fields=['is_active'])
        self.peer.organization = Organization.objects.create(name='Foreign organization')
        self.peer.save(update_fields=['organization'])
        self.assertFalse(self.visible(peer, shift))
        self.assertTrue(self.visible(staff, shift))

    def test_region_retains_earlier_favourites_and_owner_chain_audiences(self):
        self.enable()
        favourite, membership = current_staff(self.pharmacy)
        membership.employment_type = 'LOCUM'
        membership.save(update_fields=['employment_type'])
        _, chain_peer = make_owner_with_pharmacy('Separate owner-chain pharmacy')
        chain_peer.owner = self.pharmacy.owner
        chain_peer.save(update_fields=['owner'])
        chain = Chain.objects.create(owner=self.pharmacy.owner, name='Current owner group')
        chain.pharmacies.add(self.pharmacy, chain_peer)
        chain_worker, _ = current_staff(chain_peer)
        shift = self.region_shift()
        self.assertTrue(self.visible(favourite, shift))
        self.assertTrue(self.visible(chain_worker, shift))
        self.assertNotIn(chain_peer.pk, self.assignment.pharmacies.values_list('pk', flat=True))

    def test_region_schedule_preserves_tier_order_and_can_be_skipped(self):
        self.enable()
        now = timezone.now()
        base = dict(role_needed='ASSISTANT', employment_type='CASUAL', visibility='FULL_PART_TIME',
                    escalation_region='north', escalate_to_region=(now + timedelta(hours=2)).isoformat())
        for field, moment in [('escalate_to_locum_casual', now + timedelta(hours=3)),
                              ('escalate_to_org_chain', now + timedelta(hours=1)),
                              ('escalate_to_platform', now + timedelta(hours=2))]:
            with self.subTest(field=field):
                response = self.post(**base, **{field: moment.isoformat()})
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('escalate_to_region', response.data)
        response = self.post(**base, escalate_to_locum_casual=(now + timedelta(hours=1)).isoformat(),
                             escalate_to_org_chain=(now + timedelta(hours=3)).isoformat())
        self.assertEqual(response.status_code, 201, response.data)
        direct = self.post(role_needed='ASSISTANT', employment_type='CASUAL', visibility='ORG_CHAIN')
        self.assertEqual(direct.status_code, 201, direct.data)

    def test_config_disable_or_admin_revocation_closes_only_regional_reach(self):
        from django.db import transaction
        from rest_framework.exceptions import NotFound
        from shifts.private_blocks import require_new_work_allowed
        self.enable()
        own, _ = current_staff(self.pharmacy)
        peer, _ = current_staff(self.peer)
        shift = self.region_shift()
        self.assertTrue(self.visible(peer, shift))
        self.region_admin.is_active = False
        self.region_admin.save(update_fields=['is_active'])
        self.assertFalse(self.visible(peer, shift))
        self.region_admin.is_active = True
        self.region_admin.save(update_fields=['is_active'])
        set_organization_policy(self.org.pk, self.admin, enabled=False, expected_revision=1)
        self.assertFalse(self.visible(peer, shift))
        self.assertTrue(self.visible(own, shift))
        with transaction.atomic():
            require_new_work_allowed(shift, own)
        with self.assertRaises(NotFound), transaction.atomic():
            require_new_work_allowed(shift, peer)

    def test_region_schedule_waits_until_due_and_does_not_reinterpret_stale_index(self):
        self.enable()
        now = timezone.now()
        shift = self.region_shift(visibility='LOCUM_CASUAL', escalate_to_region=now + timedelta(hours=1))
        auto_escalate_due_shifts(now)
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
        auto_escalate_due_shifts(now + timedelta(hours=2))
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'REGION')
        old_tiers = allowed_tiers(self.pharmacy)
        set_organization_policy(self.org.pk, self.admin, enabled=False, expected_revision=1)
        # The named next tier remains organization; an old stored number never becomes public.
        result = escalate_shift(shift, allowed_tiers=old_tiers, target_visibility='ORG_CHAIN', actor=self.owner)
        self.assertEqual(result, 'ORG_CHAIN')
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'ORG_CHAIN')

    def test_region_outreach_deduplicates_and_never_broadcasts_to_whole_org(self):
        from shifts.announcements import _posted_shift_recipients
        self.enable()
        own, _ = current_staff(self.pharmacy)
        peer, _ = current_staff(self.peer)
        outside, _ = current_staff(self.outside)
        second = make_user('ORG_ADMIN')
        duplicate = OrganizationMembership.objects.create(user=second, organization=self.org, role='REGION_ADMIN', region='north')
        duplicate.pharmacies.add(self.pharmacy, self.peer)
        shift = self.region_shift()
        recipients, _ = _posted_shift_recipients(shift, notify_pharmacy_staff=True, notify_chain_members=True)
        self.assertEqual([user.pk for user in recipients], sorted([own.pk, peer.pk]))
        self.assertNotIn(outside.pk, [user.pk for user in recipients])
        self.assignment.pharmacies.remove(self.peer)
        duplicate.pharmacies.remove(self.peer)
        recipients, _ = _posted_shift_recipients(shift, notify_chain_members=True)
        self.assertNotIn(peer.pk, [user.pk for user in recipients])

    def test_stale_region_access_cannot_admit_new_work_after_reassignment(self):
        from django.db import transaction
        from rest_framework.exceptions import NotFound
        from shifts.private_blocks import require_new_work_allowed
        from shifts.serialization.shifts import ShiftSerializer
        from types import SimpleNamespace
        self.enable()
        peer, _ = current_staff(self.peer)
        shift = self.region_shift(post_anonymously=True)
        with transaction.atomic():
            require_new_work_allowed(shift, peer)
        serialized = ShiftSerializer(shift, context={'request': SimpleNamespace(user=peer, method='GET')}).data
        self.assertNotIn('escalation_region', serialized)
        self.assertEqual(serialized['pharmacy_detail']['name'], 'Anonymous Pharmacy')
        self.assignment.pharmacies.remove(self.peer)
        with self.assertRaises(NotFound), transaction.atomic():
            require_new_work_allowed(shift, peer)
