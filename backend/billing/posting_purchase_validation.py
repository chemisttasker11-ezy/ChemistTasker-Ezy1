"""Side-effect-free canonical validation and current account scope for a purchase.

Lock order for commands is Organization -> existing Shifts -> Pharmacy -> Users
-> Draft -> Purchase -> Attempt -> Payment. Provider calls happen after commit.
Paid callbacks take Purchase -> Attempt -> Payment only; publication is a
separate transaction, after the durable money receipt commits.
"""
from copy import deepcopy
import json
from types import SimpleNamespace
import uuid

from django.core.serializers.json import DjangoJSONEncoder
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from organizations.identity_reads import lock_admin_foundations
from organizations.models import Pharmacy
from users.authority_lock import current_authority_actor, lock_authority_users
from .utils import resolve_billing_account, user_can_pay_shift_charge_for_pharmacy


def uuid_value(value, field):
    if not isinstance(value, str):
        raise ValidationError({field: 'A stable UUID is required.'})
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError) as exc:
        raise ValidationError({field: 'A stable UUID is required.'}) from exc


def pharmacy_id_value(value):
    if type(value) is not int or not 1 <= value <= 9223372036854775807:
        raise ValidationError({'pharmacy_id': 'Choose a valid pharmacy.'})
    return value


def account_identity(account):
    return {'billing_scope': account['scope'],
            'owner_id': getattr(account.get('owner_user'), 'pk', None),
            'organization_id': getattr(account.get('organization'), 'pk', None)}


def purchase_account_identity(purchase):
    return {'billing_scope': purchase.billing_scope,
            'owner_id': purchase.billing_owner_id_snapshot,
            'organization_id': purchase.billing_organization_id_snapshot}


def same_account(first, second):
    if first['billing_scope'] != second['billing_scope']:
        return False
    key = 'organization_id' if first['billing_scope'] == 'organization' else 'owner_id'
    return first[key] is not None and first[key] == second[key]


def current_scope(actor, pharmacy_id, *, locked=False, extra_user_ids=()):
    pharmacy_id = pharmacy_id_value(pharmacy_id)
    if locked:
        lock_admin_foundations([], [pharmacy_id])
    pharmacy = get_object_or_404(Pharmacy.objects.select_related('owner__user', 'organization'), pk=pharmacy_id)
    if locked:
        owner_id = getattr(getattr(pharmacy, 'owner', None), 'user_id', None)
        if extra_user_ids:
            from django.contrib.auth import get_user_model
            from shifts.booking import lock_booking_profiles
            lock_booking_profiles(list(get_user_model().objects.filter(pk__in=extra_user_ids).order_by('pk')))
        actor = current_authority_actor(lock_authority_users([actor.pk, owner_id, *extra_user_ids]), actor)
    if (not actor.is_active or getattr(actor, 'deleted_at', None) is not None
            or not user_can_manage_pharmacy(actor, pharmacy)
            or not user_can_pay_shift_charge_for_pharmacy(actor, pharmacy)):
        raise PermissionDenied('You cannot manage posting purchases for this pharmacy.')
    account = resolve_billing_account(pharmacy, acting_user=actor)
    identity = account_identity(account)
    key = 'organization_id' if identity['billing_scope'] == 'organization' else 'owner_id'
    if identity[key] is None:
        raise ValidationError({'detail': 'A billing account is required before buying a posting.'})
    return actor, pharmacy, account


def require_purchase_scope(actor, purchase, *, locked=False, include_original_actor=False):
    # A new owner of the same physical pharmacy never inherits the old payer's
    # purchase snapshot. A revoked/deleted actor cannot recover it by knowing ID.
    dedicated = purchase.posting_payload.get('dedicated_user')
    participants = [dedicated] if dedicated else []
    if include_original_actor:
        participants.append(purchase.original_actor_id)
    actor, pharmacy, account = current_scope(actor, purchase.original_pharmacy_id, locked=locked,
        extra_user_ids=participants)
    if not same_account(account_identity(account), purchase_account_identity(purchase)):
        raise NotFound('This posting purchase is not available in the current account.')
    return actor, pharmacy, account


def publication_actor_scope(purchase):
    """Read the frozen actor after the caller locked all participants together.

    Payment commands first use require_purchase_scope with locked=True and
    include_original_actor=True. Never reacquire foundation/User locks here.
    """
    from django.contrib.auth import get_user_model

    actor = get_object_or_404(get_user_model(), pk=purchase.original_actor_id)
    return require_purchase_scope(actor, purchase)


