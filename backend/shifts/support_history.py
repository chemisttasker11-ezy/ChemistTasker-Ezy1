"""Minimal M8 history for an affected account; support owns export permission."""
from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5

from shifts.cancellation_models import BookingCancellation, PAYER_REMEDY_ACTIONS, PAYER_REMEDY_PREFIX


def cancellation_action_reference(action):
    # Client request keys are scoped to case and actor, not globally unique.
    return str(uuid5(NAMESPACE_URL, f'chemisttasker:cancellation:{action.case_id}:{action.original_actor_id}:{action.request_key}'))


def cancellation_history_facts(value):
    """Retain the decision without invoice, colleague or private proof identifiers."""
    result = {key: value[key] for key in (
        'state', 'fee_state', 'incident_state', 'platform_remedy', 'cancelled_at',
        'response_due_at', 'appeal_until', 'support_due_at', 'resolved_at',
        'support_first_review_opened_at', 'support_first_review_due_at', 'support_first_reviewed_at',
        'appeal_response_due_at', 'appeal_responded_at',
    ) if key in value}
    if value.get('fee_amount') is not None:
        result['amount_cents'] = int(Decimal(str(value['fee_amount'])) * 100)
        result['currency'] = 'AUD'
    return result


def cancellation_history_subjects(case):
    # A later owner transfer is not evidence of who owned the booking. Keep the
    # original actor and the newly frozen owner reference, never infer the latter.
    return {value for value in (case.worker_id, case.original_actor_id,
                               case.snapshot.get('worker_id'),
                               case.snapshot.get('pharmacy_owner_user_id')) if value}


def party_case_ids(actor):
    """Cases the actor is a party to, by require_independent_support_reviewer's rule.

    Internal reliability decisions name no subject, so Support history hides the whole case.
    """
    from copy import copy
    from django.db.models import Q
    from organizations.access import managed_pharmacies
    business_actor = copy(actor)
    business_actor.is_superuser = False  # a platform reviewer is not every pharmacy's manager
    return BookingCancellation.objects.filter(
        Q(worker_id=actor.pk) | Q(original_actor_id=actor.pk) | Q(snapshot__worker_id=actor.pk)
        | Q(snapshot__pharmacy_owner_user_id=actor.pk) | Q(pharmacy__in=managed_pharmacies(business_actor))
    ).values_list('pk', flat=True)


def require_independent_case_reviewer(actor, reference):
    """Support's history export follows the cancellation admin: a booking party never exports its case."""
    from django.core.exceptions import PermissionDenied as AdminPermissionDenied
    from rest_framework.exceptions import APIException
    from shifts.booking_cancellation import require_independent_support_reviewer
    case = BookingCancellation.objects.select_related('pharmacy').filter(pk=reference).first()
    if case is None:
        return
    try:
        require_independent_support_reviewer(actor, case, permission='shifts.view_bookingcancellation')
    except APIException as error:
        raise AdminPermissionDenied(str(error.detail)) from None


def cancellation_case_history(reference, subject, limit):
    case = BookingCancellation.objects.filter(pk=reference).first()
    if case is None or str(subject) not in {str(value) for value in cancellation_history_subjects(case)}:
        return []
    rows = case.actions.participant_history()
    # The booked worker is not a party to the payer's platform-fee remedy (owner, 2026-12-09).
    worker = str(subject) in {str(value) for value in (case.worker_id, case.snapshot.get('worker_id')) if value} \
        and str(subject) != str(case.snapshot.get('pharmacy_owner_user_id'))
    if worker:
        rows = rows.exclude(kind__in=PAYER_REMEDY_ACTIONS).exclude(kind__startswith=PAYER_REMEDY_PREFIX)

    def facts(value):
        result = cancellation_history_facts(value)
        if worker:
            result.pop('platform_remedy', None)
        return result
    return [{
        'reference': cancellation_action_reference(row), 'occurred_at': row.created_at.isoformat(),
        'actor': ('platform_support' if _support_action(row.kind)
                  else 'account_holder' if row.original_actor_id else 'system'),
        'operation': row.kind,
        'reason_code': 'EVIDENCE_REVIEW' if _support_action(row.kind) else 'SELF_REQUEST',
        'before': facts(row.before),
        'after': facts(row.after), 'changed_fields': [],
    } for row in rows.order_by('created_at', 'pk')[:limit]]


def _support_action(kind):
    return kind.startswith('resolution_') or kind in ('support_request_response', 'support_first_review', 'evidence_redacted')
