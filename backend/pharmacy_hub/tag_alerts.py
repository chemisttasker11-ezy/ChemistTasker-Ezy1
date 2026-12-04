"""Durable mention events; M14 owns every notification channel and retry."""
from django.http import Http404
from rest_framework.exceptions import PermissionDenied

from memberships.models import Membership
from notifications.alerts import emit_alert
from pharmacy_hub.access import HubScopeResolver
from pharmacy_hub.models import PharmacyHubPostMention
from pharmacy_hub.notifications import _build_hub_post_action_url


def emit_tag_alerts(post, memberships):
    author_id = post.author_user_id or getattr(post.author_membership, 'user_id', None)
    recipient_ids = {member.user_id for member in memberships}
    mentions = post.mentions.filter(
        membership__user_id__in=recipient_ids,
        membership__is_active=True,
        membership__status=Membership.Status.ACCEPTED,
        membership__user__is_active=True,
    ).select_related('membership__user').order_by('pk')
    # A person can have more than one membership in an organisation. The first
    # persisted mention is the stable receipt for this mention lifecycle.
    seen = set()
    for mention in mentions:
        user = mention.membership.user
        if user.pk == author_id or user.pk in seen:
            continue
        seen.add(user.pk)
        try:
            HubScopeResolver(user).from_post(post)
        except (PermissionDenied, Http404):
            continue
        emit_alert(
            event_key=f'hub-tag:{post.pk}:{mention.pk}', kind='hub_tag',
            recipient_ids=[user.pk], action_url=_build_hub_post_action_url(post),
        )


def authorize_tag_alert(event):
    parts = event.event_key.split(':')
    if len(parts) != 3 or parts[0] != 'hub-tag' or not all(part.isdecimal() for part in parts[1:]):
        return False
    mention = PharmacyHubPostMention.objects.select_related('post', 'membership__user').filter(
        pk=parts[2], post_id=parts[1], post__deleted_at__isnull=True,
        membership__user_id=event.user_id, membership__is_active=True,
        membership__status=Membership.Status.ACCEPTED,
    ).first()
    if mention is None:
        return False
    try:
        HubScopeResolver(event.user).from_post(mention.post)
    except (PermissionDenied, Http404):
        return False
    return event.action_url == _build_hub_post_action_url(mention.post)
