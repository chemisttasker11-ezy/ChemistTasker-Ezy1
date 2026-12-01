"""Owner-approved permanent recruitment terms, frozen at purchase preparation.

OP-20261201-05: gross AUD80/40 per advertised vacancy, thirty days from first
publication, and no subsequent successful-hire platform fee. Deployment and
live collection remain separately controlled; the locum trial is not used.
"""
from datetime import timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError

from .posting_purchase_errors import PostingPurchaseConflict
from .posting_purchase_policy import policy_fingerprint
from .subscriptions import get_subscription_for_account
from .subscription_grace import subscription_is_active


RECRUITMENT_POLICY_VERSION = 'recruitment-20261201-v1'
RECRUITMENT_VALIDITY_DAYS = 30
MAX_RECRUITMENT_VACANCIES = 1000  # Request/resource bound, not a discount tier.
PERMANENT_EMPLOYMENT_TYPES = frozenset({'FULL_TIME', 'PART_TIME'})
EXTERNAL_ESCALATION_FIELDS = (
    'escalate_to_locum_casual', 'escalate_to_owner_chain', 'escalate_to_region',
    'escalate_to_org_chain', 'escalate_to_platform',
)


def vacancy_count(value=1):
    if type(value) is not int or not 1 <= value <= MAX_RECRUITMENT_VACANCIES:
        raise ValidationError({'vacancy_count': f'Choose between 1 and {MAX_RECRUITMENT_VACANCIES} vacancies.'})
    return value


def internal_recruitment_payload(payload, *, pharmacy=None):
    """Only an explicitly staff-only audience with no external promotion is free.

    Owner/region/organization chains can include external favourites and must
    not be inferred to be internal staff. A dedicated offer is internal only
    when its recipient is a current employee of this pharmacy.
    """
    if not isinstance(payload, dict) or payload.get('employment_type') not in PERMANENT_EMPLOYMENT_TYPES:
        return False
    if any(payload.get(field) is not None for field in EXTERNAL_ESCALATION_FIELDS):
        return False
    dedicated = payload.get('dedicated_user')
    if dedicated:
        from memberships.models import Membership
        dedicated_id = getattr(dedicated, 'pk', dedicated)
        return bool(pharmacy and Membership.objects.filter(
            pharmacy=pharmacy, user_id=dedicated_id, is_active=True, status='ACCEPTED',
            employment_type__in=PERMANENT_EMPLOYMENT_TYPES,
        ).exists())
    return payload.get('visibility') == 'FULL_PART_TIME'


def internal_recruitment_shift(shift, *, changes=None):
    payload = {field: getattr(shift, field, None) for field in EXTERNAL_ESCALATION_FIELDS}
    payload.update(employment_type=shift.employment_type, visibility=shift.visibility,
                   dedicated_user=getattr(shift, 'dedicated_user_id', None))
    payload.update(changes or {})
    return internal_recruitment_payload(payload, pharmacy=shift.pharmacy)


def approved_recruitment_policy(*, actor, pharmacy, posting_payload, billing_account):
    if posting_payload.get('employment_type') not in PERMANENT_EMPLOYMENT_TYPES:
        raise ValidationError({'employment_type': 'Choose a full-time or part-time vacancy.'})
    if internal_recruitment_payload(posting_payload, pharmacy=pharmacy):
        raise PostingPurchaseConflict('Internal staff recruitment does not need a posting purchase.',
                                      'INTERNAL_RECRUITMENT_FREE')
    count = vacancy_count(posting_payload.get('vacancy_count', 1))
    if count > 1 and posting_payload.get('slots'):
        raise ValidationError({'slots': 'For multiple permanent vacancies, describe the working pattern in the advertisement. Assign each employee their roster after hiring.'})
    subscriber = subscription_is_active(get_subscription_for_account(billing_account))
    unit_price = 4000 if subscriber else 8000
    return {
        'version': RECRUITMENT_POLICY_VERSION,
        'amount_cents': unit_price * count,
        'currency': 'aud',
        'charging_unit': 'Per advertised permanent vacancy; gross AUD including applicable platform-fee GST.',
        'entitlement': {
            'publication_count': 1, 'vacancy_count': count, 'unit_amount_cents': unit_price,
            'subscriber': subscriber, 'validity_days': RECRUITMENT_VALIDITY_DAYS,
            'validity_starts': 'first_successful_publication',
            'later_hire_fee_cents': 0,
        },
        'later_fee_terms': 'No additional successful-hire platform fee for these purchased vacancies.',
        'publication_terms': 'External advertising starts only after verified payment. Advertising lasts 30 days from first successful publication.',
        'refund_resolution_terms': 'No automatic refund for an unsuccessful search. A paid system publication failure is recovered or, if unresolved, an authorized refund is reconciled.',
        'lifecycle_terms': 'Permitted edits, withdrawal and reopening are free within the original 30 days. They do not reset expiry, change the purchased vacancy identity or add vacancies.',
        'subscriber_trial_terms': 'The current subscriber price is frozen for this purchase. The locum booking-day trial does not cover permanent recruitment. Internal staff-only recruitment is free.',
    }


