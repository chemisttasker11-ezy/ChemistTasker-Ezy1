import type { LeaveAdministrationCommandKind, LeaveAdministrationCommands, LeaveAdministrationState,
  LeaveCommandStorage, LeaveOpeningPreview, LeaveOpeningPreviewCommand } from '../../contracts/workforceLeave';
import type { WorkforceLeaveBalanceAccount } from '../../contracts/workforce';
import { createLeaveCommandSession, leaveAdministrationError, leaveRequestKey } from './leaveAdministration';
import { prepareLeaveCommand, prepareLeaveOpening, type LeaveAdminForm } from './leaveAdministrationForms';

export type LeaveWorkspaceQuery = { after_membership_id?: number; membership_id?: number; before_grant_id?: number; after_admin_user_id?: number };
export interface LeaveWorkspaceApi {
  getLeaveAdministration(pharmacyId: number, query?: LeaveWorkspaceQuery): Promise<LeaveAdministrationState>;
  previewLeaveOpenings(body: LeaveOpeningPreviewCommand): Promise<LeaveOpeningPreview>;
  submitLeaveAdministration<K extends LeaveAdministrationCommandKind>(kind: K, body: LeaveAdministrationCommands[K]): Promise<unknown>;
  getLeaveBalanceHistory(accountId: number, before?: number): Promise<WorkforceLeaveBalanceAccount>;
}
export interface LeaveWorkspaceSnapshot {
  data: LeaveAdministrationState | null; loading: boolean; busy: boolean; pending: boolean; error: string; notice: string;
  preview: { request: LeaveOpeningPreviewCommand; result: LeaveOpeningPreview } | null;
  histories: Record<number, WorkforceLeaveBalanceAccount>;
  pendingCommand: { kind: LeaveAdministrationCommandKind; body: LeaveAdministrationCommands[LeaveAdministrationCommandKind] } | null;
}

// Clients provide a session-scoped recovery store. In-memory reuse also keeps
// route departure from replacing an uncertain command.
const sessions = new Map<string, ReturnType<typeof createLeaveCommandSession>>();
let sessionAccount = '';
export function clearLeaveCommandSessions(): void {
  sessions.forEach(session => session.dispose()); sessions.clear(); sessionAccount = '';
}
type WorkspaceOptions = { storage?: LeaveCommandStorage; isCurrent?: () => boolean };
function scopedSession(accountKey: string, pharmacyId: number, submit: LeaveWorkspaceApi['submitLeaveAdministration'], options: WorkspaceOptions) {
  if (!accountKey) throw new Error('A current account is required.');
  if (sessionAccount && sessionAccount !== accountKey) clearLeaveCommandSessions();
  sessionAccount = accountKey;
  const key = `${accountKey}:${pharmacyId}`;
  const existing = sessions.get(key);
  if (existing) return existing;
  const session = createLeaveCommandSession(submit, options); sessions.set(key, session); return session;
}

