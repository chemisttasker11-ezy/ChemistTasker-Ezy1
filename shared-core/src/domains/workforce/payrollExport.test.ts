import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';

describe('locked payroll CSV transport', () => {
  it('downloads the server CSV unchanged through authenticated transport', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('\ufeffworker_id,worked_minutes\r\n12,441\r\n', {
      headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="chemisttasker-payroll-7-abc123.csv"' },
    }));
    configureApi({ baseURL: 'https://test.example/api/v1', getToken: () => 'test-token', fetchImpl });
    const file = await workforce.downloadPayrollCsv(7);
    expect(file.filename).toBe('chemisttasker-payroll-7-abc123.csv');
    expect(file.csv).toContain('12,441');
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://test.example/api/v1/workforce/timesheet-periods/7/payroll-export/');
    expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer test-token');
  });
  it('propagates locked-period and authority refusal without creating a file', async () => {
    configureApi({ baseURL: 'https://test.example/api/v1', getToken: () => 'test-token', fetchImpl: async () => new Response(JSON.stringify({ error: 'Lock the reviewed period first.' }), { status: 409, headers: { 'content-type': 'application/json' } }) });
    await expect(workforce.downloadPayrollCsv(7)).rejects.toThrow();
  });
});
