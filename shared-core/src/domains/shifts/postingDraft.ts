import { buildShiftDraftSlotPayload, type ShiftDraftSlot, type ShiftDraftOccurrence } from './draftSlots';
import { isPrivateShiftBooking } from './visibility';
import { mapShift } from './mappers';
import type { ShiftApi } from '../../types';
import { locumPharmacistRateError } from './commercialRates';

/** Australian Superannuation Guarantee rate from 1 July 2025; the locum "super on top" default. */
export const SUPER_GUARANTEE_PERCENT = 12;

export function getShiftPostingOwnerAdjustedRate(shift: {
  ownerAdjustedRate?: string | number | null;
  owner_adjusted_rate?: string | number | null;
  ownerBonus?: string | number | null;
  owner_bonus?: string | number | null;
}) {
  return shift.ownerAdjustedRate ?? shift.owner_adjusted_rate ?? shift.ownerBonus ?? shift.owner_bonus;
}

/** Calculated rates are display defaults; only explicit edits can change loaded slot rates. */
export function haveShiftPostingSlotRatesChanged(
  initialRates: readonly (string | number | null | undefined)[],
  rows: readonly { rate: string; dirty?: boolean }[],
): boolean {
  const normalize = (value: string | number | null | undefined) => value == null || value === '' ? null : Number(value);
  return rows.some((row, index) => row.dirty && normalize(row.rate) !== normalize(initialRates[index]));
}

/** Pure posting state shared by web and native; host presentation/state stays outside this domain. */
export interface ShiftPostingDraft {
  pharmacyId: number | ''; roleNeeded: string; employmentType: string; description: string; vacancyCount?: string;
  workloadTags: string[]; supportOnShift: { role: string; count: number }[]; mustHave: string[]; niceToHave: string[];
  visibility: string; escalationRegion?: string; escalationDates: Record<string, string | null | undefined>; dedicatedUserId: number | null;
  editingShiftId: string | number | null; flexibleTiming: boolean; singleUserOnly: boolean;
  postAnonymously: boolean; canPostAnonymously: boolean; hasTravel: boolean; hasAccommodation: boolean; isUrgent: boolean;
  slots: ShiftDraftSlot[]; expandedSlots: ShiftDraftOccurrence[]; slotRateRows: { rate: string }[];
  rateType: string; ownerBonus: string; paymentPreference: string; locumSuperIncluded: boolean;
  rateWeekday: string; rateSaturday: string; rateSunday: string; ratePublicHoliday: string; rateEarlyMorning: string; rateLateNight: string;
  ftptPayMode: 'HOURLY' | 'ANNUAL'; minHourly: string; maxHourly: string; minAnnual: string; maxAnnual: string; superPercent: string;
  showNotifyPharmacyStaff: boolean; showNotifyFavoriteStaff: boolean; showNotifyChainMembers: boolean;
  notifyPharmacyStaff: boolean; notifyFavoriteStaff: boolean; notifyChainMembers: boolean;
  wideningNoticeEdits?: Partial<{
    notifyPharmacyStaff: boolean;
    notifyFavoriteStaff: boolean;
    notifyChainMembers: boolean;
  }>;
  slotsModified?: boolean; ratesModified?: boolean;
}

/** Midnight-crossing shifts are valid; equal clock minutes produce a zero/ambiguous window. */
export function isValidShiftPostingTimeRange(startTime: string, endTime: string): boolean {
  const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
  return validTime(startTime) && validTime(endTime) && startTime.slice(0, 5) !== endTime.slice(0, 5);
}

