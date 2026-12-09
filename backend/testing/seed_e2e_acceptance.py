"""Seed only the fresh database created by the authenticated browser runner."""
import os
from datetime import time, timedelta

import django

if os.environ.get("DJANGO_SETTINGS_MODULE") != "core.e2e_acceptance_settings":
    raise RuntimeError("Refusing to seed outside isolated E2E settings")
django.setup()

from django.contrib.auth import get_user_model
from django.utils import timezone
from onboarding.models import OwnerOnboarding, PharmacistOnboarding
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from memberships.models import Membership

User = get_user_model()
if User.objects.exists():
    raise RuntimeError("Refusing to seed a database that already contains users")

def create_user(name, role):
    return User.objects.create_user(
        email=f"{name}@browser-acceptance.example.test",
        password=os.environ["E2E_TEST_PASSWORD"], role=role,
        first_name=name.title(), last_name="Acceptance",
        is_otp_verified=True, is_mobile_verified=True,
    )

owner = create_user("owner", "OWNER")
profile = OwnerOnboarding.objects.create(user=owner, phone_number="0400000000", role="MANAGER", verified=True, gov_id_verified=True)
p1 = Pharmacy.objects.create(name="Acceptance Bendigo Pharmacy", abn="51824753556", owner=profile, suburb="Bendigo", state="VIC", postcode="3550")
Pharmacy.objects.create(name="Acceptance Second Pharmacy", abn="51824753556", owner=profile, suburb="Melbourne", state="VIC", postcode="3000")
worker = create_user("worker", "PHARMACIST")
PharmacistOnboarding.objects.create(user=worker, verified=True, gov_id_verified=True, ahpra_verified=True, suburb="Bendigo", state="VIC", postcode="3550")
membership = Membership.objects.create(user=worker, pharmacy=p1, role="PHARMACIST", status="ACCEPTED")
PharmacyAdmin.objects.create(user=worker, pharmacy=p1, membership=membership, admin_level="MANAGER", staff_role="PHARMACIST", created_by=owner)
from testing.invoice_acceptance_fixture import seed_invoice_work
seed_invoice_work(worker, p1)
def seed_public_board_application():
    """Two public organizations and two unrelated verified synthetic workers."""
    from organizations.proprietor_test_support import verified_publication_proprietor
    from shifts.models import Shift, ShiftSlot

    publisher = create_user("boardpublisher", "OWNER")
    publisher_profile = OwnerOnboarding.objects.create(
        user=publisher, phone_number="0400000000", role="MANAGER", verified=True,
        gov_id_verified=True,
    )
    for name in ("boardapplicant", "boardobserver"):
        PharmacistOnboarding.objects.create(
            user=create_user(name, "PHARMACIST"), verified=True, gov_id_verified=True,
            ahpra_verified=True, suburb="Bendigo", state="VIC", postcode="3550",
        )
    for key, branch in ((93001, "Acceptance Public Board Pharmacy"), (93002, "Acceptance Other Organization Pharmacy")):
        organization = Organization.objects.create(pk=key, name=branch + " Group")
        pharmacy = Pharmacy.objects.create(
            organization=organization, name=branch, abn="51824753556",
            owner=publisher_profile, suburb="Bendigo", state="VIC", postcode="3550",
        )
        verified_publication_proprietor(pharmacy, publisher)
        shift = Shift.objects.create(
            pharmacy=pharmacy, created_by=publisher, role_needed="PHARMACIST",
            visibility="PLATFORM", employment_type="LOCUM", single_user_only=True,
            rate_type="FIXED", fixed_rate="75.00",
        )
        ShiftSlot.objects.create(
            shift=shift, date=timezone.localdate() + timedelta(days=28),
            start_time=time(9), end_time=time(17), rate="75.00",
        )


if os.environ.get('E2E_SEEDED_CANDIDATES') == '1':
    from testing.candidate_acceptance_fixture import seed_candidate_work
    seed_candidate_work(owner, p1)
    seed_public_board_application()
if os.environ.get('E2E_SEEDED_MARKETPLACE') == '1':
    from testing.marketplace_acceptance_fixture import seed_marketplace_work
    seed_marketplace_work(os.environ['E2E_TEST_PASSWORD'])
if os.environ.get('E2E_SEEDED_RATINGS') == '1':
    from testing.ratings_acceptance_fixture import seed_ratings_work
    seed_ratings_work(os.environ['E2E_TEST_PASSWORD'])
if os.environ.get('E2E_SEEDED_REFEREES') == '1':
    from testing.referee_acceptance_fixture import seed_referee_work
    seed_referee_work()
print("Seeded disposable owner, two pharmacies, delegated pharmacist and accepted invoice work.")
