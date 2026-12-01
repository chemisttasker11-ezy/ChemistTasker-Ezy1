import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildPostingPurchasePayload, buildShiftPostingPayload, buildShiftPostingPreview, validateShiftPostingDraft, haveShiftPostingSlotRatesChanged, getShiftPostingOwnerAdjustedRate, SUPER_GUARANTEE_PERCENT, type ShiftPostingDraft } from './postingDraft';
import { expandShiftDraftSlots } from './draftSlots';
import { mapShift } from './mappers';
import type { ShiftApi } from '../../types';
const draft = (): ShiftPostingDraft => ({
  pharmacyId:1, roleNeeded:'PHARMACIST', employmentType:'LOCUM', description:'Review draft',
  workloadTags:[], supportOnShift:[], mustHave:[], niceToHave:[], visibility:'PLATFORM',
  escalationDates:{PLATFORM:'2026-10-19T00:00:00Z'}, dedicatedUserId:null, editingShiftId:null,
  flexibleTiming:true, singleUserOnly:false, postAnonymously:true, canPostAnonymously:true,
  hasTravel:true, hasAccommodation:true, isUrgent:true,
  slots:[{date:'2026-10-19',startTime:'09:00',endTime:'17:00',isRecurring:false,recurringDays:[],recurringEndDate:''}],
  expandedSlots:[], slotRateRows:[{rate:'90'}], rateType:'FIXED', ownerBonus:'', paymentPreference:'ABN',
  locumSuperIncluded:false, rateWeekday:'65', rateSaturday:'70', rateSunday:'80',
  ratePublicHoliday:'100', rateEarlyMorning:'', rateLateNight:'', ftptPayMode:'HOURLY',
  minHourly:'', maxHourly:'', minAnnual:'', maxAnnual:'', superPercent:'',
  showNotifyPharmacyStaff:true, showNotifyFavoriteStaff:true, showNotifyChainMembers:true,
  notifyPharmacyStaff:true, notifyFavoriteStaff:true, notifyChainMembers:true,
});
const purchaseContracts = JSON.parse(readFileSync(new URL('../../../../backend/testing/fixtures/posting_purchase_payload_contract.json', import.meta.url), 'utf8')) as {
  cases: { name: string; draft: ShiftPostingDraft; legacy_payload: Record<string, unknown>; purchase_payload: Record<string, unknown> }[];
};
describe('optional organization regional audience', () => {
  it('retains the selected region and exact scheduled instant in posting and purchase payloads', () => {
    const input = { ...draft(), visibility: 'REGION', escalationRegion: 'north', escalationDates: { REGION: '2026-10-19T03:45:00Z' } };
    for (const build of [buildShiftPostingPayload, buildPostingPurchasePayload]) {
      expect(build(input)).toMatchObject({ visibility: 'REGION', escalation_region: 'north', escalate_to_region: '2026-10-19T03:45:00Z' });
    }
  });
  it('removes regional reach from a dedicated booking even when retained form values request it', () => {
    const input = { ...draft(), dedicatedUserId: 81, visibility: 'REGION', escalationRegion: 'north', escalationDates: { REGION: '2026-10-19T03:45:00Z' } };
    expect(buildShiftPostingPayload(input)).toMatchObject({ visibility: 'LOCUM_CASUAL', escalation_region: '', escalate_to_region: null });
  });
});
describe('posting purchase payload boundary', () => {
  it.each(purchaseContracts.cases)('binds the real $name builder to the strict backend quote/prepare fixture', ({ draft: input, legacy_payload, purchase_payload }) => {
    const before = JSON.stringify(input);
    expect(buildShiftPostingPayload(input)).toEqual(legacy_payload);
    expect(buildPostingPurchasePayload(input)).toEqual(purchase_payload);
    expect(Object.keys(legacy_payload).filter(key => !(key in purchase_payload)).sort()).toEqual([
      'rate_early_morning', 'rate_late_night', 'rate_public_holiday', 'rate_saturday', 'rate_sunday', 'rate_weekday',
    ]);
    expect(JSON.stringify(input)).toBe(before);
    expect(buildShiftPostingPayload(input)).toEqual(legacy_payload);
  });
  it.each(['LOCUM', 'CASUAL'])('keeps every %s legacy posting/default-rate field unchanged', employmentType => {
    const input = { ...draft(), employmentType };
    expect(buildPostingPurchasePayload(input)).toEqual(buildShiftPostingPayload(input));
    expect(buildShiftPostingPayload(input).rate_weekday).toBe('65');
  });
  it.each(['FULL_TIME', 'PART_TIME'])('keeps every existing %s edit field unchanged', employmentType => {
    const input = { ...draft(), employmentType, editingShiftId: 42 };
    expect(buildPostingPurchasePayload(input)).toEqual(buildShiftPostingPayload(input));
    expect(buildShiftPostingPayload(input).rate_weekday).toBe('65');
  });
  it('preserves non-pharmacist posting terms and the original hourly/annual values', () => {
    const input = { ...draft(), roleNeeded: 'ASSISTANT', employmentType: 'PART_TIME', ownerBonus: '7.50', minHourly: '25', maxHourly: '30' };
    expect(buildPostingPurchasePayload(input)).toEqual(buildShiftPostingPayload(input));
    expect(buildPostingPurchasePayload(input)).toMatchObject({ owner_adjusted_rate: 7.5, min_hourly_rate: '25', max_hourly_rate: '30' });
  });
});
describe('getShiftPostingOwnerAdjustedRate', () => {
  it.each(['ownerAdjustedRate', 'owner_adjusted_rate', 'ownerBonus', 'owner_bonus'] as const)('reads %s', (field) => {
    expect(getShiftPostingOwnerAdjustedRate({ [field]: '7.50' })).toBe('7.50');
  });
  it('prefers mapped, API, then legacy values, preserving zero', () => {
    const shift = { ownerAdjustedRate: 0, owner_adjusted_rate: '8.00', ownerBonus: '9.00', owner_bonus: '10.00' };
    expect(getShiftPostingOwnerAdjustedRate(shift)).toBe(0);
    expect(getShiftPostingOwnerAdjustedRate({ ...shift, ownerAdjustedRate: null })).toBe('8.00');
    expect(getShiftPostingOwnerAdjustedRate({ ...shift, ownerAdjustedRate: null, owner_adjusted_rate: null })).toBe('9.00');
    expect(getShiftPostingOwnerAdjustedRate({})).toBeUndefined();
  });
});

