import { describe, expect, it } from 'vitest';
import { formatPharmacyShiftInstant, pharmacyPostingDate, shiftPostingDateWindow, splitPostableDates } from './postingWindow';

describe('M5-04 post-shift date window', () => {
  it.each([
    ['2026-11-07', '2027-05-31'],
    ['2026-12-31', '2027-06-30'],
    ['2027-08-30', '2028-02-29'],
    ['2028-02-29', '2028-08-31'],
    ['2026-03-31', '2026-09-30'],
  ])('keeps today %s through the full sixth following month %s', (today, maxIso) => {
    expect(shiftPostingDateWindow(today)).toEqual({ minIso: today, maxIso });
  });
  it('sorts and deduplicates valid days without DST midnight conversion', () => {
    expect(splitPostableDates([
      '2026-11-06', '2026-11-08', '2027-05-31', '2027-06-01',
      '2026-11-08', 'not a date',
    ], '2026-11-07')).toEqual({
      valid: ['2026-11-08', '2027-05-31'],
      past: ['2026-11-06'],
      late: ['2027-06-01'],
    });
  });
  it('accepts local Sydney DST transition days as calendar dates', () => {
    expect(splitPostableDates(['2026-10-04', '2026-10-05'], '2026-10-04').valid)
      .toEqual(['2026-10-04', '2026-10-05']);
  });
  it('discards malformed calendar days, never returns Invalid Date', () => {
    expect(splitPostableDates(['2026-02-30', '2026-13-01', 'Invalid Date'], '2026-01-01'))
      .toEqual({ valid: [], past: [], late: [] });
  });
  it('uses the pharmacy date at month and DST boundaries, including location fallback', () => {
    const now = new Date('2026-01-31T13:30:00Z');
    expect(shiftPostingDateWindow(pharmacyPostingDate('Australia/Perth', now)).maxIso).toBe('2026-07-31');
    expect(shiftPostingDateWindow(pharmacyPostingDate('Australia/Sydney', now)).maxIso).toBe('2026-08-31');
    expect(pharmacyPostingDate('invalid', now, 'WA')).toBe('2026-01-31');
    expect(pharmacyPostingDate(null, now, 'NSW', '2880')).toBe('2026-02-01');
    expect(pharmacyPostingDate('Australia/Sydney', new Date('2026-10-03T14:30:00Z'))).toBe('2026-10-04');
  });
});


describe('site-authoritative shift instant labels', () => {
  it('uses the pharmacy date across the QLD/NSW border at midnight', () => {
    const instant = '2026-12-03T13:30:00Z';
    const brisbane = formatPharmacyShiftInstant(instant, 'Australia/Brisbane');
    const sydney = formatPharmacyShiftInstant(instant, 'Australia/Sydney');
    expect(brisbane).toMatch(/3 Dec 2026.+11:30 pm AEST/);
    expect(sydney).toMatch(/4 Dec 2026.+12:30 am AEDT/);
    expect(formatPharmacyShiftInstant('2026-12-03T23:30:00+10:00', 'Australia/Brisbane')).toBe(brisbane);
  });

  it('keeps each end of an overnight shift on the right date across a DST change', () => {
    const start = '2026-10-03T13:30:00Z';
    const end = '2026-10-03T17:30:00Z';
    expect(formatPharmacyShiftInstant(start, 'Australia/Brisbane')).toMatch(/3 Oct 2026.+11:30 pm AEST/);
    expect(formatPharmacyShiftInstant(end, 'Australia/Brisbane')).toMatch(/4 Oct 2026.+3:30 am AEST/);
    expect(formatPharmacyShiftInstant(start, 'Australia/Sydney')).toMatch(/3 Oct 2026.+11:30 pm AEST/);
    expect(formatPharmacyShiftInstant(end, 'Australia/Sydney')).toMatch(/4 Oct 2026.+4:30 am AEDT/);
  });

  it('does not display unresolved or unzoned timestamps as device time or UTC', () => {
    expect(formatPharmacyShiftInstant('2026-12-03T13:30:00Z')).toBeNull();
    expect(formatPharmacyShiftInstant('2026-12-03T13:30:00Z', 'not/a-zone')).toBeNull();
    expect(formatPharmacyShiftInstant('2026-12-03T23:30', 'Australia/Brisbane')).toBeNull();
    expect(formatPharmacyShiftInstant('2026-02-30T23:30:00Z', 'Australia/Brisbane')).toBeNull();
  });
});
