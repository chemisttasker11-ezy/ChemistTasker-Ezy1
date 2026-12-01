"""Dedicated first-pair rating/private-block data for the disposable browser stack.

The accepted past booking is an explicit fixture prerequisite, not evidence that
payment or booking acceptance ran. Ratings and private preferences stay unset.
"""
import os
from datetime import time, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

ACTORS = {
    role: f'ratings-{role}@browser-acceptance.example.test'
    for role in ('owner', 'worker', 'outsider')
}
PHARMACY_NAME = 'Acceptance ratings pharmacy'
OTHER_PHARMACY_NAME = 'Acceptance unrelated ratings pharmacy'


def isolated_ratings_required():
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.e2e_acceptance_settings'
            or not getattr(settings, 'E2E_RATINGS_ACCEPTANCE', False)
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'
            or settings.CELERY_BROKER_URL != 'memory://'):
        raise RuntimeError('Rating acceptance requires the isolated opted-in stack and captured email')


@transaction.atomic
def seed_ratings_work(password):
    isolated_ratings_required()
    User = get_user_model()
    if User.objects.filter(email__in=ACTORS.values()).exists():
        raise RuntimeError('Refusing to reseed existing rating acceptance actors')

    from memberships.models import Membership
    from onboarding.models import OwnerOnboarding, PharmacistOnboarding
    from organizations.models import Pharmacy, PharmacyAdmin
    from organizations.proprietor_test_support import verified_publication_proprietor
    from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment

    actors = {}
    for name, email in ACTORS.items():
        actor = User.objects.create_user(
            email=email, password=password, role='OWNER' if name == 'owner' else 'PHARMACIST',
            first_name=f'Ratings {name.title()}', last_name='Acceptance',
            is_otp_verified=True, is_mobile_verified=True, mobile_number='0400000000',
        )
        actors[name] = actor
        if name == 'owner':
            owner_profile = OwnerOnboarding.objects.create(
                user=actor, role='MANAGER', phone_number='0400000000',
                verified=True, gov_id_verified=True,
            )
        else:
            PharmacistOnboarding.objects.create(
                user=actor, verified=True, gov_id_verified=True, ahpra_verified=True,
                ahpra_registration_type='General', ahpra_registration_status='Registered',
                ahpra_expiry_date=timezone.localdate() + timedelta(days=180),
                suburb='Toowoomba', state='QLD', postcode='4350',
                short_bio='Synthetic external worker for first-pair feedback acceptance.',
                payment_preference='ABN', abn='51824753556', abn_entity_confirmed=True,
            )
    pharmacy = Pharmacy.objects.create(
        name=PHARMACY_NAME, owner=owner_profile, verified=True, abn='51824753556',
        abn_verified=True, suburb='Toowoomba', state='QLD', postcode='4350',
    )
    other_pharmacy = Pharmacy.objects.create(
        name=OTHER_PHARMACY_NAME, owner=owner_profile, verified=True,
        suburb='Toowoomba', state='QLD', postcode='4350',
    )
    # Synthetic provider facts establish a visible public-post prerequisite;
    # no provider lookup or publication-policy override takes place.
    verified_publication_proprietor(pharmacy, actors['owner'])
    membership = Membership.objects.create(
        user=actors['outsider'], pharmacy=other_pharmacy, role='PHARMACIST',
        status='ACCEPTED', employment_type='CASUAL', is_active=True,
    )
    PharmacyAdmin.objects.create(
        user=actors['outsider'], pharmacy=other_pharmacy, membership=membership,
        admin_level='MANAGER', staff_role='PHARMACIST', created_by=actors['owner'],
    )

    def posted_shift(day):
        shift = Shift.objects.create(
            pharmacy=pharmacy, created_by=actors['owner'], role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='PLATFORM', single_user_only=True,
            rate_type='FIXED', fixed_rate=Decimal('80.00'), post_anonymously=False,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=day, start_time=time(9), end_time=time(17), rate=Decimal('80.00'),
        )
        return shift, slot

    day = timezone.localdate() - timedelta(days=3)
    completed, slot = posted_shift(day)
    completed.payment_status = 'PAID'
    completed.save(update_fields=['payment_status'])
    terms = {
        'source_visibility': 'PLATFORM', 'booking_source': 'PUBLIC',
        'booking_site': {'timezone': 'Australia/Brisbane'},
        'occurrences': [{'slot_id': slot.pk, 'date': str(day), 'start_time': '09:00:00',
                         'end_time': '17:00:00', 'agreed_rate': '80.00'}],
    }
    accepted_at = timezone.now() - timedelta(days=4)
    offer = ShiftOffer.objects.create(
        shift=completed, slot=slot, offered_slot_date=day, user=actors['worker'],
        status=ShiftOffer.Status.ACCEPTED, offered_rate=Decimal('80.00'),
        payment_preference_snapshot='ABN', settlement_channel='INVOICE',
        engagement_kind='INDEPENDENT_CONTRACTOR',
        engagement_terms_snapshot=terms, engagement_terms_accepted_at=accepted_at,
    )
    assignment = ShiftSlotAssignment.objects.create(
        shift=completed, slot=slot, slot_date=day, user=actors['worker'], source_offer=offer,
        unit_rate=Decimal('80.00'), is_rostered=True, payment_preference_snapshot='ABN',
        settlement_channel='INVOICE', engagement_kind='INDEPENDENT_CONTRACTOR',
        engagement_terms_snapshot=terms, engagement_terms_accepted_at=accepted_at,
    )
    future, _ = posted_shift(timezone.localdate() + timedelta(days=7))
    return {'actors': actors, 'pharmacy': pharmacy, 'other_pharmacy': other_pharmacy,
            'completed': completed, 'future': future, 'assignment': assignment, 'offer': offer}
