"""GM15-47: two explicit reviews of one exact posted cancellation policy.

Pure evidence helpers, not authorization or booking entrypoints. They do not
touch offers, reserve dates, create payments or provide a legacy override.
"""
from datetime import date

from django.conf import settings
from django.core.signing import BadSignature, TimestampSigner
from django.db import transaction
from rest_framework.exceptions import ValidationError

from shifts.cancellation_policy import compensation_review_policy, worker_offer_compensation_review
from shifts.engagement import shift_engagement_terms_version
from shifts.models import ShiftOffer
from shifts.occurrences import accepted_occurrences
from shifts.pricing import expand_shift_slots


_WORKER_EVIDENCE = 'cancellation_policy_worker_consent'
_POLICY_FIELD = 'cancellation_compensation'
_ACCEPT_FIELD = 'cancellation_policy_accepted'
_TOKEN_FIELD = 'cancellation_agreement_token'
_TENDERS = frozenset((
    'card', 'pills', 'trial', 'pre_live', 'covered_days', 'suspension_repost',
))
_TOKEN_MAX_AGE = 15 * 60


def cancellation_consent_enabled():
    # Default off until both clients and pre-cutover worker review policy are ready.
    return getattr(settings, 'BOOKING_CANCELLATION_CONSENT_ENABLED', False) is True


def dated_selection_offer_ids(shift, offers):
    expanded = list(expand_shift_slots(shift))
    return {offer.pk for offer in offers if next(accepted_occurrences(offer, expanded), None) is not None}


def _occurrence_ids(terms):
    """Require exact, non-empty server occurrence rows, never client date guesses."""
    rows = terms.get('occurrences')
    if not isinstance(rows, list) or not rows:
        return None
    ids = []
    for row in rows:
        if not isinstance(row, dict):
            return None
        slot_id, day = row.get('slot_id'), row.get('date')
        if type(slot_id) is not int or slot_id <= 0 or not isinstance(day, str):
            return None
        try:
            if date.fromisoformat(day).isoformat() != day:
                return None
        except ValueError:
            return None
        ids.append(f'{slot_id}:{day}')
    return sorted(ids) if len(set(ids)) == len(ids) else None


def _policy(shift, terms):
    if shift.is_roster_container:
        return None
    return worker_offer_compensation_review(terms, shift.employment_type)


def _reviewed_terms(offer_id, terms, policy):
    # Freeze/selection bookkeeping is not user-facing contractual content.
    # Occurrences themselves remain in the digest, including their actual rates.
    content = {key: value for key, value in terms.items() if key not in (
        'accepted_at', 'accepted_by_user_id', 'booking_occurrence_ids', _WORKER_EVIDENCE,
    )}
    content[_POLICY_FIELD] = policy
    return {'offer_id': offer_id, 'terms': content}


def worker_cancellation_review(*, shift, offer_id, terms):
    """Merge only into the authorized own-worker preview when this is activated."""
    policy = _policy(shift, terms)
    if policy is None:
        return {}
    return {
        _POLICY_FIELD: policy,
        'terms_version': shift_engagement_terms_version(_reviewed_terms(offer_id, terms, policy)),
        'cancellation_policy_consent_required': True,
    }


def record_worker_cancellation_consent(*, shift, offer_id, terms, data):
    """Return terms to freeze, after canonical terms are rebuilt under lock.

    Also used for reduced dates: pass new exact proposed rows and their newly
    displayed review digest, never transplant the larger set's acceptance.
    Existing engagement/ABN consent guards still belong to the caller.
    """
    policy = _policy(shift, terms)
    if policy is None:
        return terms
    review = worker_cancellation_review(shift=shift, offer_id=offer_id, terms=terms)
    ids = _occurrence_ids(terms)
    if ids is None or data.get('terms_version') != review['terms_version']:
        raise ValidationError({'code': 'cancellation_terms_changed',
                               'detail': 'Review the current booking and cancellation terms.'})
    if data.get(_ACCEPT_FIELD) is not True:
        raise ValidationError({'code': 'cancellation_agreement_required',
                               'detail': 'Review and accept the cancellation terms before accepting these dates.'})
    return {
        **terms,
        _POLICY_FIELD: policy,
        _WORKER_EVIDENCE: {'schema': 1, 'terms_version': review['terms_version'], 'occurrence_ids': ids},
    }


def _worker_proof(shift, offer, policy):
    snapshot = offer.engagement_terms_snapshot
    if not isinstance(snapshot, dict) or not offer.engagement_terms_accepted_at:
        return None
    proof = snapshot.get(_WORKER_EVIDENCE)
    ids = _occurrence_ids(snapshot)
    saved_ids = snapshot.get('booking_occurrence_ids')
    if (not isinstance(proof, dict) or proof.get('schema') != 1 or snapshot.get(_POLICY_FIELD) != policy
            or snapshot.get('pharmacy_id') != shift.pharmacy_id or snapshot.get('shift_id') != shift.pk
            or snapshot.get('worker_id') != offer.user_id
            or snapshot.get('accepted_by_user_id') != offer.user_id
            or snapshot.get('accepted_at') != offer.engagement_terms_accepted_at.isoformat()
            or not ids or not isinstance(saved_ids, list)
            or sorted(str(value) for value in saved_ids) != ids
            or proof.get('occurrence_ids') != ids):
        return None
    if proof.get('terms_version') != shift_engagement_terms_version(_reviewed_terms(offer.pk, snapshot, policy)):
        return None
    return {'offer_id': offer.pk, 'worker_terms_version': proof['terms_version'],
            'worker_accepted_at': snapshot['accepted_at'], 'occurrence_ids': ids}


