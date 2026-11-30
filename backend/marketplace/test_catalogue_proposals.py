"""GM21-Q18: private seller proposals, platform approval and safe catalogue use."""
from unittest import skipUnless
from uuid import uuid4

from django.contrib.auth.models import Permission
from django.contrib import admin
from django.db import connection
from django.test import RequestFactory, TestCase, TransactionTestCase, override_settings

from marketplace.models import (
    MarketplaceAuditEvent, MarketplaceCatalogueIdentifier, MarketplaceCatalogueProduct,
    MarketplaceCategory, MarketplaceListing, MarketplaceNotificationOutbox,
)
from marketplace.test_replay import API, ReplayFixture, run_parallel


@override_settings(MARKETPLACE_ALL_WRITES_ENABLED=True, MARKETPLACE_NEW_LISTINGS_ENABLED=True,
                   MARKETPLACE_CATALOGUE_LOOKUP_ENABLED=True)
class CatalogueProposalTests(ReplayFixture, TestCase):
    def payload(self, **changes):
        return {
            'client_request_id': str(uuid4()), 'name': 'Adjustable cabinet', 'brand': 'Test goods',
            'description': 'An ordinary non-medicine storage cabinet.', 'category': self.category.pk,
            'seller_context': 'PHARMACY', 'pharmacy': self.tom_site.pk, 'barcode': '1234567890123',
            'provenance': 'Product information written by the seller.', 'rights_attested': True,
            **changes,
        }

    def propose(self, body=None, user=None):
        return self.client_for(user or self.tom).post(API + 'catalogue/proposals/', body or self.payload(), format='json')

    def reviewer(self):
        self.nadia.is_staff = True
        self.nadia.save(update_fields=['is_staff'])
        self.nadia.user_permissions.add(Permission.objects.get(codename='change_marketplacecatalogueproduct'))
        return self.nadia

    def review(self, pk, user=None, **changes):
        return self.client_for(user or self.reviewer()).post(API + f'catalogue/proposals/{pk}/review/', {
            'client_request_id': str(uuid4()), 'expected_version': 1,
            'decision': 'APPROVED', 'reason': 'Ordinary goods and source rights checked.', **changes,
        }, format='json')

    def test_proposal_is_private_pending_and_not_lookup_eligible(self):
        result = self.propose()
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(result.data['status'], 'PENDING')
        self.assertEqual(result.data['version'], 1)
        self.assertNotIn('proposed_by', result.data)
        mine = self.client_for(self.tom).get(API + 'catalogue/proposals/')
        self.assertEqual(mine.status_code, 200, mine.data)
        self.assertEqual(mine.data['count'], 1)
        other = self.client_for(self.nadia).get(API + 'catalogue/proposals/')
        self.assertEqual(other.data['count'], 0)
        lookup = self.client_for(self.tom).get(API + 'catalogue/lookup/', {'barcode': '1234567890123'})
        self.assertEqual(lookup.data['results'], [])
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='CATALOGUE_PROPOSED').count(), 1)

    def test_lost_response_replay_is_single_effect_and_changed_payload_conflicts(self):
        body = self.payload()
        first, second = self.propose(body), self.propose(body)
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(first.data['id'], second.data['id'])
        self.assertEqual(MarketplaceCatalogueProduct.objects.count(), 1)
        changed = self.propose({**body, 'name': 'Different cabinet'})
        self.assertEqual(changed.status_code, 409, changed.data)

    def test_unfinished_review_note_is_private_and_decided_admin_fields_are_readonly(self):
        from marketplace.catalogue_admin import CatalogueProductAdmin
        pending = self.propose()
        product = MarketplaceCatalogueProduct.objects.get(pk=pending.data['id'])
        product.review_note = 'Internal draft before the platform decision'
        product.save(update_fields=['review_note'])
        mine = self.client_for(self.tom).get(API + 'catalogue/proposals/')
        self.assertEqual(mine.data['results'][0]['review_note'], '')
        self.assertEqual(self.review(product.pk).status_code, 200)
        product.refresh_from_db()
        fields = CatalogueProductAdmin(MarketplaceCatalogueProduct, admin.site).get_readonly_fields(RequestFactory().get('/admin/'), product)
        for field in ['status', 'review_note', 'name', 'brand', 'category', 'provenance', 'is_medicine']:
            self.assertIn(field, fields)
        mine = self.client_for(self.tom).get(API + 'catalogue/proposals/')
        self.assertEqual(mine.data['results'][0]['review_note'], 'Ordinary goods and source rights checked.')

    def test_duplicate_barcode_and_normalized_name_are_refused_without_leaking_proposer(self):
        first = self.propose()
        self.assertEqual(first.status_code, 201, first.data)
        for changes in ({'name': 'Another item'}, {'name': '  ADJUSTABLE   cabinet ', 'barcode': ''}):
            result = self.propose(self.payload(pharmacy=self.nadia_site.pk, **changes), self.nadia)
            self.assertEqual(result.status_code, 409, result.data)
            self.assertNotIn(str(self.tom.email), str(result.data))
        self.assertEqual(MarketplaceCatalogueProduct.objects.count(), 1)
        self.assertEqual(MarketplaceCatalogueIdentifier.objects.count(), 1)

    def test_legacy_unkeyed_products_use_the_same_unicode_and_whitespace_normalization(self):
        MarketplaceCatalogueProduct.objects.create(name='Ａdjustable  cabinet', brand='Test  goods',
            category=self.category, status='APPROVED', provenance='Existing reviewed catalogue')
        result = self.propose(self.payload(barcode=''))
        self.assertEqual(result.status_code, 409, result.data)
        self.assertEqual(MarketplaceCatalogueProduct.objects.count(), 1)
        self.assertIsNone(MarketplaceCatalogueProduct.objects.get().proposal_key)

    def test_rights_attestation_category_policy_and_current_pharmacy_owner_are_required(self):
        denied = self.propose(self.payload(rights_attested=False))
        self.assertEqual(denied.status_code, 400, denied.data)
        denied = self.propose(self.payload(pharmacy=self.nadia_site.pk))
        self.assertEqual(denied.status_code, 403, denied.data)
        self.category.is_medicine = True
        self.category.save(update_fields=['is_medicine'])
        denied = self.propose()
        self.assertEqual(denied.status_code, 400, denied.data)
        self.assertFalse(MarketplaceCatalogueProduct.objects.exists())

    def test_flags_and_replay_do_not_bypass_current_account_authority(self):
        body = self.payload()
        self.assertEqual(self.propose(body).status_code, 201)
        self.tom.is_mobile_verified = False
        self.tom.save(update_fields=['is_mobile_verified'])
        self.assertEqual(self.propose(body).status_code, 403)
        self.tom.is_mobile_verified = True
        self.tom.save(update_fields=['is_mobile_verified'])
        with override_settings(MARKETPLACE_ALL_WRITES_ENABLED=False):
            self.assertEqual(self.propose(body).status_code, 503)
        with override_settings(MARKETPLACE_CATALOGUE_LOOKUP_ENABLED=False):
            self.assertEqual(self.propose(body).status_code, 503)

    def test_only_current_platform_reviewer_can_approve_and_approval_is_audited(self):
        pending = self.propose()
        self.assertEqual(pending.status_code, 201, pending.data)
        self.assertEqual(self.review(pending.data['id'], user=self.tom).status_code, 403)
        self.nadia.is_staff = True
        self.nadia.save(update_fields=['is_staff'])
        self.assertEqual(self.review(pending.data['id'], user=self.nadia).status_code, 403)
        approved = self.review(pending.data['id'])
        self.assertEqual(approved.status_code, 200, approved.data)
        self.assertEqual(approved.data['status'], 'APPROVED')
        self.assertEqual(approved.data['version'], 2)
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='CATALOGUE_REVIEWED').count(), 1)
        lookup = self.client_for(self.tom).get(API + 'catalogue/lookup/', {'barcode': '1234567890123'})
        self.assertEqual(lookup.data['results'][0]['id'], pending.data['id'])

    def test_review_retry_is_idempotent_but_reused_key_cannot_change_decision(self):
        pending = self.propose()
        self.assertEqual(pending.status_code, 201, pending.data)
        reviewer = self.reviewer()
        body = {'client_request_id': str(uuid4()), 'expected_version': 1,
                'decision': 'REJECTED', 'reason': 'This source does not support catalogue use.'}
        url = API + f"catalogue/proposals/{pending.data['id']}/review/"
        first = self.client_for(reviewer).post(url, body, format='json')
        second = self.client_for(reviewer).post(url, body, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.data, first.data)
        self.assertEqual(first.data['status'], 'REJECTED')
        changed = self.client_for(reviewer).post(url, {**body, 'decision': 'APPROVED'}, format='json')
        self.assertEqual(changed.status_code, 409, changed.data)
        own = self.client_for(self.tom).get(API + 'catalogue/proposals/')
        self.assertEqual(own.data['results'][0]['review_note'], body['reason'])

    def test_pending_rejected_medicine_and_wrong_category_products_cannot_be_used_in_listings(self):
        pending = self.propose()
        self.assertEqual(pending.status_code, 201, pending.data)
        product = MarketplaceCatalogueProduct.objects.get(pk=pending.data['id'])
        for status in ('PENDING', 'REJECTED'):
            product.status = status
            product.save(update_fields=['status'])
            result = self.client_for(self.tom).post(API + 'listings/',
                self.create_payload(catalogue_product=product.pk), format='json')
            self.assertEqual(result.status_code, 400, result.data)
        product.status, product.is_medicine = 'APPROVED', True
        product.save(update_fields=['status', 'is_medicine'])
        self.assertEqual(self.client_for(self.tom).post(API + 'listings/',
            self.create_payload(catalogue_product=product.pk), format='json').status_code, 400)
        product.is_medicine = False
        product.category = MarketplaceCategory.objects.create(slug='another-kind', name='Another',
            context='PHARMACY', permitted_modes=['FREE'], maximum_buyer_roles=['OWNER'])
        product.save(update_fields=['is_medicine', 'category'])
        self.assertEqual(self.client_for(self.tom).post(API + 'listings/',
            self.create_payload(catalogue_product=product.pk), format='json').status_code, 400)
        self.assertFalse(MarketplaceListing.objects.exists())

    def test_approved_product_is_linked_and_rechecked_at_publication(self):
        pending = self.propose()
        self.assertEqual(pending.status_code, 201, pending.data)
        approved = self.review(pending.data['id'])
        self.assertEqual(approved.status_code, 200, approved.data)
        created = self.client_for(self.tom).post(API + 'listings/',
            self.create_payload(catalogue_product=pending.data['id']), format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['catalogue_product'], pending.data['id'])
        MarketplaceCatalogueProduct.objects.filter(pk=pending.data['id']).update(status='REJECTED')
        publish = self.submit(created.data['id'], uuid4())
        self.assertEqual(publish.status_code, 400, publish.data)
        self.assertEqual(MarketplaceListing.objects.get(pk=created.data['id']).publication_status, 'DRAFT')

    def test_review_notifies_only_proposer_once_and_uses_persisted_private_destination(self):
        from marketplace.notification_events import dispatch_marketplace_update
        from notifications.models import AlertEvent
        pending = self.propose()
        reviewer = self.reviewer()
        body = {'client_request_id': str(uuid4()), 'expected_version': 1,
                'decision': 'APPROVED', 'reason': 'Ordinary product information checked.'}
        url = API + f"catalogue/proposals/{pending.data['id']}/review/"
        for _ in range(2):
            self.assertEqual(self.client_for(reviewer).post(url, body, format='json').status_code, 200)
        receipts = MarketplaceNotificationOutbox.objects.filter(event_type='catalogue_reviewed')
        self.assertEqual(receipts.count(), 1)
        row = receipts.get()
        self.assertEqual(row.recipient_id, self.tom.pk)
        self.assertEqual(row.safe_payload['version'], '2')
        self.assertTrue(dispatch_marketplace_update(row.pk))
        event = AlertEvent.objects.get(event_key=f'marketplace:{row.pk}')
        self.assertEqual(event.action_url, '/marketplace/catalogue')
        self.assertEqual(event.email_status, 'pending')
        self.assertEqual(self.client_for(self.tom).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
        self.assertEqual(self.client_for(reviewer).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)

    def test_moderator_publication_rechecks_catalogue_approval_before_receipt(self):
        from marketplace.moderation import moderate_listing
        pending = self.propose()
        self.assertEqual(self.review(pending.data['id']).status_code, 200)
        created = self.client_for(self.tom).post(API + 'listings/', self.create_payload(catalogue_product=pending.data['id']), format='json')
        self.assertEqual(created.status_code, 201, created.data)
        listing = MarketplaceListing.objects.get(pk=created.data['id'])
        MarketplaceListing.objects.filter(pk=listing.pk).update(publication_status='PENDING_REVIEW')
        reviewer = self.reviewer()
        reviewer.user_permissions.add(Permission.objects.get(codename='change_marketplacelisting'))
        MarketplaceCatalogueProduct.objects.filter(pk=pending.data['id']).update(status='REJECTED')
        self.assertFalse(moderate_listing(actor=reviewer, listing_id=listing.pk, publication_status='PUBLISHED'))
        listing.refresh_from_db()
        self.assertEqual(listing.publication_status, 'PENDING_REVIEW')
        self.assertFalse(MarketplaceNotificationOutbox.objects.filter(event_type='listing_moderated').exists())
        MarketplaceCatalogueProduct.objects.filter(pk=pending.data['id']).update(status='APPROVED')
        self.assertTrue(moderate_listing(actor=reviewer, listing_id=listing.pk, publication_status='PUBLISHED'))
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='listing_moderated').count(), 1)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL uniqueness and row locks required.')
@override_settings(MARKETPLACE_ALL_WRITES_ENABLED=True, MARKETPLACE_NEW_LISTINGS_ENABLED=True,
                   MARKETPLACE_CATALOGUE_LOOKUP_ENABLED=True)
class CatalogueProposalConcurrencyTests(ReplayFixture, TransactionTestCase):
    def test_two_sellers_proposing_the_same_product_commit_only_once(self):
        def send(user, pharmacy):
            return self.client_for(user).post(API + 'catalogue/proposals/', {
                'client_request_id': str(uuid4()), 'name': 'Concurrent cabinet', 'brand': 'Test goods',
                'description': 'Ordinary cabinet', 'category': self.category.pk,
                'seller_context': 'PHARMACY', 'pharmacy': pharmacy.pk, 'barcode': '1234567890123',
                'provenance': 'Seller-written information', 'rights_attested': True,
            }, format='json')
        results = run_parallel(self, [lambda: send(self.tom, self.tom_site), lambda: send(self.nadia, self.nadia_site)])
        self.assertEqual(sorted(result[0] for result in results), [201, 409], results)
        self.assertEqual(MarketplaceCatalogueProduct.objects.count(), 1)
        self.assertEqual(MarketplaceCatalogueIdentifier.objects.count(), 1)
