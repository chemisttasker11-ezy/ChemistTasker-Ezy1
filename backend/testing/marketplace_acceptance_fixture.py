"""Ordinary goods and scoped actors for the disposable browser acceptance stack."""
import os
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.test import APIClient

API = '/api/v1/marketplace/'
ACTORS = {
    role: f'marketplace-{role}@browser-acceptance.example.test'
    for role in ('seller', 'buyer', 'receiver', 'outsider')
}
TITLES = {
    'request': 'Acceptance request cabinet',
    'relist': 'Acceptance relist shelving',
    'transfer': 'Acceptance transfer trolley',
    'committed': 'Acceptance committed cabinet',
}


def isolated_marketplace_required():
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.e2e_acceptance_settings'
            or not getattr(settings, 'E2E_MARKETPLACE_ACCEPTANCE', False)
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'
            or settings.CELERY_BROKER_URL != 'memory://'):
        raise RuntimeError('Marketplace acceptance requires the isolated opted-in stack and captured email')


def request_as(actor, path, body, status=200):
    """Prepare fixtures through the existing canonical HTTP transitions."""
    client = APIClient()
    client.force_authenticate(user=actor)
    response = client.post(API + path, body, format='json')
    if response.status_code != status:
        raise AssertionError(f'Synthetic marketplace setup {path}: {response.status_code}, {response.data}')
    return response.data


@transaction.atomic
def seed_marketplace_work(password):
    isolated_marketplace_required()
    User = get_user_model()
    if User.objects.filter(email__in=ACTORS.values()).exists():
        raise RuntimeError('Refusing to reseed existing marketplace acceptance actors')

    from marketplace.models import IdentityVerification, MarketplaceCategory, MarketplaceTermsAcceptance
    from marketplace.policy import CURRENT_TERMS_VERSION
    from memberships.models import Membership
    from onboarding.models import OwnerOnboarding, PharmacistOnboarding
    from organizations.models import Pharmacy, PharmacyAdmin

    actors, profiles = {}, {}
    for name, email in ACTORS.items():
        role = 'OWNER' if name in ('seller', 'buyer') else 'PHARMACIST'
        actor = User.objects.create_user(
            email=email, password=password, role=role,
            first_name=f'Marketplace {name.title()}', last_name='Acceptance',
            is_otp_verified=True, is_mobile_verified=True, mobile_number='0400000000',
        )
        actors[name] = actor
        if role == 'OWNER':
            profiles[name] = OwnerOnboarding.objects.create(
                user=actor, role='MANAGER', phone_number='0400000000',
                verified=True, gov_id_verified=True,
            )
        else:
            PharmacistOnboarding.objects.create(
                user=actor, verified=True, gov_id_verified=True, ahpra_verified=True,
            )
        IdentityVerification.objects.create(
            user=actor, status='VERIFIED', assurance_method='SYNTHETIC_BROWSER_FIXTURE',
            verified_at=timezone.now(),
        )
        MarketplaceTermsAcceptance.objects.create(user=actor, version=CURRENT_TERMS_VERSION)

    pharmacies = {
        'source': Pharmacy.objects.create(name='Acceptance marketplace source', owner=profiles['seller'], verified=True, state='VIC', suburb='Bendigo'),
        'destination': Pharmacy.objects.create(name='Acceptance marketplace receiving', owner=profiles['seller'], verified=True, state='VIC', suburb='Bendigo'),
        'buyer': Pharmacy.objects.create(name='Acceptance marketplace buyer', owner=profiles['buyer'], verified=True, state='VIC', suburb='Bendigo'),
    }
    for role, pharmacy in (('receiver', pharmacies['destination']), ('outsider', pharmacies['buyer'])):
        member = Membership.objects.create(
            user=actors[role], pharmacy=pharmacy, role='PHARMACIST', status='ACCEPTED',
            employment_type='CASUAL', is_active=True,
        )
        PharmacyAdmin.objects.create(
            user=actors[role], pharmacy=pharmacy, membership=member, admin_level='MANAGER',
            staff_role='PHARMACIST', created_by=pharmacy.owner.user,
        )
    category = MarketplaceCategory.objects.create(
        slug='browser-acceptance-ordinary-goods', name='Acceptance ordinary goods',
        context='PHARMACY', permitted_modes=['SELL', 'FREE'], maximum_buyer_roles=['OWNER'],
        field_schema={'allowed_seller_roles': ['OWNER']},
    )
    listings = {}
    for name, title in TITLES.items():
        price = '125.00' if name == 'request' else '75.00' if name == 'committed' else '0.00'
        created = request_as(actors['seller'], 'listings/', {
            'client_request_id': str(uuid4()), 'seller_context': 'PHARMACY',
            'pharmacy': pharmacies['source'].pk, 'category': category.pk,
            'mode': 'SELL' if name in ('request', 'committed') else 'FREE',
            'title': title, 'description': 'Synthetic ordinary furniture; no medicines or provider payments.',
            'condition': 'Used', 'quantity': 1, 'unit': 'item', 'amount': price,
            'suburb': 'Bendigo', 'state': 'VIC', 'postcode': '3550',
            'private_pickup_details': 'Synthetic private loading bay',
            'allowed_buyer_roles': ['OWNER'], 'delivery': {'method': 'PICKUP', 'notes': 'Collect by agreement'},
        }, 201)
        circle = 'OWNED_CHAIN' if name == 'transfer' else 'PLATFORM'
        audience = request_as(actors['seller'], f'listings/{created["id"]}/audience/', {
            'expected_version': created['version'], 'current_circle': circle,
            'maximum_circle': circle, 'schedule': [],
        })
        published = request_as(actors['seller'], f'listings/{created["id"]}/submit/', {
            'expected_version': audience['version'],
        })
        listings[name] = {'id': created['id'], **published}

    # Separate historical commitment supplies a negative control. The three
    # browser targets above remain unrequested, available and untransferred.
    committed = request_as(actors['buyer'], f'listings/{listings["committed"]["id"]}/enquiries/', {
        'client_request_id': str(uuid4()), 'buying_pharmacy': pharmacies['buyer'].pk,
        'message': 'Synthetic existing commitment for withdrawal/relist refusal.',
    }, 201)
    request_as(actors['seller'], f'exchanges/{committed["id"]}/accept/', {
        'expected_version': committed['version'], 'client_request_id': str(uuid4()),
    })
    return {'actors': actors, 'pharmacies': pharmacies, 'listings': listings, 'committed_exchange': committed['id']}
