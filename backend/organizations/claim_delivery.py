"""Identifier-only ownership-claim mail, rebuilt under current source/account locks."""
from contextlib import contextmanager

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction

from access_control.admin_roles import can_use_admin_authority
from organizations.identity_reads import lock_admin_foundations
from organizations.models import PharmacyClaim
from users.authority_lock import lock_authority_users
from users.models import OrganizationMembership, User
from users.navigation import get_frontend_dashboard_url
from users.org_roles import ORG_WIDE_ADMIN_ROLES, OrgCapability, membership_capabilities
from users.task_dispatch import async_task

REQUEST_TEMPLATE = 'emails/pharmacy_claim_request.html'
RESPONSE_TEMPLATE = 'emails/pharmacy_claim_response.html'
EMAIL_TEMPLATES = frozenset({REQUEST_TEMPLATE, RESPONSE_TEMPLATE})
SCOPE_FIELDS = ('pharmacy_id', 'organization_id', 'requested_by_id', 'responded_by_id',
                'pharmacy__owner__user_id', 'pharmacy__organization_id')


def _identifier(value):
    text = str(value)
    return (int(text) if text.isascii() and text.isdecimal() and len(text) <= 20
            and 0 < int(text) <= 9223372036854775807 else None)


def queue_claim_email(claim_id, recipient_id, *, response=False):
    """Only opaque references cross the queue boundary; dispatch follows commit."""
    claim_id, recipient_id = _identifier(claim_id), _identifier(recipient_id)
    if claim_id is None or recipient_id is None or not isinstance(response, bool):
        raise ValueError('A claim and recipient identity are required.')
    transaction.on_commit(lambda: async_task('organizations.tasks.deliver_claim_email',
        claim_id, recipient_id, response=response), robust=True)


def _claim_query():
    return PharmacyClaim.objects.select_related('organization', 'pharmacy__owner__user',
                                                'requested_by', 'responded_by')


def _eligible(claim, recipient, *, response):
    if not can_use_admin_authority(recipient) or not recipient.email:
        return False
    if response:
        return (claim.status in ('ACCEPTED', 'REJECTED') and can_use_admin_authority(claim.responded_by)
                and OrganizationMembership.objects.filter(organization_id=claim.organization_id,
                    user_id=recipient.pk, role__in=ORG_WIDE_ADMIN_ROLES).exists())
    if (claim.status != 'PENDING' or not claim.pharmacy.owner_id
            or claim.pharmacy.owner.user_id != recipient.pk
            or not can_use_admin_authority(claim.requested_by)):
        return False
    membership = OrganizationMembership.objects.filter(organization_id=claim.organization_id,
        user_id=claim.requested_by_id).select_related('user').first()
    return membership is not None and OrgCapability.CLAIM_PHARMACY in membership_capabilities(membership)


def _payload(claim, recipient, *, response):
    references = {'claim_reference': str(claim.pk), 'claim_recipient_reference': str(recipient.pk)}
    if response:
        context = {**references, 'organization_name': claim.organization.name,
            'pharmacy_name': claim.pharmacy.name, 'status_display': claim.get_status_display(),
            'response_message': claim.response_message or '',
            'owner_name': claim.responded_by.get_full_name() or claim.responded_by.email,
            'action_url': settings.FRONTEND_BASE_URL.rstrip('/') + '/dashboard/organization/claim'}
        template, subject = RESPONSE_TEMPLATE, 'Your pharmacy claim has a response'
    else:
        context = {**references, 'owner_name': recipient.get_full_name() or recipient.email,
            'pharmacy_name': claim.pharmacy.name, 'organization_name': claim.organization.name,
            'message': claim.message or '',
            'action_url': get_frontend_dashboard_url(recipient).rstrip('/') + '/claim-requests'}
        template, subject = REQUEST_TEMPLATE, 'A pharmacy claim needs your review'
    return {'subject': subject, 'recipient_list': [recipient.email], 'context': context,
            'template_name': template, 'text_template': template.removesuffix('.html') + '.txt'}


def authorize_claim_email(*, template_name, recipient_list, context, cc=None):
    """Legacy cached payloads have no live claim/recipient identity and are denied."""
    if template_name not in EMAIL_TEMPLATES or cc or not isinstance(context, dict):
        return False
    claim_id, recipient_id = (_identifier(context.get(name))
                             for name in ('claim_reference', 'claim_recipient_reference'))
    if claim_id is None or recipient_id is None:
        return False
    claim = _claim_query().filter(pk=claim_id).first()
    recipient = User.objects.filter(pk=recipient_id).first()
    response = template_name == RESPONSE_TEMPLATE
    if claim is None or not _eligible(claim, recipient, response=response):
        return False
    current = _payload(claim, recipient, response=response)
    return recipient_list == current['recipient_list'] and context == current['context']


@contextmanager
def _current_locked_claim(claim_id, recipient_id):
    with transaction.atomic():
        observed = PharmacyClaim.objects.filter(pk=claim_id).values(*SCOPE_FIELDS).first()
        if observed is None:
            yield None
            return
        try:
            # Match the canonical response/creation order before taking Users.
            lock_admin_foundations([observed['organization_id']], [observed['pharmacy_id']])
        except ValidationError:
            yield None
            return
        locked = lock_authority_users([recipient_id, observed['requested_by_id'],
            observed['responded_by_id'], observed['pharmacy__owner__user_id']])
        current = PharmacyClaim.objects.select_for_update(of=('self',)).filter(pk=claim_id).values(*SCOPE_FIELDS).first()
        if current != observed:
            yield None
            return
        claim = _claim_query().get(pk=claim_id)
        yield claim, locked.get(recipient_id)


def deliver_current_claim_email(claim_id, recipient_id, *, response=False):
    from users.tasks import send_email_now
    claim_id, recipient_id = _identifier(claim_id), _identifier(recipient_id)
    if claim_id is None or recipient_id is None or not isinstance(response, bool):
        return False
    with _current_locked_claim(claim_id, recipient_id) as current:
        if current is None:
            return False
        claim, recipient = current
        if not _eligible(claim, recipient, response=response):
            return False
        send_email_now(**_payload(claim, recipient, response=response))
        return True
