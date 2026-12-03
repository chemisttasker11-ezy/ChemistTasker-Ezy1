"""Synthetic, owner-only evidence contract for an ordinary paid booking.

There is no deployment configuration for the test documents. Approval of real
wording, organization/delegated assent and client rollout are separate decisions.
"""
from hashlib import sha256
import os

from django.conf import settings
from django.core import signing
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from shifts.booking import booking_owner_account_id

from .release_guards import get_stripe_mode

BOOKING_TERMS_ASSENT = 'booking_terms_assent'
_DOCUMENT_KINDS = ('booking_payment', 'cancellation')
_TOKEN_SALT = 'billing.booking-terms-assent.v1'


def synthetic_documents():
    if os.environ.get('APP_ENV') != 'test' or get_stripe_mode() != 'test':
        return None
    documents = getattr(settings, 'BOOKING_TERMS_AGREEMENT_TEST_DOCUMENTS', None)
    if not isinstance(documents, dict) or set(documents) != set(_DOCUMENT_KINDS):
        return None
    if not all(isinstance(document, dict) and set(document) == {'version', 'text'}
               and all(isinstance(value, str) and value.strip() for value in document.values())
               for document in documents.values()):
        return None
    return documents


def _assent_context(*, shift, actor, posted, quote, amount_cents, selection_hash):
    documents = synthetic_documents()
    if documents is None:
        return None
    if (not posted or shift.is_roster_container or not quote or amount_cents <= 0
            or quote['gross_cents'] != amount_cents
            or shift.pharmacy.organization_id is not None
            or actor.pk != booking_owner_account_id(shift)):
        return None
    return {
        'scope': 'owner',
        'owner_id': actor.pk,
        'pharmacy_id': shift.pharmacy_id,
        'shift_id': shift.pk,
        'selection_hash': selection_hash,
        'amount_cents': amount_cents,
        'currency': 'AUD',
        'pricing_version': quote['version'],
        'documents': {kind: {'version': document['version'],
                            'sha256': sha256(document['text'].encode('utf-8')).hexdigest()}
                      for kind, document in documents.items()},
    }, documents


def review_booking_terms(**context):
    result = _assent_context(**context)
    if result is None:
        return None
    evidence, documents = result
    return {
        'documents': documents,
        'token': signing.dumps(evidence, salt=_TOKEN_SALT),
    }


def accept_booking_terms(data, **context):
    result = _assent_context(**context)
    data = data or {}
    if result is None:
        if synthetic_documents() and ('booking_agreement_token' in data or 'accept_booking_agreement' in data):
            raise ValidationError({
                'code': 'booking_agreement_inapplicable',
                'detail': 'These booking terms no longer apply. Review the booking again.',
            })
        return None
    evidence, documents = result
    token = data.get('booking_agreement_token')
    if data.get('accept_booking_agreement') is True and isinstance(token, str):
        try:
            offered = signing.loads(token, salt=_TOKEN_SALT, max_age=15 * 60)
        except signing.BadSignature:
            pass
        else:
            if offered == evidence:
                return {
                    **evidence,
                    'accepted_at': timezone.now().isoformat(),
                    'documents': {kind: {**evidence['documents'][kind], 'text': document['text']}
                                  for kind, document in documents.items()},
                }
    raise ValidationError({
        'code': 'booking_agreement_required',
        'detail': 'Review and accept the payment and cancellation terms before continuing.',
    })
