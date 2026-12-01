import { operationalRequest } from '../../transport/operational';
import type { ShiftPostingDraft } from './postingDraft';

export const PRIVATE_POSTING_FIELDS = [
  'roleNeeded', 'employmentType', 'description', 'vacancyCount', 'workloadTags', 'supportOnShift', 'mustHave', 'niceToHave',
  'dedicatedUserId', 'singleUserOnly', 'rateType', 'ownerBonus', 'paymentPreference', 'locumSuperIncluded',
  'rateWeekday', 'rateSaturday', 'rateSunday', 'ratePublicHoliday', 'rateEarlyMorning', 'rateLateNight',
  'ftptPayMode', 'minHourly', 'maxHourly', 'minAnnual', 'maxAnnual', 'superPercent', 'slots', 'slotRateRows',
  'notifyPharmacyStaff', 'notifyFavoriteStaff', 'notifyChainMembers', 'hasTravel', 'hasAccommodation', 'isUrgent',
  'flexibleTiming', 'visibility', 'escalationRegion', 'escalationDates', 'postAnonymously',
] as const satisfies readonly (keyof ShiftPostingDraft)[];
export type PrivatePostingPayload = Pick<ShiftPostingDraft, typeof PRIVATE_POSTING_FIELDS[number]>;
export interface PrivatePostingDraft {
  id: string; pharmacy_id: number; revision: number; payload: PrivatePostingPayload;
  created_at: string; updated_at: string;
}
export interface PrivatePostingDraftWrite {
  id: string; pharmacy_id: number; expected_revision: number; payload: PrivatePostingPayload;
}
export function capturePrivatePostingDraft(draft: ShiftPostingDraft): PrivatePostingPayload {
  const payload = Object.fromEntries(PRIVATE_POSTING_FIELDS.map(key => [key, draft[key]]));
  // Derived permissions, editing identities, computed occurrences and load/error
  // state are never restored as authority. Explicit slot-rate edits survive.
  payload.slotRateRows = draft.slotRateRows.map(row => ({ rate: row.rate, dirty: Boolean((row as { dirty?: boolean }).dirty) }));
  return JSON.parse(JSON.stringify(payload)) as PrivatePostingPayload;
}

/** Apply only known form inputs; the host keeps its live pharmacy and capability scope. */
export function restorePrivatePostingDraft(payload: PrivatePostingPayload, setters: Record<string, (value: any) => void>) {
  for (const field of PRIVATE_POSTING_FIELDS) if (Object.prototype.hasOwnProperty.call(payload, field)) setters[field]?.(payload[field]);
}
export const privatePostingDrafts = {
  list: (pharmacyId: number) => operationalRequest<PrivatePostingDraft[]>('/shift-posting-drafts/', { query: { pharmacy_id: pharmacyId } }),
  get: (id: string) => operationalRequest<PrivatePostingDraft>(`/shift-posting-drafts/${encodeURIComponent(id)}/`),
  save: (body: PrivatePostingDraftWrite) => operationalRequest<PrivatePostingDraft>('/shift-posting-drafts/', { method: 'POST', body }),
  remove: (id: string, revision: number) => operationalRequest<void>(`/shift-posting-drafts/${encodeURIComponent(id)}/`, { method: 'DELETE', body: { expected_revision: revision } }),
};
