import { expect, it } from 'vitest';
import { formatSlotDate, formatSlotHours, formatSlotLabel, pharmacyZoneLabel } from './slotDisplay';

it('keeps pharmacy dates and wall times unchanged across viewer time zones', () => {
  expect(formatSlotLabel({ date: '2026-12-07', startTime: '09:00:00', endTime: '17:00' }))
    .toBe('Mon, 7 Dec 2026 · 9:00 AM – 5:00 PM');
  expect(pharmacyZoneLabel('Australia/Sydney')).toBe('Sydney');
  expect(pharmacyZoneLabel('Australia/Broken_Hill')).toBe('Broken Hill');
  expect(formatSlotDate('2026-02-30')).toBe('2026-02-30');
});

it('distinguishes midday, midnight, overnight, all day and missing times', () => {
  expect(formatSlotHours({ startTime: '00:00', endTime: '12:00' })).toBe('12:00 AM – 12:00 PM');
  expect(formatSlotHours({ startTime: '21:30', endTime: '06:15' })).toBe('9:30 PM – 6:15 AM (next day)');
  expect(formatSlotHours({ isAllDay: true })).toBe('All day');
  expect(formatSlotHours({ startTime: '09:00' })).toBe('Time not set');
});
