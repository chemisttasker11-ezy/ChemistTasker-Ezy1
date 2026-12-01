import type { LeaveAdministrationCommandKind, LeaveAdministrationCommands, LeaveAdministrationOperation,
  LeaveAdministrationState, LeaveCommandStorage, LeaveOpeningRow, LeaveOrdinarySchedule, PendingLeaveCommand } from '../../contracts/workforceLeave';
import { assertLeaveAdministrationReceipt } from './leaveAdministrationReceipts';

export const LEAVE_COMMAND_CAPABILITY: Record<LeaveAdministrationCommandKind, LeaveAdministrationOperation> = {
  policies: 'CONFIGURE_POLICY', certifications: 'MANAGE_WORK_EVIDENCE', 'opening-import': 'IMPORT_OPENINGS',
  grants: 'CONFIGURE_POLICY', accruals: 'POST_ACCRUAL', sources: 'RECONCILE_EXTERNAL_SOURCE',
  'service-evidence': 'MANAGE_WORK_EVIDENCE', adjustments: 'CORRECT_BALANCE', reversals: 'CORRECT_BALANCE',
  advances: 'CERTIFY_ADVANCE_AGREEMENT', taken: 'CORRECT_BALANCE',
  'approval-corrections': 'REVERSE_APPROVED_COMMITMENT', 'dated-hours': 'MANAGE_WORK_EVIDENCE',
};
export function canAdministerLeave(state: LeaveAdministrationState, kind: LeaveAdministrationCommandKind): boolean {
  return kind === 'grants' ? state.can_designate_administrators : state.capabilities.includes(LEAVE_COMMAND_CAPABILITY[kind]);
}
export function leaveRequestKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `leave-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
export function leaveAdministrationError(error: unknown): string {
  const value = error as { status?: number; payload?: { error?: string; detail?: string }; response?: { status?: number; data?: { error?: string; detail?: string } }; message?: string };
  const status = value?.status ?? value?.response?.status;
  if (status === 401) return 'Your session expired. Sign in again and review the current leave records.';
  if (status === 403) return 'Your current account is not authorized for this leave operation at this pharmacy.';
  return value?.payload?.error || value?.response?.data?.error || value?.payload?.detail || value?.response?.data?.detail || value?.message || 'Unable to complete the leave operation.';
}
export function leaveCommandOutcomeUnknown(error: unknown): boolean {
  const value = error as { status?: number; response?: { status?: number } };
  const status = value?.status ?? value?.response?.status;
  return !status || status >= 500 || status === 408;
}
/** Keeps the exact command for retry; a second action cannot replace an uncertain write. */
export function createLeaveCommandSession(
  submit: <K extends LeaveAdministrationCommandKind>(kind: K, body: LeaveAdministrationCommands[K]) => Promise<unknown>,
  options: { storage?: LeaveCommandStorage; isCurrent?: () => boolean } = {},
) {
  let pending: PendingLeaveCommand | null = null;
  let busy = false;
  let active = true;
  let uncertain = false;
  let initialized = !options.storage;
  let loading: Promise<void> | undefined;
  let settled: { receipt: unknown } | { error: unknown } | undefined;
  const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  const assertCurrent = () => {
    if (!active || options.isCurrent?.() === false) throw new Error('Your session changed. Reopen leave balances before continuing.');
  };
  const ready = async () => {
    assertCurrent();
    if (initialized) return;
    if (!loading) loading = (async () => {
      const restored = await options.storage!.load(); assertCurrent();
      if (restored) { pending = freeze(restored); uncertain = true; }
      initialized = true; notify();
    })().finally(() => { loading = undefined; });
    await loading; assertCurrent();
  };
  const dispatch = async (assertDispatchCurrent?: () => void) => {
    const command = pending!;
    if (!settled) {
      try {
        await options.storage?.save(command); assertCurrent();
        assertDispatchCurrent?.();
        const receipt = await submit(command.kind, command.body); assertCurrent();
        assertLeaveAdministrationReceipt(command.kind, command.body, receipt);
        settled = { receipt };
      } catch (error) {
        uncertain = uncertain || leaveCommandOutcomeUnknown(error);
        // A later refusal cannot prove what an earlier interrupted write did.
        if (uncertain) throw error;
        settled = { error };
      }
    }
    // Keep a confirmed result in memory if durable cleanup fails. Retrying then
    // finishes that cleanup without dispatching the operation a second time.
    await options.storage?.finish(command); assertCurrent();
    const result = settled; settled = undefined; pending = null; uncertain = false;
    if ('error' in result) throw result.error;
    return result.receipt;
  };
  return {
    get pending() { return pending; },
    get busy() { return busy; },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() { active = false; pending = null; listeners.clear(); },
    ready,
    async run<K extends LeaveAdministrationCommandKind>(kind: K, body: LeaveAdministrationCommands[K], assertDispatchCurrent?: () => void): Promise<unknown> {
      assertCurrent();
      if (!active || busy || pending) throw new Error('Resolve the pending leave action before starting another.');
      const captured = freeze({ kind, body: JSON.parse(JSON.stringify(body)) as LeaveAdministrationCommands[K] });
      busy = true; notify();
      try {
        await ready(); assertDispatchCurrent?.();
        if (pending) throw new Error('Resolve the saved leave action before starting another.');
        uncertain = false;
        pending = captured;
        notify(); return await dispatch(assertDispatchCurrent);
      } finally { busy = false; notify(); }
    },
    async retry(assertDispatchCurrent?: () => void): Promise<unknown> {
      assertCurrent();
      if (!active || busy) throw new Error('No current leave action is available for retry.');
      busy = true;
      notify();
      try {
        await ready();
        if (!pending) throw new Error('No current leave action is available for retry.');
        return await dispatch(assertDispatchCurrent);
      } finally { busy = false; notify(); }
    },
  };
}

function rows(text: string, columns: string[]): string[][] {
  const lines = text.trim().split(/\r?\n/).map(line => line.split(',').map(cell => cell.trim()));
  if (!text.trim() || lines[0].join(',') !== columns.join(',')) throw new Error(`Use the CSV header ${columns.join(',')}.`);
  const values = lines.slice(1).filter(line => line.some(Boolean));
  if (!values.length || values.length > 1000 || values.some(line => line.length !== columns.length)) throw new Error('Supply 1–1,000 complete CSV rows without quoted commas.');
  return values;
}
export function parseLeaveOpeningCsv(text: string, state: LeaveAdministrationState): LeaveOpeningRow[] {
  const seen = new Set<string>();
  return rows(text, ['membership_id', 'account_code', 'quantity', 'as_of']).map(([member, code, amount, at]) => {
    const membershipId = Number(member);
    if (!/^[1-9]\d*$/.test(member) || !Number.isSafeInteger(membershipId) || !state.memberships.some(row => row.id === membershipId)) throw new Error('Map every row to a displayed employee membership.');
    if (!/^\d+(?:\.\d{1,6})?$/.test(amount)) throw new Error('Opening quantities must be exact nonnegative decimals with at most six places.');
    if (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at) || Number.isNaN(Date.parse(at))) throw new Error('Opening dates require an explicit time-zone offset.');
    const policy = state.policies.find(row => row.account_code === code);
    if (!policy) throw new Error('Configure and select the account policy before importing.');
    const key = `${membershipId}:${code}`;
    if (seen.has(key)) throw new Error('Each employee/account may appear only once in an opening batch.');
    seen.add(key);
    const account = (state.account_choices ?? state.accounts).find(row => row.membership_id === membershipId && row.account_code === code);
    if (account?.status === 'READY') throw new Error('A certified opening already exists. Use a linked correction or external reconciliation.');
    return { membership_id: membershipId, account_code: code, policy_version: policy.version,
      expected_revision: account?.revision ?? 0, quantity: amount, unit: String(policy.inputs.unit), as_of: at };
  });
}
export function parseLeaveOrdinarySchedule(text: string, cycleDays: 7 | 14 | 28, anchorDate: string): LeaveOrdinarySchedule {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDate) || Number.isNaN(Date.parse(anchorDate))) throw new Error('Enter the cycle anchor date.');
  const days = new Map<number, [string, string][]>();
  for (const [index, start, end] of rows(text, ['day', 'start', 'end'])) {
    const day = Number(index);
    if (!/^\d+$/.test(index) || day < 1 || day > cycleDays) throw new Error('Use a cycle day from 1 to the selected cycle length.');
    if (![start, end].every(value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || value === '24:00')) throw new Error('Enter paid interval times as HH:MM.');
    const intervals = days.get(day - 1) ?? [];
    intervals.push([start, end]); days.set(day - 1, intervals);
  }
  return { cycle_days: cycleDays, anchor_date: anchorDate,
    days: [...days.entries()].sort(([a], [b]) => a - b).map(([day, intervals]) => ({ day, intervals })) };
}
