"""GM21-Q10: relist uncommitted goods and cancel a buyer's pending interest."""
from uuid import uuid4
from datetime import timedelta
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from marketplace.models import (ListingEscalationStep, MarketplaceExchange, MarketplaceInternalTransfer,
    MarketplaceListing, MarketplaceNotificationOutbox, MarketplaceRequestReceipt, MarketplaceReservation)
from marketplace.test_replay import API, ReplayFixture, run_parallel
from marketplace.test_receiving_manager import TransferFixture
from organizations.models import Pharmacy


class RelistFixture(ReplayFixture):
    def published(self):
        pk = self.listing_for()
        self.assertEqual(self.submit(pk, uuid4()).status_code, 200)
        listing = MarketplaceListing.objects.get(pk=pk)
        listing.audience.current_circle = 'PLATFORM'
        listing.audience.save()
        return listing

    def enquiry(self, listing):
        response = self.client_for(self.nadia).post(API + f'listings/{listing.pk}/enquiries/',
            {'client_request_id': str(uuid4()), 'buying_pharmacy': self.nadia_site.pk}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return MarketplaceExchange.objects.get(pk=response.data['id'])

    def exchange_action(self, user, exchange, action, key=None, version=None):
        return self.client_for(user).post(API + f'exchanges/{exchange.pk}/{action}/',
            {'expected_version': exchange.version if version is None else version,
             'client_request_id': str(key or uuid4())}, format='json')

    def listing_action(self, listing, action, key=None, version=None, user=None):
        return self.keyed(user or self.tom, 'post', API + f'listings/{listing.pk}/{action}/',
            {'expected_version': listing.version if version is None else version}, key or uuid4())


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True,
                   MARKETPLACE_READ_ENABLED=True)
