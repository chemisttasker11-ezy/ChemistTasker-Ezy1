import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LeaveAdministrationState, LeaveCommandStorage, PendingLeaveCommand } from '../../contracts/workforceLeave';
import { createLeaveCommandSession, parseLeaveOpeningCsv, parseLeaveOrdinarySchedule } from './leaveAdministration';
import { clearLeaveCommandSessions, createLeaveAdministrationWorkspace } from './leaveAdministrationWorkspace';
import { defaultLeaveAdminForm, prepareLeaveCommand } from './leaveAdministrationForms';

export const adminState: LeaveAdministrationState = {
  pharmacy_id: 7, pharmacy_name: 'Certified pharmacy', timezone: 'Australia/Brisbane', observed_at: '2026-12-01T03:00:00Z',
  capabilities: ['READ_BALANCES', 'CONFIGURE_POLICY', 'IMPORT_OPENINGS', 'POST_ACCRUAL', 'MANAGE_WORK_EVIDENCE'],
  can_designate_administrators: false,
  memberships: [{ id: 9, user_id: 10, name: 'Employee One', employment_type: 'FULL_TIME', status: 'ACCEPTED', is_active: true }],
  policies: [{ scope_id: 11, account_code: 'ANNUAL', version: 1, inputs: { unit: 'hours' }, effective_from: '2026-01-01', effective_to: null }],
  accounts: [{ account_id: null, membership_id: 9, pharmacy_id: 7, account_code: 'ANNUAL', unit: 'hours', revision: 0,
    status: 'UNINITIALIZED', as_of: null, opening_as_of: null, posted: null, approved_commitments: null, available: null }],
  certifications: [], sources: [], engagements: [], next_membership_cursor: null, policies_truncated: false,
};
const copyState = () => structuredClone(adminState);
const opening = { opening_input: 'single', membership_id: '9', account_code: 'ANNUAL', quantity: '0',
  as_of: '2026-12-01T00:00:00+10:00', source_reference: 'Retained exact opening statement', cutover_policy: 'Only subsequent service accrues' };
const deferred = <T>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  return { promise: new Promise<T>((yes, no) => { resolve = yes; reject = no; }), resolve, reject }; };
function receipt(kind: string, body: any) {
  if (kind === 'policies') return { pharmacy_id: body.pharmacy_id, catalog: 'NATIONAL_SYSTEM', sources: ['https://www.legislation.gov.au/C2009A00028/latest/text'],
    policies: ['ANNUAL', 'PERSONAL'].map((account_code, index) => ({ scope_id: index + 11, account_code, version: body.expected_versions[account_code] + 1, effective_from: body.effective_from })) };
  if (kind === 'opening-import') return { pharmacy_id: body.pharmacy_id, import_id: 1, batch_key: body.batch_key, preview_hash: body.preview_hash,
    recorded_at: '2026-12-01T03:00:00Z', receipts: body.rows.map((row: any, index: number) => ({ account_id: index + 20, entry_id: index + 30,
      membership_id: row.membership_id, unit: row.unit, quantity: row.quantity, revision: row.expected_revision + 1 })) };
  if (kind === 'accruals') return { pharmacy_id: body.pharmacy_id, entry_id: 22, account_id: body.account_id, kind: 'ACCRUAL', quantity: '0.500000',
    source_type: 'STANDALONE_ACCRUAL', source_key: body.request_key, source_version: '1', effective_at: body.through, reverses_id: null, leave_id: null };
  throw new Error('Missing canonical test receipt');
}
function api() {
  return { getLeaveAdministration: vi.fn(async () => copyState()),
    previewLeaveOpenings: vi.fn(async () => ({ preview_hash: 'a'.repeat(64), rows: [] })),
    submitLeaveAdministration: vi.fn(async (kind: string, body: unknown): Promise<unknown> => receipt(kind, body)),
    getLeaveBalanceHistory: vi.fn(async () => ({ ...adminState.accounts[0], history: [] })),
  };
}
afterEach(() => clearLeaveCommandSessions());

