"""One durable, app-only receipt for each committed Pills ledger movement."""
from notifications.alerts import emit_alert
from rewards.models import PillLedgerEntry


KIND = 'pill_balance_changed'
PATH = '/dashboard/rewards/pills'


def record_pill_movement(ledger):
    emit_alert(event_key=f'pills:{ledger.pk}', kind=KIND,
               recipient_ids=[ledger.user_id], action_url=PATH)


def _ledger(kind, event_key, user_id):
    parts = event_key.split(':')
    if (kind != KIND or len(parts) != 2 or parts[0] != 'pills'
            or not parts[1].isascii() or not parts[1].isdecimal()):
        return None
    ledger = PillLedgerEntry.objects.filter(pk=parts[1], user_id=user_id, user__is_active=True).first()
    return ledger if ledger and event_key == f'pills:{ledger.pk}' else None


def pill_alert_content(*, kind, event_key, user_id):
    ledger = _ledger(kind, event_key, user_id)
    if ledger is None:
        return None
    movement = f'{ledger.delta} Pills added' if ledger.delta > 0 else f'{-ledger.delta} Pills spent'
    if ledger.entry_type == PillLedgerEntry.EntryType.REVERSAL:
        movement = f'{abs(ledger.delta)} Pills returned' if ledger.delta > 0 else f'{abs(ledger.delta)} Pills reversed'
    elif ledger.entry_type == PillLedgerEntry.EntryType.ADJUSTMENT:
        movement = f'Your Pills balance changed by {ledger.delta:+d}'
    return f'{movement}. Your balance after this transaction was {ledger.balance_after} Pills. Open your Pills history for details.'


def authorize_pill_alert(event):
    return (event.action_url == PATH and _ledger(event.kind, event.event_key, event.user_id) is not None)
