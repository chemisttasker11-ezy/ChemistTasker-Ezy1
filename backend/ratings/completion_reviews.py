"""Private manager acknowledgements after eligible posted work, never payroll proof."""
import hashlib
import json
import re
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, PermissionDenied

from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy
from organizations.timezone import get_booking_timezone
from ratings.events import rating_alert
from ratings.models import ShiftCompletionReview
from ratings.policy import _assignment_end, completed_posted_assignments, occurrence_key
from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR
from shifts.models import ShiftOffer, ShiftSlotAssignment
from shifts.notifications import shift_manager_recipients

KIND = 'shift_completion_review_due'


class CompletionConflict(APIException):
    status_code = 409
    default_detail = 'This shift or its review changed. Refresh before responding.'


def controlled_pharmacy(user, pharmacy_id):
    pharmacy = Pharmacy.objects.select_related('owner__user').filter(pk=pharmacy_id).first()
    if not pharmacy or not user_can_manage_pharmacy(user, pharmacy):
        raise PermissionDenied('Current management access to this pharmacy is required.')
    return pharmacy


def completion_version(assignment):
    value = {'id': assignment.pk, 'worker': assignment.user_id, 'occurrence': occurrence_key(assignment),
             'pharmacy': assignment.shift.pharmacy_id, 'engagement_kind': assignment.engagement_kind,
             'terms': assignment.engagement_terms_snapshot, 'ended_at': _assignment_end(assignment).isoformat()}
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str, separators=(',', ':')).encode()).hexdigest()


def completion_payload(assignment, review=None):
    zone = get_booking_timezone(assignment.shift.pharmacy, assignment.engagement_terms_snapshot or {})
    return {
        'assignment_id': assignment.pk, 'version': completion_version(assignment),
        'worker_id': assignment.user_id, 'worker_name': assignment.user.get_full_name() or assignment.user.username,
        'date': str(assignment.slot_date or assignment.slot.date),
        'ended_at': _assignment_end(assignment).astimezone(zone).isoformat(), 'timezone': str(zone),
        'expect_invoice': assignment.engagement_kind == KIND_INDEPENDENT_CONTRACTOR,
        'review': ({'confirmed_worked': review.confirmed_worked, 'note': review.note,
                    'recorded_at': review.created_at.isoformat()} if review else None),
    }


def completed_review_rows(user, pharmacy_id):
    pharmacy = controlled_pharmacy(user, pharmacy_id)
    assignments = sorted(completed_posted_assignments(shift__pharmacy=pharmacy),
                         key=lambda row: (_assignment_end(row), row.pk), reverse=True)
    reviews = {(row.assignment_id, row.reviewed_version, row.worker_id, row.occurrence_key): row
               for row in ShiftCompletionReview.objects.filter(pharmacy=pharmacy)}
    return pharmacy, [completion_payload(row, reviews.get((row.pk, completion_version(row), row.user_id, occurrence_key(row)))) for row in assignments]


@transaction.atomic
def record_completion(user, pharmacy_id, assignment_id, *, version, confirmed_worked, note):
    user = get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    if not user.is_active or user.deleted_at:
        raise PermissionDenied('An active manager account is required.')
    controlled_pharmacy(user, pharmacy_id)
    ref = ShiftSlotAssignment.objects.filter(pk=assignment_id, shift__pharmacy_id=pharmacy_id).values('source_offer_id').first()
    if ref is None:
        raise NotFound('This completed shift is not available in the selected pharmacy.')
    # Cancellation uses this same offer-before-assignment order. No attendance,
    # invoice, payment, public rating or reliability state is changed here.
    if ref['source_offer_id']:
        ShiftOffer.objects.select_for_update().get(pk=ref['source_offer_id'])
    ShiftSlotAssignment.objects.select_for_update().get(pk=assignment_id)
    assignment = next(completed_posted_assignments(pk=assignment_id, shift__pharmacy_id=pharmacy_id), None)
    controlled_pharmacy(user, pharmacy_id)
    if assignment is None:
        raise CompletionConflict('Only a completed, confirmed posted shift can be reviewed.')
    if completion_version(assignment) != version:
        raise CompletionConflict()
    old = ShiftCompletionReview.objects.filter(assignment_id=assignment_id, reviewed_version=version,
                                               pharmacy_id=pharmacy_id, worker_id=assignment.user_id,
                                               occurrence_key=occurrence_key(assignment)).first()
    if old:
        if old.confirmed_worked != confirmed_worked or old.note != note:
            raise CompletionConflict('A manager already recorded this review. It cannot be overwritten.')
        return completion_payload(assignment, old), False
    review = ShiftCompletionReview.objects.create(
        assignment_id=assignment.pk, reviewed_version=version, pharmacy_id=pharmacy_id, worker_id=assignment.user_id,
        occurrence_key=occurrence_key(assignment), recorded_by=user,
        confirmed_worked=confirmed_worked, note=note,
    )
    return completion_payload(assignment, review), True