describe('standalone leave command integrity', () => {
  it('certifies dated-only coverage without fabricating a repeating cycle', () => {
    const state = copyState();
    state.engagements = [{ id: 8, public_id: 'scoped-terms', membership_id: 9, employment_type: 'FULL_TIME',
      effective_from: '2026-01-01', effective_to: null, ordinary_hours_pattern: {} }];
    const body = prepareLeaveCommand('certifications', { membership_id: '9', engagement_id: '8',
      effective_from: '2026-12-01', employment_system: 'NATIONAL_SYSTEM', jurisdiction_reference: 'Verified national scope',
      instrument: 'PHARMACY_AWARD_MA000012', instrument_reference: 'Verified award', scope_reference: 'Verified employee duties',
      shiftworker: 'no', annual_weeks: '4', personal_weeks: '2', ordinary_source: 'DATED_ONLY', confirm_pattern: 'yes',
      source_reference: 'Accepted dated roster will be certified separately' }, state);
    expect(body.ordinary_schedule).toEqual({ mode: 'DATED_ONLY' });
    expect(body.use_engagement_pattern).toBe(false);
    expect(body.ordinary_schedule).not.toHaveProperty('cycle_days');
  });
  it('retains an immutable exact uncertain request and rejects replacement or a second click', async () => {
    const waiting = deferred<unknown>();
    const submit = vi.fn().mockReturnValueOnce(waiting.promise).mockImplementation(async (kind, body) => receipt(kind, body));
    const session = createLeaveCommandSession(submit);
    const body = { pharmacy_id: 7, effective_from: '2026-01-01', expected_versions: { ANNUAL: 0, PERSONAL: 0 } };
    const first = session.run('policies', body);
    body.expected_versions.ANNUAL = 500;
    await expect(session.run('policies', body)).rejects.toThrow('Resolve the pending');
    await expect(session.retry()).rejects.toThrow('No current leave action');
    waiting.reject(new TypeError('Network result unknown'));
    await expect(first).rejects.toThrow('unknown');
    expect(session.pending?.body).toMatchObject({ expected_versions: { ANNUAL: 0 } });
    await session.retry();
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
    expect(session.pending).toBeNull();
  });

  it('clears a definitively refused command and cannot post after account disposal', async () => {
    const submit = vi.fn().mockRejectedValue({ status: 403 });
    const session = createLeaveCommandSession(submit);
    await expect(session.run('policies', { pharmacy_id: 7, effective_from: '2026-01-01', expected_versions: { ANNUAL: 0, PERSONAL: 0 } })).rejects.toEqual({ status: 403 });
    expect(session.pending).toBeNull(); session.dispose();
    await expect(session.retry()).rejects.toThrow('session changed');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('does not mistake a later authorization refusal for proof that an earlier unknown write failed', async () => {
    const submit = vi.fn().mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ status: 403 }).mockImplementation(async (kind, body) => receipt(kind, body));
    const session = createLeaveCommandSession(submit);
    const body = { pharmacy_id: 7, account_id: 12, through: '2026-12-01T00:00:00Z', request_key: 'retained-receipt' };
    await expect(session.run('accruals', body)).rejects.toEqual({ status: 503 });
    await expect(session.retry()).rejects.toEqual({ status: 403 });
    expect(session.pending?.body).toEqual(body);
    expect(Object.isFrozen(session.pending?.body)).toBe(true);
    await session.retry(); expect(session.pending).toBeNull();
    expect(submit.mock.calls[2]).toEqual(submit.mock.calls[0]);
  });

  it('previews one exact batch and makes no mutation before explicit confirmation', async () => {
    const port = api(), workspace = createLeaveAdministrationWorkspace('owner', 7, port);
    const stop = workspace.subscribe(() => {}); await workspace.load();
    const edited = { ...opening }; await workspace.previewOpening(edited); edited.quantity = '999';
    expect(port.submitLeaveAdministration).not.toHaveBeenCalled();
    expect(workspace.snapshot.preview?.request.rows[0].quantity).toBe('0');
    await workspace.confirmOpening();
    expect(port.submitLeaveAdministration.mock.calls[0][0]).toBe('opening-import');
    expect(port.submitLeaveAdministration.mock.calls[0][1]).toMatchObject({ rows: [{ membership_id: 9, quantity: '0' }], preview_hash: 'a'.repeat(64) });
    expect(port.getLeaveAdministration).toHaveBeenCalledTimes(2); stop();
  });

  it('retains a pending batch across route departure and retries it with the same identity', async () => {
    const port = api(); port.submitLeaveAdministration.mockRejectedValueOnce({ status: 503, message: 'Result unknown' });
    const first = createLeaveAdministrationWorkspace('owner', 7, port); const stop = first.subscribe(() => {});
    await first.load(); await first.previewOpening(opening); await first.confirmOpening();
    const original = structuredClone(port.submitLeaveAdministration.mock.calls[0]);
    expect(first.snapshot.pending).toBe(true); stop();
    const next = createLeaveAdministrationWorkspace('owner', 7, port); const stopNext = next.subscribe(() => {});
    await next.load(); expect(next.snapshot.pending).toBe(true); await next.retry();
    expect(port.submitLeaveAdministration.mock.calls[1]).toEqual(original); stopNext();
  });

  it('invalidates previous account commands and ignores a read response after leaving scope', async () => {
    const port = api(), oldRead = deferred<LeaveAdministrationState>();
    port.getLeaveAdministration.mockReturnValueOnce(oldRead.promise);
    const old = createLeaveAdministrationWorkspace('owner-one', 7, port); const stop = old.subscribe(() => {});
    const reading = old.load(); stop();
    const current = createLeaveAdministrationWorkspace('owner-two', 8, api()); const stopCurrent = current.subscribe(() => {});
    oldRead.resolve(copyState()); await reading;
    expect(old.snapshot.data).toBeNull(); await old.submit('policies', { effective_from: '2026-01-01' });
    expect(port.submitLeaveAdministration).not.toHaveBeenCalled(); stopCurrent();
  });

  it('refreshes permissions and invalidates the preview after a definitive server conflict', async () => {
    const port = api(); port.submitLeaveAdministration.mockRejectedValueOnce({ status: 409, payload: { error: 'Opening changed' } });
    const workspace = createLeaveAdministrationWorkspace('owner', 7, port); const stop = workspace.subscribe(() => {});
    await workspace.load(); await workspace.previewOpening(opening); await workspace.confirmOpening();
    expect(workspace.snapshot.pending).toBe(false); expect(workspace.snapshot.preview).toBeNull();
    expect(workspace.snapshot.error).toBe('Opening changed'); expect(port.getLeaveAdministration).toHaveBeenCalledTimes(2); stop();
  });

  it('retains a malformed or wrong-scope success as unknown until the exact canonical receipt arrives', async () => {
    const port = api(); port.submitLeaveAdministration.mockResolvedValueOnce({});
    const workspace = createLeaveAdministrationWorkspace('owner', 7, port); const stop = workspace.subscribe(() => {});
    await workspace.load(); await workspace.previewOpening(opening); await workspace.confirmOpening();
    expect(workspace.snapshot.pending).toBe(true); expect(workspace.snapshot.notice).toBe('');
    expect(workspace.snapshot.error).toContain('could not be confirmed');
    const exact = structuredClone(port.submitLeaveAdministration.mock.calls[0]);
    await workspace.retry(); expect(port.submitLeaveAdministration.mock.calls[1]).toEqual(exact);
    expect(workspace.snapshot.pending).toBe(false); expect(workspace.snapshot.notice).toContain('Recorded.'); stop();
  });

  it('rejects a mismatched pharmacy read before deriving any mutation form from it', async () => {
    const port = api(); port.getLeaveAdministration.mockResolvedValue({ ...copyState(), pharmacy_id: 99 });
    const workspace = createLeaveAdministrationWorkspace('owner', 7, port); const stop = workspace.subscribe(() => {});
    await workspace.load(); expect(workspace.snapshot.data).toBeNull(); expect(workspace.snapshot.error).toContain('selected pharmacy');
    await workspace.submit('policies', { effective_from: '2026-01-01' });
    expect(port.submitLeaveAdministration).not.toHaveBeenCalled(); stop();
  });

  it('does not dispatch a retained confirmation after synchronous account replacement before React cleanup', async () => {
    let current = true; const port = api();
    const workspace = createLeaveAdministrationWorkspace('owner', 7, port, { isCurrent: () => current });
    const stop = workspace.subscribe(() => {}); await workspace.load(); await workspace.previewOpening(opening);
    const retained = workspace.confirmOpening; current = false; await retained();
    expect(port.submitLeaveAdministration).not.toHaveBeenCalled(); stop();
  });
});

