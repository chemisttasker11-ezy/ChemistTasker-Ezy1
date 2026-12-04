"""Existing expense/receipt records survive; unrelated private templates do not."""
from worker_finance.models import CatalogueItem, Customer, Expense


def financial_identity_requirements(user):
    return ['worker_finance.Expense'] if Expense.objects.filter(owner_id=user.pk).exists() else []


def erase_private_account_data(user):
    CatalogueItem.objects.filter(owner_id=user.pk).delete()
    # Invoices already hold their canonical customer snapshot. Preserve linked
    # customer identities for the existing FK, but clear optional private notes.
    Customer.objects.filter(owner_id=user.pk, invoices__isnull=True).delete()
    Customer.objects.filter(owner_id=user.pk).update(notes='', phone='', abn_result={})
