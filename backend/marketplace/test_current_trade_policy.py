"""Current identity and pharmacy restrictions gate new trade, preserving private records."""
from datetime import timedelta
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from uuid import uuid4

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase, override_settings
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
from users.models import AccountLifecycle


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
    def test_paused_seller_cannot_publish_or_accept_but_can_read_existing_exchange(self):
        draft_id = self.listing_for()
        exchange = self.enquiry(self.published())
        AccountLifecycle.objects.create(user=self.tom, state=AccountLifecycle.State.PAUSED)

        access = self.client_for(self.tom).get(API + 'me/access/')
        self.assertIn('ACCOUNT_INACTIVE', {row['code'] for row in access.data['blockers']})
        self.assertEqual(self.submit(draft_id, uuid4()).status_code, 403)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 403)
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        self.assertEqual(self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').status_code, 200)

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

    def test_profile_move_pauses_new_trade_and_preserves_agreed_pickup_and_thread(self):
        site = self.tom_site
        site.street_address = 'Suite 2, 15 Main Road'
        site.suburb, site.postcode = 'Brisbane', '4000'
        site.marketplace_review_status = 'APPROVED'
        site.marketplace_reviewed_by, site.marketplace_reviewed_at = self.tom, timezone.now()
        site.save()
        open_listing = self.published()
        listing = self.published()
        exchange = self.enquiry(listing)
        agreed_pickup = 'Collect from the agreed loading bay by appointment.'
        terms = {**exchange.proposed_terms, 'delivery': {
            **exchange.proposed_terms['delivery'], 'notes': agreed_pickup,
        }}
        proposal = self.proposed(exchange, terms=terms)
        self.assertEqual(proposal.status_code, 200, proposal.data)
        exchange.refresh_from_db()
        accepted = self.exchange_action(self.tom, exchange, 'accept')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        exchange.refresh_from_db()
        reservation_id = MarketplaceReservation.objects.get(exchange=exchange).pk
        agreed_terms = exchange.agreed_terms
        self.assertEqual(agreed_terms['delivery']['method'], 'PICKUP')
        self.assertEqual(agreed_terms['delivery']['notes'], agreed_pickup)
        seller, buyer = self.client_for(self.tom), self.client_for(self.nadia)
        detail_url = API + f'exchanges/{exchange.pk}/'
        thread_url = detail_url + 'messages/'
        first = buyer.post(thread_url, {'body': 'I will collect as agreed.'}, format='json')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertIsNone(site.marketplace_rereview_required_at)
        self.assertIn(site.pk, [row['id'] for row in seller.get(API + 'me/access/').data['eligible_pharmacies']])

        moved = seller.patch(f'/api/v1/pharmacies/{site.pk}/',
                             {'street_address': 'Suite 8, 15 Main Road'}, format='json')
        self.assertEqual(moved.status_code, 200, moved.data)
        self.assertTrue(moved.data['marketplace_rereview_required_at'])
        site.refresh_from_db()
        self.assertEqual(site.street_address, 'Suite 8, 15 Main Road')
        self.assertIsNotNone(site.marketplace_rereview_required_at)
        self.assertEqual((site.verified, site.marketplace_review_status, site.marketplace_reviewed_by_id),
                         (True, 'APPROVED', self.tom.pk))
        denied = seller.post(API + 'listings/', self.create_payload(), format='json')
        self.assertEqual((denied.status_code, denied.data['code']), (403, 'PHARMACY_VERIFICATION_REQUIRED'))
        self.assertEqual(self.contact(open_listing).status_code, 404)
        self.assertFalse(MarketplaceExchange.objects.filter(listing=open_listing).exists())
        self.assertEqual(MarketplaceReservation.objects.get(exchange=exchange).pk, reservation_id)
        for participant in (seller, buyer):
            detail = participant.get(detail_url)
            self.assertEqual(detail.status_code, 200, detail.data)
            self.assertEqual(detail.data['agreed_terms'], agreed_terms)
            self.assertIn(first.data['id'], [row['id'] for row in detail.data['messages']])
        reply = seller.post(thread_url, {'body': 'The agreed collection details remain the same.'}, format='json')
        self.assertEqual(reply.status_code, 201, reply.data)
        thread = buyer.get(thread_url)
        self.assertEqual(thread.status_code, 200, thread.data)
        self.assertEqual({row['id']: row['body'] for row in thread.data}, {
            first.data['id']: 'I will collect as agreed.',
            reply.data['id']: 'The agreed collection details remain the same.',
        })
        for actor in (self.nadia, self.tom):
            exchange.refresh_from_db()
            complete = self.exchange_action(actor, exchange, 'confirm-completion')
            self.assertEqual(complete.status_code, 200, complete.data)
        exchange.refresh_from_db()
        self.assertEqual((exchange.state, exchange.agreed_terms), ('COMPLETED', agreed_terms))

    def test_pending_reverification_pauses_only_new_trade_for_the_changed_pharmacy(self):
        pending = self.published()
        unaccepted = self.enquiry(pending)
        committed_listing = self.published()
        committed = self.enquiry(committed_listing)
        self.assertEqual(self.exchange_action(self.tom, committed, 'accept').status_code, 200)
        committed.refresh_from_db()
        agreed = committed.agreed_terms
        other = Pharmacy.objects.create(name='Other eligible pharmacy', owner=self.tom_profile, verified=True)
        Pharmacy.objects.filter(pk=self.tom_site.pk).update(marketplace_rereview_required_at=timezone.now())

        access = self.client_for(self.tom).get(API + 'me/access/').data
        self.assertTrue(access['can_trade_personally'])
        self.assertEqual([site['id'] for site in access['eligible_pharmacies']], [other.pk])
        self.tom_site.refresh_from_db()
        self.assertTrue(self.tom_site.verified, 'the historical reviewed flag is not cleared')
        new = self.client_for(self.tom).post(API + 'listings/', self.create_payload(), format='json')
        self.assertEqual(new.status_code, 403, new.data)
        self.assertEqual(new.data['code'], 'PHARMACY_VERIFICATION_REQUIRED')
        self.assertEqual(self.contact(pending).status_code, 404)
        self.assertEqual(self.exchange_action(self.tom, unaccepted, 'accept').status_code, 403)
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=unaccepted).exists())
        self.assertEqual(self.client_for(self.tom).get(API + f'exchanges/{committed.pk}/').status_code, 200)
        message = self.client_for(self.nadia).post(API + f'exchanges/{committed.pk}/messages/',
                                                  {'body': 'Keep the agreed pickup.'}, format='json')
        self.assertEqual(message.status_code, 201, message.data)
        for actor in (self.nadia, self.tom):
            committed.refresh_from_db()
            self.assertEqual(self.exchange_action(actor, committed, 'confirm-completion').status_code, 200)
        committed.refresh_from_db()
        self.assertEqual(committed.state, 'COMPLETED')
        self.assertEqual(committed.agreed_terms, agreed)
        self.assertEqual(self.listing_action(pending, 'withdraw').status_code, 200)

    @override_settings(ETHICAL_ACCESS_APPLICATIONS_ENABLED=True)
    def test_pending_ordinary_trade_does_not_change_separate_ethical_entry_hint(self):
        endpoint = API + 'me/listing-options/'
        before = self.client_for(self.tom).get(endpoint).data
        self.assertTrue(before['ethical_entry_available'])
        Pharmacy.objects.filter(pk=self.tom_site.pk).update(marketplace_rereview_required_at=timezone.now())
        after = self.client_for(self.tom).get(endpoint).data
        self.assertEqual(after['eligible_pharmacies'], [])
        self.assertEqual(after['ethical_entry_available'], before['ethical_entry_available'])

    def test_enquiry_receipt_remains_a_scoped_read_during_reverification(self):
        listing = self.published()
        client = self.client_for(self.nadia)
        endpoint = API + f'listings/{listing.pk}/enquiries/'
        payload = {'client_request_id': str(uuid4()), 'buying_pharmacy': self.nadia_site.pk}
        created = client.post(endpoint, payload, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        Pharmacy.objects.filter(pk__in=(self.tom_site.pk, self.nadia_site.pk)).update(
            marketplace_rereview_required_at=timezone.now())
        replay = client.post(endpoint, payload, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, created.data)
        self.assertEqual(MarketplaceExchange.objects.filter(listing=listing).count(), 1)
        other = Pharmacy.objects.create(name='New purchasing owner', owner=self.tom_profile, verified=True)
        Pharmacy.objects.filter(pk=self.nadia_site.pk).update(owner=other.owner)
        self.assertEqual(client.post(endpoint, payload, format='json').status_code, 404)

    def test_pending_buyer_site_cannot_add_new_deals_but_keeps_existing_exchange(self):
        listing = self.published()
        exchange = self.enquiry(listing)
        Pharmacy.objects.filter(pk=self.nadia_site.pk).update(marketplace_rereview_required_at=timezone.now())
        self.assertEqual(self.contact(listing).status_code, 403)
        self.assertEqual(self.proposed(exchange).status_code, 409)
        denied = self.exchange_action(self.tom, exchange, 'accept')
        self.assertEqual(denied.status_code, 403, denied.data)
        self.assertEqual(denied.data['code'], 'TRADE_UNAVAILABLE')
        self.assertNotIn('verify', str(denied.data).lower())
        self.assertEqual(self.client_for(self.nadia).get(API + f'exchanges/{exchange.pk}/').status_code, 200)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'cancel').status_code, 200)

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

    def test_source_owner_can_release_authorised_stock_when_restriction_blocks_dispatch(self):
        authorised = self.act(self.manager, self.propose(), 'authorise')
        self.assertEqual(authorised.status_code, 200, authorised.data)
        row = authorised.data
        self.assertEqual(self.act(self.tom, row, 'cancel').status_code, 409)
        self.restrict(pharmacy=self.tom_site)

        listing = MarketplaceListing.objects.get(pk=self.listing_id)
        self.assertEqual(listing.availability_status, 'RESERVED')
        self.assertEqual(self.act(self.tom, row, 'dispatch').status_code, 403)
        detail = self.client_for(self.tom).get(API + f'internal-transfers/{row["id"]}/')
        self.assertEqual(detail.data['allowed_actions'], ['cancel'])
        self.assertEqual(self.act(self.manager, row, 'cancel').status_code, 404)
        key = uuid4()
        cancelled = self.act(self.tom, row, 'cancel', key=key)
        self.assertEqual(cancelled.status_code, 200, cancelled.data)
        self.assertEqual(cancelled.data['state'], 'CANCELLED')
        self.assertEqual(self.act(self.tom, row, 'cancel', key=key).data, cancelled.data)
        self.assertEqual(self.act(self.tom, cancelled.data, 'dispatch').status_code, 409)
        version = listing.version
        listing.refresh_from_db()
        self.assertEqual((listing.availability_status, listing.version), ('AVAILABLE', version + 1))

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

    def test_existing_transfer_proposal_can_be_read_but_not_authorised_during_review(self):
        endpoint = API + f'listings/{self.listing_id}/internal-transfers/'
        client = self.client_for(self.tom)
        payload = {'destination_pharmacy': self.destination.pk, 'transport_terms': {}}
        created = client.post(endpoint, payload, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        Pharmacy.objects.filter(pk=self.destination.pk).update(marketplace_rereview_required_at=timezone.now())
        replay = client.post(endpoint, payload, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, created.data)
        self.assertEqual(self.act(self.manager, created.data, 'authorise').status_code, 403)

    def test_authorised_transfer_dispatch_and_receipt_are_not_new_trades(self):
        row = self.propose()
        result = self.act(self.manager, row, 'authorise')
        self.assertEqual(result.status_code, 200, result.data)
        row = result.data
        Pharmacy.objects.filter(pk__in=(self.tom_site.pk, self.destination.pk)).update(
            marketplace_rereview_required_at=timezone.now())
        detail = self.client_for(self.tom).get(API + f'internal-transfers/{row["id"]}/')
        self.assertEqual(detail.status_code, 200)
        self.assertIn('dispatch', detail.data['allowed_actions'])
        result = self.act(self.tom, row, 'dispatch')
        self.assertEqual(result.status_code, 200, result.data)
        received = self.act(self.manager, result.data, 'receive')
        self.assertEqual(received.status_code, 200, received.data)

    def test_restricted_receiving_actor_cannot_create_a_new_commitment_but_keeps_its_record(self):
        row = self.propose(); self.restrict(user=self.manager)
        self.assertEqual(self.client_for(self.manager).get(API + f'internal-transfers/{row["id"]}/').status_code, 200)
        self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 403)
        self.assertEqual(self.act(self.manager, row, 'decline').status_code, 200)


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL row lock required')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_READ_ENABLED=True)
class MarketplaceRereviewLockTests(AgreementFixture, TransactionTestCase):
    def test_pending_pharmacy_edit_cannot_race_an_unaccepted_deal_into_a_commitment(self):
        listing = self.published()
        exchange = self.enquiry(listing)
        locked, release = Event(), Event()
        failures = Queue()

        def edit():
            close_old_connections()
            try:
                with transaction.atomic():
                    pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=self.tom_site.pk)
                    pharmacy.marketplace_rereview_required_at = timezone.now()
                    pharmacy.save(update_fields=['marketplace_rereview_required_at'])
                    locked.set()
                    if not release.wait(10):
                        raise AssertionError('The test did not release the pharmacy writer.')
            except BaseException as error:
                failures.put(error)
            finally:
                close_old_connections()

        writer = Thread(target=edit, daemon=True)
        writer.start()
        try:
            self.assertTrue(locked.wait(5), 'The pharmacy writer did not acquire its lock.')
            busy = self.exchange_action(self.tom, exchange, 'accept')
            self.assertEqual(busy.status_code, 409, busy.data)
            self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        finally:
            release.set()
            writer.join(10)
        self.assertFalse(writer.is_alive())
        if not failures.empty():
            raise failures.get()

        denied = self.exchange_action(self.tom, exchange, 'accept')
        self.assertEqual(denied.status_code, 403, denied.data)
        self.assertEqual(denied.data['code'], 'PHARMACY_VERIFICATION_REQUIRED')
        exchange.refresh_from_db()
        self.assertEqual(exchange.state, 'ENQUIRY')
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        self.assertFalse(MarketplaceNotificationOutbox.objects.filter(
            event_type='exchange_accepted', safe_payload__target_id=str(exchange.pk)).exists())