def approved_purchase(purchase):
    return bool(purchase and purchase.policy_version == RECRUITMENT_POLICY_VERSION
                and purchase.policy.get('version') == RECRUITMENT_POLICY_VERSION)


def is_purchased_slotless_recruitment(shift):
    """Read-only classification shared by terms and vacancy consumption."""
    if shift.employment_type not in PERMANENT_EMPLOYMENT_TYPES or shift.slots.exists():
        return False
    from .models import PostingPurchase
    return approved_purchase(PostingPurchase.objects.filter(original_published_shift_id=shift.pk).first())


def is_slotless_recruitment(shift):
    """Vacancy offers have no dated assignment, whether advertised or internal.

    Only the canonical staff-only policy or a purchased advertisement can use
    this route. Roster containers and ordinary dated shifts keep their existing
    occurrence requirements and capacity checks.
    """
    if (shift.is_roster_container or shift.employment_type not in PERMANENT_EMPLOYMENT_TYPES
            or shift.slots.exists()):
        return False
    return internal_recruitment_shift(shift) or is_purchased_slotless_recruitment(shift)


def advertising_is_current(purchase, *, now=None):
    now = now or timezone.now()
    return bool(purchase.published_at and purchase.advertising_expires_at
                and purchase.published_at <= now < purchase.advertising_expires_at)


def publication_window(purchase, published_at):
    if not approved_purchase(purchase):
        return None
    return published_at + timedelta(days=RECRUITMENT_VALIDITY_DAYS)


def approved_recruitment_operation(*, policy, operation, actor=None, pharmacy=None,
                                   posting_payload=None, purchase=None, shift=None, changes=None):
    """An explicit decision for the frozen approved version, never a prose parser."""
    result = {'operation': operation, 'policy_hash': policy_fingerprint(policy), 'allowed': False}
    terms = policy.get('entitlement') or {}
    count = terms.get('vacancy_count')
    if (policy.get('version') != RECRUITMENT_POLICY_VERSION or type(count) is not int
            or not 1 <= count <= MAX_RECRUITMENT_VACANCIES
            or type(terms.get('subscriber')) is not bool
            or terms.get('unit_amount_cents') != (4000 if terms['subscriber'] else 8000)
            or policy.get('amount_cents') != count * terms['unit_amount_cents']
            or policy.get('currency') != 'aud' or terms.get('publication_count') != 1
            or terms.get('validity_days') != RECRUITMENT_VALIDITY_DAYS
            or terms.get('validity_starts') != 'first_successful_publication'
            or terms.get('later_hire_fee_cents') != 0):
        return result
    if operation in ('prepare', 'publish'):
        result['allowed'] = bool(posting_payload
            and posting_payload.get('employment_type') in PERMANENT_EMPLOYMENT_TYPES
            and posting_payload.get('vacancy_count', 1) == count
            and not internal_recruitment_payload(posting_payload, pharmacy=pharmacy))
        return result
    if not approved_purchase(purchase) or not shift or purchase.original_published_shift_id != shift.pk:
        return result
    if operation == 'booking_confirmation':
        # The validity limit is for advertising. Completing a hire from an
        # existing candidate after expiry does not invent a second hire fee.
        result.update(allowed=True, fee_mode='purchased_vacancy',
                      benefit_mode='no_booking_benefits', confirmation_method='posting_purchase')
        return result
    if operation not in ('edit', 'reopen', 'audience', 'admission') or not advertising_is_current(purchase):
        return result
    proposed = changes or {}
    identities = {'pharmacy': purchase.original_pharmacy_id,
                  'employment_type': purchase.posting_payload.get('employment_type'),
                  'role_needed': purchase.posting_payload.get('role_needed'),
                  'vacancy_count': count}
    if any(key in proposed and getattr(proposed[key], 'pk', proposed[key]) != value
           for key, value in identities.items()):
        return result
    if count > 1 and proposed.get('slots'):
        return result
    # A later automatic escalation must not turn an expired advertisement back
    # on. Canonical audience checks still own hierarchy and current authority.
    for key in EXTERNAL_ESCALATION_FIELDS:
        value = proposed.get(key)
        if value is not None:
            value = parse_datetime(value) if isinstance(value, str) else value
            if not value or timezone.is_naive(value) or value >= purchase.advertising_expires_at:
                return result
    result['allowed'] = True
    return result
