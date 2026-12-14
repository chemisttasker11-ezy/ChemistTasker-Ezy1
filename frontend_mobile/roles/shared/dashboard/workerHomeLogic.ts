// Pure helpers for the worker Homes and shells (pharmacist, other staff, explorer).
export type Workspace = 'internal' | 'platform';

/** Tab 3 follows the workspace switch: internal staff get their roster, platform locums their invoices. */
export const workerTab3 = (workspace: string) => (workspace === 'platform' ? 'invoice' : 'roster');

/** Route names that count as the tab-3 root for a workspace (`invoices` is the older alias of `invoice`). */
const tab3Roots = (workspace: string) => (workspace === 'platform' ? ['invoice', 'invoices'] : ['roster']);

/**
 * Where to land when the workspace flips while the old tab-3 screen is open, or null to stay.
 * Only the tab root moves; an inner screen (a draft invoice) and every other tab keep their place.
 */
export function tab3Landing(persona: string, path: string, from: string, to: string): string | null {
  if (from === to || workerTab3(from) === workerTab3(to)) return null;
  const onOldTab = tab3Roots(from).some((name) => path === `/${persona}/${name}`);
  return onOldTab ? `/${persona}/${workerTab3(to)}` : null;
}

type PharmacyLike = {
  name?: string | null;
  streetAddress?: string | null;
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
};

export type BookedShiftLike = {
  id: number;
  pharmacyName?: string | null;
  pharmacyDetail?: PharmacyLike | null;
  roleNeeded?: string | null;
  slots?: Array<{ id?: number | null; date?: string | null; startTime?: string | null; endTime?: string | null }> | null;
  assignedOccurrences?: Array<{
    assignmentId?: number | null; slotId: number; date: string; startTime: string; endTime: string;
    displayTimezone?: string | null;
  }> | null;
};

export type RosterRowLike = {
  id: number;
  shift?: number | null;
  slotDate?: string | null;
  isUnpublished?: boolean | null;
  coverReleasedAt?: string | null;
  requestTiming?: { timezone?: string; startsAt?: string; endsAt?: string } | null;
  slotDetail?: { date?: string | null; startTime?: string | null; endTime?: string | null } | null;
  shiftDetail?: { id?: number | null; pharmacyName?: string | null; roleNeeded?: string | null } | null;
};

type PublishedRosterWireRow = {
  assignment_id?: unknown;
  pharmacy_id?: unknown;
  pharmacy_name?: unknown;
  slot_date?: unknown;
  role?: unknown;
  cover_released_at?: unknown;
  request_timing?: { timezone?: unknown; starts_at?: unknown; ends_at?: unknown } | null;
};

const positiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const optionalString = (value: unknown) => typeof value === 'string' ? value : undefined;

/** The published roster API returns only this worker. Still validate identity and scope before displaying Home. */
export function personalPublishedRoster(value: unknown, workerId: number, pharmacyId?: number | null): RosterRowLike[] | null {
  const result = value as { worker_id?: unknown; total_shifts?: unknown; shifts?: unknown } | null;
  if (!positiveId(workerId) || result?.worker_id !== workerId || !Array.isArray(result.shifts)
    || result.total_shifts !== result.shifts.length || (pharmacyId != null && !positiveId(pharmacyId))) return null;

  const rows: RosterRowLike[] = [];
  const seen = new Set<number>();
  for (const item of result.shifts) {
    const row = item as PublishedRosterWireRow | null;
    if (!positiveId(row?.assignment_id) || !positiveId(row.pharmacy_id) || seen.has(row.assignment_id)) return null;
    seen.add(row.assignment_id);
    if (pharmacyId != null && row.pharmacy_id !== pharmacyId) continue;

    rows.push({
      id: row.assignment_id,
      slotDate: optionalString(row.slot_date),
      coverReleasedAt: optionalString(row.cover_released_at),
      shiftDetail: { pharmacyName: optionalString(row.pharmacy_name), roleNeeded: optionalString(row.role) },
      requestTiming: {
        timezone: optionalString(row.request_timing?.timezone),
        startsAt: optionalString(row.request_timing?.starts_at),
        endsAt: optionalString(row.request_timing?.ends_at),
      },
    });
  }
  return rows;
}

type AssignmentOwner = { userId?: unknown; user_id?: unknown; user?: unknown; userDetail?: unknown; user_detail?: unknown };

