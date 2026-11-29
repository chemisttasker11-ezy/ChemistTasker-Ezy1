"""Synthetic pharmacy setup identity for owning API contract fixtures."""
import json

PROPRIETOR_DETAILS = {'self_nominated': False, 'first_name': 'Ada', 'last_name': 'Example',
                      'mobile_number': '0412345678', 'ahpra_number': 'PHA0001234567'}


def pharmacy_setup_payload(**values):
    return {'email': 'pharmacy@example.test', 'phone': '0291234567',
            'proprietor_details': json.dumps(PROPRIETOR_DETAILS), **values}

