"""Reference-only support delivery, serialized with final account erasure."""
from celery import shared_task
from django.conf import settings
from django.db import transaction

from users.authority_lock import lock_authority_users
from users.models import ContactMessage, User

TEMPLATE = 'emails/contact_us.html'
CONTEXT_FIELDS = ('name', 'email', 'phone', 'subject', 'message', 'source', 'page_url', 'app_version')


def _context(contact):
    return {**{field: getattr(contact, field) for field in CONTEXT_FIELDS},
            'submitted_at': contact.created_at, 'contact_reference': str(contact.pk)}


def _support_email():
    return getattr(settings, 'SUPPORT_EMAIL', settings.DEFAULT_FROM_EMAIL)


def authorize_contact_email(*, template_name, recipient_list, context, cc=None):
    """Old cached email payloads without the live contact identity fail closed."""
    if (template_name != TEMPLATE or recipient_list != [_support_email()] or cc
            or not isinstance(context, dict)):
        return False
    reference = context.get('contact_reference')
    if (not isinstance(reference, str) or not reference.isascii() or not reference.isdecimal()
            or not 0 < len(reference) <= 20 or not 0 < int(reference) <= 9223372036854775807):
        return False
    contact = ContactMessage.objects.filter(pk=int(reference)).first()
    if contact is None or context != _context(contact):
        return False
    return contact.user_id is None or User.objects.filter(
        pk=contact.user_id, is_active=True, deleted_at__isnull=True).exists()


@shared_task(name='users.tasks.deliver_contact_message', queue='email',
             autoretry_for=(Exception,), retry_backoff=True, retry_backoff_max=600,
             retry_jitter=True, max_retries=5)
def deliver_contact_message(contact_id):
    from users.tasks import send_email_now
    with transaction.atomic():
        observed = ContactMessage.objects.filter(pk=contact_id).values('user_id').first()
        if observed is None:
            return False
        user_id = observed['user_id']
        if user_id is not None:
            user = lock_authority_users([user_id]).get(user_id)
            if user is None or not user.is_active or user.deleted_at is not None:
                return False
        contact = ContactMessage.objects.select_for_update().filter(pk=contact_id).first()
        if contact is None or contact.user_id != user_id:
            return False
        # Hold the existing identity/contact mutex through the actual handoff.
        # A concurrent erasure either wins first or removes the row afterwards.
        send_email_now(subject='New ChemistTasker support request', recipient_list=[_support_email()],
            template_name=TEMPLATE, text_template='emails/contact_us.txt', context=_context(contact))
        return True


def erase_account_contacts(user):
    """Contact bodies and sender details are not financial or shared-chat proof."""
    return ContactMessage.objects.filter(user_id=user.pk).delete()