export function validateShiftPostingDraft(draft: Pick<ShiftPostingDraft, 'pharmacyId'|'roleNeeded'|'employmentType'|'slots'|'ftptPayMode'|'minHourly'|'maxHourly'|'minAnnual'|'maxAnnual'|'superPercent'|'vacancyCount'>
  & Partial<Pick<ShiftPostingDraft, 'slotRateRows'|'rateWeekday'|'rateSaturday'|'rateSunday'|'ratePublicHoliday'|'rateEarlyMorning'|'rateLateNight'|'editingShiftId'|'slotsModified'|'ratesModified'>>): string | null {
  if (!draft.pharmacyId || !draft.roleNeeded || !draft.employmentType) return 'Choose a pharmacy, role and type of work.';
  const locum = ['LOCUM', 'CASUAL'].includes(draft.employmentType);
  if (!locum && draft.vacancyCount !== undefined && (!/^[1-9]\d{0,3}$/.test(draft.vacancyCount) || Number(draft.vacancyCount) > 1000)) return 'Enter a whole number of vacancies between 1 and 1000.';
  if (!locum && Number(draft.vacancyCount) > 1 && draft.slots.length) return 'For multiple permanent vacancies, describe the working pattern in the advertisement and assign each employee their roster after hiring.';
  if (locum && !draft.slots.length) return 'Add at least one date before posting.';
  if (locum) {
    for (const slot of draft.slots) {
      if (!isValidShiftPostingTimeRange(slot.startTime, slot.endTime)) {
        return 'Select a valid shift start and end time; they cannot be the same.';
      }
    }
  }
  if (!locum && draft.ftptPayMode === 'HOURLY' && (!draft.minHourly || !draft.maxHourly)) return 'Enter minimum and maximum hourly rates.';
  if (!locum && draft.ftptPayMode === 'ANNUAL' && (!draft.minAnnual || !draft.maxAnnual || !draft.superPercent)) return 'Enter minimum and maximum annual pay and super percentage.';
  if (!draft.editingShiftId || draft.slotsModified !== false || draft.ratesModified !== false) {
    const rates = [...(draft.slotRateRows ?? []).map(row => row.rate), draft.rateWeekday, draft.rateSaturday,
      draft.rateSunday, draft.ratePublicHoliday, draft.rateEarlyMorning, draft.rateLateNight];
    for (const rate of rates) {
      const error = locumPharmacistRateError(draft, rate);
      if (error) return error;
    }
  }
  return null;
}

