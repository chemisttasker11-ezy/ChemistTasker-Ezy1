"""GM17-Q15: platform support decisions, not payment execution or settlement."""
import json
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connections, models, transaction
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Cast, Length, RowNumber, Substr
from django.utils.crypto import constant_time_compare, salted_hmac

from billing.models import BookingCancellationRefund, PostingPublicationRefund, ShiftPayment
from billing.payment_events import BOOKING_REFUND_FAILED
from shifts.support_deadlines import first_review_deadline
from support.admin_history import model_version, require_admin_permission
from support.domain_history import record_domain_action
from support.models import DomainAction

DECISION_CHOICES = (
    ('REFUND', 'Refund'),
    ('RETRY', 'Retry'),
    ('MANUAL_RESOLUTION', 'Manual resolution'),
)
_DECISIONS = frozenset(key for key, _ in DECISION_CHOICES)
_OPERATION = 'record_payment_reconciliation_decision'
_TARGET = 'billing.ShiftPayment'
_HISTORY_LIMIT = 5
_VIEW_PERMISSION = 'billing.view_shiftpayment'
_CHANGE_PERMISSION = 'billing.change_shiftpayment'
_SOURCE_LABELS = dict(ShiftPayment.PAYMENT_TYPE_CHOICES)
# Do not project unrecognized internal/provider content into the support queue.
_REASON_LABELS = {
    'paid_work_unavailable': 'Paid work unavailable',
    'locked_payroll_period': 'Payroll period locked',
    'deleted_shift': 'Shift unavailable',
    'payment_deadline_passed': 'Payment arrived after the deadline',
    'duplicate_paid_checkout_intent': 'Multiple payments for the same booking',
    'checkout_actor_no_longer_authorized': 'Booking authority changed',
    'invalid_checkout_identity': 'Booking identity could not be matched',
    'checkout_amount_mismatch': 'Payment amount could not be matched',
    'checkout_metadata_mismatch': 'Payment details could not be matched',
    BOOKING_REFUND_FAILED: 'Booking refund failed',
    'POSTING_PAID_AFTER_CONFIRMED_EXPIRY': 'Posting payment arrived after expiry',
    'POSTING_MULTIPLE_PAYMENTS': 'Multiple posting payments',
    'POSTING_REFUND_POLICY_REVIEW': 'Posting refund requires review',
}
_REFUND_FLAGS = ('_support_refund_confirmed', '_support_refund_submitted', '_support_refund_review')
_UNCERTAIN_PAYMENT_REASONS = frozenset({
    'invalid_checkout_identity', 'checkout_amount_mismatch', 'checkout_metadata_mismatch',
    'duplicate_paid_checkout_intent', 'POSTING_MULTIPLE_PAYMENTS', 'POSTING_REFUND_POLICY_REVIEW',
})


@dataclass(frozen=True)
class DecisionHistory:
    decision: str
    actor_reference: str
    occurred_at: datetime


@dataclass(frozen=True)
class DecisionDetails:
    source: str
    source_code: str
    reason: str
    state: str
    refund_state: str | None
    allowed_decisions: tuple[tuple[str, str], ...]
    can_record: bool
    version: str
    opened_at: datetime | None
    deadline: datetime | None
    decision: str | None
    history: tuple[DecisionHistory, ...]


def require_payment_queue_access(request, *, write=False):
    # Do not rely on the admin wrapper alone: actions may be reused by another
    # adapter. Verify this session's OTP plus the persisted platform permission.
    verified = getattr(getattr(request, 'user', None), 'is_verified', None)
    if not callable(verified) or not verified():
        raise PermissionDenied('Platform support requires a verified administrator session.')
    actor = require_admin_permission(request, _VIEW_PERMISSION)
    if write:
        actor = require_admin_permission(request, _CHANGE_PERMISSION)
    return actor


