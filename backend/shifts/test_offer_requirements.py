"""Owner rows 27/29/104: optional conditions become a final-confirmation gate."""
from copy import deepcopy
from datetime import time, timedelta
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from billing.models import FulfillmentCheckout
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from notifications.services import notification_is_authorized
from onboarding.models import PharmacistOnboarding
from organizations.models import PharmacyAdmin
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.engagement import build_shift_engagement_terms, shift_engagement_terms_version
from shifts.models import Shift, ShiftOffer, ShiftOfferRequirementRevision, ShiftSlot, ShiftSlotAssignment
from shifts.requirement_evidence import evidence_status
from shifts.test_shift_actions_contract import confirm_free_booking

ID = {'code': 'ID', 'mode': 'VERIFIED'}
COVER = {'code': 'INDEMNITY', 'mode': 'SHOWN'}
VACCINATION = {'code': 'SKILL:VACCINATION', 'mode': 'VERIFIED'}


class RequirementFixture:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private requirement pharmacy')
        self.pharmacy.verified = True
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['verified', 'timezone'])
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.worker = make_user('PHARMACIST', is_mobile_verified=True, is_otp_verified=True, mobile_number='0400000000')
        self.profile = PharmacistOnboarding.objects.create(user=self.worker, verified=True, ahpra_verified=True,
            payment_preference='ABN', abn='51824753556', abn_verified=True, abn_entity_confirmed=True)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='PLATFORM', single_user_only=True,
            payment_preference='ABN', rate_type='FIXED', fixed_rate='75.00')
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=timezone.localdate() + timedelta(days=14),
            start_time=time(9), end_time=time(17), rate='75.00')
        self.offer = ShiftOffer.objects.create(shift=self.shift, user=self.worker,
            expires_at=timezone.now() + timedelta(days=1))
        self.url = f'/api/v1/shift-offers/{self.offer.pk}/requirements/'
        self.review_url = f'/api/v1/shift-offers/{self.offer.pk}/review-requirements/'
        self.decline_url = f'/api/v1/shift-offers/{self.offer.pk}/decline/'
        self.list_url = f'/api/v1/shifts/{self.shift.pk}/offer-requirements/'
        self.outsider = make_user('PHARMACIST')

    def request(self, choices=None, version=0, actor=None, request_id=None):
        return client_for(actor or self.owner).post(self.url, {'request_id': str(request_id or uuid4()),
            'expected_version': version, 'requirements': choices if choices is not None else [ID]}, format='json')

    def review(self, version=1, actor=None):
        return client_for(actor or self.worker).post(self.review_url, {'version': version}, format='json')

    def accept(self):
        self.offer.refresh_from_db()
        terms = build_shift_engagement_terms(shift=self.shift, user=self.worker, offer=self.offer)
        response = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
            'terms_version': shift_engagement_terms_version(terms),
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        return deepcopy(self.offer.engagement_terms_snapshot)

    def confirm(self):
        self.offer.refresh_from_db()
        return confirm_free_booking(self.owner, self.offer)

    def notice(self):
        return AlertEvent.objects.filter(kind='offer_requirements_changed').order_by('-pk').first()

    def checkout(self, state):
        return FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[self.offer.pk], parameters={}, parameter_hash='synthetic',
            expected_amount_cents=3000, state=state)


