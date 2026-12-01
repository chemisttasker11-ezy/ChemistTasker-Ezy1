"""Immutable posting quotes and persist-before-provider purchase preparation.

The feature is disabled until an explicit server policy is configured. These
mechanics do not choose an upfront price, later-fee credit, trial entitlement,
refund outcome or reopening allowance.
"""
from copy import deepcopy
from datetime import timedelta
import json
import uuid
from urllib.parse import urlencode

from django.core import signing
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError

from shifts.models import ShiftPostingDraft
from .checkout_context import _shift_dashboard_context
from .checkout_urls import frontend_base_url, mobile_bridge_url
from .models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest
from .platform_invoices import add_invoice_parameters, configured_invoice, verified_invoice_configuration
from .posting_purchase_errors import PostingPurchaseConflict, PostingPurchaseUncertain
from .posting_purchase_policy import authorize_policy_operation, policy_fingerprint, resolve_posting_purchase_policy
from .posting_purchase_validation import (account_identity, current_scope, pharmacy_id_value,
    publication_actor_scope, purchase_account_identity, require_purchase_scope,
    same_account, uuid_value, validate_posting_payload)
from .release_guards import assert_can_create_shift_charge, get_stripe_mode

QUOTE_SECONDS = 600
QUOTE_SALT = 'billing.posting-purchase.quote.v1'
PURPOSE = 'posting_purchase'
INVOICE_PURPOSE = 'platform_posting_purchase'


def _draft(actor, pharmacy, draft_id, revision):
    if type(revision) is not int or revision < 1:
        raise ValidationError({'draft_revision': 'Save the current draft before reviewing payment.'})
    row = get_object_or_404(ShiftPostingDraft.objects.select_for_update(), pk=draft_id,
        user=actor, pharmacy=pharmacy, deleted_at__isnull=True)
    if row.revision != revision:
        raise PostingPurchaseConflict('The saved draft changed. Reload it before reviewing payment.', 'POSTING_DRAFT_CHANGED')
    return row


def _quote_claims(actor, pharmacy, account, draft, payload, policy, invoice_config):
    return {'actor_id': actor.pk, 'pharmacy_id': pharmacy.pk, 'draft_id': str(draft.pk),
        'draft_revision': draft.revision, 'draft_hash': policy_fingerprint(draft.payload),
        'payload_hash': policy_fingerprint(payload), 'account': account_identity(account),
        'policy_hash': policy_fingerprint(policy), 'invoice_config_hash': invoice_config['fingerprint']}


def quote_purchase(*, actor, data):
    if not isinstance(data, dict) or set(data) != {'pharmacy_id', 'draft_id', 'draft_revision', 'posting_payload'}:
        raise ValidationError({'detail': 'Send the current saved draft and posting for review.'})
    draft_id = uuid_value(data.get('draft_id'), 'draft_id')
    with transaction.atomic():
        actor, pharmacy, account = current_scope(actor, data.get('pharmacy_id'), locked=True)
        draft = _draft(actor, pharmacy, draft_id, data.get('draft_revision'))
        payload, _ = validate_posting_payload(actor, pharmacy, data.get('posting_payload'))
        policy = resolve_posting_purchase_policy(actor=actor, pharmacy=pharmacy,
            posting_payload=payload, billing_account=account)
        # Configuration checks are local at quote time. Actual issuer/tax objects
        # are verified before creating a provider attempt, never during display.
        invoice_config = configured_invoice()
        claims = _quote_claims(actor, pharmacy, account, draft, payload, policy, invoice_config)
        expires = timezone.now() + timedelta(seconds=QUOTE_SECONDS)
        claims['expires_at'] = expires.isoformat()
        return {'quote_token': signing.dumps(claims, salt=QUOTE_SALT, compress=True),
            'expires_at': claims['expires_at'], 'pharmacy_id': pharmacy.pk,
            'draft_id': str(draft.pk), 'draft_revision': draft.revision,
            'payload_hash': claims['payload_hash'], 'posting_payload': payload,
            'billing_account': claims['account'],
            'policy': policy}


