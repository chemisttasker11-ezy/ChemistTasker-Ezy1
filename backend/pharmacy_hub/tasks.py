"""Delivery-time authorization for optional hub tag email (GM20-Q18)."""
from celery import shared_task
from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import Http404
from rest_framework.exceptions import PermissionDenied


@shared_task(name="pharmacy_hub.tasks.deliver_tag_email", queue="email")
def deliver_tag_email(post_id, user_id):
    # Resolve live data, not the original email/body in a potentially stale job.
    from memberships.models import Membership
    from notifications.services import hub_tag_email_enabled
    from pharmacy_hub.access import HubScopeResolver
    from pharmacy_hub.models import PharmacyHubPost
    from pharmacy_hub.notifications import _build_hub_post_action_url
    from users.tasks import send_email_now

    user = get_user_model().objects.filter(pk=user_id, is_active=True).first()
    if not user or not user.email or not hub_tag_email_enabled(user_id):
        return False
    post = PharmacyHubPost.objects.filter(pk=post_id, deleted_at__isnull=True).first()
    if not post or not post.tagged_members.filter(user_id=user_id, is_active=True,
            status=Membership.Status.ACCEPTED).exists():
        return False
    try:
        HubScopeResolver(user).from_post(post)
    except (PermissionDenied, Http404):
        return False
    # Avoid sending private post contents in email; open the authorized hub instead.
    path = _build_hub_post_action_url(post)
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    context = {
        "recipient_name": user.get_full_name().strip() or "there",
        "author_name": "A teammate",
        "context_label": "Pharmacy Hub",
        "post_body": "Open ChemistTasker to view the mention.",
        "hub_url": f"{base}{path}" if base else path,
        "action_url": path,
    }
    send_email_now(subject="You were mentioned in ChemistTasker", recipient_list=[user.email],
                   template_name="emails/hub_post_tagged.html", context=context,
                   text_template="emails/hub_post_tagged.txt")
    return True
