"""Existing recruitment participants keep their original post-expiry journey.

These controls use the real API routes and the approved paid-post fixture. The
Stripe boundary remains an explicit synthetic provider, never a live charge.
"""
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from billing.models import PostingPurchase, RecruitmentVacancyClaim, ShiftPayment
from billing.test_recruitment_policy import ApprovedRecruitmentFixture
from client_profile.characterization_support import client_for, make_staff_member, make_verified_pharmacist
from memberships.models import Membership
from onboarding.models import OtherStaffOnboarding
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.models import ShiftInterest, ShiftOffer, ShiftSlotAssignment


class RecruitmentExistingCandidateAccess(ApprovedRecruitmentFixture, TestCase):
    def expire_with_pending_offer(self, *, public_pharmacist=False):
        if public_pharmacist:
            verified_publication_proprietor(self.pharmacy, self.owner)
            self.pharmacy.abn_verified = True
            self.pharmacy.save(update_fields=['abn_verified'])
            self.posting.update(role_needed='PHARMACIST', visibility='PLATFORM')
        purchase, shift = self.paid_post()
        if public_pharmacist:
            offer = ShiftOffer.objects.create(shift=shift, user=make_verified_pharmacist())
        else:
            offer = self.candidate(shift)
            Membership.objects.filter(pharmacy=self.pharmacy, user=offer.user).update(employment_type='CASUAL')
        expiry = timezone.now() - timedelta(minutes=10)
        PostingPurchase.objects.filter(pk=purchase.pk).update(
            published_at=expiry - timedelta(days=30), advertising_expires_at=expiry,
        )
        ShiftOffer.objects.filter(pk=offer.pk).update(
            status=ShiftOffer.Status.PENDING, created_at=expiry - timedelta(minutes=1),
            expires_at=timezone.now() + timedelta(days=1),
        )
        purchase.refresh_from_db()
        offer.refresh_from_db()
        return purchase, shift, offer

    def assert_hidden(self, client, shift, offer):
        for route in (f'/api/v1/shifts/{shift.pk}/',
                      f'/api/v1/view-shared-shift/?token={shift.share_token}',
                      f'/api/v1/shift-offers/{offer.pk}/',
                      f'/api/v1/shift-offers/{offer.pk}/requirements/'):
            with self.subTest(route=route):
                response = client.get(route)
                self.assertEqual(response.status_code, 404, response.data)

    def test_original_pending_candidate_reads_current_terms_and_accepts_after_advertisement_expiry(self):
        purchase, shift, offer = self.expire_with_pending_offer()
        worker = client_for(offer.user)
        listing = worker.get('/api/v1/shift-offers/?status=PENDING')
        self.assertEqual(listing.status_code, 200, listing.data)
        rows = listing.data.get('results', []) if isinstance(listing.data, dict) else listing.data
        self.assertEqual([row['id'] for row in rows], [offer.pk])
        for route in (f'/api/v1/shifts/{shift.pk}/',
                      f'/api/v1/view-shared-shift/?token={shift.share_token}',
                      f'/api/v1/shift-offers/{offer.pk}/requirements/'):
            response = worker.get(route)
            self.assertEqual(response.status_code, 200, response.data)
        detail = worker.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(detail.status_code, 200, detail.data)
        terms = detail.data['engagement_terms_preview']
        with patch('shifts.offers.async_task'):
            accepted = worker.post(f'/api/v1/shift-offers/{offer.pk}/accept/', {
                'terms_version': terms['terms_version'], 'engagement_terms_accepted': True,
            }, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        purchase.refresh_from_db()
        self.assertTrue(purchase.advertising_expires_at < timezone.now())
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_expiry_retention_does_not_admit_a_new_worker_or_a_post_expiry_pending_offer(self):
        purchase, shift, offer = self.expire_with_pending_offer()
        outsider, membership = make_staff_member(self.pharmacy)
        membership.employment_type = 'CASUAL'
        membership.save(update_fields=['employment_type'])
        OtherStaffOnboarding.objects.filter(user=outsider).update(verified=True)
        worker = client_for(outsider)
        self.assert_hidden(worker, shift, offer)
        discovery = worker.get('/api/v1/community-shifts/')
        self.assertEqual(discovery.status_code, 200, discovery.data)
        rows = discovery.data.get('results', []) if isinstance(discovery.data, dict) else discovery.data
        self.assertNotIn(shift.pk, [row['id'] for row in rows])
        refused = worker.post(f'/api/v1/shifts/{shift.pk}/express_interest/', {}, format='json')
        self.assertEqual(refused.status_code, 404, refused.data)
        self.assertFalse(ShiftInterest.objects.filter(shift=shift, user=outsider).exists())
        # The boundary is strict: an offer recorded exactly at expiry cannot
        # manufacture an earlier candidate relationship.
        ShiftOffer.objects.filter(pk=offer.pk).update(created_at=purchase.advertising_expires_at)
        self.assert_hidden(client_for(offer.user), shift, offer)
        rejected = client_for(offer.user).post(f'/api/v1/shift-offers/{offer.pk}/accept/', {}, format='json')
        self.assertEqual(rejected.status_code, 404, rejected.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)

    def test_original_candidate_retention_requires_the_original_eligible_payment(self):
        purchase, shift, offer = self.expire_with_pending_offer()
        ShiftPayment.objects.filter(pk=purchase.payment_id).update(
            status='refunded', refunded_amount_aud=purchase.payment.amount_aud,
        )
        self.assert_hidden(client_for(offer.user), shift, offer)
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())

    def test_expiry_retention_never_bypasses_current_proprietor_authority(self):
        _, shift, offer = self.expire_with_pending_offer(public_pharmacist=True)
        worker = client_for(offer.user)
        before = worker.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(before.status_code, 200, before.data)
        nominee = verified_publication_proprietor(self.pharmacy)
        nominee.ahpra_registration_status = 'Revoked'
        nominee.save(update_fields=['ahpra_registration_status'])
        self.assert_hidden(worker, shift, offer)
        refused = worker.post(f'/api/v1/shift-offers/{offer.pk}/accept/', {}, format='json')
        self.assertEqual(refused.status_code, 404, refused.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
