import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';
import { leaveBalanceAccountLines, leaveBalanceApprovalBlocked, leaveBalanceEstimateMessage, leaveBalanceQuantity } from './leaveBalance';
import type { WorkforceLeaveBalanceAccount, WorkforceLeaveBalanceEstimate } from '../../contracts/workforce';

const account: WorkforceLeaveBalanceAccount = {
  account_id: 7, membership_id: 4, pharmacy_id: 3, account_code: 'FIXTURE', unit: 'fixture-hours',
  revision: 2, status: 'READY', as_of: '2026-12-01T00:00:00Z', opening_as_of: '2026-01-01T00:00:00Z',
  posted: '12.345678', approved_commitments: '4.100000', available: '8.245678',
};
const estimate = (status: WorkforceLeaveBalanceEstimate['status']): WorkforceLeaveBalanceEstimate => ({
  status, account, unit: 'fixture-hours', requested_quantity: '7.500001', approval_token: 'signed-server-evidence',
});

describe('leave balance exact presentation and approval contract', () => {
  it('preserves exact server quantities and never formats unknown as zero', () => {
    expect(leaveBalanceQuantity('8.245678', 'fixture-hours')).toBe('8.245678 fixture-hours');
    expect(leaveBalanceQuantity('0.000000', 'fixture-hours')).toBe('0 fixture-hours');
    expect(leaveBalanceQuantity(null, 'fixture-hours')).toBe('Not initialized');
    expect(leaveBalanceAccountLines({ ...account, status: 'UNINITIALIZED', available: null })).toEqual(['Certified opening balance not yet recorded.']);
    expect(leaveBalanceAccountLines(account)).toEqual(['Posted: 12.345678 fixture-hours', 'Approved commitments: 4.1 fixture-hours', 'Available: 8.245678 fixture-hours']);
  });

  it('uses singular hours only for exact positive or negative one in the canonical unit', () => {
    expect(leaveBalanceQuantity('1.000000', 'hours')).toBe('1 hour');
    expect(leaveBalanceQuantity('-1.000000', 'hours')).toBe('-1 hour');
    expect(leaveBalanceQuantity('1.000001', 'hours')).toBe('1.000001 hours');
    expect(leaveBalanceQuantity('0.000000', 'hours')).toBe('0 hours');
    expect(leaveBalanceQuantity('1.000000', 'fixture-hours')).toBe('1 fixture-hours');
  });

  it.each(['INSUFFICIENT', 'LEAVE_BALANCE_UNINITIALIZED', 'LEAVE_BALANCE_SOURCE_REQUIRED',
    'LEAVE_BALANCE_MEMBERSHIP_CHANGED', 'LEAVE_BALANCE_REFRESH_REQUIRED', 'EVIDENCE_REQUIRED'] as const)('%s cannot approve a configured account', status => {
    expect(leaveBalanceApprovalBlocked(estimate(status))).toBe(true);
  });

  it('keeps unconfigured coverage explicit and does not infer an entitlement rule', () => {
    expect(leaveBalanceEstimateMessage(estimate('NOT_CONFIGURED'))).toBe('An authoritative leave balance is not available yet.');
    expect(leaveBalanceApprovalBlocked(estimate('READY'))).toBe(false);
    expect(leaveBalanceEstimateMessage(estimate('READY'))).toContain('7.500001 fixture-hours');
    expect(leaveBalanceEstimateMessage({ ...estimate('COMMITTED'), reversed: true })).toContain('authorized correction');
  });

  it.each([null, '', '   '])('a ready display without a signed token (%s) must refresh before approval', approval_token => {
    const value = { ...estimate('READY'), approval_token };
    expect(leaveBalanceApprovalBlocked(value)).toBe(true);
    expect(leaveBalanceEstimateMessage(value)).toContain('Refresh');
  });

  it('uses current pharmacy scope and transmits only the reviewed signed token without client quantities', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-user-token',
      fetchImpl: vi.fn(async (url, init) => { calls.push({ url: String(url), init });
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } }); }) as typeof fetch });
    await workforce.listLeaveBalances({ pharmacy_id: 3 });
    await workforce.decideLeave(4, 'APPROVED', 'Reviewed', [], 'opaque-signed-estimate');
    await workforce.decideLeave(5, 'REJECTED', 'Discuss dates');
    expect(calls[0].url).toBe('https://example.test/api/v1/workforce/leave-balances/?pharmacy_id=3');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ decision: 'APPROVED', manager_note: 'Reviewed', staffing_decisions: [], balance_token: 'opaque-signed-estimate' });
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ decision: 'REJECTED', manager_note: 'Discuss dates' });
    expect(new Headers(calls[1].init?.headers).get('Authorization')).toBe('Bearer fixture-user-token');
  });
});
