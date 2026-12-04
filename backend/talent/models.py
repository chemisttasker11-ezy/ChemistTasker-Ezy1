"""Talent board: explorer/availability posts with reactions, and users' own availability slots."""
from django.db import models
from django.conf import settings
from datetime import date, timedelta
from calendar import monthrange
from django.utils import timezone
from talent.post_views import TalentPostView  # model discovery; domain-owned implementation


def explorer_post_upload_path(instance, filename):
    """
    Legacy upload path kept for historical migrations (e.g. 0002_initial).
    Do not remove unless those migrations are rewritten.
    """
    post_id = getattr(instance, "post_id", "unknown")
    return f"explorer_posts/{post_id}/{filename}"


class ExplorerPost(models.Model):
    ROLE_CATEGORY_CHOICES = [
        ("EXPLORER", "New to pharmacy"),
        ("PHARMACIST", "Pharmacist"),
        ("OTHER_STAFF", "Pharmacy team"),
    ]
    WORK_TYPE_CHOICES = [
        ("FULL_TIME", "Full Time"),
        ("PART_TIME", "Part Time"),
        ("CASUAL", "Casual"),
    ]
    AVAILABILITY_MODE_CHOICES = [
        ("FULL_TIME_NOTICE", "Full Time Notice"),
        ("PART_TIME_DAYS", "Part Time Days"),
        ("CASUAL_CALENDAR", "Casual/Locum Calendar"),
    ]
    POST_KIND_CHOICES = [
        ("FULL_TIME_APPLICATION", "Full Time Application"),
        ("AVAILABILITY", "Availability Post"),
    ]

    explorer_profile = models.ForeignKey(
        'client_profile.ExplorerOnboarding',
        on_delete=models.CASCADE,
        related_name='posts',
        null=True,
        blank=True,
    )
    author_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="talent_posts",
        null=True,
        blank=True,
    )
    headline    = models.CharField(max_length=255)
    body        = models.TextField(blank=True)

    # Talent board fields (used across Explorer/Pharmacist/Other Staff)
    role_category = models.CharField(max_length=20, choices=ROLE_CATEGORY_CHOICES, blank=True, null=True)
    role_title = models.CharField(max_length=120, blank=True, null=True)
    work_types = models.JSONField(default=list, blank=True)  # multi-select support
    post_kind = models.CharField(max_length=30, choices=POST_KIND_CHOICES, default="AVAILABILITY")
    coverage_radius_km = models.PositiveSmallIntegerField(blank=True, null=True)
    open_to_travel = models.BooleanField(default=False)
    availability_mode = models.CharField(max_length=30, choices=AVAILABILITY_MODE_CHOICES, blank=True, null=True)
    availability_summary = models.CharField(max_length=255, blank=True, null=True)
    availability_days = models.JSONField(default=list, blank=True)
    availability_notice = models.CharField(max_length=50, blank=True, null=True)
    location_suburb = models.CharField(max_length=100, blank=True, null=True)
    location_state = models.CharField(max_length=50, blank=True, null=True)
    location_postcode = models.CharField(max_length=10, blank=True, null=True)
    skills = models.JSONField(default=list, blank=True)
    software = models.JSONField(default=list, blank=True)
    reference_code = models.CharField(max_length=20, unique=True, blank=True, null=True)
    is_anonymous = models.BooleanField(default=True)

    # Denormalized counters (kept in sync in views)
    view_count  = models.PositiveIntegerField(default=0)
    like_count  = models.PositiveIntegerField(default=0)
    reply_count = models.PositiveIntegerField(default=0)  # future-ready (comments)
    created_at  = models.DateTimeField(auto_now_add=True)
    updated_at  = models.DateTimeField(auto_now=True)
    # Professional replacements may inherit an older feed position without
    # changing when this particular card was created or expires.
    feed_rank_at = models.DateTimeField(blank=True, null=True)
    # Explicit renewal clock; edits and engagement counters never reset it.
    renewed_at = models.DateTimeField(blank=True, null=True)
    # A separate confirmation clock for undated availability (not pitch renewal).
    availability_confirmed_at = models.DateTimeField(blank=True, null=True)

    # Taken down by a moderator after a report (Moderation tab, Talent board area); hidden from every feed.
    hidden_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        indexes = [
            models.Index(fields=['-created_at']),
            models.Index(fields=['explorer_profile', '-created_at']),
        ]

    def __str__(self):
        if self.author_user:
            return f"{self.headline} - {self.author_user.get_full_name()}"
        if self.explorer_profile and getattr(self.explorer_profile, "user", None):
            return f"{self.headline} - {self.explorer_profile.user.get_full_name()}"
        return self.headline

    def parsed_availability_dates(self):
        dates = []
        for entry in self.availability_days or []:
            raw_date = None
            if isinstance(entry, str):
                raw_date = entry
            elif isinstance(entry, dict):
                raw_date = entry.get("date")
            if not raw_date:
                continue
            try:
                dates.append(date.fromisoformat(str(raw_date)))
            except (TypeError, ValueError):
                continue
        return dates

    def latest_availability_date(self):
        dates = self.parsed_availability_dates()
        if not dates:
            return None
        return max(dates)

    @property
    def expires_at(self):
        return (self.renewed_at or self.created_at) + timedelta(days=30)

    @property
    def is_undated_availability(self):
        return self.post_kind == "AVAILABILITY" and not self.parsed_availability_dates()

    @property
    def availability_confirmation_due_at(self):
        if not self.is_undated_availability:
            return None
        baseline = self.availability_confirmed_at or self.created_at
        # Two calendar months, clamped at the end of shorter months.
        year, month_index = divmod(baseline.year * 12 + baseline.month - 1 + 2, 12)
        month = month_index + 1
        return baseline.replace(year=year, month=month,
                                day=min(baseline.day, monthrange(year, month)[1]))

    @property
    def availability_expires_at(self):
        due = self.availability_confirmation_due_at
        return due + timedelta(days=7) if due else None

    def is_talent_board_visible(self, today=None, *, now=None):
        now = now if now is not None else timezone.now()
        if self.hidden_at or self.expires_at <= now:
            return False
        if self.post_kind == "FULL_TIME_APPLICATION":
            return True
        latest_date = self.latest_availability_date()
        if latest_date is None:
            expiry = self.availability_expires_at
            return expiry is None or expiry > now
        return latest_date >= (today or timezone.localdate())


