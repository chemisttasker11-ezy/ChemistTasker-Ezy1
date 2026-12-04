"""Prospective, explicitly accepted terms for purchased permanent vacancies."""
from copy import deepcopy

from django.test import TestCase

from billing.test_recruitment_policy import ApprovedRecruitmentFixture
from client_profile.characterization_support import client_for, make_user
from memberships.models import Membership
from onboarding.models import OtherStaffOnboarding
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from workforce.models import EmploymentEngagement


class PurchasedRecruitmentTermsHTTPTests(ApprovedRecruitmentFixture, TestCase):
    def external_offer(self, shift, *, preference='TFN'):
        worker = make_user('OTHER_STAFF')
        OtherStaffOnboarding.objects.create(user=worker, role_type='ASSISTANT', verified=True,
            payment_preference=preference, classification_level='LEVEL_1',
            abn='51824753556', abn_verified=True, abn_entity_confirmed=True)
        self.assertFalse(Membership.objects.filter(user=worker).exists())
        sent = self.client.post(f'/api/v1/shifts/{shift.pk}/accept_user/',
                                {'user_id': worker.pk}, format='json')
        self.assertEqual(sent.status_code, 200, sent.data)
        offer = ShiftOffer.objects.get(pk=sent.data['offer_id'])
        worker_client = client_for(worker)
        preview = worker_client.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(preview.status_code, 200, preview.data)
        terms = preview.data['engagement_terms_preview']
        self.assertFalse(terms.get('blocked'), terms)
        return offer, worker_client, terms

    def accept(self, offer, client, terms, **changes):
        return client.post(f'/api/v1/shift-offers/{offer.pk}/accept/', {
            'engagement_terms_accepted': True, 'terms_version': terms['terms_version'], **changes,
        }, format='json')

    def test_external_hourly_offer_keeps_full_time_identity_and_explicit_consent(self):
        _, shift = self.paid_post()
        offer, worker_client, terms = self.external_offer(shift)
        self.assertEqual(terms['employment_type'], 'FULL_TIME')
        self.assertEqual(terms['pay_basis'], 'HOURLY')
        self.assertEqual(terms['recruitment_terms']['min_hourly_rate'], '31.00')
        self.assertEqual(terms['recruitment_terms']['max_hourly_rate'], '37.00')
        self.assertEqual(terms['income_estimate'], {
            'currency': 'AUD', 'scheduled_base_cents': None, 'gst_status': 'NOT_APPLICABLE',
            'super_status': 'UNCONFIRMED', 'status': 'NOT_SCHEDULED',
        })
        self.assertEqual(terms['recruitment_terms']['later_hire_fee_cents'], 0)
        self.assertIn('No additional successful-hire platform fee', terms['relationship_notice'])
        self.assertNotIn('casual_agreement', terms)
        self.assertNotIn('award_floor', terms)
        missing = self.accept(offer, worker_client, terms, engagement_terms_accepted=False)
        self.assertEqual(missing.status_code, 400, missing.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(offer.engagement_terms_snapshot)
        accepted = self.accept(offer, worker_client, terms)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertEqual(offer.engagement_terms_snapshot['employment_type'], 'FULL_TIME')
        self.assertFalse(offer.engagement_terms_snapshot['payroll_activation_required'])
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertFalse(EmploymentEngagement.objects.exists())
        self.assertFalse(Membership.objects.filter(user=offer.user).exists())

    def test_part_time_annual_salary_is_not_recast_as_abn_services_or_casual_payroll(self):
        self.posting.update(employment_type='PART_TIME', min_hourly_rate=None, max_hourly_rate=None,
            min_annual_salary='90000.00', max_annual_salary='110000.00', super_percent='12.00')
        _, shift = self.paid_post()
        offer, worker_client, terms = self.external_offer(shift, preference='ABN')
        self.assertEqual(terms['employment_type'], 'PART_TIME')
        self.assertEqual(terms['engagement_kind'], 'SHIFT_EMPLOYMENT')
        self.assertEqual(terms['pay_basis'], 'ANNUAL')
        self.assertEqual(terms['recruitment_terms']['min_annual_salary'], '90000.00')
        self.assertEqual(terms['recruitment_terms']['max_annual_salary'], '110000.00')
        self.assertEqual(terms['recruitment_terms']['super_percent'], '12.00')
        self.assertEqual(terms['income_estimate']['status'], 'NOT_SCHEDULED')
        self.assertEqual(terms['income_estimate']['super_status'], 'ADVERTISED_RATE')
        self.assertIsNone(terms['income_estimate']['scheduled_base_cents'])
        self.assertNotIn('invoice_notice', terms)
        accepted = self.accept(offer, worker_client, terms)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(OtherStaffOnboarding.objects.get(user=offer.user).payment_preference, 'ABN')
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        activated = self.client.post(f'/api/v1/shift-offers/{offer.pk}/activate-payroll/', {}, format='json')
        self.assertEqual(activated.status_code, 400, activated.data)
        self.assertIn('employment setup', str(activated.data))
        offer.refresh_from_db()
        self.assertEqual(offer.settlement_channel, 'TIMESHEET_ONLY')
        self.assertIsNone(offer.payroll_activated_at)
        self.assertFalse(EmploymentEngagement.objects.exists())

    def test_revised_advertised_pay_requires_review_and_accepted_terms_remain_frozen(self):
        _, shift = self.paid_post(2)
        offer, worker_client, terms = self.external_offer(shift)
        edited = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {
            'min_hourly_rate': '32.00', 'max_hourly_rate': '38.00',
        }, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        stale = self.accept(offer, worker_client, terms)
        self.assertEqual(stale.status_code, 409, stale.data)
        self.assertEqual(stale.data['code'], 'TERMS_CHANGED')
        current = worker_client.get(f'/api/v1/shift-offers/{offer.pk}/').data['engagement_terms_preview']
        accepted = self.accept(offer, worker_client, current)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        original = deepcopy(offer.engagement_terms_snapshot)
        # Preserve the existing awaiting-confirmation edit guard, then change
        # the open advertisement for its remaining vacancy after this hire.
        waiting_edit = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {
            'min_hourly_rate': '33.00', 'max_hourly_rate': '39.00',
        }, format='json')
        self.assertEqual(waiting_edit.status_code, 400, waiting_edit.data)
        confirmed = self.client.post(f'/api/v1/billing/charge-fulfillment/{shift.pk}/', {
            'offer_ids': [offer.pk], 'occurrence_ids': {str(offer.pk): []},
            'confirmation_method': 'posting_purchase',
        }, format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        edited = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {
            'min_hourly_rate': '33.00', 'max_hourly_rate': '39.00',
        }, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        viewed = worker_client.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(viewed.status_code, 200, viewed.data)
        self.assertEqual(viewed.data['engagement_terms_snapshot'], original)
        self.assertEqual(viewed.data['engagement_terms_preview']['recruitment_terms'], original['recruitment_terms'])
        offer.refresh_from_db()
        self.assertEqual(offer.engagement_terms_snapshot, original)

    def test_existing_accepted_agreement_is_not_relabelled_by_the_new_recruitment_terms(self):
        _, shift = self.paid_post()
        offer, worker_client, _ = self.external_offer(shift)
        from django.utils import timezone
        historical = {'version': 1, 'employment_type': 'CASUAL', 'engagement_kind': 'SHIFT_EMPLOYMENT',
            'acceptance_required': True, 'accepted_at': timezone.now().isoformat(), 'occurrences': []}
        offer.status = ShiftOffer.Status.ACCEPTED
        offer.engagement_terms_accepted_at = timezone.now()
        offer.engagement_terms_snapshot = historical
        offer.save(update_fields=['status', 'engagement_terms_accepted_at', 'engagement_terms_snapshot'])
        viewed = worker_client.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(viewed.status_code, 200, viewed.data)
        self.assertEqual(viewed.data['engagement_terms_snapshot'], historical)
        self.assertEqual(viewed.data['engagement_terms_preview']['employment_type'], 'CASUAL')
        self.assertNotIn('recruitment_terms', viewed.data['engagement_terms_preview'])

    def test_ordinary_unpurchased_external_shift_keeps_its_current_terms_path(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            employment_type='LOCUM', role_needed='ASSISTANT', visibility='LOCUM_CASUAL',
            single_user_only=True)
        _, _, terms = self.external_offer(shift)
        self.assertEqual(terms['employment_type'], 'CASUAL')
        self.assertIn('casual_agreement', terms)
        self.assertNotIn('recruitment_terms', terms)
