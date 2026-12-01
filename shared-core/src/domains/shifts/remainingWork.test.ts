import { describe, expect, it } from 'vitest';
import { formatPharmacyWallMinute, remainingWorkPreview, remainingWorkStartInstant } from './remainingWork';

describe('explicit remaining-work minute', () => {
  const window = { start_at: '2030-01-02T22:00:00Z', end_at: '2030-01-03T06:00:00Z', timezone: 'Australia/Sydney' };
  const now = Date.parse('2030-01-02T23:00:00Z');
  it('uses pharmacy time and preserves explicit zero unpaid minutes', () => {
    expect(remainingWorkPreview(window, '2030-01-03T11:15', '0', now))
      .toEqual({ startAt: '2030-01-03T00:15:00.000Z', unpaidBreakMinutes: 0, error: '' });
    expect(formatPharmacyWallMinute('2030-01-03T00:15:00Z', window.timezone)).toBe('2030-01-03T11:15');
  });
  it.each(['2030-10-06T02:30', '2030-04-07T02:30'])('rejects Sydney skipped/repeated minute %s', value => {
    expect(remainingWorkStartInstant(value, 'Australia/Sydney')).toBeNull();
  });
  it('accepts fixed half-hour timezone and rejects a half-hour DST fold', () => {
    expect(remainingWorkStartInstant('2030-01-03T11:15', 'Australia/Darwin')).toBe('2030-01-03T01:45:00.000Z');
    expect(remainingWorkStartInstant('2030-04-07T01:45', 'Australia/Lord_Howe')).toBeNull();
  });
  it.each(['', '2030-02-30T11:15', '2030-01-03T24:00', '2030-01-03T11:15:30', '2030-01-03T11:15Z'])('rejects invalid wall value %s', value => {
    expect(remainingWorkStartInstant(value, window.timezone)).toBeNull();
  });
  it.each(['', 'Device/Default'])('rejects absent or invalid timezone %s', zone => {
    expect(remainingWorkStartInstant('2030-01-03T11:15', zone)).toBeNull();
  });
  it.each(['2030-01-03T08:00', '2030-01-03T10:00', '2030-01-03T17:00', '2030-01-03T18:00'])('rejects past, before-start or end minute %s', value => {
    expect(remainingWorkPreview(window, value, '0', now).error).not.toBe('');
  });
  it.each(['', '-1', '1.5', '1e2', ' 0', '345', '9007199254740993'])('rejects invalid or excessive unpaid break %s', value => {
    expect(remainingWorkPreview(window, '2030-01-03T11:15', value, now).error).not.toBe('');
  });
  it('fails closed on missing or corrupt server window', () => {
    expect(remainingWorkPreview(null, '2030-01-03T11:15', '0', now).startAt).toBeNull();
    expect(remainingWorkPreview({ ...window, end_at: 'invalid' }, '2030-01-03T11:15', '0', now).startAt).toBeNull();
  });
});
