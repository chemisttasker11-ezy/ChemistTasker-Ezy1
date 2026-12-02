"""A professional can replace a card without moving it up in Recent."""
from datetime import timedelta

from django.db.models import BigIntegerField, Case, F, Max, Q, When
from django.db.models.functions import Coalesce

from talent.models import ExplorerPost, ProfessionalTalentRank
from talent.post_visibility import PROFESSIONAL_ROLES, _author_id


RANK_WINDOW = timedelta(days=30)
UNCATEGORIZED = Q(role_category__isnull=True) | Q(role_category='')


def ranked_posts(queryset):
    professional_owner = Q(author_user__role__in=PROFESSIONAL_ROLES) | Q(
        author_user__isnull=True, explorer_profile__user__role__in=PROFESSIONAL_ROLES,
    )
    professional_card = Q(role_category__in=PROFESSIONAL_ROLES) | (UNCATEGORIZED & professional_owner)
    return queryset.alias(
        effective_feed_rank=Coalesce('feed_rank_at', 'created_at'),
        stable_feed_tie=Case(
            When(professional_card, then=Coalesce('author_user_id', 'explorer_profile__user_id', 'pk',
                                                 output_field=BigIntegerField())),
            default=F('pk'),
            output_field=BigIntegerField(),
        ),
    ).order_by('-effective_feed_rank', '-stable_feed_tie', '-pk')


def inherited_professional_rank(author, now):
    """Caller holds the author row lock. Only the original rank sets the cutoff."""
    existing = ExplorerPost.objects.filter(
        Q(author_user=author) | Q(author_user__isnull=True, explorer_profile__user=author),
        Q(role_category__in=PROFESSIONAL_ROLES) | UNCATEGORIZED,
    )
    active_rank = existing.aggregate(rank=Max(Coalesce('feed_rank_at', 'created_at')))['rank']
    deleted_rank = ProfessionalTalentRank.objects.filter(author=author, expires_at__gt=now).values_list('rank_at', flat=True).first()
    return max((rank for rank in (active_rank, deleted_rank) if rank and now < rank + RANK_WINDOW), default=None)


def preserve_deleted_professional_rank(author, post, now):
    """Keep no content or reference; the tombstone cannot outlive the 30-day window."""
    if (author.role not in PROFESSIONAL_ROLES or _author_id(post) != author.pk
            or post.role_category not in (*PROFESSIONAL_ROLES, None, '')):
        return
    rank = post.feed_rank_at or post.created_at
    expires = rank + RANK_WINDOW
    if now >= expires:
        return
    marker, created = ProfessionalTalentRank.objects.select_for_update().get_or_create(
        author=author, defaults={'rank_at': rank, 'expires_at': expires},
    )
    if not created and marker.rank_at < rank:
        marker.rank_at, marker.expires_at = rank, expires
        marker.save(update_fields=['rank_at', 'expires_at'])