/** Both clients use one scope-fenced read/preview/commit/retry flow. Legal math stays on the server. */
export function createLeaveAdministrationWorkspace(accountKey: string, pharmacyId: number, api: LeaveWorkspaceApi, options: WorkspaceOptions = {}) {
  const session = scopedSession(accountKey, pharmacyId, (kind, body) => api.submitLeaveAdministration(kind, body), options);
  let active = false, generation = 0, localBusy = false;
  let currentQuery: LeaveWorkspaceQuery = {};
  let state: LeaveWorkspaceSnapshot = { data: null, loading: false, busy: session.busy, pending: Boolean(session.pending),
    error: '', notice: '', preview: null, histories: {}, pendingCommand: session.pending };
  const listeners = new Set<(value: LeaveWorkspaceSnapshot) => void>();
  const currentScope = () => active && options.isCurrent?.() !== false;
  const assertCurrent = () => { if (!currentScope()) throw new Error('Your session or screen changed. Reopen leave balances before continuing.'); };
  const emit = (patch: Partial<LeaveWorkspaceSnapshot>) => {
    if (!currentScope()) return;
    state = { ...state, ...patch, busy: localBusy || session.busy, pending: Boolean(session.pending), pendingCommand: session.pending };
    listeners.forEach(listener => listener(state));
  };
  const usable = () => currentScope() && !localBusy && !session.busy && !session.pending && Boolean(state.data);
  const load = async (query = currentQuery) => {
    if (!currentScope() || localBusy || session.busy) return;
    currentQuery = query;
    const current = ++generation;
    emit({ loading: true, error: '', preview: null });
    try {
      await session.ready();
      if (!currentScope() || current !== generation) return;
      const data = await api.getLeaveAdministration(pharmacyId, query);
      if (!data || data.pharmacy_id !== pharmacyId) throw new Error('The leave response does not match the selected pharmacy. Reload before continuing.');
      if (currentScope() && current === generation) emit({ data, loading: false, histories: {} });
    } catch (error) {
      if (active && current === generation) emit({ data: null, loading: false, error: leaveAdministrationError(error) });
    }
  };
  const complete = async (action: () => Promise<unknown>) => {
    if (!currentScope() || session.busy || localBusy) return;
    const current = generation;
    emit({ error: '', notice: '' });
    try {
      await action();
      if (active && current === generation) {
        emit({ preview: null, notice: 'Recorded. The current leave records have been refreshed.' });
        await load();
      }
    } catch (error) {
      if (active && current === generation) {
        emit({ error: leaveAdministrationError(error), ...(session.pending ? {} : { preview: null }) });
        if (!session.pending) {
          // Refresh current permissions and revisions after a definitive refusal.
          const explanation = leaveAdministrationError(error);
          await load();
          if (active) emit({ error: explanation });
        }
      }
    }
  };
  return {
    get snapshot() { return state; },
    subscribe(listener: (value: LeaveWorkspaceSnapshot) => void) {
      active = true; listeners.add(listener);
      const stop = session.subscribe(() => emit({}));
      emit({});
      return () => { stop(); listeners.delete(listener); if (!listeners.size) { active = false; generation += 1; } };
    },
    load,
    discardPreview() { if (usable()) emit({ preview: null, error: '' }); },
    async previewOpening(form: LeaveAdminForm) {
      if (!usable() || state.loading) return;
      const current = generation;
      try {
        const request = prepareLeaveOpening(form, state.data!);
        localBusy = true; emit({ error: '', preview: null, notice: '' });
        const result = await api.previewLeaveOpenings(request);
        if (active && current === generation) emit({ preview: { request: JSON.parse(JSON.stringify(request)), result } });
      } catch (error) { if (active && current === generation) emit({ error: leaveAdministrationError(error) }); }
      finally { localBusy = false; emit({}); }
    },
    async submit(kind: LeaveAdministrationCommandKind, form: LeaveAdminForm) {
      if (!usable() || state.loading || state.preview) return;
      try {
        const command = prepareLeaveCommand(kind, form, state.data!);
        await complete(() => session.run(kind, command, assertCurrent));
      } catch (error) { emit({ error: leaveAdministrationError(error) }); }
    },
    async confirmOpening() {
      if (!usable() || !state.preview) return;
      const { request, result } = state.preview;
      const command = { ...request, batch_key: leaveRequestKey(), preview_hash: result.preview_hash };
      await complete(() => session.run('opening-import', command, assertCurrent));
    },
    async retry() { if (currentScope() && session.pending) await complete(() => session.retry(assertCurrent)); },
    async history(accountId: number, before?: number) {
      if (!currentScope() || !state.data?.accounts.some(row => row.account_id === accountId)) return;
      const current = generation;
      try {
        const value = await api.getLeaveBalanceHistory(accountId, before);
        if (value.account_id !== accountId || value.pharmacy_id !== pharmacyId) throw new Error('The history response does not match the selected leave account.');
        if (active && current === generation) {
          const prior = before ? state.histories[accountId]?.history ?? [] : [];
          emit({ histories: { ...state.histories, [accountId]: { ...value, history: [...(value.history ?? []), ...prior] } } });
        }
      } catch (error) { if (active && current === generation) emit({ error: leaveAdministrationError(error) }); }
    },
  };
}
