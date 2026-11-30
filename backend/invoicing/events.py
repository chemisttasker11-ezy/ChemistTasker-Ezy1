"""Invoice-owned durable status transitions consumed by installed adapters."""
from django.dispatch import Signal


payment_status_changed = Signal()