def _with_refund_flags(query):
    cancellation = BookingCancellationRefund.objects.filter(checkout__payment_id=models.OuterRef('pk'))
    posting = PostingPublicationRefund.objects.filter(purchase__payment_id=models.OuterRef('pk'))
    return query.annotate(
        _support_refund_confirmed=(
            models.Exists(cancellation.filter(state=BookingCancellationRefund.State.SUCCEEDED))
            | models.Exists(posting.filter(state=PostingPublicationRefund.State.SUCCEEDED))
        ),
        _support_refund_submitted=(
            models.Exists(cancellation.filter(state=BookingCancellationRefund.State.SUBMITTED))
            | models.Exists(posting.filter(state=PostingPublicationRefund.State.SUBMITTED))
        ),
        _support_refund_review=(
            models.Exists(cancellation.filter(state__in=(
                BookingCancellationRefund.State.PREPARED, BookingCancellationRefund.State.UNKNOWN,
                BookingCancellationRefund.State.REVIEW)))
            | models.Exists(posting.filter(state__in=(
                PostingPublicationRefund.State.PREPARED, PostingPublicationRefund.State.UNKNOWN,
                PostingPublicationRefund.State.REVIEW)))
        ),
    )


def _episode_timestamp(payment):
    opened_at = payment.reconciliation_opened_at
    return opened_at.astimezone(timezone.utc).isoformat(sep=' ') if opened_at else None


def _annotate_current_decision(query):
    actions = _actions().filter(
        target_reference=Cast(models.OuterRef('pk'), models.CharField()),
    ).annotate(_opened=KeyTextTransform('support_first_review_opened_at', 'after'))
    if connections[query.db].vendor == 'sqlite':
        # Django's SQLite timestamps are UTC text with optional full-width
        # microseconds. Strip the stored UTC suffix without precision loss.
        matched = actions.annotate(_comparable=Substr('_opened', 1, Length('_opened') - 6)).filter(
            _comparable=Cast(models.OuterRef('reconciliation_opened_at'), models.CharField()),
        )
    else:
        matched = actions.annotate(_comparable=Cast('_opened', models.DateTimeField())).filter(
            _comparable=models.OuterRef('reconciliation_opened_at'),
        )
    return query.annotate(_support_decision_recorded=models.Case(
        models.When(reconciliation_opened_at__isnull=True, then=models.Exists(
            actions.filter(after__support_first_review_opened_at=None),
        )),
        default=models.Exists(matched), output_field=models.BooleanField(),
    ))


def reconciliation_queue(include_history=False):
    """Flagged payments, or their audit history as well, without per-row reads."""
    payments = ShiftPayment.objects.all()
    if include_history:
        payments = payments.alias(_support_has_review_history=models.Exists(_actions().filter(
            target_reference=Cast(models.OuterRef('pk'), models.CharField()),
        ))).filter(models.Q(reconciliation_required=True) | models.Q(_support_has_review_history=True))
    else:
        payments = payments.filter(reconciliation_required=True)
    query = _annotate_current_decision(_with_refund_flags(payments))
    unworked = models.Q(
        reconciliation_required=True, _support_decision_recorded=False, _support_refund_confirmed=False,
        _support_refund_submitted=False, _support_refund_review=False,
    )
    pending = unworked & models.Q(refunded_amount_aud=0, stripe_refund_id='') & ~models.Q(
        status__in=('refunded', 'partially_refunded'),
    )
    partial = models.Q(reconciliation_required=True, _support_decision_recorded=False, _support_refund_submitted=False,
                       _support_refund_review=False) & (
        models.Q(status='partially_refunded') | models.Q(refunded_amount_aud__gt=0)
    ) & ~models.Q(status='refunded') & models.Q(refunded_amount_aud__lt=models.F('amount_aud')) & ~models.Q(
        reconciliation_reason='duplicate_paid_checkout_intent',
    )
    posting_policy_review = models.Q(
        reconciliation_required=True, _support_decision_recorded=False,
        payment_type='posting', reconciliation_reason='POSTING_REFUND_POLICY_REVIEW',
    )
    return query.annotate(_support_priority=models.Case(
        models.When(pending & models.Q(status='paid'), then=models.Value(0)),
        models.When(partial | posting_policy_review, then=models.Value(1)),
        models.When(pending, then=models.Value(2)),
        default=models.Value(3), output_field=models.IntegerField(),
    )).order_by(
        '_support_priority', models.F('reconciliation_opened_at').asc(nulls_last=True),
        models.F('paid_at').asc(nulls_last=True), 'created_at', 'pk',
    )