def _read_quote(token):
    if not isinstance(token, str) or len(token) > 8192:
        raise ValidationError({'quote_token': 'Review the current posting price before continuing.'})
    try:
        return signing.loads(token, salt=QUOTE_SALT, max_age=QUOTE_SECONDS)
    except signing.BadSignature as exc:
        raise PostingPurchaseConflict('The quote expired or changed. Review the current terms before paying.',
                                      'POSTING_QUOTE_CHANGED') from exc


def _line_items(policy):
    from .recruitment_policy import RECRUITMENT_POLICY_VERSION
    if policy['version'] == RECRUITMENT_POLICY_VERSION:
        terms = policy['entitlement']
        return [{'price_data': {'currency': policy['currency'], 'unit_amount': terms['unit_amount_cents'],
            'product_data': {'name': 'ChemistTasker permanent recruitment vacancy — 30 days'}},
            'quantity': terms['vacancy_count']}]
    return [{'price_data': {'currency': policy['currency'], 'unit_amount': policy['amount_cents'],
        'product_data': {'name': 'ChemistTasker full-time/part-time posting'}}, 'quantity': 1}]


def _require_surface(actor, pharmacy, surface):
    from organizations.models import PharmacyAdmin
    from users.models import OrganizationMembership
    if surface == 'owner' and getattr(getattr(pharmacy, 'owner', None), 'user_id', None) == actor.pk:
        return
    if surface == 'organization' and pharmacy.organization_id and OrganizationMembership.objects.filter(
            user=actor, organization_id=pharmacy.organization_id,
            role__in=['ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN']).exists():
        return  # current_scope separately enforces the actual pharmacy capability.
    if surface == 'admin' and PharmacyAdmin.objects.filter(user=actor, pharmacy=pharmacy, is_active=True).exists():
        return
    raise ValidationError({'surface': 'Choose a currently authorized posting workspace.'})


def posting_return_urls(purchase, actor, pharmacy, platform, surface):
    """Finite application routes; no return URL or payment state comes from a client."""
    _require_surface(actor, pharmacy, surface)
    scope = surface
    # Both results reopen an authorized status read. Neither flag proves payment.
    params = {'posting_purchase_id': str(purchase.pk), 'pharmacy_id': pharmacy.pk}
    if platform == 'mobile':
        path = f'admin/{pharmacy.pk}/post-shift' if scope == 'admin' else f'{scope}/post-shift'
        return (mobile_bridge_url(path, **params, posting_checkout='returned'),
                mobile_bridge_url(path, **params, posting_checkout='cancelled'))
    prefix = f'/dashboard/admin/{pharmacy.pk}' if scope == 'admin' else f'/dashboard/{scope}'
    route = frontend_base_url() + prefix + '/post-shift'
    return (route + '?' + urlencode({**params, 'posting_checkout': 'returned'}),
            route + '?' + urlencode({**params, 'posting_checkout': 'cancelled'}))


def _new_attempt(purchase, actor, pharmacy, account, platform, surface, invoice_config, *, replaces=None):
    attempt_id = uuid.uuid4()
    success, cancel = posting_return_urls(purchase, actor, pharmacy, platform, surface)
    metadata = {'type': PURPOSE, 'posting_purchase_id': str(purchase.pk),
        'posting_attempt_id': str(attempt_id), 'actor_user_id': str(purchase.original_actor_id),
        'pharmacy_id': str(purchase.original_pharmacy_id), 'billing_scope': purchase.billing_scope,
        'owner_user_id': str(purchase.billing_owner_id_snapshot or ''),
        'organization_id': str(purchase.billing_organization_id_snapshot or ''),
        'posting_payload_hash': purchase.payload_hash, 'posting_policy_hash': purchase.policy_hash,
        'posting_policy_version': purchase.policy_version, 'platform': platform, 'surface': surface,
        'provider_mode': get_stripe_mode(), 'platform_invoice_config_hash': invoice_config['fingerprint']}
    if replaces is not None:
        metadata['replaces_attempt_id'] = str(replaces.pk)
    parameters = {'mode': 'payment', 'payment_method_types': ['card'],
        'line_items': _line_items(purchase.policy), 'success_url': success, 'cancel_url': cancel,
        'client_reference_id': str(purchase.pk), 'metadata': metadata,
        'payment_intent_data': {'metadata': deepcopy(metadata)}}
    contact = account.get('billing_contact') or account.get('owner_user')
    if contact and contact.email:
        parameters['customer_email'] = contact.email
    add_invoice_parameters(parameters, invoice_config,
        customer_name=pharmacy.organization.name if pharmacy.organization_id else pharmacy.name,
        customer_abn=getattr(pharmacy, 'abn', ''), purpose=INVOICE_PURPOSE,
        description='ChemistTasker full-time/part-time posting')
    parameters['invoice_creation']['invoice_data']['metadata'].update(metadata)
    return PostingPurchaseAttempt.objects.create(id=attempt_id, purchase=purchase,
        parameters=parameters, parameter_hash=policy_fingerprint(parameters))


