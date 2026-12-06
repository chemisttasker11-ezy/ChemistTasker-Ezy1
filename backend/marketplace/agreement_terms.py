"""Ordinary marketplace agreement snapshots use the existing terms JSON and delivery leg."""
from decimal import Decimal

from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .models import ListingDeliveryTerms, MarketplaceDeliveryLeg, MarketplaceExchange


class StrictTermsSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, dict) and set(data) - set(self.fields):
            raise ValidationError({key: 'Unknown agreement field.' for key in set(data) - set(self.fields)})
        return super().to_internal_value(data)


class AgreementDeliverySerializer(StrictTermsSerializer):
    method = serializers.ChoiceField(choices=ListingDeliveryTerms.Method.choices)
    postage_payer = serializers.ChoiceField(choices=ListingDeliveryTerms.Party.choices, allow_blank=True, default='')
    postage_organiser = serializers.ChoiceField(choices=ListingDeliveryTerms.Party.choices, allow_blank=True, default='')
    known_cost = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal('0'), allow_null=True, default=None)
    quote_required = serializers.BooleanField(default=False)
    notes = serializers.CharField(max_length=4000, allow_blank=True, default='')

    def validate(self, data):
        if data['method'] == 'PICKUP':
            if data['postage_payer'] or data['postage_organiser'] or data['known_cost'] is not None or data['quote_required']:
                raise ValidationError('Pickup cannot carry postage charges or responsibilities.')
        else:
            if not data['postage_payer'] or not data['postage_organiser']:
                raise ValidationError('Choose who pays and who organises postage independently.')
            if data['quote_required'] == (data['known_cost'] is not None):
                raise ValidationError('Provide a known postage cost or request a quote, not both.')
        return data


class AgreementTermsSerializer(StrictTermsSerializer):
    schema_version = serializers.IntegerField(min_value=1, max_value=1)
    mode = serializers.ChoiceField(choices=('SELL', 'SWAP', 'FREE'))
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('0'))
    desired_swap = serializers.CharField(max_length=4000, allow_blank=True, default='')
    quantity = serializers.IntegerField(min_value=1)
    delivery = AgreementDeliverySerializer()
    notes = serializers.CharField(max_length=4000, allow_blank=True, default='')

    def validate(self, data):
        listing, quantity = self.context['listing'], self.context.get('quantity', 1)
        if data['mode'] != listing.mode:
            raise ValidationError({'mode': 'The agreement must retain the listing mode.'})
        if data['quantity'] != quantity:
            raise ValidationError({'quantity': 'The agreement must retain the exchange quantity.'})
        if data['mode'] == 'SELL' and data['amount'] <= 0:
            raise ValidationError({'amount': 'Enter a positive goods amount.'})
        if data['mode'] != 'SELL' and data['amount'] != 0:
            raise ValidationError({'amount': 'Free and swap goods have no goods charge.'})
        if data['mode'] == 'SWAP' and not data['desired_swap']:
            raise ValidationError({'desired_swap': 'Describe the agreed swap.'})
        if data['mode'] != 'SWAP' and data['desired_swap']:
            raise ValidationError({'desired_swap': 'Swap details apply only to swap listings.'})
        return data


def validate_terms(terms, listing, *, quantity=1, accepting=False):
    if not isinstance(terms, dict) or not terms:
        raise ValidationError({'terms': 'Propose complete goods and delivery terms before acceptance.'})
    serializer = AgreementTermsSerializer(data=terms, context={'listing': listing, 'quantity': quantity})
    serializer.is_valid(raise_exception=True)
    result = dict(serializer.data)
    result['delivery'] = dict(result['delivery'])
    if accepting and result['delivery']['quote_required']:
        raise ValidationError({'terms': 'Agree a known postage cost before accepting this exchange.'})
    return result


def listing_terms(listing, *, quantity=1):
    """Initial enquiry snapshot; a later listing-price edit cannot rewrite this offer."""
    delivery = getattr(listing, 'delivery', None)
    if delivery is None:
        return None
    proposed = {'schema_version': 1, 'mode': listing.mode, 'amount': str(listing.amount),
                'desired_swap': listing.desired_swap if listing.mode == 'SWAP' else '',
                'quantity': quantity, 'notes': '',
                'delivery': {'method': delivery.method, 'postage_payer': delivery.postage_payer,
                             'postage_organiser': delivery.postage_organiser,
                             'known_cost': str(delivery.known_cost) if delivery.known_cost is not None else None,
                             'quote_required': delivery.quote_required, 'notes': delivery.notes}}
    try:
        return validate_terms(proposed, listing, quantity=quantity)
    except ValidationError:
        # Existing incomplete listing delivery settings must be explicitly repaired
        # in a proposal, never inferred as accepted pickup/free postage.
        return None


def proposal_acceptance_blocker(exchange):
    # Opening enquiries are buyer proposals. Older counterproposals have no recorded author.
    if exchange.state == MarketplaceExchange.State.TERMS_PROPOSED and exchange.proposed_by_id != exchange.buyer_id:
        return 'The buyer must submit the current terms before the seller can accept.'
    return None


def acceptance_blocker(exchange):
    if blocker := proposal_acceptance_blocker(exchange):
        return blocker
    try:
        validate_terms(exchange.proposed_terms, exchange.listing, quantity=exchange.quantity, accepting=True)
    except ValidationError:
        if isinstance(exchange.proposed_terms, dict) and isinstance(exchange.proposed_terms.get('delivery'), dict) and exchange.proposed_terms['delivery'].get('quote_required'):
            return 'Agree a known postage cost before accepting this exchange.'
        return 'Propose complete goods and delivery terms before acceptance.'
    return None


def agreement_editor_defaults(exchange):
    try:
        return validate_terms(exchange.proposed_terms, exchange.listing, quantity=exchange.quantity)
    except ValidationError:
        return listing_terms(exchange.listing, quantity=exchange.quantity)


def record_agreed_delivery(exchange):
    delivery = exchange.agreed_terms['delivery']
    MarketplaceDeliveryLeg.objects.create(exchange=exchange, direction='SELLER_TO_BUYER',
        method=delivery['method'], payer=delivery['postage_payer'], organiser=delivery['postage_organiser'],
        agreed_cost=delivery['known_cost'], quote_required=delivery['quote_required'])


def confirm_agreed_delivery(exchange, *, buyer):
    field = 'confirmed_by_buyer' if buyer else 'confirmed_by_seller'
    # Legacy accepted exchanges without a structured leg keep their existing
    # completion path; no retrospective agreement or postage amount is invented.
    exchange.delivery_legs.all().update(**{field: True})
