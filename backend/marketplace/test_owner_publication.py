"""GM21-Q07/Q08/Q17: immediate ordinary publication with committed-deal protection."""
import io
from unittest import skipUnless
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase, TransactionTestCase, override_settings
from PIL import Image

from marketplace.agreement_terms import listing_terms
from marketplace.models import MarketplaceCategory, MarketplaceExchange, MarketplaceImage, MarketplaceListing
from marketplace.services import accept_exchange
from marketplace.test_replay import API, ReplayFixture, run_parallel


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class OwnerPublicationTests(ReplayFixture, TestCase):
    def selling_listing(self):
        response = self.client_for(self.tom).post(API + 'listings/',
            self.create_payload(mode='SELL', amount='20.00'), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        listing = MarketplaceListing.objects.get(pk=response.data['id'])
        listing.audience.current_circle = 'PLATFORM'
        listing.audience.save()
        self.assertEqual(self.submit(str(listing.pk), uuid4()).status_code, 200)
        listing.refresh_from_db()
        return listing

    def test_submit_publishes_even_legacy_review_category_and_keeps_private_identity_out(self):
        self.assertTrue(self.category.requires_review)
        listing = self.selling_listing()
        self.assertEqual(listing.publication_status, 'PUBLISHED')
        self.assertIsNotNone(listing.published_at)
        public = self.client_for(None).get(API + f'listings/{listing.pk}/')
        self.assertEqual(public.status_code, 200)
        for key in ('creator', 'pharmacy', 'private_pickup_details', 'owner', 'email', 'phone'):
            self.assertNotIn(key, public.data)
        self.assertNotIn(self.tom_site.name, str(public.data))

    def test_new_listing_and_master_write_switches_still_block_publication(self):
        listing_id = self.listing_for()
        for setting in ('MARKETPLACE_NEW_LISTINGS_ENABLED', 'MARKETPLACE_ALL_WRITES_ENABLED'):
            with self.subTest(setting=setting), override_settings(**{setting: False}):
                self.assertEqual(self.submit(listing_id, uuid4()).status_code, 503)
                self.assertEqual(MarketplaceListing.objects.get(pk=listing_id).publication_status, 'DRAFT')

    def test_inactive_or_medicine_category_cannot_be_published(self):
        listing_id = self.listing_for()
        for values in ({'is_active': False}, {'is_active': True, 'is_medicine': True}):
            with self.subTest(values=values):
                MarketplaceCategory.objects.filter(pk=self.category.pk).update(**values)
                result = self.submit(listing_id, uuid4())
                self.assertEqual(result.status_code, 403, result.data)
                self.assertEqual(MarketplaceListing.objects.get(pk=listing_id).publication_status, 'DRAFT')

    def test_processed_photo_is_visible_immediately_but_hidden_rejected_and_draft_are_private(self):
        listing = self.selling_listing()
        uploaded = self.upload(str(listing.pk), uuid4())
        self.assertEqual(uploaded.status_code, 201, uploaded.data)
        self.assertEqual(uploaded.data['moderation_status'], 'APPROVED')
        image_id = uploaded.data['id']
        url = API + f'images/{image_id}/'
        response = self.client_for(None).get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'image/jpeg')
        self.assertTrue(b''.join(response.streaming_content).startswith(b'\xff\xd8'))
        public = self.client_for(None).get(API + f'listings/{listing.pk}/')
        self.assertEqual(len(public.data['images']), 1)
        self.assertNotIn('original', str(public.data))
        MarketplaceImage.objects.filter(pk=image_id).update(moderation_status='REJECTED')
        self.assertEqual(self.client_for(None).get(url).status_code, 404)
        MarketplaceImage.objects.filter(pk=image_id).update(moderation_status='APPROVED')
        for state in ('HIDDEN', 'DRAFT'):
            MarketplaceListing.objects.filter(pk=listing.pk).update(publication_status=state)
            self.assertEqual(self.client_for(None).get(url).status_code, 404)

    def test_oversized_pixel_dimensions_are_rejected_before_thumbnail(self):
        listing_id = self.listing_for()
        buffer = io.BytesIO()
        Image.new('RGB', (4500, 4500), 'red').save(buffer, format='JPEG')
        photo = SimpleUploadedFile('too-many-pixels.jpg', buffer.getvalue(), content_type='image/jpeg')
        result = self.client_for(self.tom).post(API + f'listings/{listing_id}/images/', {'image': photo}, format='multipart')
        self.assertEqual(result.status_code, 400)
        self.assertFalse(MarketplaceImage.objects.exists())

    def test_published_price_can_change_with_enquiry_but_freezes_when_deal_accepted(self):
        listing = self.selling_listing()
        enquiry = MarketplaceExchange.objects.create(listing=listing, buyer=self.nadia, buying_pharmacy=self.nadia_site, proposed_terms=listing_terms(listing))
        url = API + f'listings/{listing.pk}/'
        price = self.client_for(self.tom).patch(url, {'amount': '25.00', 'expected_version': listing.version}, format='json')
        self.assertEqual(price.status_code, 200, price.data)
        self.assertEqual(price.data['amount'], '25.00')
        self.assertEqual(self.client_for(self.tom).patch(url, {'amount': '30.00', 'expected_version': listing.version}, format='json').status_code, 409)
        accepted = accept_exchange(enquiry.pk, self.tom, enquiry.version, uuid4(), {'expected_version': enquiry.version})
        self.assertEqual(accepted['state'], 'ACCEPTED')
        rejected = self.client_for(self.tom).patch(url, {'amount': '30.00', 'expected_version': price.data['version']}, format='json')
        self.assertEqual(rejected.status_code, 409)
        self.assertEqual(rejected.data['code'], 'PRICE_LOCKED_BY_ACCEPTED_DEAL')
        listing.refresh_from_db()
        self.assertEqual(str(listing.amount), '25.00')

    def test_price_exception_does_not_allow_identity_or_text_rewrites_or_foreign_owner(self):
        listing = self.selling_listing()
        url = API + f'listings/{listing.pk}/'
        for extra in ({'title': 'Rewritten deal'}, {'pharmacy': self.nadia_site.pk}, {'mode': 'FREE'}):
            result = self.client_for(self.tom).patch(url, {'amount': '25.00', 'expected_version': listing.version, **extra}, format='json')
            self.assertEqual(result.status_code, 400)
        self.assertEqual(self.client_for(self.nadia).patch(url, {'amount': '25.00', 'expected_version': listing.version}, format='json').status_code, 403)
        listing.refresh_from_db()
        self.assertEqual(str(listing.amount), '20.00')


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL row locks required.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class PriceAcceptanceConcurrencyTests(ReplayFixture, TransactionTestCase):
    def test_price_edit_and_acceptance_serialize_without_changing_an_accepted_deal(self):
        created = self.client_for(self.tom).post(API + 'listings/', self.create_payload(mode='SELL', amount='20.00'), format='json')
        listing_id = created.data['id']
        listing = MarketplaceListing.objects.get(pk=listing_id)
        listing.audience.current_circle = 'PLATFORM'
        listing.audience.save()
        published = self.submit(listing_id, uuid4())
        exchange = MarketplaceExchange.objects.create(listing=listing, buyer=self.nadia, buying_pharmacy=self.nadia_site, proposed_terms=listing_terms(listing))
        results = run_parallel(self, [
            lambda: self.client_for(self.tom).patch(API + f'listings/{listing_id}/',
                {'amount': '25.00', 'expected_version': published.data['version']}, format='json'),
            lambda: self.client_for(self.tom).post(API + f'exchanges/{exchange.pk}/accept/',
                {'expected_version': exchange.version, 'client_request_id': str(uuid4())}, format='json'),
        ])
        self.assertEqual(results[1][0], 200, results)
        self.assertIn(results[0][0], (200, 409), results)
        listing.refresh_from_db()
        self.assertEqual(listing.availability_status, 'RESERVED')
        self.assertEqual(str(listing.amount), '25.00' if results[0][0] == 200 else '20.00')
        later = self.client_for(self.tom).patch(API + f'listings/{listing_id}/',
            {'amount': '99.00', 'expected_version': listing.version}, format='json')
        self.assertEqual(later.status_code, 409)
