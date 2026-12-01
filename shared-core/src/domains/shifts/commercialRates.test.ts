import { describe, expect, it } from 'vitest';
import { isLocumPharmacistWork, locumPharmacistRateError } from './commercialRates';
import { validateShiftPostingDraft } from './postingDraft';

const context = { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM' };
describe('approved locum pharmacist commercial floor', () => {
  it.each(['49.99', '0', '-1', '49.999', '1e2', 'NaN', Infinity, true, '9007199254740992'])('refuses invalid or low %s', rate => {
    expect(locumPharmacistRateError(context, rate)).toContain('50.00');
  });
  it.each(['50', '50.00', 50, '55.25', '130.44'])('keeps exact or higher %s', rate => {
    expect(locumPharmacistRateError(context, rate)).toBeNull();
  });
  it('does not infer the floor from the pharmacist role or casual work alone', () => {
    expect(isLocumPharmacistWork({role_needed:'PHARMACIST', employment_type:'LOCUM'})).toBe(true);
    for (const employmentType of ['FULL_TIME', 'PART_TIME', 'CASUAL', undefined]) {
      expect(locumPharmacistRateError({...context, employmentType}, '30.00')).toBeNull();
    }
    expect(locumPharmacistRateError({...context, roleNeeded:'ASSISTANT'}, '30.00')).toBeNull();
  });
  it('requires corrected new drafts while leaving a historical text edit untouched', () => {
    const draft = {...context, pharmacyId:1, slots:[{date:'2026-12-15', startTime:'09:00', endTime:'17:00',
      isRecurring:false, recurringDays:[], recurringEndDate:''}], slotRateRows:[{rate:'49.99'}],
      ftptPayMode:'HOURLY' as const, minHourly:'',maxHourly:'',minAnnual:'',maxAnnual:'',superPercent:''};
    expect(validateShiftPostingDraft(draft)).toContain('50.00');
    expect(validateShiftPostingDraft({...draft, slotRateRows:[{rate:'50.00'}]})).toBeNull();
    expect(validateShiftPostingDraft({...draft, editingShiftId:7, slotsModified:false, ratesModified:false})).toBeNull();
    expect(validateShiftPostingDraft({...draft, editingShiftId:7, slotsModified:false, ratesModified:true})).toContain('50.00');
  });
});
