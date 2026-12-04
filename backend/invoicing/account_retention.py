"""Keep a missing legacy issuer identity without rewriting a historical invoice."""
from django.db.models import Q
from invoicing.models import Invoice


def financial_identity_requirements(user):
    missing = Invoice.objects.filter(user_id=user.pk).filter(
        Q(issuer_first_name='', issuer_last_name='') | Q(issuer_email=''))
    return ['invoicing.Invoice'] if missing.exists() else []
