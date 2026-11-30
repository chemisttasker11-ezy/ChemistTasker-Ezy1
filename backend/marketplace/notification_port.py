"""Transaction-owned marketplace receipts, bound at application composition."""
from collections.abc import Callable, Iterable


_record: Callable | None = None


def configure_marketplace_notifications(record: Callable) -> None:
    if not callable(record):
        raise ValueError('A marketplace notification recorder is required')
    global _record
    _record = record


def record_marketplace_update(
    *, event_type: str, target_type: str, target_id: int | str,
    version: int | str, recipient_ids: Iterable[int | None] | None = None,
    previous_circle: str | None = None,
) -> int:
    """Record within the source transaction; explicit empty recipients never fan out."""
    if _record is None:
        raise RuntimeError('Marketplace notification composition is unavailable')
    return _record(event_type=event_type, target_type=target_type, target_id=target_id,
                   version=version, recipient_ids=recipient_ids, previous_circle=previous_circle)
