"""Synthetic public-register HTML; never copied from an actual practitioner."""
from html import escape

NUMBER = 'PHA0001234567'


def register_page(*, number=NUMBER, name='Synthetic Person', status='Registered', registration_type='General'):
    fields = [('Registration number', number), ('Profession', 'Pharmacy'),
        ('Registration status', status), ('Expiry date', '30/11/2099'),
        ('Conditions', 'None'), ('Undertakings', 'None'), ('Reprimands', 'None')]
    rows = ''.join(f'<div class="section-row"><div class="field-title">{escape(label)}</div>'
        f'<div class="field-entry">{escape(value)}</div></div>' for label, value in fields)
    return (f'<div class="practitioner-detail-header"><h2 class="practitioner-name">{escape(name)}</h2>'
        f'<div class="reg-types"><span>{escape(registration_type)}</span></div></div>'
        f'<div class="practitioner-detail-body"><div class="practitioner-detail-section">{rows}</div></div>')


def write_register(number, path, **kwargs):
    with open(path, 'w', encoding='utf-8') as page:
        page.write(register_page(number=number, **kwargs))
