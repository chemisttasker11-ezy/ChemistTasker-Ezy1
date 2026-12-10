from __future__ import annotations

import logging
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.db.models.signals import post_delete, post_save, pre_delete, pre_save
from django.dispatch import receiver

from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from shifts.events import payroll_activated, assignment_changing, roster_assignment_admission
from shifts.assignment_lifecycle import assignment_facts, payroll_booking
from .assignment_freeze import protect_assignment_change
from workforce.models import RosterPeriod
from attendance.models import AttendanceCorrection, AttendanceEvent, AttendanceSession, ProvisionalAttendance

from .models import EmploymentEngagement, MembershipWorkSettings, Timesheet, TimesheetPeriod, WorkforceLeaveRequest
from workforce.roster.revisions import bump_for_assignment, bump_roster_revision
from .tasks import rebuild_timesheet_task

log = logging.getLogger("workforce.signals")


@receiver(roster_assignment_admission)
def validate_internal_roster_admission(sender, **kwargs):
    from workforce.roster.admission import guard_internal_roster_assignment
    guard_internal_roster_assignment(**{key: kwargs[key] for key in (
        'worker', 'pharmacy', 'work_date', 'start_time', 'end_time', 'role', 'exclude_assignment_id',
    )})


def _enqueue(pharmacy_id, user_id, work_date, last_date=None):
    if not pharmacy_id or not user_id or not work_date:
        return
    period_ids = list(
        TimesheetPeriod.objects.filter(
            pharmacy_id=pharmacy_id,
            start_date__lte=last_date or work_date,
            end_date__gte=work_date,
        ).exclude(status=TimesheetPeriod.Status.LOCKED).values_list("pk", flat=True)
    )
    if not period_ids:
        return
    Timesheet.objects.filter(period_id__in=period_ids, user_id=user_id).update(needs_rebuild=True)
    for period_id in period_ids:
        transaction.on_commit(
            lambda pid=period_id, uid=user_id: rebuild_timesheet_task.delay(pid, uid),
            robust=True,
        )


def _session_dates(session):
    from organizations.timezone import get_pharmacy_timezone
    # Timesheets clip a session into every period it touches, so invalidate its whole raw and corrected span.
    moments = [session.started_at, session.ended_at, *AttendanceCorrection.objects.using(session._state.db).filter(
        original_event__session=session,
    ).values_list("corrected_timestamp", flat=True)]
    moments = [moment for moment in moments if moment]
    try:
        tz = get_pharmacy_timezone(session.pharmacy)
        dates = [moment.astimezone(tz).date() for moment in moments]
    except Exception:
        dates = [moment.date() for moment in moments]
    return min(dates), max(dates)


def _linked_attendance_spans(assignments, using="default", *, scheduled=(), lock=False):
    scheduled = set(scheduled)
    sessions = AttendanceSession.objects.using(using).filter(
        assignment__in=assignments,
    ).select_related("pharmacy")
    if lock:
        # Corrections take the session lock before changing its effective span.
        sessions = sessions.select_for_update(of=("self",), no_key=True).order_by("pk")
    for session in sessions:
        first, last = _session_dates(session)
        if not all((session.pharmacy_id, session.user_id, first + timedelta(days=offset)) in scheduled
                   for offset in range((last - first).days + 1)):
            yield session.pharmacy_id, session.user_id, first, last


@receiver(payroll_activated)
def payroll_settlement_changed(sender, pharmacy_id, user_id, work_dates, assignment_ids=(), **kwargs):
    facts = [(pharmacy_id, user_id, day) for day in work_dates]
    protect_assignment_change(
        facts, _enqueue,
        attendance_spans=_linked_attendance_spans(assignment_ids, scheduled=facts, lock=True),
        message="Correct the locked timesheet period with an audit reason before activating payroll, then recalculate and review it.",
    )


@receiver(assignment_changing)
def assignment_settlement_changing(sender, instance, facts, using='default', **kwargs):
    if isinstance(instance, ShiftSlotAssignment):
        assignments = [instance.pk] if instance.pk else []
    else:
        assignments = instance.assignments.using(using).filter(settlement_channel="PAYROLL")
    protect_assignment_change(facts, _enqueue, using=using,
                              attendance_spans=_linked_attendance_spans(assignments, using, scheduled=facts, lock=True))
    instance._workforce_preinvalidated = True


@receiver(post_save, sender=AttendanceSession)
def attendance_session_changed(sender, instance, **kwargs):
    _enqueue(instance.pharmacy_id, instance.user_id, *_session_dates(instance))


@receiver(post_save, sender=AttendanceEvent)
def attendance_event_changed(sender, instance, **kwargs):
    session = instance.session
    _enqueue(session.pharmacy_id, session.user_id, *_session_dates(session))