@override_settings(AHPRA_ENFORCEMENT_ENABLED=False, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class OfferRequirementTests(RequirementFixture, TestCase):
    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_worker_accepts_the_disclosed_cancellation_policy_with_the_exact_terms(self):
        from shifts.cancellation_agreement import manager_cancellation_review
        from shifts.cancellation_policy import POLICY_VERSION

        url = f'/api/v1/shift-offers/{self.offer.pk}/'
        worker = client_for(self.worker)
        detail = worker.get(url)
        self.assertEqual(detail.status_code, 200, detail.data)
        preview = detail.data['engagement_terms_preview']
        self.assertIs(preview['cancellation_policy_consent_required'], True)
        policy = preview['cancellation_compensation']
        self.assertEqual(policy['policy_version'], POLICY_VERSION)
        self.assertEqual(policy['notice_bands'], [
            {'minimum_notice_hours': 72, 'percent': 0},
            {'minimum_notice_hours': 48, 'percent': 5},
            {'minimum_notice_hours': 24, 'percent': 10},
        ])
        self.assertEqual((policy['before_start_percent'], policy['at_or_after_start_percent']), (15, 20))

        undisclosed = build_shift_engagement_terms(shift=self.shift, user=self.worker, offer=self.offer)
        payload = {
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
            'cancellation_policy_accepted': True,
        }
        stale = worker.post(f'{url}accept/', {
            **payload, 'terms_version': shift_engagement_terms_version(undisclosed),
        }, format='json')
        self.assertEqual((stale.status_code, stale.data.get('code')), (409, 'TERMS_CHANGED'))

        accepted = worker.post(f'{url}accept/', {
            **payload, 'terms_version': preview['terms_version'],
        }, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot['cancellation_compensation'], policy)

        review = manager_cancellation_review(
            shift=self.shift, actor=self.owner, offers=[self.offer], dated_offer_ids={self.offer.pk}, tender='card',
        )
        self.assertEqual(review['status'], 'ready')
        self.assertEqual(review['policy'], policy)
        response = client_for(self.owner).get(f'/api/v1/shifts/{self.shift.pk}/')
        self.assertEqual(response.status_code, 200, response.data)
        payment_option = response.data['payment_options'][0]
        self.assertEqual(payment_option['occurrences'][0]['agreed_rate'], '75.00')

    def test_public_offer_without_optional_id_or_indemnity_can_accept_and_confirm(self):
        self.assertFalse(self.profile.gov_id_verified)
        self.assertFalse(self.profile.indemnity_certificate)
        self.accept()
        response = self.confirm()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(ShiftSlotAssignment.objects.filter(source_offer=self.offer).count(), 1)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())

    def test_requested_identity_is_disclosed_at_acceptance_and_checked_before_final_confirmation(self):
        changed = self.request()
        self.assertEqual(changed.status_code, 201, changed.data)
        self.assertFalse(changed.data['requirements'][0]['met'])
        self.assertEqual(changed['Cache-Control'], 'private, no-store')
        terms = self.accept()
        self.assertEqual(terms['requirements_version'], 1)
        self.assertEqual(terms['requirements'], [{**ID, 'label': 'Verified identity'}])
        self.assertIsNotNone(ShiftOfferRequirementRevision.objects.get().reviewed_at)
        blocked = self.confirm()
        self.assertEqual(blocked.status_code, 400, blocked.data)
        self.assertEqual(blocked.data['code'], 'worker_requirements_unmet')
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.profile.gov_id_verified = True
        self.profile.save(update_fields=['gov_id_verified'])
        allowed = self.confirm()
        self.assertEqual(allowed.status_code, 200, allowed.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, terms)
        self.assertFalse(notification_is_authorized(self.notice().notification))

    def test_later_conditions_require_current_review_without_rewriting_accepted_terms(self):
        terms = self.accept()
        self.assertEqual(self.request().status_code, 201)
        self.profile.gov_id_verified = True
        self.profile.save(update_fields=['gov_id_verified'])
        response = self.confirm()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'worker_requirements_review_needed')
        self.assertEqual(self.review().status_code, 200)
        self.assertEqual(self.review().status_code, 200)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, terms)
        self.assertEqual(self.confirm().status_code, 200)

    def test_a_stale_terms_preview_cannot_acknowledge_requirements_added_after_the_read(self):
        original = build_shift_engagement_terms(shift=self.shift, user=self.worker, offer=self.offer)
        self.assertNotIn('requirements_version', original)
        self.assertEqual(self.request().status_code, 201)
        stale = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
            'terms_version': shift_engagement_terms_version(original),
        }, format='json')
        self.assertEqual(stale.status_code, 409, stale.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)
        self.assertIsNone(ShiftOfferRequirementRevision.objects.get().reviewed_at)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        current = self.accept()
        self.assertEqual(current['requirements_version'], 1)

    def test_lost_response_replay_is_stable_and_changed_body_or_later_version_cannot_rewrite(self):
        key = uuid4()
        first = self.request(request_id=key)
        replay = self.request(request_id=key)
        self.assertEqual((first.status_code, replay.status_code), (201, 200))
        self.assertEqual(first.data, replay.data)
        self.assertEqual(self.request([COVER], request_id=key).status_code, 409)
        self.assertEqual(ShiftOfferRequirementRevision.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='offer_requirements_changed').count(), 1)
        self.assertEqual(self.request([COVER], version=1).status_code, 201)
        self.assertEqual(self.request(request_id=key).status_code, 409)
        self.assertEqual(self.review(version=1).status_code, 409)
        self.assertIsNone(ShiftOfferRequirementRevision.objects.get(version=2).reviewed_at)

    def test_only_current_managers_can_write_and_only_the_worker_can_review_or_decline(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        comms = make_user('PHARMACIST')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        for actor in (self.worker, self.outsider, comms):
            self.assertEqual(self.request(actor=actor).status_code, 404)
        key = uuid4()
        self.assertEqual(self.request(actor=manager, request_id=key).status_code, 201)
        self.assertEqual(self.review(actor=manager).status_code, 404)
        self.assertEqual(self.review(actor=self.outsider).status_code, 404)
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        self.assertEqual(self.request(actor=manager, request_id=key).status_code, 404)
        self.assertEqual(client_for(manager).get(self.list_url).status_code, 404)
        self.assertEqual(client_for(self.outsider).get(self.url).status_code, 404)
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        self.assertEqual(self.request().status_code, 403)

    def test_exact_worker_decline_is_recoverable_and_stale_condition_decline_is_refused(self):
        self.assertEqual(self.request().status_code, 201)
        self.assertEqual(self.request([COVER], version=1).status_code, 201)
        actor = client_for(self.worker)
        self.assertEqual(actor.post(self.decline_url, {'requirements_version': 1}, format='json').status_code, 409)
        first = actor.post(self.decline_url, {'requirements_version': 2}, format='json')
        second = actor.post(self.decline_url, {'requirements_version': 2}, format='json')
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(first.data, second.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertIsNotNone(ShiftOfferRequirementRevision.objects.get(version=2).declined_at)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        receipt = actor.get(self.url)
        self.assertEqual(receipt.status_code, 200, receipt.data)
        self.assertEqual((receipt.data['status'], receipt.data['version']), (ShiftOffer.Status.DECLINED, 2))
        self.assertIsNotNone(receipt.data['declined_at'])
        self.assertFalse(receipt.data['can_decline'])
        self.assertFalse(receipt.data['can_review'])
        self.assertEqual(actor.get('/api/v1/shift-offer-requirements/').data, [])
        self.assertFalse(notification_is_authorized(self.notice().notification))

    def test_soft_deleted_actor_and_recipient_are_refused_even_if_an_active_flag_is_stale(self):
        users = type(self.owner).objects
        users.filter(pk=self.owner.pk).update(deleted_at=timezone.now())
        self.assertEqual(self.request().status_code, 403)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())
        users.filter(pk=self.owner.pk).update(deleted_at=None)
        self.assertEqual(self.request().status_code, 201)
        event = self.notice()
        users.filter(pk=self.worker.pk).update(deleted_at=timezone.now())
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 403)
        self.assertEqual(self.review().status_code, 403)
        self.assertFalse(notification_is_authorized(event.notification))
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()

    def test_only_current_profile_capabilities_and_supported_evidence_modes_can_be_requested(self):
        invalid = [[{'code': 'ID', 'mode': 'PROFILE'}], [{'code': 'UNKNOWN', 'mode': 'VERIFIED'}],
                   [ID, ID], [{'code': 'SKILL:FRED', 'mode': 'VERIFIED'}], [{'code': 'ID', 'mode': 'VERIFIED', 'met': True}]]
        for choices in invalid:
            self.assertEqual(self.request(choices).status_code, 400)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())
        self.assertEqual(self.request([VACCINATION]).status_code, 201)
        self.profile.skills = ['VACCINATION']
        self.profile.skill_certificates = {'VACCINATION': {'path': 'synthetic-vaccinator-training.pdf', 'verified': False}}
        self.profile.save(update_fields=['skills', 'skill_certificates'])
        self.assertFalse(evidence_status(self.offer)[0]['met'])
        self.profile.skill_certificates['VACCINATION']['verified'] = True
        self.profile.save(update_fields=['skill_certificates'])
        self.assertTrue(evidence_status(self.offer)[0]['met'])
        self.profile.skills = []
        self.profile.save(update_fields=['skills'])
        self.assertFalse(evidence_status(self.offer)[0]['met'])

    def test_profile_claim_mode_uses_the_existing_registry_identity_without_inventing_verification(self):
        self.assertEqual(self.request([{'code': 'SKILL:FRED', 'mode': 'PROFILE'}]).status_code, 201)
        self.profile.skills = ['FRED']
        self.profile.save(update_fields=['skills'])
        self.assertTrue(evidence_status(self.offer)[0]['met'])
        self.assertEqual(evidence_status(self.offer)[0]['state'], 'shown')

    def test_indemnity_must_cover_every_booked_work_date_including_overnight_work(self):
        self.slot.start_time, self.slot.end_time = time(22), time(2)
        self.slot.save(update_fields=['start_time', 'end_time'])
        self.assertEqual(self.request([COVER]).status_code, 201)
        self.profile.indemnity_certificate = 'synthetic-cover.pdf'
        self.profile.indemnity_expiry = self.slot.date
        self.profile.save(update_fields=['indemnity_certificate', 'indemnity_expiry'])
        self.assertFalse(evidence_status(self.offer)[0]['met'])
        self.profile.indemnity_expiry += timedelta(days=1)
        self.profile.save(update_fields=['indemnity_expiry'])
        self.assertTrue(evidence_status(self.offer)[0]['met'])
        self.profile.indemnity_certificate = None
        self.profile.save(update_fields=['indemnity_certificate'])
        self.assertFalse(evidence_status(self.offer)[0]['met'])

    def test_unknown_or_collectible_checkout_prevents_request_changes_and_confirmed_work_never_changes(self):
        self.accept()
        for state in (FulfillmentCheckout.State.PREPARED, FulfillmentCheckout.State.OPEN,
                      FulfillmentCheckout.State.UNKNOWN, FulfillmentCheckout.State.COMPLETE):
            attempt = self.checkout(state)
            self.assertEqual(self.request().status_code, 409)
            attempt.delete()
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())
        expired = self.checkout(FulfillmentCheckout.State.EXPIRED)
        self.assertEqual(self.request().status_code, 201)
        expired.delete()
        self.assertEqual(self.request([], version=1).status_code, 201)
        self.assertEqual(self.confirm().status_code, 200)
        self.assertEqual(self.request(version=2).status_code, 409)

    def test_current_inbox_and_serializer_expose_only_the_authorized_version_and_ignore_write_spoofing(self):
        self.assertEqual(self.request().status_code, 201)
        worker = client_for(self.worker)
        own = worker.get('/api/v1/shift-offer-requirements/')
        self.assertEqual(own.status_code, 200)
        self.assertEqual([row['offer_id'] for row in own.data], [self.offer.pk])
        self.assertEqual(own.data[0]['options'], [])
        self.assertEqual(client_for(self.outsider).get('/api/v1/shift-offer-requirements/').data, [])
        path = f'/api/v1/shift-offers/{self.offer.pk}/'
        data = worker.get(path).data
        self.assertEqual(data['booking_requirements']['version'], 1)
        self.assertEqual(data['engagement_terms_preview']['requirements_version'], 1)
        worker.patch(path, {'booking_requirements': {'version': 999, 'requirements': []}}, format='json')
        self.assertEqual(ShiftOfferRequirementRevision.objects.get().version, 1)

    def test_manager_requirements_do_not_bypass_the_current_public_candidate_reveal_boundary(self):
        self.worker.first_name, self.worker.last_name = 'Private', 'Candidate'
        self.worker.save(update_fields=['first_name', 'last_name'])
        self.profile.gov_id_verified = True
        self.profile.save(update_fields=['gov_id_verified'])
        requested = self.request()
        self.assertEqual(requested.status_code, 201, requested.data)
        manager = client_for(self.owner)
        for data in (requested.data, manager.get(self.url).data, manager.get(self.list_url).data[0],
                     manager.get(f'/api/v1/shift-offers/{self.offer.pk}/').data['booking_requirements']):
            self.assertEqual(data['worker_name'], 'Candidate')
            self.assertEqual(data['requirements'], [{**ID, 'label': 'Verified identity',
                'met': False, 'state': 'profile_not_revealed', 'profile_section': None}])
            self.assertNotIn(self.worker.email, str(data))
        own = client_for(self.worker).get(self.url)
        self.assertEqual(own.data['worker_name'], 'Private Candidate')
        self.assertTrue(own.data['requirements'][0]['met'])
        self.shift.revealed_users.add(self.worker)
        revealed = manager.get(self.url)
        self.assertEqual(revealed.data['worker_name'], 'Private Candidate')
        self.assertTrue(revealed.data['requirements'][0]['met'])
        self.shift.revealed_users.remove(self.worker)
        hidden_again = manager.get(self.url)
        self.assertEqual(hidden_again.data['worker_name'], 'Candidate')
        self.assertEqual(hidden_again.data['requirements'][0]['state'], 'profile_not_revealed')

    def test_offer_preferences_are_respected_and_queued_old_versions_never_disclose_current_details(self):
        self.assertEqual(self.request().status_code, 201)
        old = self.notice()
        for private in (self.pharmacy.name, self.owner.email, 'synthetic-vaccinator-training.pdf'):
            self.assertNotIn(private, old.notification.body)
        self.assertEqual(self.request([COVER], version=1).status_code, 201)
        self.assertFalse(notification_is_authorized(old.notification))
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(old.pk)
        smtp.assert_not_called()
        current = self.notice()
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(current.pk)
        smtp.assert_called_once()
        self.assertIn('professional indemnity', smtp.call_args.args[1])
        self.assertIn(f'/dashboard/offer-requirements/{self.offer.pk}', smtp.call_args.args[1])
        AlertPreference.objects.create(user=self.worker, category='offers', app_enabled=False, email_enabled=False)
        self.assertEqual(self.request([ID], version=2).status_code, 201)
        event = self.notice()
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(client_for(self.worker).get(self.url).data['requirements'][0]['code'], 'ID')

    def test_a_receipt_failure_rolls_back_the_manager_requirement_revision(self):
        with patch('notifications.alerts.AlertEvent.objects.get_or_create', side_effect=RuntimeError('receipt unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'receipt unavailable'):
                self.request()
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())

    def test_current_status_deadline_controls_commands_and_queued_delivery_without_waiting_for_a_cleanup_task(self):
        self.assertEqual(self.request().status_code, 201)
        self.offer.expires_at = timezone.now() - timedelta(minutes=1)
        self.offer.save(update_fields=['expires_at'])
        event = self.notice()
        self.assertFalse(notification_is_authorized(event.notification))
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.assertEqual(self.review().status_code, 409)

        # Acceptance has its own payment deadline; the earlier offer-response
        # deadline no longer closes the accepted, still payable offer.
        self.offer.expires_at = timezone.now() + timedelta(minutes=1)
        self.offer.save(update_fields=['expires_at'])
        self.accept()
        self.offer.expires_at = timezone.now() - timedelta(minutes=1)
        self.offer.pay_by_at = timezone.now() + timedelta(hours=1)
        self.offer.save(update_fields=['expires_at', 'pay_by_at'])
        changed = self.request([COVER], version=1)
        self.assertEqual(changed.status_code, 201, changed.data)
        self.assertTrue(notification_is_authorized(self.notice().notification))
        self.offer.pay_by_at = timezone.now() - timedelta(minutes=1)
        self.offer.save(update_fields=['pay_by_at'])
        self.assertFalse(notification_is_authorized(self.notice().notification))
        self.assertEqual(self.review(version=2).status_code, 409)

    def test_overseas_explorer_mobile_waiver_keeps_its_base_identity_requirement_without_a_manager_request(self):
        from onboarding.models import ExplorerOnboarding
        from rest_framework.exceptions import ValidationError
        from shifts.booking import validate_posted_booking_credentials

        explorer = make_user('EXPLORER', is_otp_verified=True, mobile_check_skipped=True)
        profile = ExplorerOnboarding.objects.create(user=explorer, role_type='OVERSEAS', verified=True)
        self.shift.role_needed = 'EXPLORER'
        self.shift.rate_type = None
        self.shift.fixed_rate = None
        self.shift.save(update_fields=['role_needed', 'rate_type', 'fixed_rate'])
        self.offer.user = explorer
        self.offer.engagement_terms_snapshot = {'booking_occurrence_ids': [f'{self.slot.pk}:{self.slot.date}']}
        self.offer.save(update_fields=['user', 'engagement_terms_snapshot'])
        with self.assertRaises(ValidationError) as refusal:
            validate_posted_booking_credentials(self.offer)
        self.assertEqual(refusal.exception.detail['code'], 'worker_id_required')
        profile.gov_id_verified = True
        profile.save(update_fields=['gov_id_verified'])
        validate_posted_booking_credentials(self.offer)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_optional_conditions_do_not_replace_the_base_verified_profile_gate(self):
        self.profile.verified = False
        self.profile.save(update_fields=['verified'])
        response = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {}, format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(ShiftSlotAssignment.objects.exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
@override_settings(AHPRA_ENFORCEMENT_ENABLED=False, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class OfferRequirementConcurrencyTests(RequirementFixture, TransactionTestCase):
    from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as Helpers
    background = Helpers.worker
    assert_waiting_for_lock = Helpers.assert_waiting_for_lock

    def join(self, tasks):
        results = []
        for thread, _pid, queue in tasks:
            thread.join(18)
            self.assertFalse(thread.is_alive(), 'The requirement/booking race deadlocked.')
            state, result = queue.get(timeout=2)
            self.assertEqual(state, 'ok', result)
            results.append(result)
        return results

    def test_identical_manager_commands_wait_for_the_shift_and_create_one_revision_and_notice(self):
        key = uuid4()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            tasks = [self.background(lambda: self.request(request_id=key).status_code) for _ in range(2)]
            for _thread, pid, _queue in tasks:
                self.assert_waiting_for_lock(pid)
        self.assertEqual(sorted(self.join(tasks)), [200, 201])
        self.assertEqual(ShiftOfferRequirementRevision.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='offer_requirements_changed').count(), 1)

    def test_requirement_committed_before_waiting_confirmation_prevents_unreviewed_finalization(self):
        self.accept()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            task = self.background(lambda: self.confirm().status_code)
            self.assert_waiting_for_lock(task[1])
            self.assertEqual(self.request().status_code, 201)
        self.assertEqual(self.join([task]), [400])
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_confirmation_committed_before_waiting_requirement_request_keeps_booking_unchanged(self):
        self.accept()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            task = self.background(lambda: self.request().status_code)
            self.assert_waiting_for_lock(task[1])
            self.assertEqual(self.confirm().status_code, 200)
        self.assertEqual(self.join([task]), [409])
        self.assertEqual(ShiftSlotAssignment.objects.filter(source_offer=self.offer).count(), 1)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())

    def test_waiting_request_cannot_change_conditions_after_a_provider_attempt_is_recorded(self):
        self.accept()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            task = self.background(lambda: self.request().status_code)
            self.assert_waiting_for_lock(task[1])
            attempt = self.checkout(FulfillmentCheckout.State.UNKNOWN)
        self.assertEqual(self.join([task]), [409])
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.UNKNOWN)
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())

    def test_a_waiting_request_rechecks_revoked_manager_authority_after_the_shift_lock(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            task = self.background(lambda: self.request(actor=manager).status_code)
            self.assert_waiting_for_lock(task[1])
            grant.is_active = False
            grant.save(update_fields=['is_active'])
        self.assertEqual(self.join([task]), [404])
        self.assertFalse(ShiftOfferRequirementRevision.objects.exists())
        self.assertFalse(AlertEvent.objects.filter(kind='offer_requirements_changed').exists())

    def test_current_profile_evidence_revoked_before_waiting_confirmation_is_rechecked(self):
        self.profile.gov_id_verified = True
        self.profile.save(update_fields=['gov_id_verified'])
        self.assertEqual(self.request().status_code, 201)
        self.accept()
        with transaction.atomic():
            locked = PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
            task = self.background(lambda: self.confirm().status_code)
            self.assert_waiting_for_lock(task[1])
            locked.gov_id_verified = False
            locked.save(update_fields=['gov_id_verified'])
        self.assertEqual(self.join([task]), [400])
        self.assertFalse(ShiftSlotAssignment.objects.exists())
