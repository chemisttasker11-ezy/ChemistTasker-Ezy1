"""Launch talent visibility: source admission, listing clocks and author privacy."""

from django.db.models import Exists, OuterRef, Q
from django.db.models.functions import Coalesce
from django.utils import timezone

from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from users.models import AccountLifecycle, User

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


PROFESSIONAL_ROLES = ('PHARMACIST', 'OTHER_STAFF')


def _current_professional_profiles(model, role):
    # The same current onboarding/access facts used to admit professional posts.
    return model.objects.filter(
        user_id=OuterRef('_talent_author_id'), user__role=role,
        user__is_active=True, user__deleted_at__isnull=True,
        user__is_mobile_verified=True, verified=True,
    ).filter(
        Q(user__account_lifecycle__isnull=True)
        | Q(user__account_lifecycle__state=AccountLifecycle.State.ACTIVE)
    )


def discoverable_talent_posts(queryset):
    """Apply current professional admission before the existing publication clocks.

    This is a read projection, not moderation or a lifecycle transition. SQL checks
    the author in bulk; a fresh read can restore the original card without a rewrite.
    """
    now = timezone.now()
    today = timezone.localdate(now)
    queryset = queryset.filter(hidden_at__isnull=True).alias(
        _talent_author_id=Coalesce('author_user_id', 'explorer_profile__user_id'),
    )
    professional_author = User.objects.filter(
        pk=OuterRef('_talent_author_id'), role__in=PROFESSIONAL_ROLES,
    )
    # A passed expiry date doesn't hide a listing; the register is rechecked in the background.
    pharmacists = _current_professional_profiles(PharmacistOnboarding, 'PHARMACIST').filter(ahpra_verified=True)
    staff = _current_professional_profiles(OtherStaffOnboarding, 'OTHER_STAFF')
    undifferentiated_legacy = Q(role_category__isnull=True) | Q(role_category='')
    queryset = queryset.filter(
        Q(role_category='EXPLORER')
        | (undifferentiated_legacy & ~Exists(professional_author))
        | ((Q(role_category='PHARMACIST') | undifferentiated_legacy) & Exists(pharmacists))
        | ((Q(role_category='OTHER_STAFF') | undifferentiated_legacy) & Exists(staff))
    )
    return [post for post in queryset if post.is_talent_board_visible(today=today, now=now)]
