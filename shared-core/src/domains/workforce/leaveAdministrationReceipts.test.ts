import { describe, expect, it, vi } from 'vitest';
import type { LeaveAdministrationCommandKind, LeaveAdministrationCommands } from '../../contracts/workforceLeave';
import { createLeaveCommandSession } from './leaveAdministration';
import { assertLeaveAdministrationReceipt } from './leaveAdministrationReceipts';

const at = '2026-12-01T00:00:00Z';
const bodies: LeaveAdministrationCommands = {
  policies: { pharmacy_id: 7, effective_from: '2026-01-01', expected_versions: { ANNUAL: 1, PERSONAL: 2 } },
  certifications: { pharmacy_id: 7, membership_id: 9, engagement_id: 8, expected_version: 0,
    effective_from: '2026-01-01', effective_to: null, use_engagement_pattern: false,
    coverage: { employment_system: 'NATIONAL_SYSTEM', jurisdiction_reference: 'Written scope', instrument: 'PHARMACY_AWARD_MA000012',
      instrument_reference: 'Written instrument', scope_reference: 'Written duties', shiftworker: false, shiftworker_reference: '',
      annual_weeks: '4', personal_weeks: '2', higher_terms_reference: '' },
    ordinary_schedule: { cycle_days: 7, anchor_date: '2026-01-01', days: [{ day: 0, intervals: [['09:00', '17:00']] }] },
    source_reference: 'Retained terms', request_key: 'terms-identity' },
  'opening-import': { pharmacy_id: 7, batch_key: 'opening-identity', preview_hash: 'a'.repeat(64), source_reference: 'Retained statement',
    cutover_policy: 'Only subsequent service accrues', rows: [
      { membership_id: 9, account_code: 'PERSONAL', policy_version: 3, expected_revision: 0, quantity: '0', unit: 'hours', as_of: at },
      { membership_id: 9, account_code: 'ANNUAL', policy_version: 2, expected_revision: 0, quantity: '7.6', unit: 'hours', as_of: at },
    ] },
  grants: { pharmacy_id: 7, user_id: 11, expected_version: 0, enabled: true, operations: ['READ_BALANCES', 'IMPORT_OPENINGS'],
    request_key: 'grant-identity', reason: 'Designated by owner' },
  accruals: { pharmacy_id: 7, account_id: 12, through: at, request_key: 'accrual-identity' },
  sources: { pharmacy_id: 7, account_id: 12, expected_revision: 1, expected_source_version: 0, mode: 'STANDALONE', cutover_at: at,
    target_posted: null, source_reference: 'Retained source', request_key: 'source-identity' },
  'service-evidence': { pharmacy_id: 7, membership_id: 9, source_key: 'service-identity', expected_version: 0,
    start_at: at, end_at: '2026-12-02T00:00:00Z', treatment: 'PAID_LEAVE', source_reference: 'Retained service evidence' },
  adjustments: { pharmacy_id: 7, account_id: 12, expected_revision: 2, amount: '-2.5', effective_at: at,
    source_key: 'correction-identity', source_version: '1', reason: 'Corrected source', source_reference: 'Retained correction' },
  reversals: { pharmacy_id: 7, entry_id: 40, source_key: 'reversal-identity', source_version: '1', reason: 'Superseded fact', source_reference: 'Retained replacement' },
  advances: { pharmacy_id: 7, account_id: 12, leave_id: 20, amount: '7.6', employee_signed_at: at, employer_signed_at: at,
    employee_under_18: false, guardian_signed_at: null, document_reference: 'Retained signed agreement', request_key: 'advance-identity' },
  taken: { pharmacy_id: 7, account_id: 12, leave_id: 20, source_reference: 'Retained completed absence', request_key: 'taken-identity' },
  'approval-corrections': { pharmacy_id: 7, leave_id: 20, request_key: 'withdrawal-identity', review_hash: 'a'.repeat(64),
    reason: 'Agreed correction', source_reference: 'Retained correction agreement', replacement: null },
  'dated-hours': { pharmacy_id: 7, membership_id: 9, expected_version: 0, start_date: '2026-12-01', end_date: '2026-12-07',
    days: Array.from({ length: 7 }, (_, index) => ({ date: `2026-12-0${index + 1}`, intervals: [] })),
    source_reference: 'Complete dated ordinary record', agreement_reference: 'Retained agreed dates', request_key: 'dated-identity' },
};
const entry = { pharmacy_id: 7, entry_id: 41, account_id: 12, effective_at: at, reverses_id: null, leave_id: null, source_version: '1' };
const receipts: Record<LeaveAdministrationCommandKind, Record<string, unknown>> = {
  policies: { pharmacy_id: 7, catalog: 'verified-catalog', sources: ['https://www.fairwork.gov.au'], policies: [
    { account_code: 'ANNUAL', scope_id: 14, version: 2, effective_from: '2026-01-01' },
    { account_code: 'PERSONAL', scope_id: 15, version: 3, effective_from: '2026-01-01' },
  ] },
  certifications: { pharmacy_id: 7, id: 30, membership_id: 9, engagement_id: 8, version: 1,
    effective_from: '2026-01-01', effective_to: null, request_key: 'terms-identity', coverage: bodies.certifications.coverage,
    ordinary_schedule: bodies.certifications.ordinary_schedule, source_reference: 'Retained terms', recorded_at: at },
  'opening-import': { pharmacy_id: 7, import_id: 31, batch_key: 'opening-identity', preview_hash: 'a'.repeat(64), recorded_at: at,
    receipts: [{ account_id: 12, entry_id: 40, membership_id: 9, revision: 1, quantity: '7.600000', unit: 'hours' },
      { account_id: 13, entry_id: 42, membership_id: 9, revision: 1, quantity: '0.000000', unit: 'hours' }] },
  grants: { pharmacy_id: 7, id: 32, user_id: 11, version: 1, enabled: true, operations: ['IMPORT_OPENINGS', 'READ_BALANCES'],
    request_key: 'grant-identity', reason: 'Designated by owner', recorded_by: 1, recorded_at: at, supersedes_id: null },
  accruals: { ...entry, kind: 'ACCRUAL', quantity: '0.000000', source_type: 'STANDALONE_ACCRUAL', source_key: 'accrual-identity' },
  sources: { pharmacy_id: 7, id: 33, account_id: 12, version: 1, mode: 'STANDALONE', cutover_at: at,
    source_reference: 'Retained source', request_key: 'source-identity', adjustment_entry_id: null, recorded_at: at },
  'service-evidence': { pharmacy_id: 7, id: 34, membership_id: 9, source_key: 'service-identity', version: 1, treatment: 'PAID_LEAVE' },
  adjustments: { ...entry, kind: 'ADJUSTMENT', quantity: '-2.500000', source_type: 'ADJUSTMENT', source_key: 'correction-identity' },
  reversals: { ...entry, kind: 'REVERSAL', quantity: '2.500000', source_type: 'REVERSAL', source_key: 'reversal-identity', reverses_id: 40 },
  advances: { pharmacy_id: 7, id: 35, account_id: 12, leave_id: 20, quantity: '7.600000', request_key: 'advance-identity', document_reference: 'Retained signed agreement' },
  taken: { ...entry, kind: 'TAKEN', quantity: '-7.600000', source_type: 'LEAVE_TAKEN', source_key: 'taken-identity', leave_id: 20 },
  'approval-corrections': { pharmacy_id: 7, id: 50, leave_id: 20, request_key: 'withdrawal-identity', review_hash: 'a'.repeat(64),
    reason: 'Agreed correction', source_reference: 'Retained correction agreement', replacement_id: null,
    replacement_status: null, replacement_request: null, reversal_ids: [52], staffing: [], status: 'CANCELLED', recorded_at: at },
  'dated-hours': { pharmacy_id: 7, id: 60, membership_id: 9, version: 1, request_key: 'dated-identity',
    start_date: '2026-12-01', end_date: '2026-12-07', days: bodies['dated-hours'].days,
    source_reference: 'Complete dated ordinary record', agreement_reference: 'Retained agreed dates', recorded_at: at },
};
const kinds = Object.keys(bodies) as LeaveAdministrationCommandKind[];
function check(kind: LeaveAdministrationCommandKind, response: unknown = receipts[kind]) {
  assertLeaveAdministrationReceipt(kind, bodies[kind], response);
}

