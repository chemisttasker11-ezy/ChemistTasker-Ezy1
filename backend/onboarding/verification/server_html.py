"""Bounded HTML-to-register mapping for explicitly selected server providers."""
import datetime
import re
from pathlib import Path

from bs4 import BeautifulSoup
import dateutil.parser

from onboarding.verification.ahpra import parse_ahpra_html
from onboarding.verification.ahpra_numbers import full_registration_number

MAX_REGISTER_BYTES = 4 * 1024 * 1024
CHALLENGE_SELECTORS = ('iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"], '
    'iframe[src*="hcaptcha"], .g-recaptcha, .h-captcha, .cf-turnstile, '
    '[data-sitekey], [id*="turnstile"], [class*="turnstile"]')


class AhpraLookupError(RuntimeError):
    """A missing/unreadable provider result; never a clinical negative finding."""


class AhpraLookupBlocked(AhpraLookupError):
    """The provider denied automation or presented a challenge."""


def register_from_html(path, requested_number):
    """Require the exact detail record and all three readable restriction sections.

    Search-input values, search-result snippets and a matching person's name do
    not establish that the opened record belongs to the requested registration.
    """
    if not 0 < Path(path).stat().st_size <= MAX_REGISTER_BYTES:
        raise AhpraLookupError('Register page unavailable.')
    raw = Path(path).read_bytes()
    soup = BeautifulSoup(raw, 'html.parser')
    if soup.select_one(CHALLENGE_SELECTORS):
        raise AhpraLookupBlocked('Register access requires a manual check.')
    header = soup.select_one('.practitioner-detail-header')
    body = soup.select_one('.practitioner-detail-body')
    if header is None or body is None:
        raise AhpraLookupError('Register detail is incomplete.')
    numbers = {full_registration_number(value) for value in re.findall(
        r'\bPHA[\s-]*\d(?:[\s-]*\d){9}(?!\d)', header.get_text(' ', strip=True), re.I)}
    restrictions = {key: [] for key in ('conditions', 'undertakings', 'reprimands')}
    for row in body.select('.section-row'):
        label, entry = row.select_one('.field-title'), row.select_one('.field-entry')
        label = label.get_text(' ', strip=True).strip(':').casefold() if label else ''
        value = entry.get_text(' ', strip=True) if entry else ''
        if label == 'registration number':
            numbers.add(full_registration_number(value))
        for key in restrictions:
            if label in (key, key[:-1]):
                restrictions[key].append(value)
    expected = full_registration_number(requested_number)
    if expected is None or numbers != {expected}:
        raise AhpraLookupError('Register detail does not identify the requested registration.')
    if any(not values or any(not value for value in values) for values in restrictions.values()):
        raise AhpraLookupError('Register restriction sections are incomplete.')
    parsed = parse_ahpra_html(path)
    if not all(str(parsed.get(field) or '').strip() for field in ('practitioner_name', 'registration_status')):
        raise AhpraLookupError('Register detail is incomplete.')
    expiry = parsed.get('expiry_date')
    if isinstance(expiry, str):
        try:
            expiry = dateutil.parser.parse(expiry, dayfirst=True).date()
        except (ValueError, TypeError, OverflowError):
            expiry = None
    if isinstance(expiry, datetime.datetime):
        expiry = expiry.date()
    record = {key: parsed[key] for key in ('profession', 'registration_status', 'registration_type',
        'registration_requirements', 'supervised_practice')}
    record.update(name=parsed['practitioner_name'], expiry_date=expiry.isoformat() if isinstance(expiry, datetime.date) else None)
    for key, values in restrictions.items():
        record[key] = any(value.casefold().rstrip('.') not in ('none', 'nil', 'n/a') for value in values)
    if record['registration_requirements'].casefold().rstrip('.') in ('none', 'nil', 'n/a'):
        record['registration_requirements'] = ''
    return record
