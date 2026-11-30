"""Current identity and pharmacy restrictions gate new trade, preserving private records."""
from datetime import timedelta
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from marketplace.models import (IdentityVerification, MarketplaceExchange, MarketplaceListing,
    MarketplaceNotificationOutbox, MarketplaceRestriction, MarketplaceReservation)
from marketplace.notification_port import record_marketplace_update
from marketplace import notification_events
from marketplace.test_agreement_terms import AgreementFixture
from marketplace.test_receiving_manager import TransferFixture
from marketplace.test_replay import API
from notifications.models import AlertEvent
from organizations.models import Pharmacy


class RestrictionFixture:
    def restrict(self, *, user=None, pharmacy=None, starts=None, ends=None):
        return MarketplaceRestriction.objects.create(user=user, pharmacy=pharmacy, reason='A current trade restriction',
            starts_at=starts or timezone.now() - timedelta(minutes=1), ends_at=ends)

    def contact(self, listing, user=None, pharmacy=None):
        return self.client_for(user or self.nadia).post(API + f'listings/{listing.pk}/enquiries/',
            {'client_request_id': str(uuid4()), 'buying_pharmacy': (pharmacy or self.nadia_site).pk}, format='json')


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_READ_ENABLED=True)
class CurrentTradePolicyTests(RestrictionFixture, AgreementFixture, TestCase):
    def test_explicit_revocation_cannot_be_overridden_by_legacy_profile_verification(self):
        self.tom_profile.gov_id_verified = True; self.tom_profile.save(update_fields=['gov_id_verified'])
        for status in ('REVOKED', 'REJECTED'):
            IdentityVerification.objects.filter(user=self.tom).update(status=status)
            result = self.client_for(self.tom).get(API + 'me/access/').data
            self.assertFalse(result['can_trade_personally'], status)
            self.assertIn('IDENTITY_UNVERIFIED', {row['code'] for row in result['blockers']})
            denied = self.client_for(self.tom).post(API + 'listings/', self.create_payload(), format='json')
            self.assertEqual(denied.status_code, 403, denied.data)
        self.assertFalse(MarketplaceListing.objects.filter(creator=self.tom).exists())

    def test_pharmacy_restriction_removes_only_that_site_from_new_trade_options(self):
        other = Pharmacy.objects.create(name='Unrestricted site', owner=self.tom_profile, verified=True)
        self.restrict(pharmacy=self.tom_site)
        access = self.client_for(self.tom).get(API + 'me/listing-options/').data
        self.assertTrue(access['can_trade_personally'])
        self.assertTrue(access['can_trade_for_pharmacy'])
        self.assertEqual({row['id'] for row in access['eligible_pharmacies']}, {other.pk})
        self.restrict(pharmacy=other)
        access = self.client_for(self.tom).get(API + 'me/access/').data
        self.assertTrue(access['can_trade_personally'])
        self.assertFalse(access['can_trade_for_pharmacy'])
        self.assertEqual(access['eligible_pharmacies'], [])
        self.assertEqual(access['blockers'], [])

    def test_legacy_verified_without_rejection_and_explicit_verified_positive_paths_remain(self):
        self.tom_profile.gov_id_verified = True; self.tom_profile.save(update_fields=['gov_id_verified'])
        IdentityVerification.objects.filter(user=self.tom).delete()
        self.assertTrue(self.client_for(self.tom).get(API + 'me/access/').data['can_trade_personally'])
        IdentityVerification.objects.create(user=self.tom, status='PENDING', assurance_method='REVIEW')
        self.assertTrue(self.client_for(self.tom).get(API + 'me/access/').data['can_trade_personally'])
        self.tom_profile.gov_id_verified = False; self.tom_profile.save(update_fields=['gov_id_verified'])
        IdentityVerification.objects.filter(user=self.tom).update(status='VERIFIED')
        self.assertTrue(self.client_for(self.tom).get(API + 'me/access/').data['can_trade_personally'])

    def test_restricted_site_cannot_create_edit_relist_or_accept_but_personal_and_other_site_can_trade(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.restrict(pharmacy=self.tom_site)
        response = self.client_for(self.tom).post(API + 'listings/', self.create_payload(), format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(self.client_for(self.tom).patch(API + f'listings/{listing.pk}/',
            {'title': 'Forbidden change', 'expected_version': listing.version}, format='json').status_code, 403)
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 403)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 403)
        self.assertEqual(self.contact(listing).status_code, 403)
        self.assertEqual(self.proposed(exchange, actor=self.tom).status_code, 409)
        self.assertEqual(self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').status_code, 200)
        self.assertEqual(self.client_for(self.tom).get(API + 'me/listings/dashboard/').data[0]['allowed_actions'], [])
        other = Pharmacy.objects.create(name='Allowed site', owner=self.tom_profile, verified=True)
        response = self.client_for(self.tom).post(API + 'listings/', self.create_payload(pharmacy=other.pk), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.category.context = 'BOTH'; self.category.save(update_fields=['context'])
        response = self.client_for(self.tom).post(API + 'listings/', self.create_payload(seller_context='PERSONAL', pharmacy=None), format='json')
        self.assertEqual(response.status_code, 201, response.data)

    def test_restricted_buyer_site_cannot_contact_or_negotiate_and_seller_cannot_accept_it(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.restrict(pharmacy=self.nadia_site)
        self.assertEqual(self.contact(listing).status_code, 403)
        self.assertEqual(self.proposed(exchange).status_code, 409)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 403)
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        self.assertEqual(self.client_for(self.nadia).get(API + f'exchanges/{exchange.pk}/').status_code, 200)
        actions = self.client_for(self.nadia).get(API + f'exchanges/{exchange.pk}/').data['allowed_actions']
        self.assertEqual(set(actions), {'message', 'cancel'})
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'cancel').status_code, 200)
        other = Pharmacy.objects.create(name='Buyer alternative', owner=self.nadia_profile, verified=True)
        self.assertEqual(self.contact(listing, pharmacy=other).status_code, 201)

    def test_revoked_seller_and_buyer_cannot_start_or_accept_new_trade_but_can_read_existing_exchange(self):
        listing = self.published(); exchange = self.enquiry(listing)
        for user, profile in ((self.tom, self.tom_profile), (self.nadia, self.nadia_profile)):
            profile.gov_id_verified = True; profile.save(update_fields=['gov_id_verified'])
            IdentityVerification.objects.filter(user=user).update(status='REVOKED')
            self.assertEqual(self.contact(listing).status_code, 403)
            self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 403)
            self.assertEqual(self.proposed(exchange, actor=user).status_code, 409)
            self.assertEqual(self.client_for(user).get(API + f'exchanges/{exchange.pk}/').status_code, 200)
            IdentityVerification.objects.filter(user=user).update(status='VERIFIED')
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)

    def test_future_expired_and_ended_restrictions_do_not_block_current_trade(self):
        now = timezone.now()
        self.restrict(pharmacy=self.tom_site, starts=now + timedelta(days=1))
        self.restrict(pharmacy=self.tom_site, starts=now - timedelta(days=2), ends=now - timedelta(days=1))
        current = self.restrict(pharmacy=self.tom_site)
        self.assertFalse(self.client_for(self.tom).get(API + 'me/access/').data['can_trade_for_pharmacy'])
        current.ends_at = now; current.save(update_fields=['ends_at'])
        self.assertTrue(self.client_for(self.tom).get(API + 'me/access/').data['can_trade_for_pharmacy'])
        self.assertEqual(self.client_for(self.tom).post(API + 'listings/', self.create_payload(), format='json').status_code, 201)

    def test_accepted_parties_can_finish_delivery_after_new_trade_is_restricted(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        exchange.refresh_from_db(); agreed = exchange.agreed_terms
        self.restrict(pharmacy=self.tom_site); self.restrict(user=self.nadia)
        IdentityVerification.objects.filter(user=self.tom).update(status='REVOKED')
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'confirm-completion').status_code, 200)
        exchange.refresh_from_db()
        response = self.exchange_action(self.tom, exchange, 'confirm-completion')
        self.assertEqual(response.status_code, 200, response.data)
        exchange.refresh_from_db(); listing.refresh_from_db()
        self.assertEqual((exchange.state, listing.availability_status), ('COMPLETED', 'COMPLETED'))
        self.assertEqual(exchange.agreed_terms, agreed)
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 403)

    def test_restriction_notice_and_existing_exchange_notice_remain_readable_to_current_owner(self):
        listing = self.published(); exchange = self.enquiry(listing)
        restriction = self.restrict(pharmacy=self.tom_site)
        record_marketplace_update(event_type='restriction_changed', target_type='restriction', target_id=restriction.pk, version=1)
        for row in MarketplaceNotificationOutbox.objects.filter(recipient=self.tom, event_type__in=('restriction_changed', 'exchange_created')):
            self.assertTrue(notification_events.dispatch_marketplace_update(row.pk))
            event = AlertEvent.objects.get(event_key=f'marketplace:{row.pk}', user=self.tom)
            self.assertEqual(self.client_for(self.tom).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
        Pharmacy.objects.filter(pk=self.tom_site.pk).update(owner=self.nadia_profile)
        for event in AlertEvent.objects.filter(user=self.tom):
            self.assertEqual(self.client_for(self.tom).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
        self.assertEqual(self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').status_code, 404)

    def test_new_trade_retry_rechecks_pharmacy_restriction_while_original_record_stays_readable(self):
        payload = self.create_payload()
        created = self.client_for(self.tom).post(API + 'listings/', payload, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.restrict(pharmacy=self.tom_site)
        self.assertEqual(self.client_for(self.tom).post(API + 'listings/', payload, format='json').status_code, 403)
        rows = self.client_for(self.tom).get(API + 'me/listings/dashboard/').data
        self.assertEqual([row['id'] for row in rows], [created.data['id']])
        self.assertEqual(MarketplaceListing.objects.filter(creator=self.tom).count(), 1)

    def test_queued_new_opportunity_is_suppressed_after_the_buying_pharmacy_is_restricted(self):
        listing = self.published()
        record_marketplace_update(event_type='audience_expanded', target_type='listing', target_id=listing.pk,
                                  version='policy-test', previous_circle='OWNED_CHAIN')
        row = MarketplaceNotificationOutbox.objects.get(event_type='audience_expanded', recipient=self.nadia)
        self.restrict(pharmacy=self.nadia_site)
        self.assertFalse(notification_events.dispatch_marketplace_update(row.pk))
        row.refresh_from_db()
        self.assertEqual(row.status, 'SUPPRESSED')
        self.assertFalse(AlertEvent.objects.filter(event_key=f'marketplace:{row.pk}').exists())

    def test_pharmacy_restriction_does_not_become_a_global_user_restriction(self):
        self.restrict(pharmacy=self.nadia_site)
        self.category.context = 'BOTH'; self.category.save(update_fields=['context'])
        response = self.client_for(self.tom).post(API + 'listings/', self.create_payload(seller_context='PERSONAL', pharmacy=None), format='json')
        listing = MarketplaceListing.objects.get(pk=response.data['id'])
        self.submit(listing.pk, uuid4()); listing.refresh_from_db()
        response = self.client_for(self.nadia).post(API + f'listings/{listing.pk}/enquiries/', {'client_request_id': str(uuid4())}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.contact(listing).status_code, 403)


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class CurrentTransferPolicyTests(RestrictionFixture, TransferFixture, TestCase):
    def test_restricted_destination_cannot_create_or_authorise_new_transfer(self):
        row = self.propose(); self.restrict(pharmacy=self.destination)
        response = self.client_for(self.tom).post(API + f'listings/{self.listing_id}/internal-transfers/',
            {'destination_pharmacy': self.destination.pk}, format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 403)
        detail = self.client_for(self.manager).get(API + f'internal-transfers/{row["id"]}/')
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['allowed_actions'], ['decline'])
        self.assertEqual(self.act(self.manager, row, 'decline').status_code, 200)

    def test_source_restriction_blocks_new_consent_but_preserves_owner_and_manager_history(self):
        row = self.propose(); self.restrict(pharmacy=self.tom_site)
        for user in (self.tom, self.manager):
            detail = self.client_for(user).get(API + f'internal-transfers/{row["id"]}/')
            self.assertEqual(detail.status_code, 200)
            self.assertNotIn('authorise', detail.data['allowed_actions'])
        self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 409)
        self.assertEqual(self.act(self.tom, row, 'cancel').status_code, 200)

    def test_in_transit_receipt_can_complete_after_restriction_without_reopening_stock(self):
        row = self.propose(); row = self.act(self.manager, row, 'authorise').data
        row = self.act(self.tom, row, 'dispatch').data
        self.restrict(pharmacy=self.tom_site); self.restrict(pharmacy=self.destination); self.restrict(user=self.tom)
        received = self.act(self.manager, row, 'receive')
        self.assertEqual(received.status_code, 200, received.data)
        listing = MarketplaceListing.objects.get(pk=self.listing_id)
        self.assertEqual(listing.availability_status, 'COMPLETED')
        self.assertEqual(self.client_for(self.tom).get(API + f'internal-transfers/{row["id"]}/').status_code, 200)
        self.assertEqual(self.client_for(self.manager).get(API + f'internal-transfers/{row["id"]}/').status_code, 200)

    def test_restricted_receiving_actor_cannot_create_a_new_commitment_but_keeps_its_record(self):
        row = self.propose(); self.restrict(user=self.manager)
        self.assertEqual(self.client_for(self.manager).get(API + f'internal-transfers/{row["id"]}/').status_code, 200)
        self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 403)
        self.assertEqual(self.act(self.manager, row, 'decline').status_code, 200)
