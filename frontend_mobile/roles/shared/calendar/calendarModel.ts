import { endOfMonth, endOfWeek, format, isValid, startOfMonth, startOfWeek } from 'date-fns';

export type ItemType = 'all' | 'events' | 'notes' | 'birthdays';

export type ChecklistLine = {
  id: number;
  label: string;
  done: boolean;
  completedBy?: string[];
};

export type CalendarItem = {
  id: number | string;
  seriesId?: number;
  isOccurrence?: boolean;
  type: 'event' | 'note' | 'birthday';
  title: string;
  date: Date;
  time?: string;
  allDay?: boolean;
  source: string;
  assignees?: string[];
  assigneeMembershipIds?: number[];
  status?: string;
  completedBy?: string[];
  checklistItems?: ChecklistLine[];
  readOnly?: boolean;
  description?: string;
  eventData?: any;
  noteData?: any;
};

/** Weekly planning loads the selected week (Monday start); the month view loads the whole month. */
export const calendarFeedRange = (showWeek: boolean, selectedDay: Date, currentMonth: Date) => {
  const start = showWeek ? startOfWeek(selectedDay, { weekStartsOn: 1 }) : startOfMonth(currentMonth);
  const end = showWeek ? endOfWeek(selectedDay, { weekStartsOn: 1 }) : endOfMonth(start);
  return { from: format(start, 'yyyy-MM-dd'), to: format(end, 'yyyy-MM-dd') };
};

/** The route may request a pharmacy, but membership scope always wins. */
export function pickAllowedCalendarPharmacyId(memberships: readonly any[], requested?: unknown): number | null {
  const allowed = memberships
    .map((row) => Number(row?.pharmacyId ?? row?.pharmacy_id ?? row?.pharmacyDetail?.id ?? row?.pharmacy?.id))
    .filter((id) => Number.isInteger(id) && id > 0);
  const candidate = Number(requested);
  return allowed.includes(candidate) ? candidate : allowed[0] ?? null;
}

export const mapNoteChecklistItems = (note: any): ChecklistLine[] =>
  ((note?.checklist_items ?? note?.checklistItems ?? []) as any[]).map((line: any) => ({
    id: Number(line?.id),
    label: String(line?.label ?? ''),
    done: Boolean(line?.done),
    completedBy: Array.isArray(line?.completed_by) ? line.completed_by : line?.completedBy,
  }));

export const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const normalizeList = (data: any) =>
  Array.isArray(data?.results) ? data.results : Array.isArray(data) ? data : [];

export const toDate = (value?: string | null) => {
  if (!value) return null;
  const base = String(value);
  const normalized = base.includes('T') ? base : `${base}T00:00:00`;
  const parsed = new Date(normalized);
  return isValid(parsed) ? parsed : null;
};

export const formatTimeRange = (start?: string | null, end?: string | null) => {
  if (!start && !end) return undefined;
  const trim = (time?: string | null) => (time ? time.slice(0, 5) : '');
  return [trim(start), trim(end)].filter(Boolean).join(' - ');
};

export const ROLE_LABELS: Record<string, string> = {
  PHARMACIST: 'Pharmacist',
  INTERN: 'Intern Pharmacist',
  TECHNICIAN: 'Dispensary Technician',
  ASSISTANT: 'Pharmacy Assistant',
  STUDENT: 'Pharmacy Student',
  CONTACT: 'Contact',
};

export const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  LOCUM: 'Locum',
  CASUAL: 'Casual',
  SHIFT_HERO: 'Shift Hero',
};

export const formatChoiceLabel = (value: any, labels: Record<string, string>) => {
  const key = String(value ?? '').trim().toUpperCase();
  return key
    ? labels[key] ??
        key
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, (char) => char.toUpperCase())
    : '';
};

export const parseTime = (value?: string | null) => {
  if (!value) return { hours: 9, minutes: 0 };
  const [hours, minutes] = value.split(':').map((part) => Number(part));
  return {
    hours: Number.isFinite(hours) ? hours : 9,
    minutes: Number.isFinite(minutes) ? minutes : 0,
  };
};

export const formatTime = (hours: number, minutes: number) => {
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return `${hh}:${mm}`;
};
// One 15s budget spans retries; auth refresh remains separately owned.
export async function withCalendarRequestBudget<T>(
  operation: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