def prepare_purchase(*, actor, data):
    fields = {'pharmacy_id', 'draft_id', 'draft_revision', 'posting_payload', 'quote_token', 'request_key', 'platform', 'surface'}
    if (not isinstance(data, dict) or set(data) != fields or data.get('platform') not in ('web', 'mobile')
            or data.get('surface') not in ('owner', 'organization', 'admin')):
        raise ValidationError({'detail': 'Send the reviewed posting with its stable request key and platform.'})
    request_key = uuid_value(data['request_key'], 'request_key')
    draft_id = uuid_value(data['draft_id'], 'draft_id')
    pharmacy_id_value(data['pharmacy_id'])
    try:
        fingerprint = policy_fingerprint(data)
    except (TypeError, ValueError, RecursionError) as exc:
        raise ValidationError({'detail': 'Send a valid reviewed posting.'}) from exc
    # Exact committed replay is resolved before quote expiry/current draft checks:
    # an uncertain response must remain recoverable after a draft is edited/deleted.
    existing = PostingPurchaseRequest.objects.select_related('purchase', 'attempt').filter(
        original_actor_id=actor.pk, request_key=request_key).first()
    if existing:
        require_purchase_scope(actor, existing.purchase)
        if existing.fingerprint != fingerprint:
            raise PostingPurchaseConflict('This request key already belongs to different posting details.', 'POSTING_REQUEST_REUSED')
        return existing.purchase, existing.attempt
    claims = _read_quote(data['quote_token'])
    actor, pharmacy, account = current_scope(actor, data['pharmacy_id'])
    _require_surface(actor, pharmacy, data['surface'])
    payload, _ = validate_posting_payload(actor, pharmacy, data['posting_payload'])
    policy = resolve_posting_purchase_policy(actor=actor, pharmacy=pharmacy,
        posting_payload=payload, billing_account=account)
    assert_can_create_shift_charge('posting')
    invoice_config = verified_invoice_configuration(_line_items(policy))
    # All money-affecting eligibility and identities are rechecked under locks
    # after the read-only provider preflight. No HTTP call is inside this block.
    with transaction.atomic(durable=True):
        actor, pharmacy, account = current_scope(actor, pharmacy.pk, locked=True)
        _require_surface(actor, pharmacy, data['surface'])
        existing = PostingPurchaseRequest.objects.select_related('purchase', 'attempt').filter(
            original_actor_id=actor.pk, request_key=request_key).first()
        if existing:
            require_purchase_scope(actor, existing.purchase)
            if existing.fingerprint != fingerprint:
                raise PostingPurchaseConflict('This request key already belongs to different posting details.', 'POSTING_REQUEST_REUSED')
            return existing.purchase, existing.attempt
        draft = _draft(actor, pharmacy, draft_id, data['draft_revision'])
        payload, _ = validate_posting_payload(actor, pharmacy, data['posting_payload'])
        policy = resolve_posting_purchase_policy(actor=actor, pharmacy=pharmacy,
            posting_payload=payload, billing_account=account)
        expected = _quote_claims(actor, pharmacy, account, draft, payload, policy, invoice_config)
        if not isinstance(claims, dict) or any(claims.get(key) != value for key, value in expected.items()):
            raise PostingPurchaseConflict('The draft, account, price or invoice terms changed. Review them again.', 'POSTING_QUOTE_CHANGED')
        from django.utils.dateparse import parse_datetime
        expires = parse_datetime(claims.get('expires_at', ''))
        if expires is None or expires <= timezone.now():
            raise PostingPurchaseConflict('The quote expired. Review the current terms.', 'POSTING_QUOTE_CHANGED')
        purchase = PostingPurchase.objects.select_for_update().filter(draft_id=draft.pk, draft_revision=draft.revision).first()
        if purchase:
            if (purchase.original_actor_id != actor.pk or purchase.payload_hash != expected['payload_hash']
                    or purchase.policy_hash != expected['policy_hash']
                    or not same_account(purchase_account_identity(purchase), expected['account'])):
                raise PostingPurchaseConflict('This draft revision already belongs to a different purchase.', 'POSTING_DRAFT_PURCHASED')
            attempt = purchase.attempts.order_by('-created_at', '-pk').first()
            if (attempt is None or attempt.parameters['metadata']['platform'] != data['platform']
                    or attempt.parameters['metadata']['surface'] != data['surface']):
                raise PostingPurchaseConflict('Recover the existing purchase before changing checkout platform.')
        else:
            from .recruitment_policy import RECRUITMENT_POLICY_VERSION
            purchase = PostingPurchase.objects.create(requested_by=actor, original_actor_id=actor.pk,
                pharmacy=pharmacy, original_pharmacy_id=pharmacy.pk,
                billing_scope=account['scope'], billing_owner_id_snapshot=expected['account']['owner_id'],
                billing_organization_id_snapshot=expected['account']['organization_id'],
                billing_contact=account.get('billing_contact') or account.get('owner_user'),
                draft_id=draft.pk, draft_revision=draft.revision, posting_payload=payload,
                payload_hash=expected['payload_hash'], policy=policy, policy_hash=expected['policy_hash'],
                policy_version=policy['version'], quote_hash=policy_fingerprint(claims), quote_expires_at=expires,
                amount_cents=policy['amount_cents'], currency=policy['currency'],
                advertised_vacancies=(policy['entitlement']['vacancy_count']
                    if policy['version'] == RECRUITMENT_POLICY_VERSION else None))
            attempt = _new_attempt(purchase, actor, pharmacy, account, data['platform'], data['surface'], invoice_config)
        PostingPurchaseRequest.objects.create(original_actor_id=actor.pk, request_key=request_key,
            fingerprint=fingerprint, purchase=purchase, attempt=attempt)
        return purchase, attempt