/** The older team roster endpoint includes colleagues. Match My roster's ID aliases and reject unknown ownership. */
export function ownRosterAssignments<T extends AssignmentOwner>(rows: T[], userId: number | null | undefined): T[] {
  if (userId == null || !Number.isFinite(userId) || userId <= 0) return [];
  return rows.filter((row) => {
    for (const value of [row.userId, row.user_id, row.user, row.userDetail, row.user_detail]) {
      const id = Number(typeof value === 'object' && value ? (value as { id?: unknown }).id : value);
      if (Number.isFinite(id) && id > 0) return id === userId;
    }
    return false;
  });
}

export type WorkerShift = {
  key: string;
  shiftId: number | null;
  /** `roster` rows are internal rostered shifts (My roster); `booked` rows are confirmed shift bookings. */
  source: 'booked' | 'roster';
  timezone: string;
  pharmacyName: string;
  /** Street address for Directions; roster rows carry only the pharmacy name. */
  address: string;
  role: string;
  date: string;
  startTime: string;
  endTime: string;
  start: Date;
  end: Date;
};

const DAY_MS = 86_400_000;

export const addressOf = (pharmacy?: PharmacyLike | null) =>
  [pharmacy?.streetAddress, pharmacy?.suburb, pharmacy?.state, pharmacy?.postcode].filter(Boolean).join(', ');

type WallInstant = (wallMinute: string, zone: string) => string | null;

