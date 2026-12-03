"""Compose owner callbacks; identity owns the transaction and its User mutex."""
from billing import account_retention as billing_retention
from invoicing import account_retention as invoice_retention
from notifications import account_erasure as notification_erasure
from onboarding.services import account_erasure as profile_erasure
from onboarding.services.referees import erase_account_reference_requests
from memberships.profile_qr import erase_profile_qr_data
from shifts import account_retention as assignment_retention
from shifts.posting_templates import erase_private_posting_templates
from talent import account_cleanup as talent_erasure
from users.contact_delivery import erase_account_contacts
from worker_finance import account_retention as finance_retention
from workforce import account_retention as workforce_retention


def preserve_financial_records(user):
    records = []
    for owner in (billing_retention, invoice_retention, finance_retention,
                  workforce_retention, assignment_retention):
        records.extend(owner.financial_identity_requirements(user))
    return billing_retention.preserve_account_financial_identity(user, records)


def erase_feature_data(user):
    erase_profile_qr_data(user)
    erase_account_reference_requests(user)
    profile_erasure.erase_profile_personal_data(user)
    erase_account_contacts(user)
    talent_erasure.erase_private_account_data(user)
    finance_retention.erase_private_account_data(user)
    notification_erasure.erase_private_account_data(user)
    erase_private_posting_templates(user)
    assignment_retention.erase_private_posting_drafts(user)
    # Session revocation stays authoritative; device labels are unnecessary PII.
    user.api_sessions.update(device_label='')
