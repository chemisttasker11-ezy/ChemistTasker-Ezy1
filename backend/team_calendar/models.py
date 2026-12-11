"""Team calendar: pharmacy/organization calendar events and assignable, completable work notes."""
from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError


class CalendarChange(models.Model):
    """Append-only application history that survives deletion of a calendar item."""
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.SET_NULL, null=True, related_name='+')
    organization = models.ForeignKey('client_profile.Organization', on_delete=models.SET_NULL, null=True, related_name='+')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='+')
    actor_reference = models.PositiveBigIntegerField(null=True)
    entity_type = models.CharField(max_length=20)
    entity_id = models.PositiveBigIntegerField()
    action = models.CharField(max_length=24)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['pharmacy', '-id'], name='calendar_change_pharmacy'),
                   models.Index(fields=['organization', '-id'], name='calendar_change_org')]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Calendar history cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Calendar history cannot be deleted through item editing.')


class CalendarEvent(models.Model):
    """
    Calendar events for pharmacies/organizations.
    Supports manual events, auto-generated birthdays, and shift-linked events.
    """
    class Source(models.TextChoices):
        MANUAL = 'manual', 'Manual'
        BIRTHDAY = 'birthday', 'Birthday'
        SHIFT = 'shift', 'Shift'
        ORG_EVENT = 'org_event', 'Organization Event'

    pharmacy = models.ForeignKey(
        'client_profile.Pharmacy',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='calendar_events',
    )
    organization = models.ForeignKey(
        'client_profile.Organization',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='calendar_events',
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    date = models.DateField(db_index=True)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    all_day = models.BooleanField(default=True)
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.MANUAL)
    recurrence = models.JSONField(null=True, blank=True, help_text="Recurrence rule: {'freq': 'DAILY|WEEKLY|MONTHLY', 'interval': int, 'until_date': 'YYYY-MM-DD', 'byweekday': [0-6]}")
    
    # For birthday idempotency: link to the membership whose birthday this represents
    source_membership = models.ForeignKey(
        'client_profile.Membership',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='birthday_events',
        help_text="For birthday events: the membership whose DOB generated this event"
    )
    
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_calendar_events',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['pharmacy', 'date']),
            models.Index(fields=['organization', 'date']),
            models.Index(fields=['source', 'date']),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['source_membership', 'date', 'source'],
                name='unique_birthday_event',
                condition=models.Q(source='birthday'),
            ),
        ]

    def __str__(self):
        return f"CalendarEvent#{self.pk} '{self.title}' on {self.date}"


class WorkNote(models.Model):
    """
    Work notes/tasks that can be assigned to staff for a specific date.
    """
    class Status(models.TextChoices):
        OPEN = 'open', 'Open'
        IN_PROGRESS = 'in_progress', 'In Progress'
        DONE = 'done', 'Done'

    pharmacy = models.ForeignKey(
        'client_profile.Pharmacy',
        on_delete=models.CASCADE,
        related_name='work_notes',
    )
    date = models.DateField(db_index=True)
    title = models.CharField(max_length=255)
    body = models.TextField(blank=True)
    due_time = models.TimeField(null=True, blank=True)
    requires_on_duty_pharmacist = models.BooleanField(default=False)
    planner_managed = models.BooleanField(default=False)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    
    # Notification settings
    notify_on_shift_start = models.BooleanField(
        default=False,
        help_text="Send notification when assigned staff's shift starts"
    )

    # Recurrence rule similar to CalendarEvent.recurrence
    recurrence = models.JSONField(
        null=True,
        blank=True,
        help_text="Recurrence rule: {'freq': 'DAILY|WEEKLY|MONTHLY', 'interval': int, 'until_date': 'YYYY-MM-DD', 'byweekday': [0-6]}"
    )
    
    # General note (tags all staff)
    is_general = models.BooleanField(
        default=False,
        help_text="If true, this note applies to all pharmacy staff"
    )
    
    signed_off_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='signed_off_work_notes',
    )
    signed_off_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_work_notes',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['pharmacy', 'date']),
            models.Index(fields=['pharmacy', 'status']),
            models.Index(fields=['date', 'notify_on_shift_start']),
        ]
        ordering = ['-date', '-created_at']

    def __str__(self):
        return f"WorkNote#{self.pk} '{self.title}' for {self.pharmacy_id} on {self.date}"


class WorkNoteAssignee(models.Model):
    """
    Links work notes to specific staff members via their Membership.
    Using Membership (not User) ensures tenant isolation.
    """
    work_note = models.ForeignKey(
        WorkNote,
        on_delete=models.CASCADE,
        related_name='assignees',
    )
    membership = models.ForeignKey(
        'client_profile.Membership',
        on_delete=models.CASCADE,
        related_name='assigned_work_notes',
    )
    notified_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="When shift-start notification was sent"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('work_note', 'membership')
        indexes = [
            models.Index(fields=['membership']),
            models.Index(fields=['work_note']),
        ]

    def __str__(self):
        return f"WorkNoteAssignee#{self.pk} note={self.work_note_id} membership={self.membership_id}"


class WorkNoteCompletion(models.Model):
    """
    Per-user completion for a specific work note occurrence date.
    """
    work_note = models.ForeignKey(
        WorkNote,
        on_delete=models.CASCADE,
        related_name="completions",
    )
    membership = models.ForeignKey(
        "client_profile.Membership",
        on_delete=models.CASCADE,
        related_name="work_note_completions",
    )
    occurrence_date = models.DateField(db_index=True)
    completed_at = models.DateTimeField(auto_now_add=True)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="completed_work_notes",
    )

    class Meta:
        unique_together = ("work_note", "membership", "occurrence_date")
        indexes = [
            models.Index(fields=["work_note", "occurrence_date"]),
            models.Index(fields=["membership", "occurrence_date"]),
        ]

    def __str__(self):
        return (
            f"WorkNoteCompletion#{self.pk} note={self.work_note_id} "
            f"membership={self.membership_id} date={self.occurrence_date}"
        )