@receiver(post_save, sender=AttendanceCorrection)
def attendance_correction_changed(sender, instance, **kwargs):
    session = instance.original_event.session
    _enqueue(session.pharmacy_id, session.user_id, *_session_dates(session))


@receiver(post_save, sender=ProvisionalAttendance)
def provisional_attendance_changed(sender, instance, **kwargs):
    session = instance.session
    _enqueue(session.pharmacy_id, session.user_id, *_session_dates(session))


def _assignment_changed(instance, *, invalidate=True):
    try:
        if instance.is_rostered:
            bump_for_assignment(instance)
        work_date = instance.slot_date or instance.slot.date
        if invalidate:
            _enqueue(instance.shift.pharmacy_id, instance.user_id, work_date)
            for span in _linked_attendance_spans([instance.pk], scheduled=[(instance.shift.pharmacy_id, instance.user_id, work_date)]):
                _enqueue(*span)
    except Exception:
        log.exception("Failed to invalidate workforce projections for assignment %s", getattr(instance, "pk", None))


@receiver(pre_delete, sender=ShiftSlotAssignment)
def assignment_before_delete(sender, instance, using='default', **kwargs):
    if payroll_booking(instance):
        facts = assignment_facts(instance)
        protect_assignment_change(facts, _enqueue, using=using,
                                  attendance_spans=_linked_attendance_spans([instance.pk], using, scheduled=facts, lock=True))
        instance._workforce_preinvalidated = True
    else:
        instance._workforce_deleted_attendance = list(_linked_attendance_spans([instance.pk], using))
    from workforce.roster.cover_vacancies import assignment_cover_removed
    assignment_cover_removed(instance)
    try:
        if instance.is_rostered:
            work_date = instance.slot_date or instance.slot.date
            period = _period_for_assignment = RosterPeriod.objects.filter(
                pharmacy_id=instance.shift.pharmacy_id,
                week_start=work_date - timedelta(days=work_date.weekday()),
            ).first()
            instance._workforce_period_id = _period_for_assignment.pk if _period_for_assignment else None
    except Exception:
        instance._workforce_period_id = None


@receiver(post_save, sender=ShiftSlotAssignment)
def assignment_saved(sender, instance, **kwargs):
    if kwargs.get('created'):
        from workforce.roster.cover_vacancies import complete_vacancy
        complete_vacancy(instance)
    invalidated = instance.__dict__.pop('_workforce_preinvalidated', False)
    _assignment_changed(instance, invalidate=not invalidated)


@receiver(post_delete, sender=ShiftSlotAssignment)
def assignment_deleted(sender, instance, **kwargs):
    period_id = getattr(instance, "_workforce_period_id", None)
    if period_id:
        try:
            bump_roster_revision(period_id)
        except Exception:
            log.exception("Failed to bump deleted assignment roster period %s", period_id)
    if not instance.__dict__.pop("_workforce_preinvalidated", False):
        try:
            work_date = instance.slot_date or instance.slot.date
            _enqueue(instance.shift.pharmacy_id, instance.user_id, work_date)
            for span in getattr(instance, "_workforce_deleted_attendance", ()):
                _enqueue(*span)
        except Exception:
            log.exception("Failed to invalidate deleted assignment %s", getattr(instance, "pk", None))




def _bump_period_for_slot(slot):
    try:
        work_date = slot.date
        pharmacy_id = slot.shift.pharmacy_id
        period = RosterPeriod.objects.filter(
            pharmacy_id=pharmacy_id,
            week_start=work_date - timedelta(days=work_date.weekday()),
        ).first()
        if period and ShiftSlotAssignment.objects.filter(slot=slot, is_rostered=True).exists():
            bump_roster_revision(period.pk)
    except Exception:
        log.exception("Failed to bump roster revision for slot %s", getattr(slot, "pk", None))


@receiver(post_save, sender=ShiftSlot)
@receiver(post_delete, sender=ShiftSlot)
def roster_slot_changed(sender, instance, **kwargs):
    _bump_period_for_slot(instance)


@receiver(post_save, sender=Shift)
def roster_shift_changed(sender, instance, **kwargs):
    try:
        period_ids = set()
        for assignment in ShiftSlotAssignment.objects.filter(shift=instance, is_rostered=True).select_related("slot"):
            work_date = assignment.slot_date or assignment.slot.date
            period = RosterPeriod.objects.filter(
                pharmacy_id=instance.pharmacy_id,
                week_start=work_date - timedelta(days=work_date.weekday()),
            ).first()
            if period:
                period_ids.add(period.pk)
        for period_id in period_ids:
            bump_roster_revision(period_id)
    except Exception:
        log.exception("Failed to bump roster revision for shift %s", getattr(instance, "pk", None))


