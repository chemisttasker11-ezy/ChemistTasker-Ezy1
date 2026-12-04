"""Mask direct contact routes in public talent text; do not rewrite old rows."""
import re

EMAIL = re.compile(r"(?<![\w.+-])[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}(?!\w)", re.UNICODE)
LINK = re.compile(r"(?:https?://|www\.)[^\s<>]+|(?<![\w@])(?:[a-z0-9-]+\.)+(?:com(?:\.au)?|net(?:\.au)?|org(?:\.au)?|au|io|me|app)(?:/[^\s<>]*)?(?![\w.])", re.IGNORECASE)
# Require plausible telephone length and prefix, rather than masking rates,
# postcodes or ISO dates. International numbers need an explicit + prefix.
PHONE = re.compile(r"(?<![\w\d])(?:\+61[\s().-]*(?:\(0\)[\s.-]*)?[23478](?:[\s().-]*\d){8}|0[23478](?:[\s().-]*\d){8}|\+(?!61)\d{1,3}(?:[\s().-]*\d){7,12})(?!\d)")


def mask_contact_details(value):
    if not isinstance(value, str):
        return value
    for pattern in (EMAIL, LINK, PHONE):
        value = pattern.sub('[contact hidden]', value)
    return value
