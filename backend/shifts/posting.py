"""Posting and editing a shift: the application service behind ShiftSerializer.create/update.

The serializer validates and translates the request; these functions apply the business rules (defaults, escalation
level, public limit, dedicated offers, pharmacy rate defaults) and schedule the after-commit announcements.
"""
from calendar import monthrange
from collections import Counter
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from shifts.announcements import (
    MEMBER_NOTICE_CHOICES, announce_availability_matches, announce_posted_shift, record_public_availability_matches,
)
from shifts.assignment import check_shift_offer_credentials, offer_dedicated_shift
from shifts.booking import lock_booking_profiles, lock_booking_participants, require_current_booking_manager
from shifts.emails import send_shift_updated_notifications
from shifts.escalation import (
    ESCALATION_FIELD_MAP, allowed_tiers as pharmacy_allowed_tiers, queue_widening_notices, validate_visibility,
)
from shifts.limits import enforce_public_shift_daily_limit, first_publication_values
from shifts.models import Shift, ShiftCounterOffer, ShiftOffer, ShiftSlot
from shifts.notifications import notify_worker_credentials
from organizations.timezone import get_pharmacy_timezone


def normalize_money_value(value, *, field_name, slot_index):
    if value in (None, ''):
        return None
    try:
        return Decimal(str(value)).quantize(Decimal('0.01'))
    except Exception:
        raise serializers.ValidationError({
            'slots': [f"Slot #{slot_index} has an invalid {field_name}."]
        })

def protect_direct_booking(values, *, instance=None):
    """Direct offers stay private even when an old client submits general vacancy controls."""
    target = values.get('dedicated_user', getattr(instance, 'dedicated_user_id', None))
    if target:
        values['visibility'] = 'LOCUM_CASUAL'
        values['post_anonymously'] = False
        values['escalation_region'] = ''
        for field in ('escalate_to_locum_casual', 'escalate_to_owner_chain', 'escalate_to_region', 'escalate_to_org_chain', 'escalate_to_platform'):
            values[field] = None


def normalize_slots_payload(slots_data):
    normalized = []
    for idx, raw_slot in enumerate(slots_data, start=1):
        slot = dict(raw_slot)
        recurring_days = slot.get('recurring_days') or []
        slot['recurring_days'] = sorted({int(day) for day in recurring_days if day is not None})
        slot['rate'] = normalize_money_value(slot.get('rate'), field_name='rate', slot_index=idx)

        if slot.get('is_recurring'):
            if not slot['recurring_days']:
                raise serializers.ValidationError({
                    'slots': [f"Recurring slot #{idx} must include at least one weekday."]
                })
            slot['recurring_end_date'] = slot.get('recurring_end_date') or slot['date']
        else:
            slot['recurring_days'] = []
            slot['recurring_end_date'] = None

        normalized.append(slot)
    return normalized


def validate_posted_rates(rate_type, fixed_rate, employment_type, slots_data, *, role_needed=None, rate_request_data=None):
    if rate_type == 'FIXED' and (fixed_rate is None or (employment_type == 'LOCUM' and Decimal(str(fixed_rate)) <= 0)):
        raise serializers.ValidationError({'fixed_rate': 'A valid fixed rate is required.'})
    if employment_type == 'LOCUM' and any(slot.get('rate') is not None and Decimal(str(slot['rate'])) <= 0 for slot in slots_data):
        raise serializers.ValidationError({'slots': 'A slot rate must be greater than zero.'})
    from shifts.commercial_rates import validate_commercial_rate
    validate_commercial_rate(fixed_rate, role_needed=role_needed, employment_type=employment_type,
                             field='fixed_rate')
    for slot in slots_data:
        validate_commercial_rate(slot.get('rate'), role_needed=role_needed,
                                 employment_type=employment_type, field='slots')
    for period in ('weekday', 'saturday', 'sunday', 'public_holiday', 'early_morning', 'late_night'):
        field = 'rate_' + period
        camel = 'rate' + ''.join(part.title() for part in period.split('_'))
        for key in (field, camel):
            validate_commercial_rate((rate_request_data or {}).get(key), role_needed=role_needed,
                                     employment_type=employment_type, field=field)


