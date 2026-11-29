"""The existing MobileMessage delivery contract, shared by purpose-specific codes."""
import logging
import requests
from requests.auth import HTTPBasicAuth
from django.conf import settings

logger = logging.getLogger(__name__)


def send_sms(*, mobile_number, message, event, subject_id, request_post=None, log_channel=__name__):
    logger = logging.getLogger(log_channel)
    if not all(getattr(settings, key, '') for key in (
        'MOBILEMESSAGE_USERNAME', 'MOBILEMESSAGE_PASSWORD', 'MOBILEMESSAGE_SENDER',
    )):
        logger.warning('SMS %s unavailable for subject %s: provider is not configured', event, subject_id)
        return False
    try:
        response = (request_post or requests.post)(
            'https://api.mobilemessage.com.au/v1/messages',
            json={'enable_unicode': False, 'messages': [{
                'to': mobile_number, 'message': message, 'sender': settings.MOBILEMESSAGE_SENDER,
            }]},
            auth=HTTPBasicAuth(settings.MOBILEMESSAGE_USERNAME, settings.MOBILEMESSAGE_PASSWORD), timeout=20,
        )
    except requests.RequestException as exc:
        logger.warning('SMS %s failed for subject %s error_type=%s', event, subject_id, type(exc).__name__)
        return False
    # Provider bodies can echo codes and phone numbers. Never log them.
    if response.status_code != 200:
        logger.warning('SMS %s failed for subject %s with provider status %s', event, subject_id, response.status_code)
        return False
    return True

