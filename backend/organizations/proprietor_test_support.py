"""Synthetic pharmacy setup identity for owning API contract fixtures."""
import json
from datetime import timedelta
from django.utils import timezone

PROPRIETOR_DETAILS = {'self_nominated': False, 'first_name': 'Ada', 'last_name': 'Example',
                      'mobile_number': '0412345678', 'ahpra_number': 'PHA0001234567'}


def pharmacy_setup_payload(**values):
    return {'email': 'pharmacy@example.test', 'phone': '0291234567',
            'proprietor_details': json.dumps(PROPRIETOR_DETAILS), **values}


def verified_publication_proprietor(pharmacy, actor=None):
    """Explicit synthetic prerequisite for existing public-advertisement controls.

    Creates provider facts only in tests; never patches the production gate and
    never overwrites an existing nomination's pending/revoked/expired evidence.
    """
    from organizations.models import PharmacyProprietor
    return PharmacyProprietor.objects.get_or_create(pharmacy=pharmacy, defaults={
        'nominated_by': actor, 'first_name': 'Synthetic', 'last_name': 'Proprietor',
        'mobile_number': '0400000000', 'ahpra_number': 'PHA0000000001',
        'confirmed_at': timezone.now(), 'ahpra_verified': True,
        'ahpra_registration_type': 'General', 'ahpra_registration_status': 'Registered',
        'ahpra_expiry_date': timezone.localdate() + timedelta(days=180),
    })[0]