def _manager_offer_policy(shift, terms, has_dated_selection):
    if (shift.is_roster_container or shift.employment_type not in ('LOCUM', 'CASUAL')
            or terms.get('booking_source') == 'STAFF'):
        return None, False
    if policy := _policy(shift, terms):
        return policy, True
    if has_dated_selection or terms.get('booking_occurrence_ids') or terms.get('occurrences'):
        # Source/terms absent on a historical dated offer is not evidence of
        # exemption. Hold this new-start review without inferring employment.
        return compensation_review_policy(), False
    return None, False


def manager_review_required(shift, offer, *, has_dated_selection):
    terms = offer.engagement_terms_snapshot
    policy, _ = _manager_offer_policy(shift, terms if isinstance(terms, dict) else {}, has_dated_selection)
    return policy is not None


def _manager_scope(*, shift, actor, offers, dated_offer_ids, tender):
    offers = tuple(offers)
    if not offers:
        return None, None
    if (len({offer.pk for offer in offers}) != len(offers) or any(
            offer.shift_id != shift.pk or offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
            for offer in offers)):
        raise ValidationError({'code': 'cancellation_terms_changed',
                               'detail': 'Review the current accepted offers before confirming the booking.'})
    selected = []
    policy = None
    for offer in sorted(offers, key=lambda item: item.pk):
        snapshot = offer.engagement_terms_snapshot or {}
        if not isinstance(snapshot, dict):
            snapshot = {}
        offer_policy, eligible = _manager_offer_policy(shift, snapshot, offer.pk in dated_offer_ids)
        if offer_policy is not None:
            policy = offer_policy
            selected.append(_worker_proof(shift, offer, policy) if eligible else None)
        else:
            # Include even exempt offers in the exact scope; a token may not
            # confirm any additional dates not in the reviewed manager selection.
            ids = _occurrence_ids(snapshot)
            selected.append({'offer_id': offer.pk, 'occurrence_ids': ids,
                             'exempt_terms_version': shift_engagement_terms_version(snapshot)})
    if policy is None or None in selected:
        return policy, None
    if not isinstance(tender, str) or tender not in _TENDERS or any(not row['occurrence_ids'] for row in selected):
        raise ValidationError({'code': 'cancellation_terms_changed',
                               'detail': 'Review the current selection and confirmation method.'})
    return policy, {
        'schema': 1, 'shift_id': shift.pk, 'pharmacy_id': shift.pharmacy_id,
        'manager_id': actor.pk, 'tender': tender, 'policy': policy, 'offers': selected,
    }


def _signer():
    return TimestampSigner(salt='shifts.cancellation-agreement.manager.v1')


def manager_cancellation_review(*, shift, actor, offers, dated_offer_ids, tender):
    """Read-only after authority and exact occurrence/tender preview are checked.

    The caller supplies IDs with canonical dated selections, including any
    historical whole-post selection whose old snapshot lacks provenance.
    """
    policy, scope = _manager_scope(shift=shift, actor=actor, offers=offers,
                                   dated_offer_ids=dated_offer_ids, tender=tender)
    if policy is None:
        return None
    if scope is None:
        # Marks the evidence gap without making a cutover/rollout decision.
        return {'status': 'worker_review_required', 'policy': policy}
    return {
        'status': 'ready', 'policy': policy,
        'token': _signer().sign(shift_engagement_terms_version(scope)),
    }


def manager_cancellation_consent(*, shift, actor, offers, dated_offer_ids, tender, data):
    """Return receipt payload for the enclosing new booking-start transaction.

    The caller must already hold the existing authoritative locks and recheck
    exact selection/tender. It must atomically record this evidence with that
    specific committed confirmation or durable checkout; no stand-alone write.
    Issued checkout recovery, webhook reconciliation and committed receipt read
    paths must continue using their original immutable evidence, not this gate.
    """
    policy, scope = _manager_scope(shift=shift, actor=actor, offers=offers,
                                   dated_offer_ids=dated_offer_ids, tender=tender)
    if policy is None:
        return None
    if scope is None:
        raise ValidationError({'code': 'worker_cancellation_review_required',
                               'detail': 'The worker has not accepted the current cancellation terms for these dates.'})
    token = data.get(_TOKEN_FIELD)
    if data.get(_ACCEPT_FIELD) is not True or not isinstance(token, str):
        raise ValidationError({'code': 'cancellation_agreement_required',
                               'detail': 'Review and accept the cancellation terms before confirming these dates.'})
    selection_digest = shift_engagement_terms_version(scope)
    try:
        signed_digest = _signer().unsign(token, max_age=_TOKEN_MAX_AGE)
    except BadSignature:
        signed_digest = None
    if signed_digest != selection_digest:
        raise ValidationError({'code': 'cancellation_terms_changed',
                               'detail': 'The booking or confirmation method changed. Review the current terms.'})
    return {**scope, 'review_digest': selection_digest}


def persist_manager_cancellation_consent(evidence, *, operation_key):
    """Write only alongside the caller's newly committed business operation."""
    if evidence is None:
        return None
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError('Cancellation consent must commit with its booking operation.')
    from shifts.models import BookingCancellationConsent

    return BookingCancellationConsent.objects.create(
        shift_id=evidence['shift_id'], actor_id=evidence['manager_id'],
        original_shift_id=evidence['shift_id'], original_pharmacy_id=evidence['pharmacy_id'],
        operation_key=operation_key, review_digest=evidence['review_digest'],
        snapshot={key: evidence[key] for key in ('schema', 'tender', 'policy', 'offers')},
    )