@receiver(post_save, sender=WorkforceLeaveRequest)
@receiver(post_delete, sender=WorkforceLeaveRequest)
def workforce_leave_changed(sender, instance, **kwargs):
    from organizations.timezone import get_pharmacy_timezone

    try:
        tz = get_pharmacy_timezone(instance.pharmacy)
        current = instance.start_at.astimezone(tz).date()
        end = instance.end_at.astimezone(tz).date()
    except Exception:
        current = instance.start_at.date()
        end = instance.end_at.date()

    while current <= end:
        _enqueue(instance.pharmacy_id, instance.user_id, current)
        current += timedelta(days=1)

    if instance.slot_assignment_id:
        try:
            assignment = instance.slot_assignment
            if assignment and assignment.is_rostered:
                bump_for_assignment(assignment)
        except Exception:
            log.exception(
                "Failed to bump roster revision for leave %s",
                getattr(instance, "pk", None),
            )


@receiver(post_save, sender=MembershipWorkSettings)
def work_settings_changed(sender, instance, **kwargs):
    membership = instance.membership
    for period_id in TimesheetPeriod.objects.filter(
        pharmacy_id=membership.pharmacy_id,
    ).exclude(status=TimesheetPeriod.Status.LOCKED).values_list("pk", flat=True):
        Timesheet.objects.filter(period_id=period_id, user_id=membership.user_id).update(needs_rebuild=True)
        transaction.on_commit(
            lambda pid=period_id, uid=membership.user_id: rebuild_timesheet_task.delay(pid, uid),
            robust=True,
        )


@receiver(pre_save, sender=EmploymentEngagement)
def employment_engagement_before_save(sender, instance, using, **kwargs):
    instance._previous_effective_from = (
        sender.objects.using(using).filter(pk=instance.pk).values_list("effective_from", flat=True).first()
        if instance.pk else None
    )


@receiver(post_save, sender=EmploymentEngagement)
def employment_engagement_changed(sender, instance, **kwargs):
    membership = instance.membership
    affected_from = min(instance.effective_from, getattr(instance, "_previous_effective_from", None) or instance.effective_from)
    for period_id in TimesheetPeriod.objects.filter(
        pharmacy_id=membership.pharmacy_id,
        end_date__gte=affected_from,
    ).exclude(status=TimesheetPeriod.Status.LOCKED).values_list("pk", flat=True):
        # Approved timesheets keep the terms that were reviewed; locked periods are excluded above.
        if Timesheet.objects.filter(period_id=period_id, user_id=membership.user_id).exclude(
            status=Timesheet.Status.APPROVED,
        ).update(needs_rebuild=True):
            transaction.on_commit(
                lambda pid=period_id, uid=membership.user_id: rebuild_timesheet_task.delay(pid, uid),
                robust=True,
            )


@receiver(post_save, sender=RosterPeriod)
def roster_period_changed(sender, instance, **kwargs):
    # Publication/unpublication changes which roster is authoritative for comparison.
    dates = (instance.week_start, instance.week_end)
    assignments = ShiftSlotAssignment.objects.filter(
        shift__pharmacy_id=instance.pharmacy_id, is_rostered=True,
    ).filter(Q(slot_date__range=dates) | Q(slot_date__isnull=True, slot__date__range=dates))
    local_periods = Q(pharmacy_id=instance.pharmacy_id, start_date__lte=instance.week_end,
                      end_date__gte=instance.week_start)
    with transaction.atomic():
        spans = {
            span for span in _linked_attendance_spans(assignments, lock=True)
            if span[0] != instance.pharmacy_id or span[2] < instance.week_start or span[3] > instance.week_end
        }
        affected = local_periods
        for pharmacy_id, _, first, last in spans:
            affected |= Q(pharmacy_id=pharmacy_id, start_date__lte=last, end_date__gte=first)
        periods = TimesheetPeriod.objects.select_for_update(of=("self",), no_key=True).filter(
            affected,
        ).order_by("pk")
        for period in periods:
            if period.status == TimesheetPeriod.Status.LOCKED:
                continue
            sheets = period.timesheets.all()
            if period.pharmacy_id != instance.pharmacy_id or not (
                period.start_date <= instance.week_end and period.end_date >= instance.week_start
            ):
                sheets = sheets.filter(user_id__in={
                    user_id for pharmacy_id, user_id, first, last in spans
                    if pharmacy_id == period.pharmacy_id and first <= period.end_date and last >= period.start_date
                })
            sheets.update(needs_rebuild=True)
            for user_id in sheets.values_list("user_id", flat=True):
                transaction.on_commit(
                    lambda pid=period.pk, uid=user_id: rebuild_timesheet_task.delay(pid, uid),
                    robust=True,
                )
