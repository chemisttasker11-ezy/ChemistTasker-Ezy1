import { describe, expect, it } from 'vitest';
import { ROLE_LABELS } from '../../constants/roles';
import { SHIFT_AUDIENCE_LEVELS } from '../shifts/audience';
import { postingPurchaseSnapshot, postingPurchaseValue } from './postingPurchasePresentation';

describe('retained posting snapshot labels', () => {
  it('renders the reviewed work using ordinary display labels without changing its frozen payload', () => {
    const payload = Object.freeze({ employment_type: 'FULL_TIME', role_needed: 'PHARMACIST', visibility: 'PLATFORM' });
    expect(postingPurchaseSnapshot(payload)).toEqual([
      ['Employment Type', 'Full-time'], ['Role Needed', 'Pharmacist'], ['Visibility', 'ChemistTasker'],
    ]);
    expect(payload).toEqual({ employment_type: 'FULL_TIME', role_needed: 'PHARMACIST', visibility: 'PLATFORM' });
  });

  it('uses the existing canonical role and audience labels, including the Explorer display name', () => {
    for (const [code, label] of Object.entries(ROLE_LABELS)) {
      expect(postingPurchaseSnapshot({ role_needed: code })).toEqual([['Role Needed', label]]);
    }
    expect(postingPurchaseSnapshot({ role_needed: 'EXPLORER' })).toEqual([['Role Needed', 'New to pharmacy']]);
    for (const { key, label } of SHIFT_AUDIENCE_LEVELS) {
      expect(postingPurchaseSnapshot({ visibility: key })).toEqual([['Visibility', label]]);
    }
    expect(postingPurchaseSnapshot({ employment_type: 'PART_TIME' })).toEqual([['Employment Type', 'Part-time']]);
  });

  it('does not guess unknown, malformed, or prototype-named values', () => {
    for (const value of ['FUTURE_ROLE', 'pharmacist', ' FULL_TIME ', 'constructor', '__proto__', '']) {
      for (const key of ['role_needed', 'employment_type', 'visibility']) {
        expect(postingPurchaseSnapshot({ [key]: value })[0][1]).toBe(value);
      }
    }
  });

  it('keeps null, zero, booleans and non-string values on the existing presentation path', () => {
    for (const value of [null, undefined, 0, false, [], { code: 'PLATFORM' }]) {
      for (const key of ['role_needed', 'employment_type', 'visibility']) {
        expect(postingPurchaseSnapshot({ [key]: value })[0][1]).toBe(postingPurchaseValue(value));
      }
    }
  });

  it('does not translate free text, nested facts, identifiers, amounts or policy values', () => {
    const slots = Object.freeze([Object.freeze({ visibility: 'PLATFORM', start_time: '09:00', rate: '50.00' })]);
    const payload = Object.freeze({ description: 'FULL_TIME PHARMACIST PLATFORM', pharmacy: 101, rate: '50.00', slots });
    expect(postingPurchaseSnapshot(payload)).toEqual([
      ['Description', 'FULL_TIME PHARMACIST PLATFORM'], ['Pharmacy', '101'], ['Rate', '50.00'],
      ['Slots', 'Visibility: PLATFORM; Start Time: 09:00; Rate: 50.00'],
    ]);
    expect(payload.slots).toBe(slots);
    expect(postingPurchaseValue({ entitlement: 'FULL_TIME', lifecycle: 'PLATFORM' })).toBe('Entitlement: FULL_TIME; Lifecycle: PLATFORM');
  });
});