def replace_expired_attempt(*, actor, purchase_id, data):
    if not isinstance(data, dict) or set(data) != {'expired_attempt_id', 'request_key', 'reviewed_policy_hash'}:
        raise ValidationError({'detail': 'Review the existing purchase before replacing its expired payment attempt.'})
    old_id = uuid_value(data['expired_attempt_id'], 'expired_attempt_id')
    request_key = uuid_value(data['request_key'], 'request_key')
    fingerprint = policy_fingerprint({'operation': 'replace_expired', 'purchase_id': str(purchase_id), **data})
    seed = get_object_or_404(PostingPurchase, pk=purchase_id)
    actor, pharmacy, account = require_purchase_scope(actor, seed)
    existing = PostingPurchaseRequest.objects.select_related('purchase', 'attempt').filter(
        original_actor_id=actor.pk, request_key=request_key).first()
    if existing:
        if existing.purchase_id != seed.pk or existing.fingerprint != fingerprint:
            raise PostingPurchaseConflict('This request key already belongs to another operation.', 'POSTING_REQUEST_REUSED')
        return existing.purchase, existing.attempt
    assert_can_create_shift_charge('posting')
    invoice_config = verified_invoice_configuration(_line_items(seed.policy))
    with transaction.atomic(durable=True):
        actor, pharmacy, account = require_purchase_scope(actor, seed, locked=True, include_original_actor=True)
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.pk)
        existing = PostingPurchaseRequest.objects.select_related('purchase', 'attempt').filter(
            original_actor_id=actor.pk, request_key=request_key).first()
        if existing:
            if existing.purchase_id != purchase.pk or existing.fingerprint != fingerprint:
                raise PostingPurchaseConflict('This request key already belongs to another operation.', 'POSTING_REQUEST_REUSED')
            return existing.purchase, existing.attempt
        if purchase.payment_id or purchase.original_published_shift_id is not None:
            raise PostingPurchaseConflict('Payment was already received. No replacement payment is allowed.')
        old = get_object_or_404(purchase.attempts.select_for_update(), pk=old_id)
        if old.state != old.State.EXPIRED or not old.stripe_session_id:
            raise PostingPurchaseConflict('The earlier attempt must be verified expired and unpaid before replacement.')
        publication_actor, pharmacy, account = publication_actor_scope(purchase)
        validate_posting_payload(publication_actor, pharmacy, purchase.posting_payload)
        current_policy = resolve_posting_purchase_policy(actor=publication_actor, pharmacy=pharmacy,
            posting_payload=purchase.posting_payload, billing_account=account)
        if (data['reviewed_policy_hash'] != purchase.policy_hash
                or policy_fingerprint(current_policy) != purchase.policy_hash
                or invoice_config['fingerprint'] != old.parameters['metadata']['platform_invoice_config_hash']):
            raise PostingPurchaseConflict('The reviewed commercial or invoice terms changed. Reconcile this purchase first.')
        authorize_policy_operation(current_policy, 'publish', actor=publication_actor, pharmacy=pharmacy,
            posting_payload=purchase.posting_payload, purchase=purchase)
        current = purchase.attempts.order_by('-created_at', '-pk').first()
        if current.pk != old.pk:
            if (current.parameters['metadata'].get('replaces_attempt_id') != str(old.pk)
                    or current.state not in (current.State.PREPARED, current.State.OPEN, current.State.UNKNOWN)):
                raise PostingPurchaseConflict('A newer payment attempt already exists. Read its current status.')
            attempt = current
        else:
            attempt = _new_attempt(purchase, publication_actor, pharmacy, account,
                old.parameters['metadata']['platform'], old.parameters['metadata']['surface'], invoice_config, replaces=old)
        PostingPurchaseRequest.objects.create(original_actor_id=actor.pk, request_key=request_key,
            fingerprint=fingerprint, purchase=purchase, attempt=attempt)
        return purchase, attempt


