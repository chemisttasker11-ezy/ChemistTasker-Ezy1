"""AHPRA gates public applications while preserving internal member access."""
from datetime import date, datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import caches
from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import AhpraCheck, PharmacistOnboarding
from onboarding.test_ahpra_desktop import TEST_CACHES, check_fixture, profile_fixture
from organizations.proprietor_test_support import verified_publication_proprietor
from onboarding.verification.state import (
    ahpra_frozen, ahpra_state, apply_state_transition, member_suspension_note, require_public_ahpra,
)
from shifts.access import ShiftActionRefused
from shifts.models import ShiftCounterOffer, ShiftInterest, ShiftOffer, ShiftSlotAssignment


@override_settings(AHPRA_SOURCE='desktop', CACHES=TEST_CACHES,
                   CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}})
class AhpraApplicationGateTests(TestCase):
    def setUp(self):
        caches['ahpra'].clear()
        self.profile = profile_fixture()
        self.user = self.profile.user
        self.check = check_fixture(self.profile, status='done', outcome='not_found',
                                   completed_at=timezone.now())
        owner, pharmacy = make_owner_with_pharmacy()
        verified_publication_proprietor(pharmacy, owner)
        self.shift, self.slot, assignment = make_assignment(
            pharmacy, owner, self.user, timezone.localdate() + timedelta(days=5))
        self.shift.role_needed = 'PHARMACIST'
        self.shift.save(update_fields=['role_needed'])
        assignment.delete()
        self.offer = ShiftOffer.objects.create(shift=self.shift, user=self.user, slot=self.slot)
        self.client = client_for(self.user)

    def refused(self, path):
        response = self.client.post(f'/api/v1/{path}', {}, format='json')
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json(), {'code': 'ahpra_not_found', 'detail': ahpra_state(self.profile)['note']})
        self.assertFalse(ShiftInterest.objects.filter(user=self.user).exists())
        self.assertFalse(ShiftCounterOffer.objects.filter(user=self.user).exists())
        self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.user).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_not_found_blocks_express_interest(self):
        self.refused(f'shifts/{self.shift.pk}/express_interest/')

    def test_not_found_blocks_counter_offer(self):
        self.refused(f'shifts/{self.shift.pk}/counter-offers/')

    def test_not_found_claim_keeps_visibility_boundary(self):
        response = self.client.post(f'/api/v1/community-shifts/{self.shift.pk}/claim-shift/', {}, format='json')
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(response.json()['code'], 'shift_not_accessible')
        self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.user).exists())

    def test_not_found_blocks_offer_accept(self):
        self.refused(f'shift-offers/{self.offer.pk}/accept/')

    def test_not_found_does_not_freeze_other_endpoints(self):
        self.assertEqual(self.client.get('/api/v1/shift-saved/').status_code, 200)

    def test_type_not_accepted_blocks_public_actions_without_freezing(self):
        self.set_state('type_not_accepted')
        apply_state_transition(self.profile, {'state': 'pending'})
        for path in (f'shifts/{self.shift.pk}/express_interest/',
                     f'shifts/{self.shift.pk}/counter-offers/', f'shift-offers/{self.offer.pk}/accept/'):
            with self.subTest(path=path):
                response = self.client.post(f'/api/v1/{path}', {}, format='json')
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json(), {
                    'code': 'ahpra_type_not_accepted', 'detail': ahpra_state(self.profile)['note'],
                })
        self.assertFalse(ahpra_frozen(self.user))
        self.assertEqual(self.client.get('/api/v1/shift-saved/').status_code, 200)
        self.assertFalse(ShiftInterest.objects.filter(user=self.user).exists())
        self.assertFalse(ShiftCounterOffer.objects.filter(user=self.user).exists())
        self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.user).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_unreadable_public_apply_refused_without_freeze_or_cancellation(self):
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome='review', register_data={'registration_status': 'Unknown'})
        with patch('onboarding.verification.state.announce_suspension') as announce:
            with self.captureOnCommitCallbacks(execute=True):
                apply_state_transition(self.profile, {'state': 'ok'})
            for path in (f'shifts/{self.shift.pk}/express_interest/', f'shift-offers/{self.offer.pk}/accept/'):
                response = self.client.post(f'/api/v1/{path}', {}, format='json')
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()['code'], 'ahpra_unreadable')
            announce.assert_not_called()
        self.assertFalse(ahpra_frozen(self.user))
        self.assertFalse(ShiftInterest.objects.filter(user=self.user).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_public_pickup_queues_expiry_recheck_and_still_201(self):
        self.user.is_otp_verified = self.user.is_mobile_verified = True
        self.user.save(update_fields=['is_otp_verified', 'is_mobile_verified'])
        self.profile.verified = self.profile.ahpra_verified = True
        self.profile.ahpra_expiry_date = timezone.localdate() - timedelta(days=1)
        self.profile.save()
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome='verified', register_data={'registration_status': 'Registered', 'registration_type': 'General'},
            completed_at=timezone.now() - timedelta(days=30))
        with patch('onboarding.verification.desktop.enqueue_check') as enqueue, patch('shifts.interest.async_task'):
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.post(f'/api/v1/shifts/{self.shift.pk}/express_interest/', {}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        enqueue.assert_called_once()

    def test_recheck_due_from_stored_expiry_or_last_december(self):
        from onboarding.models import OtherStaffOnboarding
        from onboarding.verification.state import queue_public_recheck

        def due(checked, today, expiry=None, register_expiry=None, profile=self.profile):
            if hasattr(profile, 'ahpra_expiry_date'):
                profile.ahpra_expiry_date = expiry
                profile.save(update_fields=['ahpra_expiry_date'])
            AhpraCheck.objects.filter(pk=self.check.pk).update(
                model_name=profile._meta.object_name, object_pk=profile.pk, outcome='verified',
                register_data={'registration_status': 'Registered', 'registration_type': 'General', 'expiry_date': register_expiry},
                completed_at=timezone.make_aware(datetime.combine(checked, datetime.min.time().replace(hour=12))))
            with patch('onboarding.verification.desktop.enqueue_check') as enqueue, \
                    patch('django.utils.timezone.localdate', return_value=today):
                queue_public_recheck(profile.user)
            return enqueue.called

        d = date
        self.assertFalse(due(d(2026, 10, 15), d(2026, 12, 2), d(2027, 11, 30)))
        self.assertTrue(due(d(2026, 10, 15), d(2027, 12, 1), d(2027, 11, 30)))
        self.assertTrue(due(d(2026, 10, 15), d(2026, 12, 1), d(2026, 11, 30)))
        self.assertFalse(due(d(2026, 12, 1), d(2026, 12, 3), d(2026, 11, 30)))  # that check already ran
        self.assertFalse(due(d(2026, 12, 1), d(2027, 6, 1)))  # no expiry: checked since last 1 December
        self.assertTrue(due(d(2026, 11, 30), d(2026, 12, 1)))
        intern = OtherStaffOnboarding.objects.create(user=make_user('OTHER_STAFF'), role_type='INTERN',
                                                     ahpra_number=self.profile.ahpra_number)
        self.assertFalse(due(d(2026, 10, 15), d(2027, 4, 4), register_expiry='2027-04-04', profile=intern))
        self.assertTrue(due(d(2026, 10, 15), d(2027, 4, 5), register_expiry='2027-04-04', profile=intern))
        with override_settings(AHPRA_SOURCE='scrapingbee'):
            self.assertFalse(due(d(2026, 10, 15), d(2027, 12, 1), d(2027, 11, 30)))

    def test_public_gate_recheck_deduplicates_and_never_checks_internal_member_work(self):
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome='verified', register_data={'registration_status': 'Registered', 'registration_type': 'General'},
            completed_at=timezone.now() - timedelta(days=800))
        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(verified=True, ahpra_verified=True)
        with self.captureOnCommitCallbacks(execute=True):
            require_public_ahpra(self.user, self.shift)
            require_public_ahpra(self.user, self.shift)
        self.assertEqual(AhpraCheck.objects.filter(status='pending', reason='public_recheck').count(), 1)
        self.member(self.shift.pharmacy)
        with patch('onboarding.verification.desktop.enqueue_check') as enqueue:
            with self.captureOnCommitCallbacks(execute=True):
                self.shift.visibility = 'FULL_PART_TIME'
                require_public_ahpra(self.user, self.shift)
            enqueue.assert_not_called()
            # M1 owner rule 1: a member on their own pharmacy's public post gets the public recheck, still deduplicated.
            self.shift.visibility = 'PLATFORM'
            with self.captureOnCommitCallbacks(execute=True):
                require_public_ahpra(self.user, self.shift)
        self.assertEqual(AhpraCheck.objects.filter(status='pending', reason='public_recheck').count(), 1)

    def test_no_periodic_registration_recheck(self):
        from django.conf import settings
        from onboarding import tasks
        self.assertFalse(hasattr(tasks, 'recheck_ahpra_registrations'))
        self.assertFalse(any(row['task'].endswith('.recheck_ahpra_registrations')
                             for row in settings.CELERY_BEAT_SCHEDULE.values()))

    def test_old_number_not_found_does_not_block_corrected_number(self):
        self.profile.ahpra_number = 'PHA0007654321'
        self.profile.save(update_fields=['ahpra_number'])
        from onboarding.verification.state import require_ahpra_application
        require_ahpra_application(self.user)

    def test_registered_needing_review_does_not_get_not_found_error(self):
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome='review', register_data={'registration_status': 'Registered', 'registration_type': 'General'})
        from onboarding.verification.state import require_ahpra_application
        with self.assertRaises(ShiftActionRefused) as refused:
            require_ahpra_application(self.user)
        self.assertEqual(refused.exception.detail['code'], 'ahpra_review')

    def member(self, pharmacy):
        return Membership.objects.create(
            user=self.user, pharmacy=pharmacy, invited_by=pharmacy.owner.user,
            role='PHARMACIST', employment_type='FULL_TIME', is_active=True,
        )

    def test_pending_or_inactive_membership_does_not_unfreeze(self):
        self.set_state('suspended')
        membership = self.member(self.shift.pharmacy)
        for status, active in ((Membership.Status.PENDING, True), (Membership.Status.ACCEPTED, False)):
            with self.subTest(status=status, active=active):
                Membership.objects.filter(pk=membership.pk).update(status=status, is_active=active)
                self.assertTrue(ahpra_frozen(self.user))
                self.assertEqual(self.client.get('/api/v1/shift-saved/').status_code, 403)
                self.assertEqual(self.client.get('/api/v1/my-memberships/').status_code, 200)

    def test_frozen_user_accepts_invitation_and_works_internally_but_not_publicly(self):
        self.set_state('suspended')
        self.user.is_otp_verified = self.user.is_mobile_verified = True
        self.user.save(update_fields=['is_otp_verified', 'is_mobile_verified'])
        owner, pharmacy = make_owner_with_pharmacy('Inviting Pharmacy')
        invite = Membership.objects.create(user=self.user, pharmacy=pharmacy, invited_by=owner, role='PHARMACIST',
                                           employment_type='FULL_TIME', status=Membership.Status.PENDING)
        self.assertTrue(ahpra_frozen(self.user))
        self.assertEqual(self.client.get(f'/api/v1/my-memberships/{invite.pk}/').status_code, 200)
        response = self.client.post(f'/api/v1/my-memberships/{invite.pk}/accept/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        invite.refresh_from_db()
        self.assertEqual((invite.status, invite.is_active), (Membership.Status.ACCEPTED, True))
        self.assertFalse(ahpra_frozen(self.user))
        summary = self.client.get('/api/v1/pharmacist/onboarding/me/').json()['ahpra']
        self.assertEqual((summary['state'], summary['registration_status'], summary['frozen']),
                         ('suspended', 'Suspended', False))
        shift, _, assignment = make_assignment(pharmacy, owner, self.user, timezone.localdate() + timedelta(days=5))
        assignment.delete()
        shift.role_needed, shift.visibility = 'PHARMACIST', 'FULL_PART_TIME'
        shift.save(update_fields=['role_needed', 'visibility'])
        with patch('shifts.interest.async_task'), patch('shifts.browse.async_task'):
            response = self.client.post(f'/api/v1/community-shifts/{shift.pk}/claim-shift/', {}, format='json')
            self.assertIn(response.status_code, (200, 201), response.content)
            self.assertTrue(ShiftSlotAssignment.objects.filter(shift=shift, user=self.user).exists())
            response = self.client.post(f'/api/v1/shifts/{self.shift.pk}/express_interest/', {}, format='json')
        self.assertEqual((response.status_code, response.json()['code']), (403, 'ahpra_suspended'))
        self.assertFalse(ShiftInterest.objects.filter(shift=self.shift, user=self.user).exists())

    def test_frozen_user_accepts_pharmacy_admin_invitation_and_unfreezes(self):
        from organizations.models import PharmacyAdmin
        self.set_state('suspended')
        owner, pharmacy = make_owner_with_pharmacy('Admin Invite Pharmacy')
        invite = Membership.objects.create(user=self.user, pharmacy=pharmacy, invited_by=owner, role='PHARMACIST',
                                           employment_type='FULL_TIME', status=Membership.Status.PENDING)
        admin = PharmacyAdmin.objects.create(user=self.user, pharmacy=pharmacy, membership=invite,
                                             admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=False)
        self.assertTrue(ahpra_frozen(self.user))
        response = self.client.get('/api/v1/pharmacy-admins/my-pending-invitations/')
        self.assertEqual((response.status_code, [i['id'] for i in response.json()]), (200, [admin.pk]))
        response = self.client.post(f'/api/v1/pharmacy-admins/{admin.pk}/accept-invitation/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        invite.refresh_from_db()
        self.assertEqual((invite.status, invite.is_active), (Membership.Status.ACCEPTED, True))
        self.assertFalse(ahpra_frozen(self.user))

    def test_org_admin_invited_member_counts_but_pharmacyless_membership_does_not(self):
        from client_profile.models import Organization
        from users.models import OrganizationMembership

        self.set_state('suspended')
        Membership.objects.create(user=self.user, pharmacy=None, role='PHARMACIST', employment_type='FULL_TIME')
        self.assertTrue(ahpra_frozen(self.user))
        org = Organization.objects.create(name='AHPRA Org')
        pharmacy = self.shift.pharmacy
        pharmacy.organization = org
        pharmacy.save(update_fields=['organization'])
        admin = make_owner_with_pharmacy('Org Admin Pharmacy')[0]
        OrganizationMembership.objects.create(user=admin, organization=org, role='ORG_ADMIN').pharmacies.add(pharmacy)
        Membership.objects.create(user=self.user, pharmacy=pharmacy, invited_by=admin,
                                  role='PHARMACIST', employment_type='CASUAL')
        self.assertFalse(ahpra_frozen(self.user))
        self.shift.visibility = 'FULL_PART_TIME'
        require_public_ahpra(self.user, self.shift)  # member access to the org's own non-public post
        # M1 owner rule 1: own staff booked through their pharmacy's public post use the public checks.
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        from shifts.access import ShiftActionRefused
        with self.assertRaises(ShiftActionRefused) as refused:
            require_public_ahpra(self.user, self.shift)
        self.assertEqual(refused.exception.detail['code'], 'ahpra_suspended')

    def set_state(self, state):
        if state == 'type_not_accepted':
            AhpraCheck.objects.filter(pk=self.check.pk).update(
                outcome=state, register_data={'registration_status': 'Registered', 'registration_type': 'Non Practising'},
            )
            return
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome={'not_found': 'not_found', 'unreadable': 'review'}.get(state, 'rejected'),
            register_data={'suspended': {'registration_status': 'Suspended'},
                           'unreadable': {'registration_status': 'Unknown'},
                           'rejected': {'registration_status': 'Registered', 'registration_type': 'General',
                                        'profession': 'Nursing'}}.get(state, {}),
        )

    def synthetic_group_post(self):
        from organizations.models import Organization, Pharmacy

        organization = Organization.objects.create(name='Synthetic booking group')
        pharmacy = self.shift.pharmacy
        pharmacy.organization = organization
        pharmacy.save(update_fields=['organization'])
        self.member(Pharmacy.objects.create(name='Synthetic group peer', owner=pharmacy.owner,
                                            organization=organization))
        self.shift.visibility = 'ORG_CHAIN'
        self.shift.rate_type = 'FIXED'
        self.shift.fixed_rate = self.slot.rate = Decimal('75.00')
        self.shift.save(update_fields=['visibility', 'rate_type', 'fixed_rate'])
        self.slot.save(update_fields=['rate'])

    def test_confirmed_group_registration_stop_does_not_prevent_sending_offer(self):
        from shifts.test_shift_actions_contract import booking_terms_for_contract, queued_emails

        self.synthetic_group_post()
        self.offer.delete()
        self.set_state('suspended')
        with queued_emails():
            offered = client_for(self.shift.created_by).post(f'/api/v1/shifts/{self.shift.pk}/accept_user/',
                {'user_id': self.user.pk, 'slot_id': self.slot.pk}, format='json')
        self.assertEqual(offered.status_code, 200, offered.data)
        self.assertEqual(offered.data['worker_credentials'], {'ok': False, 'code': 'ahpra_suspended'})
        offer = ShiftOffer.objects.get(pk=offered.data['offer_id'])

        for register_status in ('Suspended', 'Cancelled'):
            with self.subTest(status=register_status), transaction.atomic():
                AhpraCheck.objects.filter(pk=self.check.pk).update(
                    outcome='rejected', register_data={'registration_status': register_status},
                )
                with queued_emails(), patch('shifts.engagement.build_shift_engagement_terms',
                                           side_effect=booking_terms_for_contract):
                    response = self.client.post(f'/api/v1/shift-offers/{offer.pk}/accept/', {}, format='json')
                self.assertEqual(response.status_code, 403, response.data)
                self.assertEqual(response.data.get('code'), 'ahpra_suspended')
                offer.refresh_from_db()
                self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
                self.assertFalse(ShiftSlotAssignment.objects.filter(shift=self.shift).exists())

    def test_group_booking_checks_latest_confirmed_status_without_widening_adverse_class(self):
        from shifts.test_shift_actions_contract import booking_terms_for_contract, confirm_free_booking, queued_emails

        self.synthetic_group_post()
        # Surrendered shares the existing warning classification; it is not the new hard stop.
        AhpraCheck.objects.filter(pk=self.check.pk).update(
            outcome='rejected', register_data={'registration_status': 'Surrendered'},
        )
        self.assertEqual(ahpra_state(self.profile)['state'], 'suspended')
        with queued_emails(), patch('shifts.engagement.build_shift_engagement_terms',
                                   side_effect=booking_terms_for_contract):
            accepted = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {}, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.set_state('suspended')
        with queued_emails():
            confirmation = confirm_free_booking(self.shift.created_by, self.offer)
        self.assertEqual(confirmation.status_code, 400, confirmation.data)
        self.assertEqual(confirmation.data.get('code'), 'candidate_ahpra_ineligible')
        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=self.shift).exists())
        self.set_state('not_found')
        with queued_emails():
            confirmation = confirm_free_booking(self.shift.created_by, self.offer)
        self.assertEqual(confirmation.status_code, 200, confirmation.data)
        self.assertTrue(ShiftSlotAssignment.objects.filter(shift=self.shift, source_offer=self.offer).exists())
        self.set_state('suspended')
        with queued_emails():
            replay = confirm_free_booking(self.shift.created_by, self.offer)
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertTrue(replay.data.get('replayed'))
        self.assertEqual(ShiftSlotAssignment.objects.filter(shift=self.shift, source_offer=self.offer).count(), 1)

    def test_confirmed_group_stop_does_not_replace_own_pharmacy_authority(self):
        from shifts.test_shift_actions_contract import booking_terms_for_contract, queued_emails

        self.synthetic_group_post()
        self.member(self.shift.pharmacy)
        self.set_state('suspended')
        with queued_emails(), patch('shifts.engagement.build_shift_engagement_terms',
                                   side_effect=booking_terms_for_contract):
            response = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.offer.refresh_from_db()
        self.assertNotEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def accepted_synthetic_group_checkout(self):
        from billing.platform_invoice_test_support import configure_platform_invoice_contract
        from shifts.test_shift_actions_contract import booking_terms_for_contract, queued_emails

        configure_platform_invoice_contract(self)
        self.synthetic_group_post()
        owner = self.shift.created_by
        owner.date_joined = timezone.now() - timedelta(days=100)
        owner.save(update_fields=['date_joined'])
        with queued_emails(), patch('shifts.engagement.build_shift_engagement_terms',
                                   side_effect=booking_terms_for_contract), \
                patch('billing.utils.get_billing_state_for_pharmacy', return_value='PAYMENT_REQUIRED'):
            accepted = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {}, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        return client_for(owner), f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/', {'offer_ids': [self.offer.pk]}

    def test_confirmed_group_stop_declines_new_checkout_without_discarding_saved_attempt(self):
        from billing.models import FulfillmentCheckout

        payer, path, payload = self.accepted_synthetic_group_checkout()
        with patch('billing.views.get_billing_state_for_account', return_value='PAYMENT_REQUIRED'), \
                patch('billing.posted_trial.is_billing_active', return_value=True), \
                patch('billing.shift_payments.open_checkout', return_value='https://checkout.example.test/synthetic') as opened:
            self.set_state('suspended')
            refused = payer.post(path, payload, format='json')
            self.assertEqual(refused.status_code, 403, refused.data)
            self.assertEqual(refused.data.get('code'), 'candidate_ahpra_ineligible')
            self.assertFalse(FulfillmentCheckout.objects.filter(shift=self.shift).exists())
            opened.assert_not_called()

            self.set_state('not_found')
            first = payer.post(path, payload, format='json')
            self.assertEqual(first.status_code, 200, first.data)
            self.set_state('suspended')
            replay = payer.post(path, payload, format='json')
            self.assertEqual(replay.status_code, 200, replay.data)
            self.assertEqual(first.data['checkout_id'], replay.data['checkout_id'])
            self.assertEqual(FulfillmentCheckout.objects.filter(shift=self.shift).count(), 1)
            self.assertEqual(str(opened.call_args.args[0].pk), first.data['checkout_id'])

    def test_confirmed_group_stop_gates_proven_unsent_checkout_not_provider_recovery(self):
        from billing.models import FulfillmentCheckout

        payer, path, payload = self.accepted_synthetic_group_checkout()
        saved_url = 'https://checkout.example.test/synthetic-open'
        with patch('billing.views.get_billing_state_for_account', return_value='PAYMENT_REQUIRED'), \
                patch('billing.posted_trial.is_billing_active', return_value=True), \
                patch('billing.stripe_support.stripe.checkout.Session.create',
                      return_value={'id': 'cs_synthetic_group', 'url': saved_url}) as provider:
            # Model a normal interruption between saved preparation and any send.
            with patch('billing.shift_payments.open_checkout', return_value='not-dispatched'):
                prepared = payer.post(path, payload, format='json')
            self.assertEqual(prepared.status_code, 200, prepared.data)
            attempt = FulfillmentCheckout.objects.get(pk=prepared.data['checkout_id'])
            self.assertEqual(attempt.state, FulfillmentCheckout.State.PREPARED)
            self.assertIn('d02_payment_due_at', attempt.parameters)
            self.assertNotIn('d02_first_send_claim', attempt.parameters)
            self.assertFalse(attempt.stripe_session_id or attempt.checkout_url or attempt.payment_id)
            provider.assert_not_called()

            self.set_state('suspended')
            blocked = payer.post(path, payload, format='json')
            self.assertEqual((blocked.status_code, blocked.data.get('code')), (403, 'candidate_ahpra_ineligible'),
                             blocked.data)
            provider.assert_not_called()
            attempt.refresh_from_db()
            self.assertEqual(attempt.state, FulfillmentCheckout.State.PREPARED)
            self.assertNotIn('d02_first_send_claim', attempt.parameters)
            self.assertTrue(attempt.reservations.filter(active=True).exists())

            # Once a legitimate dispatch may have happened, the exact saved
            # request remains recoverable even if credentials later stop new work.
            self.set_state('not_found')
            provider.side_effect = TimeoutError
            unknown = payer.post(path, payload, format='json')
            self.assertEqual(unknown.status_code, 503, unknown.data)
            attempt.refresh_from_db()
            self.assertEqual(attempt.state, FulfillmentCheckout.State.UNKNOWN)
            self.assertNotIn('d02_first_send_claim', attempt.parameters)
            self.assertTrue(attempt.reservations.filter(active=True).exists())
            self.set_state('suspended')
            provider.side_effect = None
            opened = payer.post(path, payload, format='json')
            self.assertEqual(opened.status_code, 200, opened.data)
            self.assertEqual(opened.data['checkout_id'], str(attempt.pk))
            attempt.refresh_from_db()
            self.assertEqual((attempt.state, attempt.stripe_session_id),
                             (FulfillmentCheckout.State.OPEN, 'cs_synthetic_group'))
            recovered = payer.post(path, payload, format='json')
            self.assertEqual(recovered.status_code, 200, recovered.data)
            self.assertEqual((recovered.data['checkout_id'], recovered.data['url']), (str(attempt.pk), saved_url))
            self.assertTrue(attempt.reservations.filter(active=True).exists())
            self.assertEqual(provider.call_count, 2)
            first_send, retry = provider.call_args_list
            self.assertEqual(first_send.kwargs, retry.kwargs)

    @override_settings(ADMINS=[], ADMIN_EMAILS=[])
    def test_wrong_profession_record_revokes_verified_user_and_refuses_public_work(self):
        from onboarding.verification.desktop import apply_ahpra_result, enqueue_check
        from onboarding.test_ahpra_desktop import NUMBER, result
        self.profile.ahpra_verified = self.profile.verified = True
        self.profile.save(update_fields=['ahpra_verified', 'verified'])
        _, _, assignment = make_assignment(self.shift.pharmacy, self.shift.created_by, self.user, self.slot.date)
        check = enqueue_check(self.profile, NUMBER, 'recheck')
        with patch('shifts.cancellation.cancel_upcoming_assignments') as cancel, \
                patch('onboarding.verification.state.announce_suspension') as announce:
            with self.captureOnCommitCallbacks(execute=True):
                self.assertTrue(apply_ahpra_result(check, result(check.pk, profession='Nursing')))
        cancel.assert_called_once_with(self.user, cancel=False)  # listed for review, never cancelled
        announce.assert_not_called()
        self.profile.refresh_from_db()
        self.assertEqual(ahpra_state(self.profile)['state'], 'rejected')
        self.assertFalse(self.profile.ahpra_verified or self.profile.verified)
        for path in (f'shifts/{self.shift.pk}/express_interest/', f'shift-offers/{self.offer.pk}/accept/'):
            with self.subTest(path=path):
                response = self.client.post(f'/api/v1/{path}', {}, format='json')
                self.assertEqual(response.status_code, 403, response.content)
                self.assertEqual(response.json()['code'], 'ahpra_rejected')
        self.assertFalse(ahpra_frozen(self.user))
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.assertFalse(ShiftInterest.objects.filter(user=self.user).exists())

    def test_member_adverse_ahpra_allows_internal_interest_claim_and_accept(self):
        self.member(self.shift.pharmacy)
        self.user.is_otp_verified = self.user.is_mobile_verified = True
        self.user.save(update_fields=['is_otp_verified', 'is_mobile_verified'])
        shift_date = timezone.localdate() + timedelta(days=5)
        for state in ('suspended', 'not_found', 'unreadable', 'type_not_accepted', 'rejected'):
            self.set_state(state)
            for action in ('express_interest', 'claim', 'accept'):
                with self.subTest(state=state, action=action):
                    shift, slot, assignment = make_assignment(
                        self.shift.pharmacy, self.shift.created_by, self.user,
                        shift_date,
                    )
                    shift_date += timedelta(days=1)
                    assignment.delete()
                    shift.role_needed, shift.visibility = 'PHARMACIST', 'FULL_PART_TIME'
                    shift.save(update_fields=['role_needed', 'visibility'])
                    if action == 'accept':
                        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.user)
                        path = f'shift-offers/{offer.pk}/accept/'
                    elif action == 'claim':
                        path = f'community-shifts/{shift.pk}/claim-shift/'
                    else:
                        path = f'shifts/{shift.pk}/express_interest/'
                    with patch('shifts.interest.async_task'), patch('shifts.browse.async_task'):
                        response = self.client.post(f'/api/v1/{path}', {}, format='json')
                    self.assertIn(response.status_code, (200, 201), response.content)
                    if action == 'express_interest':
                        self.assertTrue(ShiftInterest.objects.filter(shift=shift, user=self.user).exists())
                    elif action == 'claim':
                        self.assertTrue(ShiftSlotAssignment.objects.filter(shift=shift, user=self.user).exists())
                    else:
                        offer.refresh_from_db()
                        self.assertIn(offer.status, (ShiftOffer.Status.ACCEPTED, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT))
                    self.assertFalse(ahpra_frozen(self.user))
                    self.assertEqual(self.client.get('/api/v1/shift-saved/').status_code, 200)
                    summary = self.client.get('/api/v1/pharmacist/onboarding/me/')
                    self.assertEqual(summary.status_code, 200, summary.content)
                    self.assertFalse(summary.json()['ahpra']['frozen'])

    def test_member_adverse_ahpra_still_refuses_public_applications(self):
        _, internal_pharmacy = make_owner_with_pharmacy('Internal Pharmacy')
        self.member(internal_pharmacy)
        for state in ('suspended', 'not_found', 'type_not_accepted'):
            self.set_state(state)
            for path in (f'shifts/{self.shift.pk}/express_interest/',
                         f'shifts/{self.shift.pk}/counter-offers/', f'shift-offers/{self.offer.pk}/accept/'):
                with self.subTest(state=state, path=path):
                    response = self.client.post(f'/api/v1/{path}', {}, format='json')
                    self.assertEqual(response.status_code, 403, response.content)
                    self.assertEqual(response.json()['code'], f'ahpra_{state}')
                    if state == 'suspended':
                        self.assertEqual(response.json()['detail'], member_suspension_note('Suspended'))
                        self.assertNotIn('paused', response.json()['detail'])
                    else:
                        self.assertEqual(response.json()['detail'], ahpra_state(self.profile)['note'])
            with self.assertRaises(ShiftActionRefused):
                require_public_ahpra(self.user, self.shift)
            response = self.client.post(f'/api/v1/community-shifts/{self.shift.pk}/claim-shift/', {}, format='json')
            self.assertEqual(response.status_code, 403, response.content)
            self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.user).exists())
            self.assertFalse(ahpra_frozen(self.user))

    @override_settings(ADMINS=[], ADMIN_EMAILS=[])
    def test_suspension_cancels_posted_bookings_and_offers_held_by_members(self):
        self.member(self.shift.pharmacy)
        public, _, public_assignment = make_assignment(
            self.shift.pharmacy, self.shift.created_by, self.user, self.slot.date)
        public.post_anonymously = True  # This booking is held as a public worker.
        public.save(update_fields=['post_anonymously'])
        public_offer = ShiftOffer.objects.create(
            shift=public, slot=public_assignment.slot, user=self.user, status=ShiftOffer.Status.ACCEPTED)
        member_assignments = []
        member_offers = []
        for visibility in ('FULL_PART_TIME', 'PLATFORM'):
            shift, slot, assignment = make_assignment(
                self.shift.pharmacy, self.shift.created_by, self.user, self.slot.date)
            shift.role_needed, shift.visibility = 'PHARMACIST', visibility
            shift.save(update_fields=['role_needed', 'visibility'])
            member_assignments.append(assignment.pk)
            member_offers.append(ShiftOffer.objects.create(
                shift=shift, slot=slot, user=self.user, status=ShiftOffer.Status.ACCEPTED).pk)
        self.set_state('suspended')
        # Import the consumer before patching its source adapter; otherwise its
        # module cache retains the temporary adapter after both patches exit.
        from shifts import cancellation
        canonical_dispatch = cancellation.async_task
        with patch('users.task_dispatch.async_task'), patch('notifications.services.notify_users'), \
                patch.object(cancellation, 'async_task'), patch('onboarding.verification.state.close_chat_sockets') as close:
            with self.captureOnCommitCallbacks(execute=True):
                apply_state_transition(self.profile, {'state': 'ok'})
        self.assertIs(cancellation.async_task, canonical_dispatch)
        close.assert_not_called()
        self.assertFalse(ShiftSlotAssignment.objects.filter(pk=public_assignment.pk).exists())
        public_offer.refresh_from_db()
        self.assertEqual(public_offer.status, ShiftOffer.Status.DECLINED)
        self.assertFalse(ShiftSlotAssignment.objects.filter(pk__in=member_assignments).exists())
        self.assertEqual(ShiftOffer.objects.filter(
            pk__in=member_offers, status=ShiftOffer.Status.DECLINED,
        ).count(), len(member_offers))

    def test_public_only_suspended_user_is_frozen(self):
        self.set_state('suspended')
        self.assertTrue(ahpra_frozen(self.user))
        response = self.client.get('/api/v1/shift-saved/')
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual((response.json()['code'], response.json()['frozen']), ('ahpra_suspended', True))
