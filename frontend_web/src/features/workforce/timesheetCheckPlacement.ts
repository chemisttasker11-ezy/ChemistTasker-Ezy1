import type { TimesheetCheck, TimesheetDay } from './types';

const numericId = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

export const timesheetDayKey = (day: TimesheetDay): string =>
  `${day.date}-${day.session_id ?? 'roster'}-${day.assignment_id ?? 'none'}`;

export const isTimesheetCheckCleared = (check: TimesheetCheck) =>
  check.decision?.decision === 'RESOLVED' || check.decision?.decision === 'WAIVED';

/** Never attach an ambiguous check to the first punch or roster item for a date. */
export function placeTimesheetChecks(days: TimesheetDay[], checks: TimesheetCheck[]) {
  const rows = new Map<string, TimesheetCheck[]>();
  const dated = new Map<string, TimesheetCheck[]>();
  const undated: TimesheetCheck[] = [];
  const add = (target: Map<string, TimesheetCheck[]>, key: string, check: TimesheetCheck) => {
    const existing = target.get(key);
    if (existing) existing.push(check);
    else target.set(key, [check]);
  };
  for (const check of checks) {
    if (!check.work_date) { undated.push(check); continue; }
    const sessionId = numericId(check.details?.session_id);
    const assignmentId = numericId(check.details?.assignment_id);
    const matching = sessionId != null || assignmentId != null
      ? days.filter(day => day.date === check.work_date &&
          (sessionId == null || day.session_id === sessionId) &&
          (assignmentId == null || day.assignment_id === assignmentId))
      : [];
    if (matching.length === 1) add(rows, timesheetDayKey(matching[0]), check);
    else add(dated, check.work_date, check);
  }
  return { rows, dated, undated, cleared: checks.filter(isTimesheetCheckCleared).length };
}