describe('canonical leave administration receipts', () => {
  it.each(kinds)('confirms the exact %s receipt without mutating its saved command', kind => {
    const before = JSON.stringify(bodies[kind]);
    expect(() => check(kind)).not.toThrow();
    expect(JSON.stringify(bodies[kind])).toBe(before);
  });

  it.each(kinds)('rejects foreign or coerced pharmacy scope for %s', kind => {
    for (const pharmacy_id of [8, '7', true, null, undefined]) expect(() => check(kind, { ...receipts[kind], pharmacy_id })).toThrow();
  });

  it('rejects malformed successes with no authoritative refusal status', () => {
    for (const kind of kinds) for (const value of [undefined, null, [], {}, 'recorded', true, { pharmacy_id: 7 }]) {
      try { assertLeaveAdministrationReceipt(kind, bodies[kind], value); throw new Error('Unexpected acceptance'); }
      catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('could not be confirmed');
        expect(error).not.toHaveProperty('status'); expect(error).not.toHaveProperty('response');
      }
    }
  });

  it.each([
    ['certifications', { request_key: 'different-command' }], ['certifications', { membership_id: 10 }],
    ['certifications', { engagement_id: 10 }], ['certifications', { version: 2 }], ['certifications', { effective_to: '2027-01-01' }],
    ['grants', { user_id: 13 }], ['grants', { enabled: false }], ['grants', { operations: ['READ_BALANCES'] }],
    ['grants', { operations: ['READ_BALANCES', 'READ_BALANCES'] }], ['grants', { request_key: 'different-command' }],
    ['sources', { account_id: 13 }], ['sources', { mode: 'EXTERNAL' }], ['sources', { version: 2 }], ['sources', { request_key: 'different-command' }],
    ['service-evidence', { membership_id: 10 }], ['service-evidence', { treatment: 'VOID' }], ['service-evidence', { source_key: 'different-command' }],
    ['accruals', { kind: 'ADJUSTMENT' }], ['accruals', { source_type: 'ACCRUAL' }], ['accruals', { source_key: 'different-command' }],
    ['accruals', { source_version: '2' }], ['accruals', { entry_id: true }], ['accruals', { account_id: '12' }], ['accruals', { quantity: '-0.000001' }],
    ['adjustments', { quantity: '-2.500001' }], ['adjustments', { reverses_id: 40 }], ['adjustments', { effective_at: '2026-12-02T00:00:00Z' }],
    ['reversals', { reverses_id: 39 }], ['reversals', { entry_id: 40 }], ['reversals', { leave_id: 20 }],
    ['advances', { leave_id: 21 }], ['advances', { request_key: 'different-command' }], ['advances', { quantity: '7.600001' }],
    ['taken', { leave_id: 21 }], ['taken', { source_type: 'TAKEN_RELEASE' }], ['taken', { kind: 'REVERSAL' }], ['taken', { quantity: '7.6' }],
    ['approval-corrections', { leave_id: 21 }], ['approval-corrections', { review_hash: 'b'.repeat(64) }],
    ['approval-corrections', { status: 'APPROVED' }], ['approval-corrections', { reversal_ids: [52, 52] }],
    ['approval-corrections', { replacement_id: 99 }], ['dated-hours', { membership_id: 10 }],
    ['dated-hours', { days: [] }], ['dated-hours', { version: 2 }], ['dated-hours', { agreement_reference: 'Different agreement' }],
  ] as Array<[LeaveAdministrationCommandKind, Record<string, unknown>]>)('rejects mismatched %s identity %j', (kind, changed) => {
    expect(() => check(kind, { ...receipts[kind], ...changed })).toThrow();
  });

  it('requires both distinct policy scopes and their exact requested versions', () => {
    const original = receipts.policies.policies as Record<string, unknown>[];
    for (const policies of [[], [original[0]], [original[0], original[0]],
      [original[0], { ...original[1], scope_id: 14 }], [original[0], { ...original[1], version: 2 }]]) {
      expect(() => check('policies', { ...receipts.policies, policies })).toThrow();
    }
  });

  it('requires the exact opening preview and every unique persisted row receipt', () => {
    const original = receipts['opening-import'].receipts as Record<string, unknown>[];
    for (const changed of [{ preview_hash: 'b'.repeat(64) }, { batch_key: 'other-import' }, { receipts: original.slice(0, 1) },
      { receipts: [...original].reverse() }, { receipts: [original[0], original[0]] },
      { receipts: [original[0], { ...original[1], account_id: 12 }] },
      { receipts: [original[0], { ...original[1], revision: 2 }] },
      { receipts: [original[0], { ...original[1], membership_id: 10 }] }]) {
      expect(() => check('opening-import', { ...receipts['opening-import'], ...changed })).toThrow();
    }
  });

  it('compares exact decimal quantities without losing a micro-unit at large magnitudes', () => {
    for (const [amount, quantity] of [['-2.5e0', '-2.500000'], ['1e-6', '0.000001'], ['.10', '0.100000'],
      ['999999999999.999999', '999999999999.999999'], ['-0', '0.000000']]) {
      const body = { ...bodies.adjustments, amount };
      expect(() => assertLeaveAdministrationReceipt('adjustments', body, { ...receipts.adjustments, quantity })).not.toThrow();
    }
    expect(() => assertLeaveAdministrationReceipt('adjustments', { ...bodies.adjustments, amount: '999999999999.999999' },
      { ...receipts.adjustments, quantity: '999999999999.999998' })).toThrow();
    for (const quantity of [2.5, true, 'NaN', 'Infinity', '0.0000001', '1000000000000', '1e999999', '1e-999999']) {
      expect(() => check('adjustments', { ...receipts.adjustments, quantity })).toThrow();
    }
  });

  it('accepts canonical timestamp offsets, zero accrual and explicit revoked grants', () => {
    expect(() => check('accruals', { ...receipts.accruals, effective_at: '2026-12-01T10:00:00+10:00' })).not.toThrow();
    expect(() => check('accruals', { ...receipts.accruals, effective_at: '2026-12-01T00:00:00.000000Z' })).not.toThrow();
    assertLeaveAdministrationReceipt('grants', { ...bodies.grants, expected_version: 1, enabled: false, operations: [] },
      { ...receipts.grants, version: 2, enabled: false, operations: [], supersedes_id: 32 });
  });

  it('rejects oversized receipt timestamps before date parsing', () => {
    const parse = vi.spyOn(Date, 'parse');
    try {
      for (const effective_at of ['T'.repeat(100_000) + '!', `2026-12-01T00:00:00.${'0'.repeat(100_000)}Z`]) {
        expect(() => check('accruals', { ...receipts.accruals, effective_at })).toThrow('could not be confirmed');
      }
      expect(parse).not.toHaveBeenCalled();
    } finally { parse.mockRestore(); }
  });

  it('retains an unknown command after an oversized receipt until its exact replay is confirmed', async () => {
    const submit = vi.fn().mockResolvedValueOnce({ ...receipts.accruals, effective_at: 'T'.repeat(100_000) + '!' })
      .mockResolvedValue(receipts.accruals);
    const session = createLeaveCommandSession(submit);
    await expect(session.run('accruals', bodies.accruals)).rejects.toThrow('could not be confirmed');
    expect(session.pending?.body).toEqual(bodies.accruals);
    await expect(session.retry()).resolves.toEqual(receipts.accruals);
    expect(session.pending).toBeNull();
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  });

  it('rejects an oversized saved instant even when its truncated precision would match the receipt', () => {
    const through = `2026-12-01T00:00:00.${'0'.repeat(100_000)}Z`;
    const parse = vi.spyOn(Date, 'parse');
    try {
      expect(() => assertLeaveAdministrationReceipt('accruals', { ...bodies.accruals, through }, receipts.accruals))
        .toThrow('could not be confirmed');
      expect(parse).not.toHaveBeenCalledWith(through);
    } finally { parse.mockRestore(); }
  });

  it('retains an exact unknown command after malformed 2xx and only releases its confirmed replay', async () => {
    const submit = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ ...receipts.accruals, account_id: 13 }).mockResolvedValue(receipts.accruals);
    const session = createLeaveCommandSession(async (kind, body) => {
      const response = await submit(kind, body);
      assertLeaveAdministrationReceipt(kind, body, response);
      return response;
    });
    const original = structuredClone(bodies.accruals);
    await expect(session.run('accruals', original)).rejects.toThrow('could not be confirmed');
    original.request_key = 'edited-after-dispatch';
    expect(session.pending?.body).toEqual(bodies.accruals);
    await expect(session.retry()).rejects.toThrow('could not be confirmed');
    expect(session.pending?.body).toEqual(bodies.accruals);
    await expect(session.retry()).resolves.toEqual(receipts.accruals);
    expect(session.pending).toBeNull();
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]); expect(submit.mock.calls[2]).toEqual(submit.mock.calls[0]);
  });
});
