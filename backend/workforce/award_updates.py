"""GM-14-Q12: announce a deployed Award source for payroll review/import."""
from datetime import date
from decimal import Decimal
import hashlib
import json
import logging
import re

from django.db import transaction

from organizations.models import Pharmacy
from users.models import User
from workforce import award_rates
from workforce.employment_lifecycle import _manager_users
from workforce.permissions import can_manage_workforce_pharmacy

logger = logging.getLogger(__name__)
KIND = 'award_rates_updated'
RATE_TABLES = ('PERMANENT_WEEKDAY', 'PERMANENT_WEEKEND', 'CASUAL_WEEKDAY', 'CASUAL_WEEKEND', 'OVERTIME')


def current_award_release():
    """Version the existing authoritative source data, not unrelated file edits.

    This reads the deployed Award owner; it neither fetches new rates nor
    changes calculations. An invalid release cannot claim rates are ready.
    """
    source = {
        'award_code': award_rates.AWARD_CODE, 'label': award_rates.AWARD_SOURCE_LABEL,
        'source_url': award_rates.AWARD_SOURCE_URL, 'reference_url': award_rates.AWARD_REFERENCE_URL,
        'effective_from': award_rates.AWARD_EFFECTIVE_FROM, 'effective_basis': award_rates.AWARD_EFFECTIVE_BASIS,
    }
    if source['award_code'] != 'MA000012' or not all(source.values()):
        raise ValueError('A complete MA000012 source is required for an Award update notice')
    date.fromisoformat(source['effective_from'])
    rates = {name: getattr(award_rates, name) for name in RATE_TABLES}
    for table in rates.values():
        if not isinstance(table, dict) or not table:
            raise ValueError('A deployed Award table is missing')
        for row in table.values():
            if not row or any(not Decimal(str(value)).is_finite() or Decimal(str(value)) <= 0 for value in row):
                raise ValueError('A deployed Award table is invalid')
    payload = {**source, 'rates': rates, 'junior_percentages': award_rates.JUNIOR_PERCENTAGES,
        'rate_aliases': award_rates.RATE_ALIAS, 'role_classifications': award_rates.ROLE_CLASSIFICATIONS,
        'classification_labels': award_rates.CLASSIFICATION_LABELS}
    version = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':'), default=str).encode()).hexdigest()
    return {**source, 'version': version}


def _event_key(pharmacy_id, release):
    return f'award-update:{pharmacy_id}:{release["version"]}'


def _action_url(pharmacy_id):
    return f'/dashboard/workforce/settings?pharmacy_id={pharmacy_id}&tab=employment'


def _current_receipt(*, kind, event_key, user_id):
    if kind != KIND:
        return None
    match = re.fullmatch(r'award-update:([1-9][0-9]*):([a-f0-9]{64})', event_key or '')
    if match is None:
        return None
    release = current_award_release()
    if release['version'] != match[2]:
        return None
    pharmacy = Pharmacy.objects.select_related('owner__user').filter(pk=int(match[1])).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if pharmacy is None or user is None or not can_manage_workforce_pharmacy(user, pharmacy):
        return None
    return pharmacy, release


def authorize_award_update_alert(event):
    current = _current_receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    return current is not None and event.action_url == _action_url(current[0].pk)


def award_update_alert_content(*, kind, event_key, user_id):
    current = _current_receipt(kind=kind, event_key=event_key, user_id=user_id)
    if current is None:
        return None
    pharmacy, release = current
    return (f'{pharmacy.name}: the deployed {release["label"]} ({release["award_code"]}) rates are ready for review. '
            f'{release["effective_basis"]}. Review the current Award preview and import the applicable rates '
            'into your external payroll. Review employee classifications and dated employment terms before applying a change. '
            f'\n\nPay guide: {release["source_url"]}\nAward: {release["reference_url"]}')


def send_award_update_notices():
    """One optional receipt per current manager/pharmacy/deployed source version.

    The first run also announces the already deployed source once. AlertEvent
    retains the durable version key, channel preferences and delivery claims.
    """
    from notifications.alerts import emit_alert

    try:
        release = current_award_release()
    except (ValueError, TypeError, ArithmeticError):
        logger.exception('The deployed Award source is not ready for update notices')
        return 0
    processed = 0
    for pharmacy_id in Pharmacy.objects.values_list('pk', flat=True).iterator(chunk_size=250):
        try:
            with transaction.atomic():
                pharmacy = Pharmacy.objects.select_for_update(of=('self',)).select_related('owner__user').filter(pk=pharmacy_id).first()
                if pharmacy is None:
                    continue
                recipients = [user.pk for user in _manager_users(pharmacy)]
                if not recipients:
                    continue
                emit_alert(event_key=_event_key(pharmacy.pk, release), kind=KIND,
                           recipient_ids=recipients, action_url=_action_url(pharmacy.pk))
                processed += 1
        except Exception:
            logger.exception('Award update notice deferred for pharmacy=%s', pharmacy_id)
    return processed