def validate_posting_payload(actor, pharmacy, value):
    """Validate through the current serializers/rules without creating a Shift."""
    from shifts.escalation import allowed_tiers, validate_visibility
    from shifts.booking import require_booking_accounts_active
    from shifts.models import Shift
    from shifts.limits import enforce_public_shift_daily_limit
    from shifts.posting import (normalize_slots_payload, protect_direct_booking,
                                validate_posted_rates, validate_posting_window)
    from shifts.serialization.shifts import ShiftSerializer
    from shifts.serialization.slots import ShiftSlotSerializer

    if not isinstance(value, dict):
        raise ValidationError({'posting_payload': 'Send the posting as an object.'})
    try:
        encoded = json.dumps(value, sort_keys=True, allow_nan=False, ensure_ascii=False)
    except (TypeError, ValueError, RecursionError) as exc:
        raise ValidationError({'posting_payload': 'Send a valid posting.'}) from exc
    if len(encoded.encode()) > 131072:
        raise ValidationError({'posting_payload': 'The posting is too large.'})
    data = deepcopy(value)
    if data.get('pharmacy') != pharmacy.pk or type(data.get('pharmacy')) is not int:
        raise ValidationError({'posting_payload': 'The posting must belong to the selected pharmacy.'})
    if data.get('employment_type') not in ('FULL_TIME', 'PART_TIME'):
        raise ValidationError({'employment_type': 'Upfront posting purchases apply to full-time and part-time posts.'})
    request = SimpleNamespace(user=actor, method='POST', data=data)
    serializer = ShiftSerializer(data=data, context={'request': request})
    writable = {name for name, field in serializer.fields.items() if not field.read_only}
    if set(data) - (writable | {'slots', 'fixed_rate', 'rate_type', 'vacancy_count'}):
        raise ValidationError({'posting_payload': 'Use supported posting fields only.'})
    if 'vacancy_count' in data:
        from .recruitment_policy import vacancy_count
        vacancy_count(data['vacancy_count'])
    serializer.is_valid(raise_exception=True)
    require_booking_accounts_active(Shift(pharmacy=pharmacy), actor)
    raw_slots = data.get('slots')
    if not isinstance(raw_slots, list) or len(raw_slots) > 1500:
        raise ValidationError({'slots': 'Provide the posting dates.'})
    permitted_slot_fields = {'date', 'start_time', 'end_time', 'rate', 'is_recurring',
                             'recurring_days', 'recurring_end_date'}
    if any(not isinstance(row, dict) or set(row) - permitted_slot_fields for row in raw_slots):
        raise ValidationError({'slots': 'Use posting date fields only.'})
    slots_serializer = ShiftSlotSerializer(data=raw_slots, many=True)
    slots_serializer.is_valid(raise_exception=True)
    slots = normalize_slots_payload(slots_serializer.validated_data)
    attrs = dict(serializer.validated_data)
    validate_visibility(pharmacy, attrs.get('visibility'), allowed_tiers(pharmacy))
    validate_posting_window(pharmacy, slots)
    protect_direct_booking(attrs)
    fixed = attrs.get('fixed_rate')
    if attrs.get('rate_type') == 'FIXED' and fixed is None:
        fixed = (getattr(pharmacy, 'default_fixed_rate', None) or getattr(pharmacy, 'rate_weekday', None)
                 or next((row.get('rate') for row in slots if row.get('rate') is not None), None))
    validate_posted_rates(attrs.get('rate_type'), fixed, attrs.get('employment_type'), slots)
    if attrs.get('visibility') == 'PLATFORM':
        enforce_public_shift_daily_limit(pharmacy)
    result = {name: field.to_representation(attrs[field.source]) for name, field in serializer.fields.items()
              if not field.read_only and field.source in attrs}
    result['slots'] = json.loads(json.dumps(slots, cls=DjangoJSONEncoder))
    # Purchase metadata stays in its immutable billing snapshot. It is not a
    # writable Shift quantity and cannot manufacture another staffing record.
    # Absent legacy metadata stays absent so old frozen payload hashes survive.
    if 'vacancy_count' in data:
        result['vacancy_count'] = data['vacancy_count']
    return json.loads(json.dumps(result, cls=DjangoJSONEncoder)), serializer
