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
export type PrivatePostingAutomaticWidening = { everyHours: 12 | 24 | 48 };
export type PrivatePostingPayload = Pick<ShiftPostingDraft, typeof PRIVATE_POSTING_FIELDS[number]> & {
  /** A draft-only relative plan; never a posted schedule or approval. */
  automaticWidening?: PrivatePostingAutomaticWidening;
};

export function privatePostingAutomaticWidening(value: unknown): PrivatePostingAutomaticWidening | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1) return;
  const hours = (value as { everyHours?: unknown }).everyHours;
  if (hours === 12 || hours === 24 || hours === 48) return { everyHours: hours };
}
export interface PrivatePostingDraft {
  id: string; pharmacy_id: number; revision: number; payload: PrivatePostingPayload;
  created_at: string; updated_at: string;
}
export interface PrivatePostingDraftWrite {
  id: string; pharmacy_id: number; expected_revision: number; payload: PrivatePostingPayload;
}
export function capturePrivatePostingDraft(draft: ShiftPostingDraft, automaticWideningHours?: number): PrivatePostingPayload {
  const payload = Object.fromEntries(PRIVATE_POSTING_FIELDS.map(key => [key, draft[key]]));
  // Derived permissions, editing identities, computed occurrences and load/error
  // state are never restored as authority. Explicit slot-rate edits survive.
  payload.slotRateRows = draft.slotRateRows.map(row => ({ rate: row.rate, dirty: Boolean((row as { dirty?: boolean }).dirty) }));
  if (automaticWideningHours !== undefined) {
    const relative = privatePostingAutomaticWidening({ everyHours: automaticWideningHours });
    if (!relative) throw new Error('Choose a valid automatic widening interval before saving this draft.');
    // The private button never saves the currently calculated dates as manual
    // dates; payment capture omits this option and keeps its reviewed payload.
    return JSON.parse(JSON.stringify({ ...payload, automaticWidening: relative, escalationDates: {} })) as PrivatePostingPayload;
  }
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

/** Read-only recovery check. An exact unknown-outcome write may already have
 * committed, but its original expected revision remains in the command until
 * the user explicitly retries it. A competing editor's revision is never adopted. */
export async function inspectPrivateDraftRecovery(
  site: number, saved: Pick<PrivatePostingDraft, 'id' | 'revision'> | undefined,
  pending: PrivatePostingDraftWrite | undefined,
  get: (id: string) => Promise<PrivatePostingDraft>,
  samePayload: (a: unknown, b: unknown) => boolean,
): Promise<PrivatePostingDraft | null> {
  const changed = () => new Error('The saved private draft changed while you were signed out. Review it or discard the saved inputs.');
  const verify = (row: PrivatePostingDraft, id: string, revision: number, exact?: PrivatePostingDraftWrite) => {
    if (row.id !== id || row.pharmacy_id !== site) throw changed();
    if (row.revision !== revision && !(exact && row.revision === exact.expected_revision + 1
      && samePayload(row.payload, exact.payload))) throw changed();
    return row;
  };
  if (pending && (pending.pharmacy_id !== site ||
      (pending.expected_revision !== 0 && (!saved || saved.id !== pending.id || saved.revision !== pending.expected_revision)) ||
      (saved?.id === pending.id && saved.revision !== pending.expected_revision))) throw changed();
  let row: PrivatePostingDraft | null = null;
  if (saved) {
    row = verify(await get(saved.id), saved.id, saved.revision, pending?.id === saved.id ? pending : undefined);
  }
  if (pending && pending.expected_revision === 0 && pending.id !== saved?.id) {
    try {
      const created = await get(pending.id);
      if (created.id !== pending.id || created.pharmacy_id !== site || created.revision !== 1
        || !samePayload(created.payload, pending.payload)) throw changed();
      // A Save as new with a lost response still owns the original exact command.
      // Do not switch the selected identity until that command is acknowledged.
    } catch (cause: unknown) {
      if (!cause || typeof cause !== 'object' || !('status' in cause) || cause.status !== 404) throw cause;
    }
  }
  return row;
}