class CalendarWorkDraft(models.Model):
    """Private manager preparation. Staff execution starts at WorkNote creation."""

    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.CASCADE)
    date = models.DateField()
    title = models.CharField(max_length=255)
    body = models.TextField(blank=True)
    assignee_ids = models.JSONField(default=list, blank=True)
    checklist = models.JSONField(default=list, blank=True)
    recurrence = models.JSONField(null=True, blank=True)
    due_time = models.TimeField(null=True, blank=True)
    notify_on_shift_start = models.BooleanField(default=False)
    requires_on_duty_pharmacist = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=1)
    # Keep the receipt even if the published note is subsequently deleted.
    published_note_id = models.PositiveBigIntegerField(null=True, editable=False)
    copied_from_note_id = models.PositiveBigIntegerField(null=True, editable=False)
    copied_to_date = models.DateField(null=True, editable=False)

    class Meta:
        indexes = [models.Index(fields=['pharmacy', 'date', 'published_note_id'], name='calendar_draft_scope_idx')]
        constraints = [models.UniqueConstraint(fields=['pharmacy', 'copied_from_note_id', 'copied_to_date'],
                                               name='calendar_draft_unique_copy')]


class CalendarWorkOccurrenceOverride(models.Model):
    """Immutable receipt when a recurring work note is replaced on one date."""

    series = models.ForeignKey(WorkNote, on_delete=models.CASCADE, related_name='occurrence_overrides')
    date = models.DateField()
    assignee_ids = models.JSONField(default=list)
    replacement_note_id = models.PositiveBigIntegerField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=['series', 'date'], name='calendar_occurrence_unique_override')]


class CalendarTaskStarter(models.Model):
    """Reusable manager-owned work-note starter for one pharmacy."""

    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.CASCADE)
    title = models.CharField(max_length=255)
    body = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['pharmacy', 'title'], name='calendar_starter_unique_title')]
        ordering = ['title', 'pk']


class WorkNoteChecklistItem(models.Model):
    """One tickable line of a work note checklist, created by planner publication or managers."""

    work_note = models.ForeignKey(WorkNote, on_delete=models.CASCADE, related_name='checklist_items')
    label = models.CharField(max_length=200)
    ordering = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['ordering', 'pk']

    def __str__(self):
        return f"ChecklistItem#{self.pk} note={self.work_note_id} '{self.label}'"


class WorkNoteChecklistCompletion(models.Model):
    """Per-user completion of one checklist line for a specific occurrence date."""

    item = models.ForeignKey(WorkNoteChecklistItem, on_delete=models.CASCADE, related_name='completions')
    membership = models.ForeignKey('client_profile.Membership', on_delete=models.CASCADE,
                                   related_name='work_note_checklist_completions')
    occurrence_date = models.DateField(db_index=True)
    completed_at = models.DateTimeField(auto_now_add=True)
    completed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                     null=True, blank=True, related_name='completed_checklist_items')

    class Meta:
        unique_together = ('item', 'membership', 'occurrence_date')
        indexes = [models.Index(fields=['item', 'occurrence_date']),
                   models.Index(fields=['membership', 'occurrence_date'])]


class PharmacyTarget(models.Model):
    """A pharmacy-wide measure, independent of work notes and Calendar events."""

    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.CASCADE)
    title = models.CharField(max_length=100)
    preset = models.CharField(max_length=30, blank=True)
    unit = models.CharField(max_length=10)
    goal = models.DecimalField(max_digits=12, decimal_places=2)
    period = models.CharField(max_length=10)
    starts_on = models.DateField()
    ends_on = models.DateField(null=True, blank=True)
    repeats = models.BooleanField(default=False)
    roles = models.JSONField(default=list, blank=True)
    managed_only = models.BooleanField(default=False)
    cohort_id = models.UUIDField(null=True, blank=True, editable=False)
    paused_at = models.DateTimeField(null=True, blank=True)
    ended_on = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                                   related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['pharmacy', 'starts_on'], name='calendar_target_pharm_idx')]
        constraints = [models.CheckConstraint(condition=models.Q(goal__gt=0), name='calendar_target_positive')]


class PharmacyTargetRevision(models.Model):
    """Append-only management audit; goal dates identify pharmacy-local periods."""

    target = models.ForeignKey(PharmacyTarget, on_delete=models.CASCADE, related_name='revisions')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    action = models.CharField(max_length=8)
    effective_on = models.DateField()
    previous_goal = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    goal = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['target', 'effective_on'], name='calendar_kpi_revision_idx')]


class PharmacyTargetEntry(models.Model):
    """Immutable contribution; a correction voids an entry without erasing it."""

    target = models.ForeignKey(PharmacyTarget, on_delete=models.CASCADE, related_name='entries')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                              related_name='+')
    request_id = models.UUIDField()
    period_start = models.DateField()
    value = models.DecimalField(max_digits=12, decimal_places=2)
    recorded_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                  related_name='+')

    class Meta:
        indexes = [models.Index(fields=['target', 'period_start'], name='calendar_target_entry_idx')]
        constraints = [
            models.UniqueConstraint(fields=['target', 'request_id'], name='calendar_target_entry_retry'),
            models.CheckConstraint(condition=models.Q(value__gt=0), name='calendar_target_entry_positive'),
        ]
