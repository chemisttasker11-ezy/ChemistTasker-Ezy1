"""Disposable local browser acceptance settings; never reads the local env file."""
import os
from pathlib import Path

if os.environ.get("APP_ENV") != "test" or not os.environ.get("E2E_TEST_ROOT"):
    raise RuntimeError("E2E acceptance requires APP_ENV=test and an isolated E2E_TEST_ROOT")

from .contract_test_settings import *  # noqa: E402,F403

_root = Path(os.environ["E2E_TEST_ROOT"]).resolve()
if _root.parent.name != "authenticated" or _root.parent.parent.name != ".e2e":
    raise RuntimeError("Acceptance database must be inside .e2e/authenticated/<run>")
DEBUG = True
ALLOWED_HOSTS = ["127.0.0.1", "localhost", "testserver"]
DATABASES = {"default": {
    "ENGINE": "django.db.backends.sqlite3", "NAME": str(_root / "database.sqlite3"),
    # Disposable data only: avoid durable journal writes through a Docker Desktop bind mount.
    "OPTIONS": {
        "init_command": "PRAGMA journal_mode=MEMORY; PRAGMA synchronous=OFF;",
        # Serialize test writes before they read so concurrent browser requests can wait.
        "transaction_mode": "IMMEDIATE",
    },
}}
CSRF_TRUSTED_ORIGINS = os.environ["E2E_TEST_ORIGINS"].split(",")
CORS_ALLOWED_ORIGINS = CSRF_TRUSTED_ORIGINS
JWT_COOKIE_SECURE = SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = False
JWT_COOKIE_SAMESITE = "Lax"
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"
MEDIA_ROOT = str(_root / "media")

# The private signed-mail fixture binds its rendering origin within its own call.
E2E_REFEREE_ACCEPTANCE = os.environ.get('E2E_SEEDED_REFEREES') == '1'

# Explicitly selected only by the disposable seeded browser runner. Application
# defaults and all ethical marketplace gates retain their normal values.
E2E_MARKETPLACE_ACCEPTANCE = os.environ.get('E2E_SEEDED_MARKETPLACE') == '1'
if E2E_MARKETPLACE_ACCEPTANCE:
    MARKETPLACE_READ_ENABLED = MARKETPLACE_ALL_WRITES_ENABLED = True
    MARKETPLACE_NEW_LISTINGS_ENABLED = MARKETPLACE_CONTACT_ENABLED = MARKETPLACE_NEW_COMMITMENTS_ENABLED = True

E2E_RATINGS_ACCEPTANCE = os.environ.get('E2E_SEEDED_RATINGS') == '1'
