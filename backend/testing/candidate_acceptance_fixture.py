"""Synthetic current-role profiles for the existing seeded browser journeys."""
import os
from datetime import time, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone


def seed_candidate_work(owner, pharmacy):
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.e2e_acceptance_settings'
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'):
        raise RuntimeError('Candidate acceptance fixtures require isolated settings and captured email')

    from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
    from shifts.models import Shift, ShiftCounterOffer, ShiftCounterOfferSlot, ShiftInterest, ShiftSlot

    def student(first_name):
        user = get_user_model().objects.create_user(
            email=f'{first_name.lower()}@browser-acceptance.example.test',
            password=os.environ['E2E_TEST_PASSWORD'], role='PHARMACIST',
            first_name=first_name, last_name='Haddad',
            is_otp_verified=True, is_mobile_verified=True,
        )
        # Retain an old role's profile to prove the real API selects the current
        # student profile and never leaks the old vaccination capability.
        PharmacistOnboarding.objects.create(user=user, skills=['VACCINATION'], verified=True)
        user.role = 'OTHER_STAFF'
        user.save(update_fields=['role'])
        OtherStaffOnboarding.objects.create(
            user=user, role_type='STUDENT', student_year='YEAR_3',
            verified=True, gov_id_verified=True, years_experience='3',
            skills=['PRESCRIPTION_DISPENSING', 'CORUM_LOTS'],
            suburb='Bendigo', state='VIC', postcode='3550',
            short_bio='Synthetic student work profile for browser acceptance.',
        )
        return user

    shift = Shift.objects.create(
        pharmacy=pharmacy, created_by=owner, role_needed='STUDENT',
        employment_type='LOCUM', visibility='PLATFORM', single_user_only=True,
        reveal_quota=5,
    )
    slot = ShiftSlot.objects.create(
        shift=shift, date=timezone.localdate() + timedelta(days=7),
        start_time=time(9), end_time=time(15),
    )
    hassan, counter = student('Hassan'), student('Counter')
    ShiftInterest.objects.create(shift=shift, user=hassan, revealed=True)
    shift.revealed_users.add(hassan)
    ShiftInterest.objects.create(shift=shift, user=counter, revealed=False)
    offer = ShiftCounterOffer.objects.create(shift=shift, user=counter)
    ShiftCounterOfferSlot.objects.create(
        offer=offer, slot=slot, proposed_start_time=time(9),
        proposed_end_time=time(15),
    )
    print('Seeded current student profiles, revealed interest and private counter-offer.')
