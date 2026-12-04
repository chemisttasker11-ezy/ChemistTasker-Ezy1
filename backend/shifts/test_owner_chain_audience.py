"""Ordinary workforce audience classification uses current owner-chain links."""
from django.test import TestCase

from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import Chain, Pharmacy
from shifts.models import Shift
from shifts.selectors import community_membership_q


class OwnerChainAudienceTests(TestCase):
    def test_chain_link_and_current_staff_status_define_the_cumulative_audience(self):
        owner, posting_site = make_owner_with_pharmacy('Publishing pharmacy')
        peer = Pharmacy.objects.create(name='Linked pharmacy', owner=posting_site.owner)
        independent = Pharmacy.objects.create(name='Independent store under the same owner', owner=posting_site.owner)
        chain = Chain.objects.create(name='Owner chain', owner=posting_site.owner, is_active=True)
        chain.pharmacies.add(posting_site, peer)
        worker = make_user('PHARMACIST')
        staff = Membership.objects.create(user=worker, pharmacy=peer, role='PHARMACIST',
                                          employment_type='FULL_TIME', status=Membership.Status.ACCEPTED,
                                          is_active=True)
        shift = Shift.objects.create(pharmacy=posting_site, created_by=owner, role_needed='PHARMACIST',
                                     employment_type='LOCUM', visibility='OWNER_CHAIN')

        def included():
            return Shift.objects.filter(community_membership_q(worker), pk=shift.pk).exists()

        for visibility, expected in (('FULL_PART_TIME', False), ('LOCUM_CASUAL', False), ('OWNER_CHAIN', True),
                                     ('REGION', True), ('ORG_CHAIN', True), ('PLATFORM', True)):
            with self.subTest(visibility=visibility):
                shift.visibility = visibility
                shift.save(update_fields=['visibility'])
                self.assertEqual(included(), expected)
        shift.post_anonymously = True
        shift.save(update_fields=['post_anonymously'])
        self.assertFalse(included())

        shift.visibility, shift.post_anonymously = 'OWNER_CHAIN', False
        shift.save(update_fields=['visibility', 'post_anonymously'])
        chain.is_active = False
        chain.save(update_fields=['is_active'])
        self.assertFalse(included())
        chain.is_active = True
        chain.save(update_fields=['is_active'])
        staff.is_active = False
        staff.save(update_fields=['is_active'])
        self.assertFalse(included())
        staff.pharmacy, staff.is_active = independent, True
        staff.save(update_fields=['pharmacy', 'is_active'])
        self.assertFalse(included())
        staff.pharmacy = peer
        staff.save(update_fields=['pharmacy'])
        self.assertTrue(included())
        chain.pharmacies.remove(peer)
        self.assertFalse(included())