def review_url(pharmacy_id):
    return f'/dashboard/shift-reviews?pharmacy_id={pharmacy_id}'


def _alert_assignment(kind, event_key, user_id):
    if kind != KIND:
        return None
    match = re.fullmatch(r'completion:([1-9][0-9]*):([a-f0-9]{64})', event_key or '')
    if not match:
        return None
    user = get_user_model().objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    assignment = next(completed_posted_assignments(pk=int(match[1])), None)
    if (user is None or assignment is None or completion_version(assignment) != match[2]
            or not user_can_manage_pharmacy(user, assignment.shift.pharmacy)
            or ShiftCompletionReview.objects.filter(assignment_id=assignment.pk, reviewed_version=match[2]).exists()):
        return None
    return assignment


def authorize_completion_alert(event):
    assignment = _alert_assignment(event.kind, event.event_key, event.user_id)
    return bool(assignment and event.action_url == review_url(assignment.shift.pharmacy_id))


def completion_alert_content(*, kind, event_key, user_id):
    assignment = _alert_assignment(kind, event_key, user_id)
    if assignment is None:
        return None
    row = completion_payload(assignment)
    text = (f'{assignment.shift.pharmacy.name}: the scheduled shift for {row["worker_name"]} '
            f'on {row["date"]} has ended ({row["timezone"]}). Did they fill the shift? '
            'Please record a short private review and confirm whether the work was completed. ')
    if row['expect_invoice']:
        text += 'If the work was completed, expect their invoice. '
    text += 'A scheduled end or a missing clock-in does not confirm attendance.'
    return text


def send_due_completion_reviews():
    """Catch up seven days of missed runs without emailing all historical work.

    Older eligible work stays reviewable in the paginated manager screen.
    Existing AlertEvent receipt uniqueness owns retries and channel preferences.
    """
    now = timezone.now()
    cutoff = now - timedelta(days=7)
    candidates = ShiftSlotAssignment.objects.filter(
        Q(slot_date__gte=cutoff.date() - timedelta(days=1))
        | Q(slot_date__isnull=True, slot__date__gte=cutoff.date() - timedelta(days=1))
    ).values_list('pk', flat=True)
    count = 0
    for initial in completed_posted_assignments(pk__in=candidates, now=now):
        if _assignment_end(initial) < cutoff:
            continue
        with transaction.atomic():
            if initial.source_offer_id:
                ShiftOffer.objects.select_for_update().get(pk=initial.source_offer_id)
            if not ShiftSlotAssignment.objects.select_for_update().filter(pk=initial.pk).first():
                continue
            assignment = next(completed_posted_assignments(pk=initial.pk), None)
            if assignment is None or ShiftCompletionReview.objects.filter(assignment_id=initial.pk, reviewed_version=completion_version(assignment)).exists():
                continue
            recipients = [user.pk for user in shift_manager_recipients(assignment.shift)
                          if user.pk != assignment.user_id and user_can_manage_pharmacy(user, assignment.shift.pharmacy)]
            rating_alert.send(sender=ShiftCompletionReview,
                event_key=f'completion:{assignment.pk}:{completion_version(assignment)}', kind=KIND,
                recipient_ids=recipients, action_url=review_url(assignment.shift.pharmacy_id))
            count += 1
    return count