def validate_posting_window(pharmacy, slots_data):
    today = timezone.now().astimezone(get_pharmacy_timezone(pharmacy)).date()
    # GM-23-14 / final decision 55 extends the existing calendar-month window.
    year, month = divmod(today.year * 12 + today.month - 1 + 6, 12)
    last_day = date(year, month + 1, monthrange(year, month + 1)[1])
    date_field = serializers.DateField()
    for slot in slots_data:
        for value in (slot.get('date'), slot.get('recurring_end_date') if slot.get('is_recurring') else None):
            if value is None:
                continue
            try:
                day = date_field.run_validation(value)
            except serializers.ValidationError as exc:
                raise serializers.ValidationError({'slots': exc.detail}) from exc
            if day < today:
                raise serializers.ValidationError({'slots': ['That date has passed. Pick today or later.']})
            if day > last_day:
                raise serializers.ValidationError({'slots': ['Choose a date within the next six months.']})


def post_shift(
    *,
    validated_data,
    slots_data,
    created_by,
    allowed_tiers,
    request_data=None,
    rate_request_data=None,
    notify_pharmacy_staff=False,
    notify_favorite_staff=False,
    notify_chain_members=False,
    apply_rates_to_pharmacy=False,
    posting_purchase_id=None,
):
    """Create a validated shift with its slots. Fills rate and payment defaults, counts a platform shift against the
    pharmacy's daily limit, offers a dedicated shift to its worker, optionally copies the rates to the pharmacy, and
    announces the shift after commit. `allowed_tiers` must contain the chosen visibility."""
    pharmacy    = validated_data['pharmacy']
    validate_posting_window(pharmacy, slots_data)
    protect_direct_booking(validated_data)
    rate_type   = validated_data.get('rate_type')
    employment_type = validated_data.get('employment_type')

    # Default fixed_rate from pharmacy defaults when rate_type=FIXED and not provided
    if rate_type == 'FIXED' and validated_data.get('fixed_rate') is None:
        default_fixed = getattr(pharmacy, 'default_fixed_rate', None)
        weekday_rate = getattr(pharmacy, 'rate_weekday', None)
        slot_rate = next((slot.get('rate') for slot in slots_data if slot.get('rate') is not None), None)
        validated_data['fixed_rate'] = default_fixed or weekday_rate or slot_rate

    validate_posted_rates(rate_type, validated_data.get('fixed_rate'), employment_type, slots_data,
                          role_needed=validated_data.get('role_needed'), rate_request_data=rate_request_data)

    # Default flexible timing for FT/PT if not provided
    if employment_type in ['FULL_TIME', 'PART_TIME'] and 'flexible_timing' not in validated_data:
        validated_data['flexible_timing'] = True

    # Default payment preference for locum shifts if missing
    if not validated_data.get('payment_preference'):
        if employment_type == 'LOCUM':
            from_payload = None
            if request_data is not None:
                from_payload = request_data.get('payment_preference') or request_data.get('paymentPreference')
            validated_data['payment_preference'] = from_payload or 'ABN'
        elif employment_type in ['FULL_TIME', 'PART_TIME']:
            validated_data['payment_preference'] = 'TFN'

    chosen = validated_data.get('visibility')
    # Index of that choice becomes the escalation_level
    validated_data['escalation_level'] = allowed_tiers.index(chosen)
    validated_data['created_by']       = created_by

    with transaction.atomic():
        from organizations.publication_scope import current_publication_pharmacy
        from organizations.regional_escalation import lock_region_authorities, validate_region_selection
        pharmacy = current_publication_pharmacy(pharmacy)
        validated_data['pharmacy'] = pharmacy
        allowed_tiers = pharmacy_allowed_tiers(pharmacy)
        validate_visibility(pharmacy, chosen, allowed_tiers)
        if chosen == 'REGION' or validated_data.get('escalate_to_region'):
            lock_region_authorities(pharmacy)
        validate_region_selection(pharmacy, validated_data)
        validated_data['escalation_level'] = allowed_tiers.index(chosen)
        from billing.posting_purchase_publication import require_paid_posting_purchase
        require_paid_posting_purchase(purchase_id=posting_purchase_id, actor=created_by,
            pharmacy=pharmacy, posting_payload=request_data, employment_type=employment_type)
        if chosen == 'PLATFORM':
            publication = first_publication_values(pharmacy)
            validated_data.update(publication)
            if not validated_data.get('escalate_to_platform'):
                validated_data['escalate_to_platform'] = publication['public_published_at']
        shift = Shift.objects.create(
            **validated_data,
            widening_notice_choices={
                'notify_pharmacy_staff': notify_pharmacy_staff is True,
                'notify_favorite_staff': notify_favorite_staff is True,
                'notify_chain_members': notify_chain_members is True,
            },
        )
        dedicated_user = getattr(shift, 'dedicated_user', None)
        if dedicated_user:
            lock_booking_profiles([dedicated_user])
        lock_booking_participants(shift, [created_by.pk, getattr(dedicated_user, 'pk', None)])
        require_current_booking_manager(shift, created_by)
        from organizations.proprietor_publication import require_public_pharmacist_verification
        require_public_pharmacist_verification(shift.pharmacy, shift.role_needed, shift.visibility)
        for slot in slots_data:
            ShiftSlot.objects.create(shift=shift, **slot)
        # Announcements cannot undo a committed shift or suppress the next independent callback.
        transaction.on_commit(
            lambda: announce_posted_shift(
                shift,
                slots_data,
                notify_pharmacy_staff=notify_pharmacy_staff,
                notify_favorite_staff=notify_favorite_staff,
                notify_chain_members=notify_chain_members,
            ),
            robust=True,
        )
        transaction.on_commit(lambda: announce_availability_matches(shift), robust=True)
        if apply_rates_to_pharmacy and validated_data.get('role_needed') == 'PHARMACIST':
            sync_pharmacy_rate_defaults(
                pharmacy,
                shift=shift,
                request_data=rate_request_data,
            )

        if dedicated_user:
            credentials = check_shift_offer_credentials(dedicated_user, shift, manager=True)
            offer_dedicated_shift(shift, dedicated_user)
            notify_worker_credentials(shift, dedicated_user, credentials)

    return shift