def _refund_state(payment):
    if payment.status == 'refunded' or (
            payment.refunded_amount_aud > 0 and payment.refunded_amount_aud >= payment.amount_aud):
        return 'refund_confirmed'
    if payment._support_refund_submitted:
        return 'refund_submitted'
    if payment._support_refund_review or payment.reconciliation_reason == BOOKING_REFUND_FAILED:
        return 'refund_in_review'
    if payment.status == 'partially_refunded' or payment.refunded_amount_aud > 0:
        return 'refund_partially_confirmed'
    if payment._support_refund_confirmed:
        # A settled command without its usual ledger reversal is not a full
        # refund proof and must not be treated as a new automatic decision.
        return 'refund_in_review'
    if payment.stripe_refund_id:
        return 'refund_submitted'
    return None


def _allowed_decisions(payment, refund_state):
    if not payment.reconciliation_required:
        return ()
    # Posting money may already have been reversed while the independent
    # publication/terms review is still genuinely open. Do not instruct
    # another refund or replay; Support may record only its manual decision.
    if (payment.payment_type == 'posting'
            and payment.reconciliation_reason == 'POSTING_REFUND_POLICY_REVIEW'):
        return (DECISION_CHOICES[-1],)
    if refund_state is None:
        if (payment.status != 'paid' or payment.amount_aud <= 0 or payment.refunded_amount_aud != 0
                or payment.payment_method not in dict(ShiftPayment.PAYMENT_METHOD_CHOICES)
                or payment.payment_type not in _SOURCE_LABELS
                or payment.reconciliation_reason not in _REASON_LABELS
                or payment.reconciliation_reason in _UNCERTAIN_PAYMENT_REASONS):
            return (DECISION_CHOICES[-1],)
        return DECISION_CHOICES
    if (refund_state == 'refund_partially_confirmed'
            and payment.reconciliation_reason != 'duplicate_paid_checkout_intent'):
        return (DECISION_CHOICES[-1],)
    return ()


def _episode_key(payment):
    # A reason edit is not a new episode. Legacy rows with no opening
    # timestamp fail closed: a reason edit cannot authorize a second decision.
    identity = json.dumps([
        payment.pk, _episode_timestamp(payment),
    ], separators=(',', ':'))
    # A durable evidence identity cannot depend on the rotating Django secret.
    digest = sha256(f'billing.payment-review.episode.v1:{identity}'.encode()).hexdigest()
    return f'admin:payment-reconciliation:{payment.pk}:{digest}'


def _version(payment, refund_state, event_key):
    value = json.dumps([model_version(payment), refund_state, event_key], separators=(',', ':'))
    return salted_hmac('billing.payment-review.form.v1', value, algorithm='sha256').hexdigest()


def _actions():
    return DomainAction.objects.filter(category='payment', operation=_OPERATION, target_type=_TARGET)


def _history_entry(row):
    decision = row.after.get('decision') if isinstance(row.after, dict) else None
    if not isinstance(decision, str) or decision not in _DECISIONS:
        return None
    return DecisionHistory(decision, row.actor_reference, row.occurred_at)


