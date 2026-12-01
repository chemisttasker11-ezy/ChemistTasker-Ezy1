"""Chronological funding: later service can never fund an earlier obligation."""
from decimal import Decimal
from fractions import Fraction


from .leave_balance_ledger import aware_time
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint, quantity
from .leave_entitlement_models import LeaveAdvanceAgreement
from .leave_ordinary_time import accrual_evidence, exact_hours, fraction, rational, rounded
from .leave_source_state import source_state


def leave_identity(leave):
    return {'id': leave.pk, 'membership_id': leave.membership_id, 'pharmacy_id': leave.pharmacy_id,
            'leave_type': leave.leave_type, 'start_at': aware_time(leave.start_at, 'Leave start').isoformat(),
            'end_at': aware_time(leave.end_at, 'Leave end').isoformat()}


def advance_limit(leave, account):
    agreement = LeaveAdvanceAgreement.objects.filter(leave=leave, account=account).first()
    if agreement is None:
        return Decimal(0), None
    if agreement.leave_snapshot != leave_identity(leave):
        raise LeaveBalanceConflict('The signed annual-leave advance no longer matches this request.')
    return agreement.quantity, agreement.pk


def _posted_credit_at(entries, at):
    total = Decimal(0)
    reversed_ids = {entry.reverses_id for entry in entries if entry.kind == 'REVERSAL'}
    for entry in entries:
        if entry.pk in reversed_ids or entry.kind == 'REVERSAL':
            continue
        if entry.kind in {'COMMITMENT', 'TAKEN'} or (entry.kind == 'REVERSAL' and entry.reverses.kind in {'COMMITMENT', 'TAKEN'}):
            continue
        if entry.source_type == 'STANDALONE_ACCRUAL' and entry.effective_at > at:
            start = aware_time(entry.evidence['period_start'], 'Accrued start')
            if at <= start:
                continue
            exact = Fraction(0)
            for segment in entry.evidence['calculation']['segments']:
                low, high = aware_time(segment['start_at'], 'Work start'), aware_time(segment['end_at'], 'Work end')
                if at <= low:
                    continue
                credit = fraction(segment['entitlement_exact'])
                exact += credit if at >= high else credit * exact_hours(low, at) / exact_hours(low, high)
            carry = fraction(entry.evidence['rounding']['carry_before'])
            total += rounded(exact + carry)
        elif entry.effective_at <= at:
            total += entry.quantity
    return total


def funding_plan(account, *, candidate=None, requested=None):
    """Caller holds the canonical account mutex; all pending obligations recheck.

    Historical posted facts are used only from their effective time. A frozen
    progressive accrual period is apportioned from its recorded ordinary-time
    segments when a leave date falls inside it. Unposted accrual uses current
    certified terms only beyond the source cursor, and never in external mode.
    """
    source, cursor, carry = source_state(account)
    entries = list(account.entries.select_related('leave', 'reverses').order_by('pk'))
    reversed_ids = {entry.reverses_id for entry in entries if entry.kind == 'REVERSAL'}
    obligations = []
    for entry in entries:
        if entry.kind in {'COMMITMENT', 'TAKEN'} and entry.pk not in reversed_ids:
            obligations.append({'leave': entry.leave, 'quantity': -entry.quantity,
                'advance_limit': quantity(entry.evidence.get('advance_used', '0')),
                'candidate': False, 'commitment_id': entry.pk})
    agreement_id = None
    if candidate is not None:
        limit, agreement_id = advance_limit(candidate, account)
        obligations.append({'leave': candidate, 'quantity': quantity(requested),
                            'advance_limit': limit, 'candidate': True, 'commitment_id': None})
    obligations.sort(key=lambda item: (item['leave'].start_at, item['leave'].pk))
    previous_credit, running, allowed_debt = Decimal(0), Decimal(0), Decimal(0)
    previous_due = None
    points, enough, candidate_available, candidate_advance = [], True, None, Decimal(0)
    times = {aware_time(item['leave'].start_at, 'Leave commencement') for item in obligations}
    times.update(entry.effective_at for entry in entries if entry.kind not in {'COMMITMENT', 'TAKEN', 'REVERSAL'})
    horizon = max(times, default=cursor)
    forecast_trace = None
    if source.mode == 'STANDALONE' and horizon > cursor:
        _, forecast_trace = accrual_evidence(account, cursor, horizon)
    for due in sorted(times):
        if due < account.opening_as_of:
            raise LeaveBalanceConflict('The certified opening does not cover this leave date.')
        forecast = Decimal(0)
        if forecast_trace and due > cursor:
            exact = Fraction(0)
            for segment in forecast_trace['segments']:
                low, high = aware_time(segment['start_at'], 'Projected work start'), aware_time(segment['end_at'], 'Projected work end')
                if due <= low:
                    continue
                credit = fraction(segment['entitlement_exact'])
                exact += credit if due >= high else credit * exact_hours(low, due) / exact_hours(low, high)
            forecast = rounded(exact + carry)
        credit = _posted_credit_at(entries, due) + forecast
        change = credit - previous_credit
        negative_changes = sum((entry.quantity for entry in entries
            if entry.pk not in reversed_ids and entry.kind not in {'COMMITMENT', 'TAKEN', 'REVERSAL'}
            and entry.quantity < 0 and entry.effective_at <= due
            and (previous_due is None or entry.effective_at > previous_due)), Decimal(0))
        earned_since = change - negative_changes
        if earned_since > 0:
            # Accrual repays a specific advance even if a separate correction
            # shares its timestamp. Netting them must not resurrect old debt.
            allowed_debt = max(Decimal(0), allowed_debt - earned_since)
        running += change
        # Corrections cannot create a fresh borrowing allowance from an old,
        # already repaid advance. Only a specific due leave can borrow below.
        enough = enough and running >= -allowed_debt
        previous_credit = credit
        previous_due = due
        for item in [item for item in obligations if item['leave'].start_at == due]:
            available = max(running, Decimal(0))
            borrow = max(item['quantity'] - available, Decimal(0))
            valid = borrow <= item['advance_limit']
            enough = enough and valid
            if valid:
                allowed_debt += borrow
            if item['candidate']:
                candidate_available, candidate_advance = available, borrow
            running -= item['quantity']
            points.append({'leave_id': item['leave'].pk, 'due_at': due.isoformat(),
                'commitment_id': item['commitment_id'], 'requested_quantity': decimal_text(item['quantity']),
                'eligible_accrual': decimal_text(forecast), 'available_before': decimal_text(available),
                'remaining': decimal_text(running), 'advance_required': decimal_text(borrow),
                'advance_limit': decimal_text(item['advance_limit']), 'funded': valid,
                'source_revision': source.version,
                'calculation_hash': fingerprint(forecast_trace) if forecast_trace else None})
    return {'sufficient': enough, 'source_mode': source.mode, 'source_revision': source.version,
            'accrued_through': cursor.isoformat(), 'rounding_carry': rational(carry),
            'available_at_leave': decimal_text(candidate_available) if candidate_available is not None else None,
            'advance_used': decimal_text(candidate_advance), 'advance_agreement_id': agreement_id,
            'obligations': points}


def require_funded_obligations(account):
    result = funding_plan(account)
    if not result['sufficient']:
        raise LeaveBalanceConflict('The change would leave an earlier approved obligation without eligible entitlement or its signed advance.', 'LEAVE_BALANCE_INSUFFICIENT')
    return result
