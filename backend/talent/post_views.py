"""GM-24-Q30: one authenticated view per person, post and local calendar day."""
from django.conf import settings
from django.db import models, transaction
from django.utils import timezone


class TalentPostView(models.Model):
    post = models.ForeignKey('talent.ExplorerPost', on_delete=models.CASCADE, related_name='daily_views')
    viewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='talent_post_views')
    day = models.DateField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=['post', 'viewer', 'day'], name='talent_view_person_post_day')]


@transaction.atomic
def record_post_view(post, viewer):
    # The database uniqueness rule is the concurrency fence; the increment and
    # receipt commit together, including retries after an interrupted response.
    _, created = TalentPostView.objects.get_or_create(post=post, viewer=viewer, day=timezone.localdate())
    if created:
        type(post).objects.filter(pk=post.pk).update(view_count=models.F('view_count') + 1)
    post.refresh_from_db(fields=['view_count'])
    return post.view_count
