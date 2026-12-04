"""Shared purchase API errors without workflow or provider dependencies."""
from rest_framework.exceptions import APIException


class PostingPurchaseConflict(APIException):
    status_code = 409
    default_code = 'posting_purchase_conflict'

    def __init__(self, detail='The posting purchase changed. Reload it before continuing.', code='POSTING_PURCHASE_CHANGED'):
        super().__init__({'code': code, 'detail': detail})


class PostingPurchaseUncertain(APIException):
    status_code = 503
    default_code = 'posting_purchase_uncertain'

    def __init__(self):
        super().__init__({'code': 'POSTING_PURCHASE_UNCERTAIN',
            'detail': 'The payment provider outcome is uncertain. Check this purchase before trying another payment.'})
