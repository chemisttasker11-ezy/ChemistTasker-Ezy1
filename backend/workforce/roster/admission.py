"""The worker lock and eligibility boundary for legacy internal roster writers."""
from django.core.exceptions import ValidationError
from workforce.roster.slot_locking import lock_roster_workers
from workforce.roster.validation import worker_issues


def guard_internal_roster_assignment(*, worker, pharmacy, work_date, start_time, end_time, role, exclude_assignment_id=None):
    # Leave approval takes this same User lock before reviewing its exact
    # affected assignment set. NOWAIT follows the established roster lock order
    # and refuses contention instead of deadlocking a slot-first legacy editor.
    lock_roster_workers([worker.pk])
    errors, _warnings = worker_issues(pharmacy, worker, work_date, start_time, end_time, role,
                                      exclude_assignment_id=exclude_assignment_id)
    if errors:
        raise ValidationError([row['message'] for row in errors])
