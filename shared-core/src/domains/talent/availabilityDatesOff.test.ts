import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availabilityDateOffValues, availabilityPitchSnapshot } from './availabilityDatesOff';

const regular = { date: '2030-01-01', startTime: '09:00', endTime: '17:00', isAllDay: false,
  isRecurring: true, recurringDays: [0, 1, 2, 3, 4, 5, 6], recurringEndDate: '2030-01-04', notes: 'Draft note' };

describe('saved availability dates off and explicit public copies', () => {
  it('builds a whole-date negative with matching alerts disabled and rejects invalid or past dates', () => {
    expect(availabilityDateOffValues('2030-01-02', '2030-01-01')).toEqual({ date: '2030-01-02', start_time: '00:00',
      end_time: '23:59', is_all_day: true, is_unavailable: true, is_recurring: false, recurring_days: [],
      recurring_end_date: null, notify_new_shifts: false, notes: '' });
    for (const date of ['2029-12-31', '2030-02-30', '2030-1-02', 'bad']) {
      expect(() => availabilityDateOffValues(date, '2030-01-01')).toThrow('Choose today or a future date');
    }
  });
  it('excludes dates off from all positive rows while retaining independent regular hours and snapshots', () => {
    const rows = [regular, { ...regular, isRecurring: false, date: '2030-01-02' },
      { date: '2030-01-02', isUnavailable: true, notes: 'Private reason' }];
    const before = JSON.stringify(rows);
    const snapshot = availabilityPitchSnapshot(rows, { today: '2030-01-01' });
    expect(snapshot.map(row => row.date)).toEqual(['2030-01-01', '2030-01-03', '2030-01-04']);
    expect(snapshot.every(row => row.notes === 'Draft note')).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain('Private reason');
    expect(JSON.stringify(rows)).toBe(before);
    rows.pop();
    expect(snapshot.map(row => row.date)).toEqual(['2030-01-01', '2030-01-03', '2030-01-04']);
    expect(availabilityPitchSnapshot(rows, { today: '2030-01-01' }).map(row => row.date)).toContain('2030-01-02');
  });
  it('accepts wire and mapped fields, does not publish a negative as a positive, and preserves native note privacy', () => {
    const off = availabilityDateOffValues('2030-01-02', '2030-01-01');
    expect(availabilityPitchSnapshot([off], { today: '2030-01-01' })).toEqual([]);
    const slots = availabilityPitchSnapshot([regular, off], { today: '2030-01-01', includeNotes: false });
    expect(slots.map(row => row.date)).toEqual(['2030-01-01', '2030-01-03', '2030-01-04']);
    expect(slots.every(row => row.notes === '')).toBe(true);
  });
  it('never copies overnight work into the next date off but permits an exclusive midnight end', () => {
    const off = { date: '2030-01-02', isUnavailable: true };
    const base = { ...regular, isRecurring: false, date: '2030-01-01', startTime: '22:00' };
    expect(availabilityPitchSnapshot([{ ...base, endTime: '07:00' }, off], { today: '2030-01-01' })).toEqual([]);
    expect(availabilityPitchSnapshot([{ ...base, endTime: '22:00' }, off], { today: '2030-01-01' })).toEqual([]);
    expect(availabilityPitchSnapshot([{ ...base, endTime: '00:00' }, off], { today: '2030-01-01' })).toHaveLength(1);
  });
  it('copies upcoming recurrence even when its start is older than the one-year expansion bound', () => {
    const rows = [{ ...regular, date: '2027-01-01' }];
    expect(availabilityPitchSnapshot(rows, { today: '2030-01-01' }).map(row => row.date)).toEqual(
      ['2030-01-01', '2030-01-02', '2030-01-03', '2030-01-04']);
  });
  it('keeps all three real Talent draft clients on the same explicit-copy projection', () => {
    for (const file of ['../../../../frontend_web/src/pages/dashboard/sidebar/TalentBoard/talentModel.ts',
      '../../../../frontend_web/landing_next/migrated/pages/dashboard/sidebar/TalentBoard/index.tsx',
      '../../../../frontend_mobile/roles/shared/talent-board/index.tsx']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).toContain('availabilityPitchSnapshot');
      expect(source).not.toContain('const expandAvailabilityEntryDates');
    }
  });
});
