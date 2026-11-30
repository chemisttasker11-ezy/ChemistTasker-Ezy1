"""Read-only own-work projection supplied by workforce at composition time."""
from django.core.exceptions import ImproperlyConfigured

_reader = None


def configure_personal_work_calendar(reader):
    global _reader
    _reader = reader


def personal_work_calendar(user, start, end):
    if _reader is None:
        raise ImproperlyConfigured('Own-work calendar reader is not configured.')
    return _reader(user, start, end)
