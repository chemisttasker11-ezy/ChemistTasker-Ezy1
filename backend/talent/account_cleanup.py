"""Talent-owned cleanup for account deletion and newcomer conversion."""
from django.db.models import Q
from talent.models import (AvailabilityOfflineChange, AvailabilityReview, ExplorerPost,
                           PersonalCalendarConnection, PharmacyUnavailability, PitchCreateRequest, ProfessionalTalentRank,
                           SavedProfessionalContact, UserAvailability)


def delete_user_posts(user):
    AvailabilityOfflineChange.objects.filter(user=user).delete()
    PitchCreateRequest.objects.filter(author=user).delete()
    ProfessionalTalentRank.objects.filter(author=user).delete()
    return ExplorerPost.objects.filter(Q(author_user=user) | Q(explorer_profile__user=user)).delete()


def remove_newcomer_posts(user):
    selection = (Q(explorer_profile__user=user)
                 | Q(author_user=user, role_category__in=('EXPLORER', ''))
                 | Q(author_user=user, role_category__isnull=True))
    return ExplorerPost.objects.filter(selection).delete()


def erase_private_account_data(user):
    """Own schedules, device-calendar intervals and bookmarks are not payroll."""
    for model in (UserAvailability, PharmacyUnavailability, SavedProfessionalContact,
                  AvailabilityReview, PersonalCalendarConnection):
        model.objects.filter(user_id=user.pk).delete()
    delete_user_posts(user)
