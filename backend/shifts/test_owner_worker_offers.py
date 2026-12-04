"""An owner pharmacist's own worker offers do not confer pharmacy authority."""
from unittest import mock

from django.utils import timezone
from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from onboarding.models import AhpraCheck
from ratings.models import PharmacyWorkerBlock
from shifts import test_shift_actions_contract as actions
from shifts.models import ShiftOffer, ShiftSlotAssignment


class OwnerWorkerOfferTests(actions.ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.worker_owner, self.worker_pharmacy = make_owner_with_pharmacy('Worker owner pharmacy')
        profile = self.worker_owner.owneronboarding
        profile.role = 'PHARMACIST'
        profile.verified = True
        profile.ahpra_number = 'PHA0001234567'
        profile.ahpra_verified = True
        profile.save(update_fields=['role', 'verified', 'ahpra_number', 'ahpra_verified'])
        self.ahpra_check = AhpraCheck.objects.create(
            model_name='OwnerOnboarding', object_pk=profile.pk,
            registration_number=profile.ahpra_number, reason='onboarding',
            status='done', outcome='verified', completed_at=timezone.now(),
            register_data={'registration_status': 'Registered', 'registration_type': 'General',
                           'expiry_date': '2099-01-02'},
        )
        self.shift_row = self.shift(visibility='PLATFORM')
        self.offer = ShiftOffer.objects.create(shift=self.shift_row, user=self.worker_owner)
        self.url = f'/api/v1/shift-offers/{self.offer.pk}/'

    def test_owner_pharmacist_can_read_and_accept_only_their_received_offer(self):
        client = client_for(self.worker_owner)
        self.assertEqual(client.get(self.url).status_code, 200)
        with actions.queued_emails(), mock.patch('shifts.engagement.build_shift_engagement_terms',
                                                 side_effect=actions.booking_terms_for_contract):
            response = client.post(self.url + 'accept/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        stranger_offer = ShiftOffer.objects.create(shift=self.shift_row, user=self.worker())
        self.assertEqual(client.get(f'/api/v1/shift-offers/{stranger_offer.pk}/').status_code, 404)
        self.assertEqual(client.post(self.url + 'buzz/', {}, format='json').status_code, 403)

    def test_block_hides_pending_own_offer_but_preserves_accepted_history(self):
        PharmacyWorkerBlock.objects.create(pharmacy=self.pharmacy, worker=self.worker_owner, blocked=True)
        client = client_for(self.worker_owner)
        self.assertEqual(client.get(self.url).status_code, 404)
        self.assertEqual(client.post(self.url + 'accept/', {}, format='json').status_code, 404)
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.save(update_fields=['status'])
        self.assertEqual(client.get(self.url).status_code, 200)

    def test_public_offer_still_requires_current_registration_evidence(self):
        self.ahpra_check.delete()
        profile = self.worker_owner.owneronboarding
        profile.ahpra_verified = False
        profile.save(update_fields=['ahpra_verified'])
        client = client_for(self.worker_owner)
        self.assertEqual(client.get(self.url).status_code, 200)
        response = client.post(self.url + 'accept/', {}, format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(response.data['code'], 'ahpra_pending')
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_management_scope_and_role_change_do_not_grant_new_worker_access(self):
        profile = self.worker_owner.owneronboarding
        profile.role = 'MANAGER'
        profile.save(update_fields=['role'])
        client = client_for(self.worker_owner)
        self.assertEqual(client.get(self.url).status_code, 404)
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.save(update_fields=['status'])
        self.assertEqual(client.get(self.url).status_code, 200)
        # The posting owner retains their existing management view.
        self.assertEqual(client_for(self.owner).get(self.url).status_code, 200)