describe('persist before dispatch and recover after process recreation', () => {
  const body = { pharmacy_id: 7, account_id: 12, through: '2026-12-01T00:00:00Z', request_key: 'durable-exact-receipt' };
  function memory() {
    let saved: PendingLeaveCommand | null = null;
    const storage: LeaveCommandStorage = {
      load: vi.fn(async () => structuredClone(saved)),
      save: vi.fn(async value => { saved = structuredClone(value); }),
      finish: vi.fn(async () => { saved = null; }),
    };
    return { storage, saved: () => saved };
  }
  it('restores an interrupted operation without generating a second identity or dispatching during load', async () => {
    const f = memory(), submit = vi.fn(async (kind: string, value: any) => {
      expect(f.saved()).toEqual({ kind, body: value }); throw { status: 503 };
    });
    const first = createLeaveCommandSession(submit as any, { storage: f.storage });
    await expect(first.run('accruals', body)).rejects.toEqual({ status: 503 }); first.dispose();
    const retry = vi.fn(async (kind: string, value: any) => receipt(kind, value));
    const reopened = createLeaveCommandSession(retry as any, { storage: f.storage }); await reopened.ready();
    expect(retry).not.toHaveBeenCalled(); expect(reopened.pending).toEqual({ kind: 'accruals', body });
    await expect(reopened.run('accruals', { ...body, request_key: 'replacement' })).rejects.toThrow('Resolve');
    await reopened.retry(); expect(retry.mock.calls[0]).toEqual(['accruals', body]); expect(f.saved()).toBeNull();
  });
  it('a storage write/readback error prevents dispatch and preserves the command for an exact retry', async () => {
    const f = memory(), submit = vi.fn(async (kind, value) => receipt(kind, value));
    (f.storage.save as any).mockRejectedValueOnce(new Error('Secure write failed'));
    const session = createLeaveCommandSession(submit as any, { storage: f.storage });
    await expect(session.run('accruals', body)).rejects.toThrow('Secure write failed');
    expect(submit).not.toHaveBeenCalled(); expect(session.pending?.body).toEqual(body);
    await session.retry(); expect(submit).toHaveBeenCalledTimes(1); expect(f.saved()).toBeNull();
  });
  it('a validated receipt survives cleanup failure without another network dispatch', async () => {
    const f = memory(), submit = vi.fn(async (kind, value) => receipt(kind, value));
    (f.storage.finish as any).mockRejectedValueOnce(new Error('Cleanup failed'));
    const session = createLeaveCommandSession(submit as any, { storage: f.storage });
    await expect(session.run('accruals', body)).rejects.toThrow('Cleanup failed');
    expect(session.pending?.body).toEqual(body); await session.retry();
    expect(submit).toHaveBeenCalledTimes(1); expect(session.pending).toBeNull();
  });
  it('a stale session or departed screen cannot dispatch after a delayed secure save', async () => {
    for (const scope of ['session', 'screen']) {
      const f = memory(), saving = deferred<void>(), entered = deferred<void>(); let current = true;
      f.storage.save = async value => { entered.resolve(); await saving.promise; };
      const submit = vi.fn(async (kind, value) => receipt(kind, value));
      const session = createLeaveCommandSession(submit as any, { storage: f.storage, isCurrent: () => scope !== 'session' || current });
      const run = session.run('accruals', body, () => { if (!current) throw new Error('Screen changed'); });
      await entered.promise; current = false; saving.resolve(); await expect(run).rejects.toThrow(/changed/);
      expect(submit).not.toHaveBeenCalled();
    }
  });
});