export function buildShiftPostingPayload(draft: ShiftPostingDraft): Record<string, unknown> {
  const privateBooking = isPrivateShiftBooking(draft.dedicatedUserId);
  const locum = ['LOCUM','CASUAL'].includes(draft.employmentType);
  const includeSlots = !draft.editingShiftId || draft.slotsModified !== false || draft.ratesModified === true;
  const includeRates = !draft.editingShiftId || draft.ratesModified !== false;
  const payload: Record<string, unknown> = {
    pharmacy: draft.pharmacyId, role_needed: draft.roleNeeded, employment_type: draft.employmentType, description: draft.description,
    workload_tags: draft.workloadTags, support_on_shift: draft.supportOnShift, must_have: draft.mustHave, nice_to_have: draft.niceToHave,
    visibility: privateBooking ? 'LOCUM_CASUAL' : draft.visibility,
    flexible_timing: draft.flexibleTiming, single_user_only: draft.singleUserOnly,
    post_anonymously: !privateBooking && draft.canPostAnonymously && draft.postAnonymously,
    has_travel: draft.hasTravel, has_accommodation: draft.hasAccommodation, is_urgent: draft.isUrgent,
    ...(includeRates ? { rate_type: draft.roleNeeded === 'PHARMACIST' ? draft.rateType : null, owner_adjusted_rate: draft.roleNeeded !== 'PHARMACIST' && draft.ownerBonus ? Number(draft.ownerBonus) : null } : {}),

    payment_preference: locum ? draft.paymentPreference || null : null,
    ...(includeSlots ? { slots: buildShiftDraftSlotPayload(draft.slots, draft.expandedSlots, draft.slotRateRows) } : {}),
  };
  if (draft.escalationRegion !== undefined) payload.escalation_region = privateBooking ? '' : draft.escalationRegion;
  if (draft.escalationRegion !== undefined || Object.prototype.hasOwnProperty.call(draft.escalationDates, 'REGION')) {
    payload.escalate_to_region = privateBooking ? null : draft.escalationDates.REGION || null;
  }
  for (const tier of ['LOCUM_CASUAL','OWNER_CHAIN','ORG_CHAIN','PLATFORM']) {
    payload[`escalate_to_${tier.toLowerCase()}`] = privateBooking ? null : draft.escalationDates[tier] || null;
  }
  if (privateBooking) payload.dedicated_user = draft.dedicatedUserId;
  if (locum) payload.super_percent = draft.locumSuperIncluded ? SUPER_GUARANTEE_PERCENT : 0;
  if (includeRates && draft.roleNeeded === 'PHARMACIST') {
    for (const [field,value] of Object.entries({weekday:draft.rateWeekday,saturday:draft.rateSaturday,sunday:draft.rateSunday,public_holiday:draft.ratePublicHoliday,early_morning:draft.rateEarlyMorning,late_night:draft.rateLateNight})) payload[`rate_${field}`] = value || null;
  }
  if (!draft.editingShiftId) {
    payload.notify_pharmacy_staff = !privateBooking && draft.showNotifyPharmacyStaff && draft.notifyPharmacyStaff;
    payload.notify_favorite_staff = !privateBooking && draft.showNotifyFavoriteStaff && draft.notifyFavoriteStaff;
    payload.notify_chain_members = !privateBooking && draft.showNotifyChainMembers && draft.notifyChainMembers;
  } else if (!privateBooking && draft.wideningNoticeEdits) {
    const edits = draft.wideningNoticeEdits;
    if (draft.showNotifyPharmacyStaff && typeof edits.notifyPharmacyStaff === 'boolean')
      payload.notify_pharmacy_staff = edits.notifyPharmacyStaff;
    if (draft.showNotifyFavoriteStaff && typeof edits.notifyFavoriteStaff === 'boolean')
      payload.notify_favorite_staff = edits.notifyFavoriteStaff;
    if (draft.showNotifyChainMembers && typeof edits.notifyChainMembers === 'boolean')
      payload.notify_chain_members = edits.notifyChainMembers;
  }
  if (!locum) Object.assign(payload, draft.ftptPayMode === 'HOURLY'
    ? {min_hourly_rate:draft.minHourly||null,max_hourly_rate:draft.maxHourly||null,min_annual_salary:null,max_annual_salary:null,super_percent:null}
    : {min_hourly_rate:null,max_hourly_rate:null,min_annual_salary:draft.minAnnual||null,max_annual_salary:draft.maxAnnual||null,super_percent:draft.superPercent||null});
  return payload;
}

/** New FT/PT purchases retain posting terms, not the legacy pharmacy-rate update envelope.
 * The ordinary posting/edit builder and already saved request bodies keep their exact shape.
 * Server validation still rejects every unsupported field and canonicalizes the retained terms.
 */
export function buildPostingPurchasePayload(draft: ShiftPostingDraft): Record<string, unknown> {
  const payload = buildShiftPostingPayload(draft);
  if (!draft.editingShiftId && ['FULL_TIME', 'PART_TIME'].includes(draft.employmentType)) {
    if (draft.vacancyCount !== undefined) {
      // Preserve incomplete input in the draft/signature; validation runs before
      // quoting, and the server requires an integer before any purchase.
      payload.vacancy_count = /^[1-9]\d{0,3}$/.test(draft.vacancyCount)
        ? Number(draft.vacancyCount) : draft.vacancyCount;
    }
    for (const period of ['weekday', 'saturday', 'sunday', 'public_holiday', 'early_morning', 'late_night']) {
      delete payload[`rate_${period}`];
    }
  }
  return payload;
}

/** Review card for an unsaved draft: the submitted payload, shown with one slot per concrete date as workers see it. */
export function buildShiftPostingPreview(draft: ShiftPostingDraft, pharmacyDetail: unknown) {
  return mapShift({
    ...buildShiftPostingPayload(draft), id: 0, created_at: new Date().toISOString(), pharmacy_detail: pharmacyDetail ?? null,
    slots: draft.expandedSlots.map((slot, index) => ({
      id: index + 1, date: slot.date, start_time: slot.startTime, end_time: slot.endTime, rate: draft.slotRateRows[index]?.rate || null,
    })),
  } as unknown as ShiftApi);
}