/** Home can rank only the worker's verified booked occurrences, never the template or the phone's timezone. */
export function bookedShiftOverview(shifts: BookedShiftLike[], now: Date, resolveWallInstant: WallInstant) {
  const rows: WorkerShift[] = [];
  let timingUnavailable = false;
  const seen = new Set<string>();
  for (const shift of shifts) {
    if (!Array.isArray(shift.assignedOccurrences)) {
      // An older confirmed endpoint can still establish a booking, not a date-specific start.
      timingUnavailable ||= Boolean(shift.slots?.length);
      continue;
    }
    for (const occurrence of shift.assignedOccurrences) {
      if (!occurrence || !Number.isSafeInteger(occurrence.slotId) || occurrence.slotId <= 0) {
        timingUnavailable = true;
        continue;
      }
      const { date, startTime, endTime, displayTimezone } = occurrence;
      const civil = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
      const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
      if (!displayTimezone || !Number.isFinite(civil) || new Date(civil).toISOString().slice(0, 10) !== date
        || !time.test(startTime) || !time.test(endTime)) {
        timingUnavailable = true;
        continue;
      }
      const startClock = startTime.length === 5 ? startTime + ':00' : startTime;
      const endClock = endTime.length === 5 ? endTime + ':00' : endTime;
      if (startClock === endClock) {
        timingUnavailable = true;
        continue;
      }
      const endDate = endClock < startClock ? new Date(civil + DAY_MS).toISOString().slice(0, 10) : date;
      const startMinute = resolveWallInstant(`${date}T${startClock.slice(0, 5)}`, displayTimezone);
      const endMinute = resolveWallInstant(`${endDate}T${endClock.slice(0, 5)}`, displayTimezone);
      const startAt = startMinute ? Date.parse(startMinute) + Number(startClock.slice(6)) * 1000 : NaN;
      const endAt = endMinute ? Date.parse(endMinute) + Number(endClock.slice(6)) * 1000 : NaN;
      if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
        timingUnavailable = true;
        continue;
      }
      if (endAt <= now.getTime()) continue;
      const key = `booked-${shift.id}-${occurrence.slotId}-${date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        key,
        shiftId: shift.id,
        source: 'booked',
        timezone: displayTimezone,
        pharmacyName: shift.pharmacyDetail?.name || shift.pharmacyName || 'Pharmacy',
        address: addressOf(shift.pharmacyDetail),
        role: shift.roleNeeded ?? '',
        date,
        startTime,
        endTime,
        start: new Date(startAt),
        end: new Date(endAt),
      });
    }
  }
  return { rows: rows.sort((a, b) => a.start.getTime() - b.start.getTime()), timingUnavailable };
}

/** Format the booked date, not the device-local date of its instant. */
export function bookedDayLabel(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
  }).format(new Date(`${date}T12:00:00Z`));
}

type PharmacyWallMinute = (instant: string, zone: string) => string;
const ROSTER_DAYS = 7;
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;

function rosterDayStamp(day: string) {
  const stamp = /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === day ? stamp : NaN;
}

/** A bounded read covers pharmacy-local today, the previous overnight and the next six days in either hemisphere. */
export function rosterDateWindow(now: Date) {
  const day = (offset: number) => new Date(now.getTime() + offset * DAY_MS).toISOString().slice(0, 10);
  return { startDate: day(-2), endDate: day(ROSTER_DAYS) };
}

/** Seven pharmacy-local dates, including an overnight shift still in progress. */
export function workerWeek(rows: WorkerShift[], now: Date, formatMinute: PharmacyWallMinute) {
  const todayByZone = new Map<string, number>();
  return rows.filter(({ timezone, date, start, end }) => {
    if (end <= now) return false;
    if (!todayByZone.has(timezone)) {
      todayByZone.set(timezone, rosterDayStamp(formatMinute(now.toISOString(), timezone).slice(0, 10)));
    }
    const daysAway = (rosterDayStamp(date) - todayByZone.get(timezone)!) / DAY_MS;
    return (daysAway >= 0 && daysAway < ROSTER_DAYS) || (daysAway === -1 && start <= now);
  });
}

/** Use the server's occurrence instants (including the offset chosen at a DST fold). Never guess from the phone. */
export function rosterShifts(rows: RosterRowLike[], now: Date, formatMinute: PharmacyWallMinute) {
  const list: WorkerShift[] = [];
  let timingUnavailable = false;
  for (const row of rows) {
    if (row.isUnpublished || row.coverReleasedAt) continue;
    const date = row.slotDate ?? row.slotDetail?.date ?? '';
    const { timezone, startsAt, endsAt } = row.requestTiming ?? {};
    const day = rosterDayStamp(date);
    const start = startsAt && timestamp.test(startsAt) ? Date.parse(startsAt) : NaN;
    const end = endsAt && timestamp.test(endsAt) ? Date.parse(endsAt) : NaN;
    if (!timezone || !startsAt || !endsAt || !Number.isFinite(day)
      || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      timingUnavailable = true;
      continue;
    }
    // The server uses offset-bearing pharmacy wall times, including agreed times that differ from the slot template.
    const localStart = formatMinute(startsAt, timezone);
    const localEnd = formatMinute(endsAt, timezone);
    const endDay = rosterDayStamp(localEnd.slice(0, 10));
    if (localStart !== startsAt.slice(0, 16) || localEnd !== endsAt.slice(0, 16)
      || localStart.slice(0, 10) !== date || (endDay !== day && endDay !== day + DAY_MS)) {
      timingUnavailable = true;
      continue;
    }
    list.push({
      timezone,
      key: `roster-${row.id}`,
      shiftId: row.shiftDetail?.id ?? row.shift ?? null,
      source: 'roster',
      pharmacyName: row.shiftDetail?.pharmacyName || 'Pharmacy',
      address: '',
      role: row.shiftDetail?.roleNeeded ?? '',
      date, startTime: startsAt.slice(11, 19), endTime: endsAt.slice(11, 19),
      start: new Date(start),
      end: new Date(end),
    });
  }
  return { rows: workerWeek(list, now, formatMinute).sort((a, b) => a.start.getTime() - b.start.getTime()), timingUnavailable };
}

/** How long before the start the Now card offers Clock in (and how it reads "soon"). */
export const CLOCK_IN_LEAD_HOURS = 2;
/** A shift starting within this many hours, or already running, takes the Now card. */
export const NOW_CARD_HOURS = 12;

export const isRunning = (shift: WorkerShift, now: Date) => shift.start <= now && now < shift.end;
export const canClockIn = (shift: WorkerShift, now: Date) =>
  now < shift.end && shift.start.getTime() - now.getTime() <= CLOCK_IN_LEAD_HOURS * 3_600_000;
export const isSoon = (shift: WorkerShift, now: Date) =>
  now < shift.end && shift.start.getTime() - now.getTime() <= NOW_CARD_HOURS * 3_600_000;

/** "Starts in 45 min", "Starts in 3 h", "On now, until 5pm" is built by the caller from `isRunning`. */
export function startsIn(start: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((start.getTime() - now.getTime()) / 60_000));
  if (minutes < 1) return 'Starts now';
  if (minutes < 60) return `Starts in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return `Starts in ${hours}h`;
}

export type WorkerStepKey = 'retry' | 'clockedIn' | 'soon' | 'payment' | 'profile' | 'upcoming' | 'availability' | 'publish';

const pick = <K extends string>(rows: Array<[K, unknown]>, fallback: K): K => rows.find(([, on]) => Boolean(on))?.[0] ?? fallback;

/**
 * Worker Home next step, first match wins: the shift they are on or about to start, then money waiting on a
 * pharmacy, then profile gaps that block applying, then the next shift further out. Otherwise platform locums
 * publish availability to pharmacies, internal staff set the hours their manager rosters.
 * A failed source takes precedence over any lower-priority step that depends on ruling that source out.
 */
export const workerStep = (t: {
  clockedIn: boolean; soon: boolean; payment: boolean; profile: boolean; upcoming: boolean; platform: boolean;
  clockFailed: boolean; shiftsFailed: boolean; awaitingFailed: boolean; progressFailed: boolean;
}): WorkerStepKey =>
  pick<WorkerStepKey>([['retry', t.clockFailed], ['clockedIn', t.clockedIn], ['retry', t.shiftsFailed],
    ['soon', t.soon], ['retry', t.awaitingFailed], ['payment', t.payment], ['retry', t.progressFailed], ['profile', t.profile],
    ['upcoming', t.upcoming]], t.platform ? 'publish' : 'availability');

export type ExplorerStepKey = 'retry' | 'profile' | 'interests' | 'talent' | 'shifts';

/** Explorer Home: profile, interests, then Talent Board or shifts; retry unknown higher-priority sources first. */
export const explorerStep = (t: {
  profile: boolean; interests: boolean; noPost: boolean; onboardingFailed: boolean; postsFailed: boolean;
}): ExplorerStepKey =>
  pick<ExplorerStepKey>([['retry', t.onboardingFailed], ['profile', t.profile], ['interests', t.interests],
    ['retry', t.postsFailed], ['talent', t.noPost]], 'shifts');

export type ShiftRequestLike = {
  id: number;
  requestedBy?: number | null;
  pharmacyName?: string | null;
  slotDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  status?: string | null;
  createdAt?: string | null;
};
export type LeaveLike = {
  id: number;
  user?: number | null;
  leaveType?: string | null;
  status?: string | null;
  dateApplied?: string | null;
  startAt?: string | null;
  slotDate?: string | null;
  pharmacyName?: string | null;
};

export type RequestRow = {
  key: string;
  kind: 'shift' | 'leave';
  title: string;
  date: string | null;
  dateLabel: string;
  startTime: string;
  endTime: string;
  status: string;
  pharmacyName: string;
  at: string;
};

const STATUS_WORDS: Record<string, string> = {
  PENDING: 'Waiting',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
  AUTO_PUBLISHED: 'Shared with the team',
};
export const requestStatus = (status?: string | null) => STATUS_WORDS[String(status ?? '').toUpperCase()] ?? 'Sent';

/**
 * The worker's own shift and leave requests, newest first. The backend already limits worker-shift-requests to the
 * worker, but /leave-requests/ also lists leave at pharmacies the caller manages, so leave is kept only when it
 * belongs to `userId`; unknown ownership is dropped, never shown.
 */
export function myRequests(shiftRequests: ShiftRequestLike[], leave: LeaveLike[], userId: number | null | undefined): RequestRow[] {
  if (userId == null) return [];
  const rows: RequestRow[] = [
    ...shiftRequests
      .filter((row) => row.requestedBy == null || row.requestedBy === userId)
      .map((row) => ({
        key: `shift-${row.id}`,
        kind: 'shift' as const,
        title: 'Shift request',
        date: row.slotDate ?? null,
        dateLabel: '',
        startTime: row.startTime ?? '',
        endTime: row.endTime ?? '',
        status: requestStatus(row.status),
        pharmacyName: row.pharmacyName ?? '',
        at: row.createdAt ?? row.slotDate ?? '',
      })),
    ...leave
      .filter((row) => row.user === userId)
      .map((row) => ({
        key: `leave-${row.id}`,
        kind: 'leave' as const,
        title: `${leaveWord(row.leaveType)} leave`,
        date: row.startAt ?? row.slotDate ?? row.dateApplied ?? null,
        dateLabel: row.startAt || row.slotDate ? '' : 'Applied ',
        startTime: '',
        endTime: '',
        status: requestStatus(row.status),
        pharmacyName: row.pharmacyName ?? '',
        at: row.dateApplied ?? '',
      })),
  ];
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** "PERSONAL_CARERS" -> "Personal carers". */
function leaveWord(type?: string | null) {
  const words = String(type ?? '').replace(/_/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Your';
}

/** Worker Home uses the current workspace only; an Explorer fallback never supplies matches. */
export function workerMatchSurface<T>(persona: string, community: boolean, dashboard?: {
  discoveryFallback?: boolean;
  recommended_shifts?: T[];
} | null) {
  return {
    title: community ? 'Community matches' : 'Shifts for you',
    browseLabel: community ? 'Browse community shifts' : 'Browse public shifts',
    route: `/${persona}/shifts?section=${community ? 'community' : 'public'}`,
    shifts: dashboard?.discoveryFallback === true ? undefined : dashboard?.recommended_shifts,
  };
}
