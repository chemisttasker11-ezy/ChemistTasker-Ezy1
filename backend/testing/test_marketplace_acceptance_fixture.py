"""Synthetic fixture and real HTTP controls; not installed-browser evidence."""
import os
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from marketplace.models import MarketplaceExchange, MarketplaceInternalTransfer, MarketplaceListing, MarketplaceReservation
from testing.marketplace_acceptance_fixture import ACTORS, API, seed_marketplace_work


@override_settings(
    E2E_MARKETPLACE_ACCEPTANCE=True, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    CELERY_BROKER_URL='memory://', MARKETPLACE_READ_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
    MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_NEW_COMMITMENTS_ENABLED=True,
)
class MarketplaceAcceptanceFixtureTests(TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.e2e_acceptance_settings'}))

    def seed(self):
        self.data = seed_marketplace_work('synthetic-fixture-password')
        return self.data

    def api_for(self, role):
        result = APIClient()
        result.force_authenticate(user=self.data['actors'][role])
        return result

    def test_guard_refuses_other_settings_disabled_opt_in_and_external_email_before_writes(self):
        for env in ({'APP_ENV': 'production'}, {'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}):
            with patch.dict(os.environ, env), self.assertRaises(RuntimeError):
                self.seed()
        for settings in ({'E2E_MARKETPLACE_ACCEPTANCE': False}, {'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend'}, {'CELERY_BROKER_URL': 'redis://localhost/0'}):
            with override_settings(**settings), self.assertRaises(RuntimeError):
                self.seed()
        self.assertFalse(get_user_model().objects.filter(email__in=ACTORS.values()).exists())
        self.assertFalse(MarketplaceListing.objects.exists())

    def test_seed_keeps_primary_journeys_unperformed_and_preserves_a_separate_commitment(self):
        self.seed()
        targets = [self.data['listings'][name]['id'] for name in ('request', 'relist', 'transfer')]
        self.assertEqual(MarketplaceListing.objects.filter(pk__in=targets, publication_status='PUBLISHED', availability_status='AVAILABLE').count(), 3)
        self.assertFalse(MarketplaceExchange.objects.filter(listing_id__in=targets).exists())
        self.assertFalse(MarketplaceInternalTransfer.objects.exists())
        self.assertEqual(MarketplaceExchange.objects.get(pk=self.data['committed_exchange']).state, 'ACCEPTED')
        self.assertEqual(MarketplaceReservation.objects.filter(active=True).count(), 1)
        counts = (get_user_model().objects.count(), MarketplaceListing.objects.count())
        with self.assertRaises(RuntimeError):
            self.seed()
        self.assertEqual((get_user_model().objects.count(), MarketplaceListing.objects.count()), counts)

    def test_obsolete_intent_payload_is_rejected_and_omission_snapshots_canonical_terms(self):
        self.seed()
        listing = self.data['listings']['request']
        body = {'client_request_id': str(uuid4()), 'buying_pharmacy': self.data['pharmacies']['buyer'].pk, 'message': 'Please arrange pickup.'}
        client = self.api_for('buyer')
        refused = client.post(API + f'listings/{listing["id"]}/enquiries/', {**body, 'terms': {'intent': 'ENQUIRY'}}, format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn('intent', refused.data)
        self.assertFalse(MarketplaceExchange.objects.filter(listing_id=listing['id']).exists())
        sent = client.post(API + f'listings/{listing["id"]}/enquiries/', body, format='json')
        self.assertEqual(sent.status_code, 201, sent.data)
        exchange = MarketplaceExchange.objects.get(pk=sent.data['id'])
        self.assertEqual(exchange.proposed_terms, {
            'schema_version': 1, 'mode': 'SELL', 'amount': '125.00', 'desired_swap': '', 'quantity': 1, 'notes': '',
            'delivery': {'method': 'PICKUP', 'postage_payer': '', 'postage_organiser': '', 'known_cost': None,
                         'quote_required': False, 'notes': 'Collect by agreement'},
        })
        self.assertEqual(exchange.state, 'ENQUIRY')
        self.assertFalse(MarketplaceReservation.objects.filter(listing_id=listing['id']).exists())

    def test_committed_stock_cannot_be_withdrawn_or_relisted(self):
        self.seed()
        listing = MarketplaceListing.objects.get(pk=self.data['listings']['committed']['id'])
        client = self.api_for('seller')
        for action in ('withdraw', 'relist'):
            response = client.post(API + f'listings/{listing.pk}/{action}/', {'expected_version': listing.version}, format='json')
            self.assertEqual(response.status_code, 409, response.data)
            self.assertEqual(response.data['code'], 'LISTING_COMMITTED')
        listing.refresh_from_db()
        self.assertEqual(listing.availability_status, 'RESERVED')
        self.assertTrue(MarketplaceReservation.objects.filter(listing=listing, active=True).exists())

    def test_real_transfer_authority_keeps_unrelated_manager_out_and_source_dispatch_separate(self):
        self.seed()
        seller = self.api_for('seller')
        created = seller.post(API + f'listings/{self.data["listings"]["transfer"]["id"]}/internal-transfers/', {
            'destination_pharmacy': self.data['pharmacies']['destination'].pk,
            'transport_terms': {'instructions': 'Synthetic desk handover'},
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        row = created.data
        outsider = self.api_for('outsider')
        self.assertEqual(outsider.get(API + 'me/internal-transfers/').data['count'], 0)
        self.assertEqual(outsider.get(API + f'internal-transfers/{row["id"]}/').status_code, 404)
        self.assertEqual(outsider.post(API + f'internal-transfers/{row["id"]}/authorise/', {'expected_version': row['version']}, format='json').status_code, 404)
        receiver = self.api_for('receiver')
        approved = receiver.post(API + f'internal-transfers/{row["id"]}/authorise/', {'expected_version': row['version']}, format='json')
        self.assertEqual(approved.status_code, 200, approved.data)
        self.assertEqual(receiver.post(API + f'internal-transfers/{row["id"]}/dispatch/', {'expected_version': approved.data['version']}, format='json').status_code, 404)
        dispatched = seller.post(API + f'internal-transfers/{row["id"]}/dispatch/', {'expected_version': approved.data['version']}, format='json')
        self.assertEqual(dispatched.status_code, 200, dispatched.data)
        received = receiver.post(API + f'internal-transfers/{row["id"]}/receive/', {'expected_version': dispatched.data['version']}, format='json')
        self.assertEqual(received.status_code, 200, received.data)
        self.assertEqual(received.data['state'], 'RECEIVED')