class MarketplaceRelistTests(RelistFixture, TestCase):
    def test_actual_withdrawn_listing_can_be_relisted_with_current_version(self):
        listing_id = self.listing_for()
        self.assertEqual(self.submit(listing_id, uuid4()).status_code, 200)
        withdrawn = self.client_for(self.tom).post(API + f'listings/{listing_id}/withdraw/',
            {'expected_version': 2}, format='json')
        self.assertEqual(withdrawn.status_code, 200, withdrawn.data)
        relisted = self.keyed(self.tom, 'post', API + f'listings/{listing_id}/relist/',
            {'expected_version': 3}, uuid4())
        self.assertEqual(relisted.status_code, 200, relisted.data)
        listing = MarketplaceListing.objects.get(pk=listing_id)
        self.assertEqual((listing.publication_status, listing.availability_status, listing.version),
                         ('PUBLISHED', 'AVAILABLE', 4))

    def test_relist_retry_has_one_version_receipt_and_notification_and_preserves_audience(self):
        listing = self.published()
        self.assertEqual(self.listing_action(listing, 'withdraw').status_code, 200)
        listing.refresh_from_db()
        step = ListingEscalationStep.objects.create(listing=listing, target_circle='PLATFORM',
            due_at=timezone.now() + timedelta(days=1), schedule_version=listing.version)
        key = uuid4()
        first = self.listing_action(listing, 'relist', key=key)
        second = self.listing_action(listing, 'relist', key=key)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.data, first.data)
        self.assertEqual(MarketplaceRequestReceipt.objects.filter(action='LISTING_RELIST').count(), 1)
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='listing_relisted').count(), 1)
        self.assertEqual(MarketplaceListing.objects.get(pk=listing.pk).audience.current_circle, 'PLATFORM')
        step.refresh_from_db()
        self.assertEqual(step.status, 'CANCELLED')
        self.assertEqual(self.listing_action(listing, 'relist', key=key, version=99).status_code, 409)

    def test_relist_rechecks_current_owner_flags_and_category_even_on_retry(self):
        listing = self.published()
        self.listing_action(listing, 'withdraw'); listing.refresh_from_db()
        for flag in ('MARKETPLACE_ALL_WRITES_ENABLED', 'MARKETPLACE_NEW_LISTINGS_ENABLED'):
            with override_settings(**{flag: False}):
                self.assertEqual(self.listing_action(listing, 'relist').status_code, 503)
        self.category.is_active = False; self.category.save()
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 403)
        self.category.is_active = True; self.category.save()
        key = uuid4()
        self.assertEqual(self.listing_action(listing, 'relist', key=key).status_code, 200)
        Pharmacy.objects.filter(pk=self.tom_site.pk).update(owner=self.nadia_profile)
        self.assertEqual(self.listing_action(listing, 'relist', key=key).status_code, 403)
        self.assertEqual(self.listing_action(listing, 'relist', user=self.nadia).status_code, 403)

    def test_expired_uncommitted_listing_can_relist_but_moderated_completed_and_draft_cannot(self):
        listing = self.published()
        MarketplaceListing.objects.filter(pk=listing.pk).update(availability_status='EXPIRED')
        listing.refresh_from_db()
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 200)
        for publication, availability in (('HIDDEN', 'WITHDRAWN'), ('REJECTED', 'AVAILABLE'),
                ('ARCHIVED', 'AVAILABLE'), ('DRAFT', 'AVAILABLE'), ('WITHDRAWN', 'COMPLETED'), ('PUBLISHED', 'AVAILABLE')):
            MarketplaceListing.objects.filter(pk=listing.pk).update(publication_status=publication, availability_status=availability)
            listing.refresh_from_db()
            self.assertEqual(self.listing_action(listing, 'relist').status_code, 409, (publication, availability))

    def test_cancel_is_buyer_only_decline_is_seller_only_and_both_are_preacceptance(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'cancel').status_code, 409)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'decline').status_code, 409)
        key = uuid4()
        first = self.exchange_action(self.nadia, exchange, 'cancel', key=key)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'cancel', key=key).data, first.data)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'cancel', key=key, version=99).status_code, 409)
        exchange.refresh_from_db(); listing.refresh_from_db()
        self.assertEqual((exchange.state, exchange.version, listing.availability_status), ('CANCELLED', 2, 'AVAILABLE'))
        self.assertFalse(MarketplaceReservation.objects.filter(listing=listing).exists())
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='exchange_cancelled').count(), 2)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'propose-terms').status_code, 409)
        second = self.enquiry(listing)
        self.assertEqual(self.exchange_action(self.tom, second, 'decline').status_code, 200)

    def test_accepted_commitment_cannot_cancel_change_terms_withdraw_or_relist(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        exchange.refresh_from_db(); listing.refresh_from_db()
        agreed = exchange.agreed_terms
        for actor in (self.tom, self.nadia):
            for action in ('cancel', 'decline', 'propose-terms'):
                self.assertEqual(self.exchange_action(actor, exchange, action).status_code, 409)
        for action in ('withdraw', 'relist'):
            self.assertEqual(self.listing_action(listing, action).status_code, 409)
        exchange.refresh_from_db(); listing.refresh_from_db()
        self.assertEqual((exchange.state, exchange.agreed_terms, listing.availability_status), ('ACCEPTED', agreed, 'RESERVED'))
        self.assertTrue(MarketplaceReservation.objects.filter(exchange=exchange, active=True).exists())
        for actor in (self.tom, self.nadia):
            actions = self.client_for(actor).get(API + f'exchanges/{exchange.pk}/').data['allowed_actions']
            self.assertNotIn('cancel', actions)
            self.assertNotIn('propose-terms', actions)
        self.assertEqual(self.client_for(self.tom).get(API + 'me/listings/dashboard/').data[0]['allowed_actions'], [])

    def test_stale_availability_does_not_override_existing_reservation_or_accepted_exchange(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.exchange_action(self.tom, exchange, 'accept')
        MarketplaceListing.objects.filter(pk=listing.pk).update(publication_status='WITHDRAWN', availability_status='WITHDRAWN')
        listing.refresh_from_db()
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 409)
        MarketplaceReservation.objects.filter(exchange=exchange).update(active=False)
        self.assertEqual(self.listing_action(listing, 'relist').status_code, 409)

    def test_cancelling_a_competing_pending_interest_never_releases_another_buyers_stock(self):
        listing = self.published(); accepted = self.enquiry(listing); pending = self.enquiry(listing)
        self.exchange_action(self.tom, accepted, 'accept')
        self.assertEqual(self.exchange_action(self.nadia, pending, 'cancel').status_code, 200)
        listing.refresh_from_db()
        self.assertEqual(listing.availability_status, 'RESERVED')
        self.assertTrue(MarketplaceReservation.objects.filter(exchange=accepted, active=True).exists())

    def test_relist_rollback_restores_stock_and_widening_schedule(self):
        listing = self.published(); self.listing_action(listing, 'withdraw'); listing.refresh_from_db()
        with patch('marketplace.views.record_marketplace_update', side_effect=RuntimeError('outbox unavailable')):
            self.assertEqual(self.listing_action(listing, 'relist').status_code, 500)
        listing.refresh_from_db()
        self.assertEqual((listing.publication_status, listing.availability_status), ('WITHDRAWN', 'WITHDRAWN'))
        self.assertFalse(MarketplaceRequestReceipt.objects.filter(action='LISTING_RELIST').exists())


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class RelistTransferSafetyTests(TransferFixture, TestCase):
    def test_authorised_in_transit_and_received_transfer_stock_cannot_be_relisted(self):
        row = self.propose()
        row = self.act(self.manager, row, 'authorise').data
        for action in (None, 'dispatch', 'receive'):
            if action:
                row = self.act(self.tom if action == 'dispatch' else self.manager, row, action).data
            listing = MarketplaceListing.objects.get(pk=self.listing_id)
            for listing_action in ('withdraw', 'relist'):
                response = self.client_for(self.tom).post(API + f'listings/{listing.pk}/{listing_action}/',
                    {'expected_version': listing.version}, format='json')
                self.assertEqual(response.status_code, 409, response.data)
            listing.refresh_from_db()
            self.assertEqual(listing.availability_status, 'COMPLETED' if action == 'receive' else 'RESERVED')


@skipUnless(connection.vendor == 'postgresql', 'Genuine listing/exchange serialization requires PostgreSQL.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_READ_ENABLED=True)
class RelistCancellationRaces(RelistFixture, TransactionTestCase):
    def test_buyer_cancellation_and_seller_acceptance_have_one_valid_winner(self):
        listing = self.published(); exchange = self.enquiry(listing)
        outcomes = run_parallel(self, [lambda: self.exchange_action(self.nadia, exchange, 'cancel'),
                                       lambda: self.exchange_action(self.tom, exchange, 'accept')])
        self.assertEqual(sorted(code for code, _ in outcomes), [200, 409], outcomes)
        exchange.refresh_from_db(); listing.refresh_from_db()
        self.assertIn(exchange.state, ('ACCEPTED', 'CANCELLED'))
        self.assertEqual(listing.availability_status, 'RESERVED' if exchange.state == 'ACCEPTED' else 'AVAILABLE')
        self.assertEqual(MarketplaceReservation.objects.filter(listing=listing, active=True).count(), int(exchange.state == 'ACCEPTED'))

    def test_same_key_concurrent_relist_commits_one_version_and_notice(self):
        listing = self.published(); self.listing_action(listing, 'withdraw'); listing.refresh_from_db()
        before, key = listing.version, uuid4()
        outcomes = run_parallel(self, [lambda: self.listing_action(listing, 'relist', key=key),
                                       lambda: self.listing_action(listing, 'relist', key=key)])
        self.assertEqual([code for code, _ in outcomes], [200, 200], outcomes)
        self.assertEqual(outcomes[0][1], outcomes[1][1])
        listing.refresh_from_db()
        self.assertEqual(listing.version, before + 1)
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='listing_relisted').count(), 1)

    def test_relist_and_accept_never_end_with_accepted_available_stock(self):
        listing = self.published(); exchange = self.enquiry(listing)
        self.listing_action(listing, 'withdraw'); listing.refresh_from_db()
        outcomes = run_parallel(self, [lambda: self.listing_action(listing, 'relist'),
                                       lambda: self.exchange_action(self.tom, exchange, 'accept')])
        self.assertEqual(outcomes[0][0], 200, outcomes)
        self.assertIn(outcomes[1][0], (200, 403), outcomes)
        exchange.refresh_from_db(); listing.refresh_from_db()
        self.assertEqual(listing.availability_status, 'RESERVED' if exchange.state == 'ACCEPTED' else 'AVAILABLE')


@skipUnless(connection.vendor == 'postgresql', 'Different source/receiving actors need the common PostgreSQL stock lock.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class RelistReceivingRace(TransferFixture, TransactionTestCase):
    def test_relist_and_receiving_consent_never_release_authorised_transfer_stock(self):
        row = self.propose()
        listing = MarketplaceListing.objects.get(pk=self.listing_id)
        self.assertEqual(self.client_for(self.tom).post(API + f'listings/{listing.pk}/withdraw/',
            {'expected_version': listing.version}, format='json').status_code, 200)
        listing.refresh_from_db()
        outcomes = run_parallel(self, [lambda: self.client_for(self.tom).post(API + f'listings/{listing.pk}/relist/',
            {'expected_version': listing.version}, format='json'), lambda: self.act(self.manager, row, 'authorise')])
        self.assertEqual(outcomes[0][0], 200, outcomes)
        self.assertIn(outcomes[1][0], (200, 409), outcomes)
        listing.refresh_from_db()
        transfer = MarketplaceInternalTransfer.objects.get(pk=row['id'])
        self.assertEqual(listing.availability_status, 'RESERVED' if transfer.state == 'AUTHORISED' else 'AVAILABLE')
