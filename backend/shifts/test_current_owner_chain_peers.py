from client_profile.characterization_support import make_owner_with_pharmacy
from organizations.chains import active_owner_chain_peer_pharmacy_ids
from organizations.models import Chain, Pharmacy
from shifts.announcements import _posted_shift_recipients
from shifts.assignment import _worker_in_shift_group
from shifts.candidates import member_status
from shifts.engagement import outside_booking_source
from shifts.models import Shift
from shifts.rate_visibility import published_rates_visible
from shifts.test_shift_posting_contract import ShiftPostingFixture


class CurrentOwnerChainPeersTests(ShiftPostingFixture):
    def setUp(self):
        super().setUp()
        self.peer = Pharmacy.objects.create(name='Current peer', owner=self.pharmacy.owner)
        self.unlinked = Pharmacy.objects.create(name='Unlinked same owner', owner=self.pharmacy.owner)
        self.inactive = Pharmacy.objects.create(name='Inactive-chain site', owner=self.pharmacy.owner)
        _, former = make_owner_with_pharmacy('Transferred site')
        self.former_peer = former
        self.chain = Chain.objects.create(name='Current owner chain', owner=self.pharmacy.owner)
        # A support correction can leave the old chain relationship recorded.
        self.chain.pharmacies.add(self.pharmacy, self.peer, former)
        Chain.objects.create(name='Inactive owner chain', owner=self.pharmacy.owner, is_active=False).pharmacies.add(
            self.pharmacy, self.inactive,
        )
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed='PHARMACIST',
                                          visibility='OWNER_CHAIN', created_by=self.owner, single_user_only=True)

    def test_peer_cohort_keeps_current_active_same_owner_chain_only(self):
        expected = {self.pharmacy.pk, self.peer.pk}
        self.assertEqual(set(active_owner_chain_peer_pharmacy_ids(self.pharmacy)), expected)
        self.assertEqual(set(active_owner_chain_peer_pharmacy_ids(self.peer)), expected)
        self.assertFalse(active_owner_chain_peer_pharmacy_ids(self.unlinked).exists())
        self.assertFalse(active_owner_chain_peer_pharmacy_ids(self.inactive).exists())
        self.assertFalse(active_owner_chain_peer_pharmacy_ids(self.former_peer).exists())
        self.assertTrue(self.chain.pharmacies.filter(pk=self.former_peer.pk).exists())

    def test_current_worker_relationship_rates_manager_cohort_and_opt_in_agree(self):
        peer_staff = self.member('CASUAL', pharmacy=self.peer)
        peer_locum = self.member('LOCUM', pharmacy=self.peer)
        former_staff = self.member('CASUAL', pharmacy=self.former_peer)
        self.member('CASUAL', pharmacy=self.inactive)
        self.member('CASUAL', pharmacy=self.unlinked)
        self.assertTrue(_worker_in_shift_group(peer_staff, self.shift))
        self.assertFalse(_worker_in_shift_group(former_staff, self.shift))
        self.assertEqual(outside_booking_source(peer_staff, self.pharmacy), 'CHAIN')
        self.assertEqual(outside_booking_source(former_staff, self.pharmacy), 'PUBLIC')
        self.assertFalse(published_rates_visible(peer_staff, self.pharmacy))
        self.assertTrue(published_rates_visible(former_staff, self.pharmacy))

        rows = member_status(shift=self.shift, requested_visibility='OWNER_CHAIN',
                             slot_id=None, slot_date=None, request=None)
        self.assertEqual({row['user_id'] for row in rows}, {peer_staff.pk, peer_locum.pk})
        recipients, audiences = _posted_shift_recipients(self.shift, notify_chain_members=True)
        self.assertEqual({user.pk for user in recipients}, {peer_staff.pk, peer_locum.pk})
        self.assertEqual(audiences, {'notify_chain_members'})
        self.assertEqual(_posted_shift_recipients(self.shift), ([], set()))

    def test_stored_source_owner_wins_over_older_loaded_reference(self):
        _, new_owner_site = make_owner_with_pharmacy('New owner existing site')
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=new_owner_site.owner)
        fresh_chain = Chain.objects.create(name='New owner chain', owner=new_owner_site.owner)
        fresh_chain.pharmacies.add(self.pharmacy, new_owner_site)
        self.assertEqual(set(active_owner_chain_peer_pharmacy_ids(self.pharmacy)),
                         {self.pharmacy.pk, new_owner_site.pk})
        self.assertTrue(self.chain.pharmacies.filter(pk=self.pharmacy.pk).exists())