def role_change_requires_new_post(shift):
    """Once an ordinary vacancy has been advertised, its role is immutable."""
    if shift.is_roster_container or shift.dedicated_user_id is not None:
        return False
    # Withdrawal or preparing another slot does not erase an advertisement's
    # original identity. Private prepared cover has only unpublished slots.
    return (shift.withdrawn_at is not None or shift.marketplace_posted_at is not None
            or shift.slots.filter(unpublished_at__isnull=True).exists() or not shift.slots.exists())


def revise_shift(
    instance,
    validated_data,
    *,
    slots_payload=None,
    rate_request_data=None,
    apply_rates_to_pharmacy=False,
    actor=None,
    notice_choices=None,
):
    """Apply a validated edit: recalculate the escalation level using the resulting pharmacy when needed,
    replace the slots when `slots_payload` is given, optionally copy the rates to the pharmacy, and
    announce the update after commit."""
    # Validate the new slots before changing anything, and apply the whole edit atomically.
    protect_direct_booking(validated_data, instance=instance)
    slots_data = normalize_slots_payload(slots_payload) if slots_payload is not None else None
    with transaction.atomic():
        instance = Shift.objects.select_for_update().get(pk=instance.pk)
        from billing.posting_purchase_operations import require_posting_edit
        require_posting_edit(instance, validated_data, actor=actor, slots_payload=slots_payload)
        target = validated_data.get('pharmacy')
        moving = target is not None and target.pk != instance.pharmacy_id
        if moving and (
            instance.slot_assignments.exists()
            or instance.offers.filter(status__in=[
                ShiftOffer.Status.ACCEPTED, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            ]).exists()
        ):
            raise serializers.ValidationError({'pharmacy': 'Shift pharmacy cannot change during edit.'})
        # Text-only edits leave the accepted terms intact; anything else waits for payment (F01-N2).
        if instance.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists() and (
            slots_payload is not None
            or any(getattr(instance, key) != value for key, value in validated_data.items() if key != 'description')
        ):
            raise serializers.ValidationError('This shift has an accepted offer awaiting payment. Complete payment before editing its terms.')
        # Inspect durable identities on the locked shift before replacing any slots.
        if slots_data is not None and (
            instance.is_roster_container
            or instance.slots.filter(roster_period__isnull=False).exists()
            or instance.slot_assignments.exists()
        ):
            raise serializers.ValidationError({
                "slots": "Use the roster editor to update existing roster slots in place."
            })
        if slots_data is not None:
            existing = list(instance.slots.values('date', 'is_recurring', 'recurring_days', 'recurring_end_date'))
            date_field = serializers.DateField()
            changed_dates = []
            for field in ('date', 'recurring_end_date'):
                old = Counter(slot[field] for slot in existing if slot[field] is not None and
                              (field == 'date' or slot['is_recurring']))
                for slot in slots_data:
                    value = slot.get(field) if field == 'date' or slot.get('is_recurring') else None
                    if value is None:
                        continue
                    try:
                        value = date_field.run_validation(value)
                    except serializers.ValidationError as exc:
                        raise serializers.ValidationError({'slots': exc.detail}) from exc
                    if old[value]:
                        old[value] -= 1
                    else:
                        changed_dates.append({'date': value})
            from billing.posted_trial import posted_trial_cutoff, qualifies_by_publication

            cutoff = posted_trial_cutoff(instance.pharmacy)
            if cutoff and timezone.now() >= cutoff and qualifies_by_publication(instance):
                def dates_signature(rows):
                    return Counter((str(row['date']),
                                    tuple(sorted(row.get('recurring_days') or [])) if row.get('is_recurring') else (),
                                    str(row.get('recurring_end_date') or '') if row.get('is_recurring') else '')
                                   for row in rows)

                if dates_signature(existing) != dates_signature(slots_data):
                    raise serializers.ValidationError({'slots': 'The trial ended. Post new dates as a new shift.'})
            validate_posting_window(target or instance.pharmacy, changed_dates)
        validate_posted_rates(
            validated_data.get('rate_type', instance.rate_type),
            validated_data.get('fixed_rate', instance.fixed_rate),
            validated_data.get('employment_type', instance.employment_type),
            slots_data if slots_data is not None else instance.slots.values('rate'),
            role_needed=(validated_data.get('role_needed', instance.role_needed)
                if slots_data is not None or any(key in validated_data for key in
                    ('rate_type', 'fixed_rate', 'employment_type', 'role_needed')) else None),
            rate_request_data=rate_request_data,
        )
        previous_visibility = instance.visibility
        new_vis = validated_data.get('visibility', previous_visibility)
        from organizations.publication_scope import current_publication_pharmacy
        from organizations.regional_escalation import lock_region_authorities, validate_region_selection
        current_pharmacy = current_publication_pharmacy(target or instance.pharmacy)
        instance.pharmacy = current_publication_pharmacy(instance.pharmacy) if moving else current_pharmacy
        target_scope = Shift(pharmacy=current_pharmacy)
        if actor is not None:
            from shifts.booking import booking_owner_account_id
            lock_booking_participants(instance, [actor.pk, booking_owner_account_id(target_scope)])
            require_current_booking_manager(instance, actor)
            if moving:
                require_current_booking_manager(target_scope, actor)
        if (validated_data.get('role_needed', instance.role_needed) != instance.role_needed
                and role_change_requires_new_post(instance)):
            raise serializers.ValidationError({'role_needed': 'Create a new post to advertise a different role.'})
        # The ordinary posting editor replaces every slot, even when the payload repeats
        # one unchanged. Keep exact references while applicants/quotes are still active.
        # This does not implement re-confirmation of changed advertisement terms (GM-10-Q06).
        if (slots_data is not None and role_change_requires_new_post(instance)
                and instance.slots.filter(
                    Q(slot_interests__isnull=False)
                    | Q(counter_offer_slots__offer__status=ShiftCounterOffer.Status.PENDING)
                    | Q(offers__status=ShiftOffer.Status.PENDING)
                ).exists()):
            raise serializers.ValidationError({
                'slots': 'An application or pending offer refers to an existing slot. Keep the current slots to save other edits.',
            })
        validate_region_selection(current_pharmacy, validated_data, instance=instance)
        if new_vis == 'REGION' or validated_data.get('escalate_to_region'):
            lock_region_authorities(current_pharmacy)
            validate_region_selection(current_pharmacy, validated_data, instance=instance)
        from organizations.proprietor_publication import is_advertised_shift, require_public_pharmacist_verification
        from shifts.escalation import _has_open_posted_work
        if is_advertised_shift(instance) and (slots_payload is not None or _has_open_posted_work(instance, timezone.now())):
            require_public_pharmacist_verification(
                current_pharmacy,
                validated_data.get('role_needed', instance.role_needed), new_vis,
            )
        became_public = instance.visibility != 'PLATFORM' and new_vis == 'PLATFORM'
        if moving or new_vis != instance.visibility:
            pharmacy = current_pharmacy
            allowed_tiers = pharmacy_allowed_tiers(pharmacy)
            validate_visibility(pharmacy, new_vis, allowed_tiers)
            target_index = allowed_tiers.index(new_vis)
            instance.escalation_level = target_index
            if new_vis == 'PLATFORM' and not validated_data.get('escalate_to_platform') and not instance.escalate_to_platform:
                validated_data['escalate_to_platform'] = timezone.now()
            ensure_escalation_stamps(instance, allowed_tiers, target_index)

        if target is not None:
            validated_data['pharmacy'] = current_pharmacy

        # Apply other fields
        for attr, val in validated_data.items():
            if attr != 'slots':
                setattr(instance, attr, val)
        if moving:
            instance.widening_notice_choices = {}
        elif notice_choices:
            previous_choices = instance.widening_notice_choices
            if not isinstance(previous_choices, dict):
                previous_choices = {}
            values = {**previous_choices, **notice_choices}
            instance.widening_notice_choices = {
                key: values[key] for key in MEMBER_NOTICE_CHOICES if type(values.get(key)) is bool
            }
        instance.save()

        # Replace slots if provided
        if slots_data is not None:
            instance.slots.all().delete()
            for slot in slots_data:
                ShiftSlot.objects.create(shift=instance, **slot)

        if became_public and not instance.public_hidden_at and is_advertised_shift(instance):
            if instance.public_published_at is None:
                publication = first_publication_values(current_pharmacy, pending_shift_id=instance.pk)
                for field, value in publication.items():
                    setattr(instance, field, value)
                instance.save(update_fields=publication)
            else:
                enforce_public_shift_daily_limit(current_pharmacy)

        if apply_rates_to_pharmacy and instance.role_needed == 'PHARMACIST':
            sync_pharmacy_rate_defaults(
                instance.pharmacy,
                shift=instance,
                request_data=rate_request_data,
            )

        if new_vis != previous_visibility and _has_open_posted_work(instance, timezone.now()):
            queue_widening_notices(instance, previous_visibility)
            if became_public:
                record_public_availability_matches(instance.pk)
        transaction.on_commit(lambda: send_shift_updated_notifications(instance), robust=True)
    return instance


