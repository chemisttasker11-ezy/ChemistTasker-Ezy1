import { expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { getCalendarScopes, getCalendarDailyOverview, getCalendarHistory } from './operations';

it('uses authenticated current scope and preserves server capabilities and booked days', async () => {
  const data = [{ id: 4, pharmacy_id: 4, name: 'Booked pharmacy', timezone: 'Australia/Brisbane',
    can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: ['2026-12-03'] }];
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }));
  configureApi({ baseURL: 'https://test.example/api/v1', getToken: () => 'synthetic-token', fetchImpl });
  expect(await getCalendarScopes()).toEqual(data);
  expect(String(fetchImpl.mock.calls[0][0])).toBe('https://test.example/api/v1/calendar-scope/');
  expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer synthetic-token');
});
it('sends the chosen pharmacy, local date and history cursor without broadening scope', async () => {
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));
  configureApi({ baseURL: 'https://test.example/api/v1', getToken: () => 'synthetic-token', fetchImpl });
  await getCalendarDailyOverview(4, '2026-12-03'); await getCalendarHistory(4, 20);
  const day = new URL(String(fetchImpl.mock.calls[0][0])), history = new URL(String(fetchImpl.mock.calls[1][0]));
  expect(Object.fromEntries(day.searchParams)).toEqual({ pharmacy_id: '4', date: '2026-12-03' });
  expect(Object.fromEntries(history.searchParams)).toEqual({ pharmacy_id: '4', before: '20' });
});
it('propagates current authority denial for both protected read surfaces', async () => {
  configureApi({ baseURL: 'https://test.example/api/v1', getToken: () => 'synthetic-token', fetchImpl: async () => new Response('{"detail":"Current authority required"}', { status: 403, headers: { 'content-type': 'application/json' } }) });
  await expect(getCalendarDailyOverview(4, '2026-12-03')).rejects.toThrow();
  await expect(getCalendarHistory(4)).rejects.toThrow();
});
