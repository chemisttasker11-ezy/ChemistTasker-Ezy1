"""Launch talent privacy: named listings are reserved for a later paid feature."""

from django.db.models import Q

ANONYMOUS_NAME = "Anonymous candidate"


def _author_id(post):
    return post.author_user_id or getattr(post.explorer_profile, "user_id", None)


def reader_sees_author(post, user):
    """Even legacy named posts are anonymous to every non-author at launch."""
    return bool(user and user.is_authenticated and user.pk == _author_id(post))


def visible_profile_posts(queryset, user):
    """Profile lookup must not link another person's anonymous listings."""
    if not user or not user.is_authenticated:
        return queryset.none()
    return queryset.filter(Q(author_user=user) | Q(author_user__isnull=True, explorer_profile__user=user))
