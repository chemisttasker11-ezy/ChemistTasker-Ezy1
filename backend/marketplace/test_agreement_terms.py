"""GM21-Q10/Q12/Q19: real, current proposals and immutable agreed delivery."""
from copy import deepcopy
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import connection
from django.test import TestCase, TransactionTestCase, override_settings

from marketplace.agreement_terms import listing_terms
from marketplace.models import (ListingDeliveryTerms, MarketplaceDeliveryLeg, MarketplaceExchange,
    MarketplaceListing, MarketplaceNotificationOutbox, MarketplaceRequestReceipt, MarketplaceReservation)
from marketplace.test_relist import RelistFixture
from marketplace.test_replay import API, run_parallel


class AgreementFixture(RelistFixture):
    def proposed(self, exchange, *, actor=None, key=None, terms=None, version=None):
        return self.client_for(actor or self.nadia).post(API + f'exchanges/{exchange.pk}/propose-terms/',
            {'expected_version': version or exchange.version, 'client_request_id': str(key or uuid4()),
             'terms': terms if terms is not None else exchange.proposed_terms}, format='json')

    def postage(self, exchange, *, quote=False):
        terms = deepcopy(exchange.proposed_terms)
        terms['delivery'] = {'method': 'POSTAGE', 'postage_payer': 'BUYER', 'postage_organiser': 'SELLER',
                             'known_cost': None if quote else '8.25', 'quote_required': quote, 'notes': 'Private loading bay'}
        terms['notes'] = 'Private handover agreement'
        return terms


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_READ_ENABLED=True)
class MarketplaceAgreementTests(AgreementFixture, TestCase):
    def test_enquiry_snapshots_goods_and_delivery_before_any_later_listing_price_edit(self):
        listing = self.published()
        MarketplaceListing.objects.filter(pk=listing.pk).update(mode='SELL', amount='25.00')
        listing.refresh_from_db(); exchange = self.enquiry(listing)
        self.assertEqual(exchange.proposed_terms['amount'], '25.00')
        self.assertEqual(exchange.proposed_terms['delivery']['method'], 'PICKUP')
        MarketplaceListing.objects.filter(pk=listing.pk).update(amount='30.00')
        result = self.exchange_action(self.tom, exchange, 'accept')
        self.assertEqual(result.status_code, 200, result.data)
        exchange.refresh_from_db()
        self.assertEqual(exchange.agreed_terms['amount'], '25.00')
        self.assertEqual(MarketplaceDeliveryLeg.objects.get(exchange=exchange).method, 'PICKUP')

    def test_real_proposal_retry_and_payload_mismatch_never_overwrite_the_agreement(self):
        exchange = self.enquiry(self.published()); terms = self.postage(exchange); key = uuid4()
        first = self.proposed(exchange, key=key, terms=terms)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.proposed(exchange, key=key, terms=terms).data, first.data)
        changed = deepcopy(terms); changed['delivery']['known_cost'] = '9.50'
        self.assertEqual(self.proposed(exchange, key=key, terms=changed).status_code, 409)
        exchange.refresh_from_db()
        self.assertEqual(exchange.version, 2)
        self.assertEqual(exchange.proposed_terms, terms)
        self.assertEqual(MarketplaceRequestReceipt.objects.filter(action='EXCHANGE_PROPOSE_TERMS').count(), 1)
        notices = MarketplaceNotificationOutbox.objects.filter(event_type='exchange_terms_proposed')
        self.assertEqual(notices.count(), 2)
        self.assertNotIn('Private', str(list(notices.values_list('safe_payload', flat=True))))
        self.assertEqual(self.proposed(exchange, terms=changed, version=1).status_code, 409)

    def test_missing_empty_malformed_and_inconsistent_proposals_have_no_committed_effect(self):
        exchange = self.enquiry(self.published()); original = deepcopy(exchange.proposed_terms)
        values = [None, {}, [], {'private': 'unstructured'}, {**original, 'amount': '-1.00'},
                  {**original, 'quantity': 2}, {**original, 'unknown': 'value'},
                  {**original, 'notes': 'x' * 4001}, {**original, 'mode': 'SELL', 'amount': '2.00'}]
        for changes in ({'postage_payer': ''}, {'postage_organiser': ''}, {'known_cost': '-1'},
                        {'known_cost': '1.001'}, {'known_cost': None, 'quote_required': False},
                        {'known_cost': '1.00', 'quote_required': True}, {'method': 'DRONE'}):
            invalid = self.postage(exchange); invalid['delivery'].update(changes); values.append(invalid)
        for value in values:
            with self.subTest(value=str(value)[:80]):
                response = self.client_for(self.nadia).post(API + f'exchanges/{exchange.pk}/propose-terms/',
                    {'expected_version': 1, 'terms': value, 'client_request_id': str(uuid4())}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
        exchange.refresh_from_db()
        self.assertEqual((exchange.version, exchange.state, exchange.proposed_terms), (1, 'ENQUIRY', original))
        self.assertFalse(MarketplaceRequestReceipt.objects.filter(action='EXCHANGE_PROPOSE_TERMS').exists())
        self.assertFalse(MarketplaceNotificationOutbox.objects.filter(event_type='exchange_terms_proposed').exists())

    def test_seller_cannot_accept_own_counterproposal(self):
        exchange = self.enquiry(self.published())
        terms = {**exchange.proposed_terms, 'notes': 'Seller counterproposal'}
        counter = self.proposed(exchange, actor=self.tom, terms=terms)
        self.assertEqual(counter.status_code, 200, counter.data)
        exchange.refresh_from_db()

        detail = self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/')
        self.assertNotIn('accept', detail.data['allowed_actions'])
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 409)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'accept').status_code, 403)
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())

        endorsed = self.proposed(exchange, terms=terms)
        self.assertEqual(endorsed.status_code, 200, endorsed.data)
        exchange.refresh_from_db()
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        exchange.refresh_from_db()
        self.assertEqual(exchange.agreed_terms, terms)

    def test_quote_required_can_be_proposed_but_acceptance_requires_a_known_cost(self):
        exchange = self.enquiry(self.published())
        self.assertEqual(self.proposed(exchange, terms=self.postage(exchange, quote=True)).status_code, 200)
        exchange.refresh_from_db()
        detail = self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').data
        self.assertNotIn('accept', detail['allowed_actions'])
        self.assertIn('known postage cost', detail['acceptance_blocker'])
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 409)
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        self.assertEqual(self.proposed(exchange, terms=self.postage(exchange)).status_code, 200)
        exchange.refresh_from_db()
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        exchange.refresh_from_db(); leg = MarketplaceDeliveryLeg.objects.get(exchange=exchange)
        self.assertEqual((str(leg.agreed_cost), leg.payer, leg.organiser), ('8.25', 'BUYER', 'SELLER'))

    def test_legacy_proposal_is_readable_but_needs_an_explicit_proposal_and_accepted_history_is_never_backfilled(self):
        listing = self.published(); exchange = self.enquiry(listing)
        MarketplaceExchange.objects.filter(pk=exchange.pk).update(proposed_terms={'pickup': 'Historic private note'})
        exchange.refresh_from_db()
        detail = self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').data
        self.assertEqual(detail['proposed_terms'], {'pickup': 'Historic private note'})
        self.assertEqual(detail['terms_defaults']['delivery']['method'], 'PICKUP')
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 409)
        self.assertEqual(self.proposed(exchange, terms={**detail['terms_defaults'], 'notes': 'Historic private note'}).status_code, 200)
        exchange.refresh_from_db()
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        MarketplaceExchange.objects.filter(pk=exchange.pk).update(agreed_terms={})
        detail = self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').data
        self.assertEqual(detail['agreed_terms'], {})
        self.assertIsNone(detail['terms_defaults'])

    def test_both_existing_completion_actions_confirm_the_saved_leg_without_mutating_terms(self):
        exchange = self.enquiry(self.published()); terms = self.postage(exchange)
        self.proposed(exchange, terms=terms); exchange.refresh_from_db()
        accepted = self.exchange_action(self.tom, exchange, 'accept')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        exchange.refresh_from_db(); agreed = deepcopy(exchange.agreed_terms)
        for actor in (self.tom, self.nadia):
            self.assertEqual(self.proposed(exchange, actor=actor, terms=terms).status_code, 409)
        buyer_key = uuid4()
        first = self.exchange_action(self.nadia, exchange, 'confirm-completion', key=buyer_key)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.exchange_action(self.nadia, exchange, 'confirm-completion', key=buyer_key).data, first.data)
        leg = MarketplaceDeliveryLeg.objects.get(exchange=exchange)
        self.assertTrue(leg.confirmed_by_buyer); self.assertFalse(leg.confirmed_by_seller)
        exchange.refresh_from_db()
        self.assertEqual(self.exchange_action(self.tom, exchange, 'confirm-completion').status_code, 200)
        leg.refresh_from_db(); exchange.refresh_from_db()
        self.assertTrue(leg.confirmed_by_buyer and leg.confirmed_by_seller)
        self.assertEqual(exchange.state, 'COMPLETED'); self.assertEqual(exchange.agreed_terms, agreed)
        self.assertEqual(self.client_for(self.tom).get(API + f'exchanges/{exchange.pk}/').data['delivery_legs'][0]['agreed_cost'], '8.25')

    def test_current_participant_revocation_blocks_proposal_and_retry(self):
        exchange = self.enquiry(self.published()); key = uuid4(); terms = self.postage(exchange)
        self.assertEqual(self.proposed(exchange, key=key, terms=terms).status_code, 200)
        from django.utils import timezone
        exchange.participants.filter(user=self.nadia).update(blocked_at=timezone.now())
        self.assertEqual(self.proposed(exchange, key=key, terms=terms).status_code, 404)
        self.assertEqual(self.client_for(self.nadia).get(API + f'exchanges/{exchange.pk}/').status_code, 404)

    def test_swap_terms_keep_zero_goods_charge_and_require_the_actual_swap_description(self):
        listing = self.published()
        MarketplaceListing.objects.filter(pk=listing.pk).update(mode='SWAP', desired_swap='A desk')
        listing.refresh_from_db(); exchange = self.enquiry(listing)
        self.assertEqual(exchange.proposed_terms['desired_swap'], 'A desk')
        for changes in ({'amount': '2.00'}, {'desired_swap': ''}):
            self.assertEqual(self.proposed(exchange, terms={**exchange.proposed_terms, **changes}).status_code, 400)
        self.assertEqual(self.proposed(exchange, terms={**exchange.proposed_terms, 'desired_swap': 'Two stools'}).status_code, 200)
        exchange.refresh_from_db()
        self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 200)
        exchange.refresh_from_db()
        self.assertEqual((exchange.agreed_terms['amount'], exchange.agreed_terms['desired_swap']), ('0.00', 'Two stools'))

    def test_failed_delivery_snapshot_rolls_back_acceptance_reservation_and_receipts(self):
        exchange = self.enquiry(self.published())
        with patch('marketplace.services.record_agreed_delivery', side_effect=RuntimeError('storage unavailable')):
            self.assertEqual(self.exchange_action(self.tom, exchange, 'accept').status_code, 500)
        exchange.refresh_from_db(); exchange.listing.refresh_from_db()
        self.assertEqual((exchange.state, exchange.version, exchange.agreed_terms), ('ENQUIRY', 1, {}))
        self.assertEqual(exchange.listing.availability_status, 'AVAILABLE')
        self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())
        self.assertFalse(MarketplaceRequestReceipt.objects.filter(action='EXCHANGE_ACCEPT').exists())
        self.assertFalse(MarketplaceNotificationOutbox.objects.filter(event_type='exchange_accepted').exists())

    def test_invalid_enquiry_terms_do_not_create_exchange_or_receipt(self):
        listing = self.published()
        response = self.client_for(self.nadia).post(API + f'listings/{listing.pk}/enquiries/',
            {'buying_pharmacy': self.nadia_site.pk, 'client_request_id': str(uuid4()), 'terms': {'amount': '5'}}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(MarketplaceExchange.objects.filter(listing=listing).exists())
        self.assertFalse(MarketplaceRequestReceipt.objects.filter(action='ENQUIRY_CREATE').exists())


@skipUnless(connection.vendor == 'postgresql', 'Agreement/reservation races require real PostgreSQL row locks.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_READ_ENABLED=True)
class MarketplaceAgreementRaces(AgreementFixture, TransactionTestCase):
    def test_counterproposal_and_acceptance_have_one_winner_and_exact_agreed_snapshot(self):
        exchange = self.enquiry(self.published()); old = deepcopy(exchange.proposed_terms); new = self.postage(exchange)
        outcomes = run_parallel(self, [lambda: self.proposed(exchange, terms=new),
                                       lambda: self.exchange_action(self.tom, exchange, 'accept')])
        self.assertEqual(sorted(code for code, _ in outcomes), [200, 409], outcomes)
        exchange.refresh_from_db()
        if exchange.state == 'ACCEPTED':
            self.assertEqual(exchange.agreed_terms, old)
            self.assertEqual(MarketplaceDeliveryLeg.objects.get(exchange=exchange).method, 'PICKUP')
        else:
            self.assertEqual(exchange.proposed_terms, new)
            self.assertEqual(exchange.agreed_terms, {})
            self.assertFalse(MarketplaceReservation.objects.filter(exchange=exchange).exists())

    def test_concurrent_same_proposal_key_has_one_version_and_delivery_acceptance_is_replayable(self):
        exchange = self.enquiry(self.published()); key = uuid4(); terms = self.postage(exchange)
        outcomes = run_parallel(self, [lambda: self.proposed(exchange, key=key, terms=terms),
                                       lambda: self.proposed(exchange, key=key, terms=terms)])
        self.assertEqual([code for code, _ in outcomes], [200, 200], outcomes)
        exchange.refresh_from_db(); self.assertEqual(exchange.version, 2)
        key = uuid4()
        outcomes = run_parallel(self, [lambda: self.exchange_action(self.tom, exchange, 'accept', key=key),
                                       lambda: self.exchange_action(self.tom, exchange, 'accept', key=key)])
        self.assertEqual([code for code, _ in outcomes], [200, 200], outcomes)
        self.assertEqual(MarketplaceDeliveryLeg.objects.filter(exchange=exchange).count(), 1)
        self.assertEqual(MarketplaceReservation.objects.filter(exchange=exchange, active=True).count(), 1)
