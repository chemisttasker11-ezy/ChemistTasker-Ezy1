"""Onboarding e-mails and notifications: referee requests, the superuser notice and name matching."""
import difflib
import logging
import re
from users.normalization import sanitize_email_text as clean_email
from users.role_labels import other_staff_role_label
from users.task_dispatch import async_task
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.signing import TimestampSigner
from django.utils import timezone
from urllib.parse import urlencode

logger = logging.getLogger(__name__)


def get_candidate_role(obj) -> str:
    """
    Pharmacist => 'Pharmacist'
    OtherStaff/Explorer => use whatever role field you already store.
    Falls back gracefully if your field names differ.
    """
    model = obj._meta.model_name
    if model == 'pharmacistonboarding':
        return 'Pharmacist'
    if model == 'otherstaffonboarding':
        return other_staff_role_label(getattr(obj, 'role_type', None))

    for field in ('position_applied_for', 'desired_role', 'role_type', 'role', 'staff_role', 'explorer_role'):
        val = getattr(obj, field, None)
        if val:
            return other_staff_role_label(val) if model == 'otherstaffonboarding' else str(val)

    rp = getattr(obj, 'rate_preference', None)
    if isinstance(rp, dict):
        for k in ('role', 'position', 'title', 'position_applied_for'):
            if rp.get(k):
                return str(rp[k])

    return model.replace('onboarding', '').replace('_', ' ').title()


def send_referee_emails(obj, is_reminder=False, *, only_index=None):
    """Queue only the canonical request ID after persistence; delivery reloads current private fields."""
    from django.db import transaction
    from onboarding.referee_requests import issue_request
    update_fields = []
    for idx in (1, 2):
        if only_index is not None and idx != only_index:
            continue
        if not clean_email(getattr(obj, f'referee{idx}_email', None)) or getattr(obj, f'referee{idx}_confirmed', False) or getattr(obj, f'referee{idx}_rejected', False):
            continue
        invitation = issue_request(obj, idx)
        if invitation is None:
            continue
        transaction.on_commit(lambda request_id=str(invitation.pk): async_task(
            'onboarding.tasks.deliver_referee_message', request_id, reminder=is_reminder))
        setattr(obj, f'referee{idx}_last_sent', timezone.now())
        update_fields.append(f'referee{idx}_last_sent')
        try:
            from onboarding.verification.reminders import schedule_referee_reminder
            schedule_referee_reminder(obj._meta.model_name, obj.pk, idx)
        except Exception:
            logger.exception('[referee-reminder] Scheduling failed model=%s pk=%s ref_idx=%s', obj._meta.model_name, obj.pk, idx)
    if update_fields:
        obj.save(update_fields=update_fields)


def summarize_onboarding_fields(obj):
    summary = {}
    for field in obj._meta.fields:
        if field.name in ('id', 'user', 'created', 'modified', 'pk'):
            continue
        value = getattr(obj, field.name, None)
        if value not in [None, '', []]:
            # FieldFile or file: get url if possible, else name, else string
            if hasattr(value, "url"):
                val = value.url
            elif hasattr(value, "name"):
                val = value.name
            else:
                try:
                    val = str(value)
                except Exception:
                    val = "[Unserializable]"
            summary[field.verbose_name.title()] = val
    return summary


def notify_superuser_on_onboarding(obj):
    User = get_user_model()
    superusers = User.objects.filter(is_superuser=True, email__isnull=False).values_list('email', flat=True)
    if not superusers:
        return

    model = obj._meta
    admin_url = f"{settings.BACKEND_BASE_URL}/admin/{model.app_label}/{model.model_name}/{obj.pk}/change/"
    context = {
        "model_verbose_name": model.verbose_name,
        "pk": obj.pk,
        "user": str(getattr(obj, "user", "")),
        "user_full_name": getattr(obj.user, "get_full_name", lambda: str(obj.user))(),
        "user_email": getattr(obj.user, "email", ""),
        "admin_url": admin_url,
        "summary_fields": summarize_onboarding_fields(obj),  # Now always strings
        "created": str(getattr(obj, "created", "")),
    }
    async_task(
        'users.tasks.send_async_email',
        subject=f"New {model.verbose_name.title()} Submission (ID {obj.pk})",
        recipient_list=list(superusers),
        template_name="emails/admin_onboarding_notification.html",
        context=context,
        text_template="emails/admin_onboarding_notification.txt",
    )


def simple_name_match(extracted_text, first_name, last_name, cutoff=0.8):
    if not extracted_text or not first_name or not last_name:
        return False
    text = extracted_text.lower()
    text = re.sub(r'\b(mr|mrs|ms|dr|miss|prof|sir)\b[.]*', '', text)
    words = text.split()
    f_name = first_name.lower().strip()
    l_name = last_name.lower().strip()
    def phrase_match(target, words):
        n = len(words)
        t_len = len(target.split())
        for i in range(n):
            for j in range(i+1, min(i+1+t_len+2, n+1)):
                phrase = " ".join(words[i:j]).strip()
                if target == phrase or difflib.SequenceMatcher(None, phrase, target).ratio() >= cutoff:
                    return True
        for word in words:
            if word == target or difflib.SequenceMatcher(None, word, target).ratio() >= cutoff:
                return True
        return False
    return phrase_match(f_name, words) and phrase_match(l_name, words)