def ensure_escalation_stamps(shift, allowed_tiers, target_index):
    field_map = ESCALATION_FIELD_MAP
    stamp_time = timezone.now()
    for idx in range(1, target_index + 1):
        if idx >= len(allowed_tiers):
            break
        tier = allowed_tiers[idx]
        field = field_map.get(tier)
        if field and not getattr(shift, field):
            setattr(shift, field, stamp_time)


def sync_pharmacy_rate_defaults(pharmacy, *, shift=None, request_data=None):
    if not pharmacy:
        return

    request_data = request_data or {}

    def get_request_value(*keys):
        for key in keys:
            if key in request_data:
                return request_data.get(key)
        return None

    def to_decimal_or_none(value):
        if value in (None, ''):
            return None
        try:
            return Decimal(str(value))
        except Exception:
            return None

    next_rate_type = (
        get_request_value('rate_type', 'rateType')
        or getattr(shift, 'rate_type', None)
        or getattr(pharmacy, 'default_rate_type', None)
        or 'FLEXIBLE'
    )
    pharmacy.default_rate_type = next_rate_type

    for field, alias in (
        ('rate_weekday', 'rateWeekday'),
        ('rate_saturday', 'rateSaturday'),
        ('rate_sunday', 'rateSunday'),
        ('rate_public_holiday', 'ratePublicHoliday'),
        ('rate_early_morning', 'rateEarlyMorning'),
        ('rate_late_night', 'rateLateNight'),
    ):
        if field in request_data or alias in request_data:
            setattr(pharmacy, field, to_decimal_or_none(get_request_value(field, alias)))

    fixed_rate_value = (
        get_request_value('fixed_rate', 'fixedRate', 'hourly_rate', 'hourlyRate')
        or getattr(shift, 'fixed_rate', None)
        or pharmacy.rate_weekday
    )
    pharmacy.default_fixed_rate = (
        to_decimal_or_none(fixed_rate_value)
        if next_rate_type == 'FIXED'
        else None
    )

    pharmacy.save(update_fields=[
        'default_rate_type',
        'default_fixed_rate',
        'rate_weekday',
        'rate_saturday',
        'rate_sunday',
        'rate_public_holiday',
        'rate_early_morning',
        'rate_late_night',
    ])
