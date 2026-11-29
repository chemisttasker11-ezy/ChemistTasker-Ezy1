"""Periodic, idempotent owner-only reminders for the independent talent clocks."""
from datetime import timedelta

from django.utils import timezone

from talent.models import ExplorerPost


def send_due_talent_reminders(*, now=None):
    # The existing M14 catalogue owns delivery and event/recipient deduplication.
    from notifications.alerts import emit_alert

    now = now or timezone.now()
    posts = ExplorerPost.objects.filter(hidden_at__isnull=True).select_related(
        "author_user", "explorer_profile__user")
    for post in posts.iterator(chunk_size=200):
        author = post.author_user or getattr(post.explorer_profile, "user", None)
        if not author or not author.is_active:
            continue
        role_path = {'PHARMACIST': 'pharmacist', 'OTHER_STAFF': 'otherstaff', 'EXPLORER': 'explorer'}.get(author.role)
        if not role_path:
            continue
        action_url = f"/dashboard/{role_path}/interests?pitch=1"
        expiry = post.expires_at
        due = post.availability_confirmation_due_at
        availability_expiry = post.availability_expires_at
        latest_date = post.latest_availability_date()
        if (expiry - timedelta(days=3) <= now < expiry
                and (latest_date is None or latest_date >= timezone.localdate(now))
                and (availability_expiry is None or now < availability_expiry)):
            emit_alert(event_key=f"talent:{post.pk}:renew:{expiry.isoformat()}",
                       kind="talent_renewal_due", recipient_ids=[author.pk], action_url=action_url)
        if due and due <= now < availability_expiry:
            emit_alert(event_key=f"talent:{post.pk}:availability:{due.isoformat()}",
                       kind="talent_availability_confirmation_due", recipient_ids=[author.pk], action_url=action_url)