describe('explicit opening and ordinary-hours input', () => {
  it('uses the pharmacy calendar date for a new effective-date form', () => {
    expect(defaultLeaveAdminForm({ ...copyState(), timezone: 'Australia/Sydney', observed_at: '2026-12-01T18:00:00Z' }).effective_from).toBe('2026-12-02');
  });
  it('keeps exact zero and large decimal strings without floating-point conversion', () => {
    const row = parseLeaveOpeningCsv('membership_id,account_code,quantity,as_of\n9,ANNUAL,9007199254740993.123456,2026-12-01T00:00:00+10:00', adminState)[0];
    expect(row.quantity).toBe('9007199254740993.123456');
    expect(parseLeaveOpeningCsv('membership_id,account_code,quantity,as_of\n9,ANNUAL,0,2026-12-01T00:00:00Z', adminState)[0].quantity).toBe('0');
  });

  it('rejects foreign membership, duplicate mappings, scientific notation and dates without an offset', () => {
    const header = 'membership_id,account_code,quantity,as_of\n';
    for (const row of ['99,ANNUAL,1,2026-12-01T00:00:00Z', '9,ANNUAL,1e2,2026-12-01T00:00:00Z',
      '9,ANNUAL,1.0000001,2026-12-01T00:00:00Z', '9,ANNUAL,1,2026-12-01T00:00:00',
      '9,ANNUAL,1,2026-12-01T00:00:00Z\n9,ANNUAL,2,2026-12-01T00:00:00Z']) expect(() => parseLeaveOpeningCsv(header + row, adminState)).toThrow();
  });

  it('records explicit complete cycle intervals and excludes the written meal gap', () => {
    expect(parseLeaveOrdinarySchedule('day,start,end\n1,09:00,12:00\n1,12:30,17:06', 7, '2026-12-01').days)
      .toEqual([{ day: 0, intervals: [['09:00', '12:00'], ['12:30', '17:06']] }]);
    expect(() => parseLeaveOrdinarySchedule('day,start,end\n8,09:00,12:00', 7, '2026-12-01')).toThrow();
  });

  it('uses per-operation authority and scoped account metadata without requiring payroll or balance-read access', () => {
    const state = { ...copyState(), capabilities: ['POST_ACCRUAL'] as LeaveAdministrationState['capabilities'], accounts: [],
      account_choices: [{ account_id: 21, membership_id: 9, account_code: 'ANNUAL', unit: 'hours', revision: 3, status: 'READY' as const }] };
    expect(prepareLeaveCommand('accruals', { account_id: '21', through: '2026-12-01T00:00:00Z' }, state))
      .toMatchObject({ pharmacy_id: 7, account_id: 21, through: '2026-12-01T00:00:00Z' });
    expect(() => prepareLeaveCommand('policies', defaultLeaveAdminForm(state), state)).toThrow('does not authorize');
    expect(() => prepareLeaveCommand('accruals', { account_id: '99', through: state.observed_at }, state)).toThrow('from this pharmacy');
  });
});