class ProfessionalTalentRank(models.Model):
    """Short-lived feed ordering metadata, never a copy of a deleted card."""

    author = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True)
    rank_at = models.DateTimeField()
    expires_at = models.DateTimeField(db_index=True)


class PitchCreateRequest(models.Model):
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    operation = models.CharField(max_length=32, default='talent.pitch.create')
    key = models.UUIDField()
    fingerprint = models.CharField(max_length=64)
    fingerprint_version = models.PositiveSmallIntegerField(default=1)
    post = models.ForeignKey(ExplorerPost, null=True, on_delete=models.SET_NULL)
    original_post_id = models.PositiveBigIntegerField(null=True)
    response_status = models.PositiveSmallIntegerField(default=201)
    response_body = models.JSONField(null=True)
    response_headers = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now)
    replay_expires_at = models.DateTimeField(db_index=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['author', 'operation', 'key'], name='talent_pitch_request_unique')]


class ExplorerPostReaction(models.Model):
    """
    Simple 'like' for now (one per user per post).
    Extend later for emojis by adding a 'type' field.
    """
    post   = models.ForeignKey(ExplorerPost, on_delete=models.CASCADE, related_name='reactions')
    user   = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='explorer_post_reactions')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [('post', 'user')]
        indexes = [
            models.Index(fields=['post']),
            models.Index(fields=['user']),
        ]

    def __str__(self):
        return f"❤️ u#{self.user_id} → p#{self.post_id}"


class UserAvailability(models.Model):
    """
    Timeslot model representing when a user is available to work.
    """
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='user_availabilities'
    )
    date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    is_all_day = models.BooleanField(default=False)
    is_unavailable = models.BooleanField(default=False, help_text='A whole date off overrides saved regular availability.')
    is_recurring = models.BooleanField(default=False)
    recurring_days = models.JSONField(default=list, blank=True)  # list of ints [0=Sun..6=Sat]
    recurring_end_date = models.DateField(null=True, blank=True)
    notify_new_shifts = models.BooleanField(
        default=False,
        help_text="Notify this user when a public shift matches this availability."
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        constraints = [
            models.UniqueConstraint(fields=('user', 'date'), condition=models.Q(is_unavailable=True), name='talent_unique_user_date_off'),
            models.CheckConstraint(condition=(models.Q(is_unavailable=False) | models.Q(is_all_day=True,
                is_recurring=False, notify_new_shifts=False, recurring_days=[], recurring_end_date__isnull=True)),
                name='talent_date_off_is_whole_date'),
        ]
        indexes = [
            models.Index(fields=['user']),
        ]

    def __str__(self):
        if self.is_unavailable:
            return f"{self.user.username} unavailable on {self.date}"
        times = "All Day" if self.is_all_day else f"{self.start_time}-{self.end_time}"
        return f"{self.user.username} available {times} on {self.date}"


class PharmacyUnavailability(models.Model):
    """An own-team planning preference, separate from leave and public availability."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.CASCADE)
    date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    is_all_day = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['date', 'start_time', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'pharmacy', 'date', 'start_time', 'end_time', 'is_all_day'],
                name='talent_pharmacy_unavailable_unique',
            ),
        ]
        indexes = [
            models.Index(fields=['pharmacy', 'user', 'date'], name='talent_unavailable_scope_date'),
        ]


class SavedProfessionalContact(models.Model):
    """Private account-scoped bookmark of a public talent/org identity; never a membership."""
    class Kind(models.TextChoices):
        WORKER_LISTING = "WORKER_LISTING", "Worker listing"
        ORGANIZATION = "ORGANIZATION", "Organisation"
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_professional_contacts")
    kind = models.CharField(max_length=24, choices=Kind.choices)
    reference = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "kind", "reference"], name="talent_saved_contact_unique")]
        indexes = [models.Index(fields=["user", "-created_at"], name="talent_saved_contact_user_date")]


class AvailabilityOfflineChange(models.Model):
    """Permanent replay key; response contains only identifiers, never the private notes."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    request_id = models.UUIDField()
    fingerprint = models.CharField(max_length=64)
    result = models.JSONField()
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=['user', 'request_id'], name='talent_offline_change_user_key',
        )]


class AvailabilityReview(models.Model):
    """Private review metadata; never changes a schedule or an Explorer post."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    version = models.PositiveIntegerField(default=0)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_fingerprint = models.CharField(max_length=64, blank=True)
    last_changed_at = models.DateTimeField(null=True, blank=True)
    remind_at = models.DateTimeField(null=True, blank=True, db_index=True)
    reminder_sent_at = models.DateTimeField(null=True, blank=True)
    last_request_id = models.UUIDField(null=True, blank=True)
    last_request_fingerprint = models.CharField(max_length=64, blank=True)

# Kept in a bounded module while registered under the canonical talent owner.
from talent.personal_calendar_models import PersonalCalendarConnection, PersonalCalendarBusyInterval  # noqa: E402,F401
