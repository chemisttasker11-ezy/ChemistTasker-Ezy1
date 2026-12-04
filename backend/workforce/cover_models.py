"""Durable provenance linking a roster gap to the same posted occurrence."""
from django.conf import settings
from django.db import models


class RosterCoverVacancy(models.Model):
    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Open'
        FILLED = 'FILLED', 'Filled'

    original_assignment = models.OneToOneField(
        'client_profile.ShiftSlotAssignment', on_delete=models.PROTECT, related_name='cover_vacancy',
    )
    shift = models.ForeignKey('client_profile.Shift', on_delete=models.PROTECT, related_name='roster_cover_vacancies')
    slot = models.ForeignKey('client_profile.ShiftSlot', on_delete=models.PROTECT, related_name='roster_cover_vacancies')
    work_date = models.DateField()
    leave = models.ForeignKey('workforce.WorkforceLeaveRequest', on_delete=models.PROTECT, null=True, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    audience = models.CharField(max_length=20, default='FULL_PART_TIME')
    original_terms = models.JSONField(default=dict)
    opened_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    opened_at = models.DateTimeField(auto_now_add=True)
    filled_assignment = models.OneToOneField(
        'client_profile.ShiftSlotAssignment', on_delete=models.SET_NULL,
        null=True, blank=True, related_name='filled_roster_vacancy',
    )
    filled_at = models.DateTimeField(null=True, blank=True)
    filled_terms = models.JSONField(default=dict)

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=('slot', 'work_date'), condition=models.Q(status='OPEN'), name='unique_open_roster_cover',
        )]
