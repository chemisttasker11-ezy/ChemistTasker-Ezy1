"""Render a stored agreement with local styles and no external resources."""
from django.template.loader import render_to_string


def agreement_filename(agreement):
    return f'booking-agreement-{agreement.offer_id}-{agreement.version[:12]}.pdf'


def render_agreement_pdf(agreement):
    from weasyprint import HTML

    def deny_resources(url, *args, **kwargs):
        raise ValueError('External resources are not allowed in booking agreements.')

    html = render_to_string('shifts/booking_agreement.html', {
        'agreement': agreement, 'snapshot': agreement.snapshot,
        'terms': agreement.snapshot['terms'],
        'role_label': str(agreement.snapshot['terms'].get('role') or '').replace('_', ' ').title(),
        'engagement_label': str(agreement.snapshot['terms'].get('engagement_kind') or '').replace('_', ' ').title(),
        'settlement_label': str(agreement.snapshot['terms'].get('settlement_channel') or '').replace('_', ' ').title(),
        'employment_label': str(agreement.snapshot['terms'].get('employment_type') or '').replace('_', ' ').title(),
        'pay_basis_label': str(agreement.snapshot['terms'].get('pay_basis') or '').replace('_', ' ').title(),
    })
    return HTML(string=html, url_fetcher=deny_resources).write_pdf()
