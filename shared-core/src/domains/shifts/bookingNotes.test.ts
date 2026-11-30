import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { bookingNotes, type BookingNotesPanel, type BookingNoteWrite } from './bookingNotes';

describe('confirmed booking notes transport', () => {
  it('preserves private booking snapshots and the exact authenticated replay body', async () => {
    const calls: Array<{ url: string; options?: RequestInit }> = [];
    const panel: BookingNotesPanel = {
      can_write: true,
      bookings: [{ assignment_id: 12, worker_name: 'Booked Worker', date: '2026-12-09',
        start_time: '09:00:00', end_time: '17:00:00', timezone: 'Australia/Sydney', version: 'current-version' }],
      notes: [{ id: 'note-1', assignment_id: 12, worker_name: 'Booked Worker', date: '2026-12-09',
        start_time: '09:00:00', end_time: '17:00:00', timezone: 'Australia/Sydney',
        body: 'Ask for the duty manager on arrival.', created_at: '2026-11-30T12:00:00Z', author_label: 'Booking manager' }],
    };
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account', fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify(panel), { headers: { 'Content-Type': 'application/json' } });
    } });
    const request: BookingNoteWrite = { assignment_id: 12, expected_booking_version: 'original-version',
      request_id: '373e2285-34b7-43a5-a0a5-a6a5d0724852', body: 'Ask for the duty manager on arrival.' };
    expect(await bookingNotes.list(4)).toEqual(panel);
    expect(await bookingNotes.add(4, request)).toEqual(panel);
    expect(await bookingNotes.add(4, request)).toEqual(panel);
    expect(calls.map(row => row.url)).toEqual(Array(3).fill('https://example.test/api/v1/shifts/4/booking-notes/'));
    expect(calls[1].options?.method).toBe('POST');
    expect(calls[1].options?.body).toBe(calls[2].options?.body);
    expect(JSON.parse(String(calls[1].options?.body))).toEqual(request);
    for (const call of calls) expect(new Headers(call.options?.headers).get('Authorization')).toBe('Bearer current-account');
  });

  it('preserves a stale unrecorded request rejection for explicit review instead of retrying with a new revision', async () => {
    let attempts = 0;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account', fetchImpl: async () => {
      attempts++;
      return new Response(JSON.stringify({ detail: 'The booking changed. Review its current version.' }), {
        status: 409, headers: { 'Content-Type': 'application/json' },
      });
    } });
    await expect(bookingNotes.add(4, { assignment_id: 12, expected_booking_version: 'old',
      request_id: '373e2285-34b7-43a5-a0a5-a6a5d0724852', body: 'Arrival information.' })).rejects.toMatchObject({ status: 409 });
    expect(attempts).toBe(1);
  });
});
