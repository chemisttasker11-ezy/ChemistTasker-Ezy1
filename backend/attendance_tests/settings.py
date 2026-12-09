"""Disposable in-memory settings for attendance model foundation tests only.

These settings never import ``core.settings`` and cannot select the configured
PostgreSQL database. Tests create only their explicitly listed tables.
"""

from pathlib import Path
from django.apps import AppConfig


class AttendanceClientProfileConfig(AppConfig):
    """Load the models without production signal/service side effects."""

    name = "client_profile"
    label = "client_profile"


class AttendanceChatConfig(AppConfig):
    """Load the chat models without connecting the production signal receivers."""

    name = "chat"
    label = "chat"


class AttendanceWorkforceConfig(AppConfig):
    """Load the workforce models (timesheets, leave, roster revisions) without connecting its signal receivers."""

    name = "workforce"
    label = "workforce"


class AttendanceBillingConfig(AppConfig):
    """Use real settlement models without connecting external billing signals."""

    name = "billing"
    label = "billing"


class AttendanceRewardsConfig(AppConfig):
    """Load the rewards models without connecting the production signal receivers."""

    name = "rewards"
    label = "rewards"

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = "attendance-tests-only-never-production"
DEBUG = False
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "users.User"
ROOT_URLCONF = "attendance_tests.urls"
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "users.apps.UsersConfig",
    "worker_finance.apps.WorkerFinanceConfig",
    "shifts.apps.ShiftsConfig",
    "memberships.apps.MembershipsConfig",
    "attendance_tests.settings.AttendanceClientProfileConfig",
    "attendance.apps.AttendanceConfig",
    "invoicing.apps.InvoicingConfig",
    "pharmacy_hub.apps.PharmacyHubConfig",
    "attendance_tests.settings.AttendanceChatConfig",
    "notifications.apps.NotificationsConfig",
    "team_calendar.apps.TeamCalendarConfig",
    "talent.apps.TalentConfig",
    "ratings.apps.RatingsConfig",
    "attendance_tests.settings.AttendanceRewardsConfig",
    "attendance_tests.settings.AttendanceWorkforceConfig",
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

CACHES = {
    "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "attendance-tests"},
    "security": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "attendance-tests"},
}

# This module is opt-in and never invokes migrate. Disabling the unavailable
# legacy graphs makes that boundary explicit; the tests create selected tables
# directly with schema_editor and drop them after the suite.
MIGRATION_MODULES = {
    "users": None,
    "client_profile": None,
    "attendance": None,
    "invoicing": None,
    "pharmacy_hub": None,
    "chat": None,
    "notifications": None,
    "team_calendar": None,
    "talent": None,
    "ratings": None,
    "rewards": None,
    "workforce": None,
    "worker_finance": None,
    "shifts": None,
    "memberships": None,
    "billing": None,
}

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
FRONTEND_BASE_URL = "http://localhost:3000"