def purchase_status(purchase, *, attempt=None, checkout_url=None):
    attempt = attempt or purchase.attempts.order_by('-created_at', '-pk').first()
    payment_state = 'paid' if purchase.payment_id else 'unpaid'
    if purchase.publication_state == PostingPurchase.Publication.RECONCILIATION or purchase.reconciliation_reason:
        payment_state = 'reconciliation' if purchase.payment_id else payment_state
    result = {'id': str(purchase.pk), 'pharmacy_id': purchase.original_pharmacy_id,
        'draft_id': str(purchase.draft_id), 'draft_revision': purchase.draft_revision,
        'payload_hash': purchase.payload_hash, 'billing_account': purchase_account_identity(purchase),
        'posting_payload': purchase.posting_payload,
        'policy': purchase.policy, 'amount_cents': purchase.amount_cents, 'currency': purchase.currency,
        'policy_hash': purchase.policy_hash,
        'payment_state': payment_state, 'publication_state': purchase.publication_state,
        'shift_id': purchase.published_shift_id, 'reconciliation_reason': purchase.reconciliation_reason or None,
        'attempt': None}
    if purchase.advertised_vacancies is not None:
        from .recruitment_policy import advertising_is_current
        result['recruitment'] = {
            'vacancy_count': purchase.advertised_vacancies,
            'filled_vacancies': purchase.vacancy_claims.count(),
            'published_at': purchase.published_at.isoformat() if purchase.published_at else None,
            'advertising_expires_at': purchase.advertising_expires_at.isoformat() if purchase.advertising_expires_at else None,
            'advertisement_expired': bool(purchase.published_at and not advertising_is_current(purchase)),
        }
        from .recruitment_refunds import publication_refund_projection
        result['publication_refund'] = publication_refund_projection(purchase)
        if result['publication_refund'] and result['publication_refund']['state'] == 'succeeded':
            result['payment_state'] = 'refunded'
    if attempt:
        result['attempt'] = {'id': str(attempt.pk), 'state': attempt.state,
            'expires_at': attempt.provider_expires_at.isoformat() if attempt.provider_expires_at else None}
        if checkout_url and attempt.state == PostingPurchaseAttempt.State.OPEN:
            result['attempt']['checkout_url'] = checkout_url
    return result