def decision_details_many(payments):
    """Bounded projection: one batch history query; no per-row related reads."""
    supplied = list(payments)
    if not supplied:
        return {}
    if any(not all(hasattr(row, flag) for flag in _REFUND_FLAGS) for row in supplied):
        refreshed = _with_refund_flags(ShiftPayment.objects.filter(pk__in=[row.pk for row in supplied]))
        fresh_rows = {row.pk: row for row in refreshed}
        supplied = [fresh_rows[row.pk] for row in supplied if row.pk in fresh_rows]
    keys = {str(payment.pk): _episode_key(payment) for payment in supplied}
    actions = _actions().filter(target_reference__in=keys).annotate(
        _queue_rank=models.Window(
            expression=RowNumber(), partition_by=[models.F('target_reference')],
            order_by=[models.F('occurred_at').desc(), models.F('id').desc()],
        ),
    ).filter(
        models.Q(_queue_rank__lte=_HISTORY_LIMIT) | models.Q(event_key__in=keys.values()),
    ).only(
        'id', 'target_reference', 'event_key', 'occurred_at', 'actor_reference', 'after',
    ).order_by('target_reference', '-occurred_at', '-id')
    history = defaultdict(list)
    decisions = {}
    for action in actions:
        entry = _history_entry(action)
        if entry is not None:
            if action.event_key == keys[action.target_reference]:
                decisions[action.target_reference] = entry
            if len(history[action.target_reference]) < _HISTORY_LIMIT:
                history[action.target_reference].append(entry)
    result = {}
    for payment in supplied:
        reference = str(payment.pk)
        refund_state = _refund_state(payment)
        recorded = decisions.get(reference)
        allowed = _allowed_decisions(payment, refund_state) if recorded is None else ()
        if not payment.reconciliation_required:
            state = 'not_flagged'
        elif recorded:
            state = 'decision_recorded'
        else:
            state = 'decision_pending' if allowed else refund_state
        source = payment.payment_type if payment.payment_type in _SOURCE_LABELS else 'other'
        opened_at = payment.reconciliation_opened_at
        result[payment.pk] = DecisionDetails(
            source=_SOURCE_LABELS.get(source, 'Other payment'),
            source_code=source,
            reason=_REASON_LABELS.get(payment.reconciliation_reason, 'Other flagged issue'),
            state=state,
            refund_state=refund_state,
            allowed_decisions=allowed,
            can_record=bool(allowed),
            version=_version(payment, refund_state, keys[reference]),
            opened_at=opened_at,
            deadline=first_review_deadline(opened_at).due_at if opened_at else None,
            decision=recorded.decision if recorded else None,
            history=tuple(history[reference]),
        )
    return result


def decision_details(payment):
    return decision_details_many([payment]).get(payment.pk)


@transaction.atomic
def record_decision(request, payment_id, version, decision):
    """Persist a support decision only. Locked payment and evidence are atomic."""
    require_payment_queue_access(request, write=True)
    if not isinstance(decision, str) or decision not in _DECISIONS:
        raise ValidationError('Choose a valid support decision.')
    locked = ShiftPayment.objects.select_for_update().filter(pk=payment_id).first()
    if locked is None or not locked.reconciliation_required:
        raise ValidationError('This payment is no longer flagged for support review.')
    actor = require_payment_queue_access(request, write=True)
    # Read linked command state after acquiring the payment lock rather than
    # using the snapshot from a SELECT that may have waited on the payment.
    payment = _with_refund_flags(ShiftPayment.objects.filter(pk=locked.pk)).get()
    refund_state = _refund_state(payment)
    key = _episode_key(payment)
    if not isinstance(version, str) or len(version) != 64 or not constant_time_compare(
            version, _version(payment, refund_state, key)):
        raise ValidationError('This flagged payment changed. Reload it and review the current facts.')
    if _actions().filter(event_key=key).exists():
        raise ValidationError('A support decision was already recorded for this issue.')
    choices = _allowed_decisions(payment, refund_state)
    if not choices:
        raise ValidationError('This payment already has refund evidence or refund work in progress.')
    if decision not in dict(choices):
        raise ValidationError('Only a manual resolution can be recorded for this payment.')
    return record_domain_action(
        actor=actor, category='payment', operation=_OPERATION, reason_code='EVIDENCE_REVIEW',
        target_type=_TARGET, target_reference=payment.pk, subject_references=(),
        before={'state': 'decision_pending', 'reconciliation_required': True},
        after={
            'state': 'decision_recorded', 'reconciliation_required': True, 'decision': decision,
            'support_first_review_opened_at': _episode_timestamp(payment),
        },
        changed_fields=('decision',), event_key=key,
    )
