import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';
import { attendance } from '../attendance/api';

describe('audited roster recovery and clock-out evidence transport', () => {
  it('sends the exact reviewed row, explicit worked confirmation and reason to the manager endpoint', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const response = { id: 8, revision_number: 5, needs_rebuild: false };
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'manager-token',
      fetchImpl: vi.fn(async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify(response), { headers: { 'Content-Type': 'application/json' } });
      }) as typeof fetch });
    const command = { assignment_id: 13, session_id: null, revision_number: 4, confirmed_worked: true as const, reason: 'Worker confirmed by phone' };
    expect(await workforce.useRosteredTimes(8, command)).toEqual(response);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://example.test/api/v1/workforce/timesheets/8/use-rostered-times/');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(command);
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer manager-token');
  });

  it('preserves clock-out notes and observed session through a confirmed retry', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'worker-token',
      fetchImpl: vi.fn(async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ session_id: 13, clock_out_note: 'Stayed for handover' }), { headers: { 'Content-Type': 'application/json' } });
      }) as typeof fetch });
    await attendance.clockOut('signed-qr', { note: 'Stayed for handover', observed_session_id: 13, confirm_opposite: true, expected_action: 'CLOCK_OUT' });
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ qr_token: 'signed-qr', note: 'Stayed for handover', observed_session_id: 13, confirm_opposite: true, expected_action: 'CLOCK_OUT' });
  });

  it('surfaces a stale revision without automatically replaying the mutation', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ code: 'ROSTERED_RECOVERY_CONFLICT', error: 'Review the new revision.' }), {
      status: 409, headers: { 'Content-Type': 'application/json' },
    }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'manager-token', fetchImpl: fetchImpl as typeof fetch });
    await expect(workforce.useRosteredTimes(8, { assignment_id: 13, session_id: 21, revision_number: 4, confirmed_worked: true, reason: 'Reviewed' }))
      .rejects.toMatchObject({ status: 409, payload: { code: 'ROSTERED_RECOVERY_CONFLICT' } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
