import { fetchApi, getSessionGeneration } from '../../transport/application';
import { buildQuery } from '../../utils/serialization';

const outcomeKinds = ['cancelled', 'offer_expired', 'no_show_reported', 'no_show_confirmed', 'no_show_dismissed', 'no_show_reviewed'] as const;
export type BookingHistoryOutcomeKind = (typeof outcomeKinds)[number];

export interface BookingHistoryOutcome {
  key: string;
  outcome: BookingHistoryOutcomeKind;
  state: string | null;
  workDates: string[];
  pharmacyName: string | null;
  workerName: string | null;
  caseId: string | null;
}

export interface BookingHistoryOutcomesPage {
  results: BookingHistoryOutcome[];
  /** An opaque cursor for the same scope, never a URL to follow. */
  next: string | null;
}

export type BookingHistoryOutcomesOptions =
  | { side: 'worker'; cursor?: string }
  | { side: 'pharmacy'; pharmacyId?: number; cursor?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
const isOutcome = (value: unknown): value is BookingHistoryOutcomeKind => outcomeKinds.some(kind => kind === value);

function mapOutcome(value: unknown): BookingHistoryOutcome {
  if (!isRecord(value)) throw new Error('Invalid booking history response.');
  const { key, outcome, state, work_dates, pharmacy_name, worker_name, case_id } = value;
  if (typeof key !== 'string' || !key || !isOutcome(outcome) || !nullableString(state)
    || !Array.isArray(work_dates) || !work_dates.every(date => typeof date === 'string')
    || !nullableString(pharmacy_name) || !nullableString(worker_name) || !nullableString(case_id)) {
    throw new Error('Invalid booking history response.');
  }
  return { key, outcome, state, workDates: work_dates, pharmacyName: pharmacy_name, workerName: worker_name, caseId: case_id };
}

/** Read one bounded page of the current worker's or manager's retained booking outcomes. */
export async function fetchBookingHistoryOutcomes(options: BookingHistoryOutcomesOptions): Promise<BookingHistoryOutcomesPage> {
  const generation = getSessionGeneration();
  const query = buildQuery({
    side: options.side,
    pharmacy_id: options.side === 'pharmacy' ? options.pharmacyId : undefined,
    cursor: options.cursor,
  });
  const data = await fetchApi<unknown>(`/booking-history-outcomes/${query}`);
  if (generation !== getSessionGeneration()) throw new Error('Session changed while loading booking history.');
  if (!isRecord(data) || !Array.isArray(data.results) || !nullableString(data.next)) {
    throw new Error('Invalid booking history response.');
  }
  return { results: data.results.map(mapOutcome), next: data.next };
}