describe('shared posting payload', () => {
  it.each(['7.50', '0.00'])('preserves the stored owner bonus %s on a mobile pricing edit', (storedRate) => {
    const shift = mapShift({ id: 10, role_needed: 'ASSISTANT', visibility: 'PLATFORM', owner_adjusted_rate: storedRate } as ShiftApi);
    const input = {
      ...draft(), editingShiftId: shift.id, roleNeeded: shift.roleNeeded,
      ownerBonus: String(getShiftPostingOwnerAdjustedRate(shift) ?? ''),
      slotsModified: false, slotRateRows: [{ rate: '105', dirty: true }],
      ratesModified: haveShiftPostingSlotRatesChanged(['90.00'], [{ rate: '105', dirty: true }]),
    };
    input.expandedSlots = expandShiftDraftSlots(input.slots);
    expect(buildShiftPostingPayload(input)).toMatchObject({
      owner_adjusted_rate: Number(storedRate), slots: [{ rate: '105.00' }],
    });
  });
  it.each([null, ''])('omits slots on a text edit when an originally %j rate was auto-filled', (originalRate) => {
    const slotRateRows = [{ rate: '90', dirty: false }, { rate: '70', dirty: true }];
    const input = {
      ...draft(), editingShiftId: 10, description: 'Updated text', slotsModified: false, slotRateRows,
      ratesModified: haveShiftPostingSlotRatesChanged([originalRate, '70.00'], slotRateRows),
    };
    const payload = buildShiftPostingPayload(input);
    expect(input.ratesModified).toBe(false);
    expect(payload).toHaveProperty('description', 'Updated text');
    expect(payload).not.toHaveProperty('slots');
    expect(payload).not.toHaveProperty('rate_weekday');
  });
  it.each([null, '90.00'])('persists an explicit date rate edit against the originally %j rate', (originalRate) => {
    const input = { ...draft(), editingShiftId: 10, slotsModified: false };
    input.expandedSlots = expandShiftDraftSlots(input.slots);
    const slotRateRows = [{ rate: '105', dirty: true }];
    expect(buildShiftPostingPayload({
      ...input, slotRateRows, ratesModified: haveShiftPostingSlotRatesChanged([originalRate], slotRateRows),
    })).toHaveProperty('slots', [expect.objectContaining({ rate: '105.00' })]);
    const revertedRows = [{ rate: originalRate ?? '', dirty: true }];
    expect(buildShiftPostingPayload({
      ...input, slotRateRows: revertedRows, ratesModified: haveShiftPostingSlotRatesChanged([originalRate], revertedRows),
    })).not.toHaveProperty('slots');
  });
  it('persists a date rate edit even when the timetable is unchanged', () => {
    const input = { ...draft(), editingShiftId: 10, slotsModified: false, ratesModified: true };
    input.expandedSlots = expandShiftDraftSlots(input.slots);
    input.slotRateRows = [{ rate: '105' }];
    expect(buildShiftPostingPayload(input)).toHaveProperty('slots', [expect.objectContaining({ rate: '105.00' })]);
    expect(buildShiftPostingPayload({ ...input, ratesModified: false })).not.toHaveProperty('slots');
  });
  it('keeps the date override above the pharmacy guide and carries extras to every host', () => {
    const input=draft(); input.expandedSlots=expandShiftDraftSlots(input.slots);
    expect(buildShiftPostingPayload(input)).toMatchObject({rate_weekday:'65',slots:[{rate:'90.00'}],has_travel:true,has_accommodation:true,is_urgent:true,flexible_timing:true});
  });
  it('makes dedicated bookings private independently of host embedding', () => {
    const input={...draft(),dedicatedUserId:7};
    expect(buildShiftPostingPayload(input)).toMatchObject({dedicated_user:7,visibility:'LOCUM_CASUAL',post_anonymously:false,notify_pharmacy_staff:false,notify_favorite_staff:false,notify_chain_members:false,escalate_to_platform:null});
  });
  it('never replays notification commands on an edit or an unavailable chain', () => {
    expect(buildShiftPostingPayload({...draft(),editingShiftId:4})).not.toHaveProperty('notify_pharmacy_staff');
    expect(buildShiftPostingPayload({...draft(),showNotifyChainMembers:false})).toHaveProperty('notify_chain_members',false);
  });
  it('switches salary contracts without stale hourly or locum terms', () => {
    expect(buildShiftPostingPayload({...draft(),employmentType:'FULL_TIME',ftptPayMode:'ANNUAL',minAnnual:'80000',maxAnnual:'100000',superPercent:'12'})).toMatchObject({min_hourly_rate:null,max_hourly_rate:null,min_annual_salary:'80000',max_annual_salary:'100000',super_percent:'12',payment_preference:null});
    expect(validateShiftPostingDraft({...draft(),slots:[]})).toBe('Add at least one date before posting.');
  });
  it('rejects invalid and zero-duration shift windows without blocking legitimate overnight shifts', () => {
    const base = draft();
    expect(validateShiftPostingDraft({...base, slots:[{...base.slots[0],startTime:'09:00',endTime:'09:00'}]})).toMatch(/start and end time/);
    expect(validateShiftPostingDraft({...base, slots:[{...base.slots[0],startTime:'25:00',endTime:'17:00'}]})).toMatch(/start and end time/);
    expect(validateShiftPostingDraft({...base, slots:[{...base.slots[0],startTime:'22:00',endTime:'06:00'}]})).toBeNull();
    expect(validateShiftPostingDraft(base)).toBeNull();
  });
  it('adds super at the current guarantee rate when a locum post includes it', () => {
    expect(SUPER_GUARANTEE_PERCENT).toBe(12);
    expect(buildShiftPostingPayload({...draft(),locumSuperIncluded:true})).toHaveProperty('super_percent',12);
  });
  it('previews every concrete date of a weekly repeat, not only the recurrence base', () => {
    const input={...draft(),slots:[{date:'2026-10-19',startTime:'09:00',endTime:'17:00',isRecurring:true,recurringDays:[1],recurringEndDate:'2026-11-02'}],slotRateRows:[]};
    input.expandedSlots=expandShiftDraftSlots(input.slots);
    expect(buildShiftPostingPayload(input).slots).toHaveLength(1);
    const preview=buildShiftPostingPreview(input,{name:'Test Pharmacy'});
    expect(preview.slots.map((slot:any)=>[slot.id,slot.date])).toEqual([[1,'2026-10-19'],[2,'2026-10-26'],[3,'2026-11-02']]);
    expect(preview.pharmacyDetail).toEqual({name:'Test Pharmacy'});
  });
  it('omits slots and rates when editing description without timetable changes', () => {
    // Negative test: text-only edit must not resend slots/rates that invalidate pending offers
    const textEdit = { ...draft(), editingShiftId: 10, description: 'Updated text', slotsModified: false, ratesModified: false };
    const textPayload = buildShiftPostingPayload(textEdit);
    expect(textPayload).toHaveProperty('description', 'Updated text');
    expect(textPayload).not.toHaveProperty('slots');
    expect(textPayload).not.toHaveProperty('rate_weekday');

    // Positive control: modifying slots on edit or creating new shift sends slots and rates
    const modifiedEdit = { ...draft(), editingShiftId: 10, slotsModified: true, ratesModified: true };
    const modifiedPayload = buildShiftPostingPayload(modifiedEdit);
    expect(modifiedPayload).toHaveProperty('slots');
    expect(modifiedPayload).toHaveProperty('rate_weekday', '65');
  });
});
