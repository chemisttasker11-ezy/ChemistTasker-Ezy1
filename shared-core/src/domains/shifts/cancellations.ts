import { fetchApi, getSessionGeneration } from '../../transport/application';

export type CancellationKind = 'cancel' | 'mutual' | 'no_show';
export type CancellationParty = 'worker' | 'pharmacy';
export type CancellationActionName = 'agree' | 'decline' | 'response' | 'dispute' | 'appeal' | 'refund' | 'repost' | 'invoice'
  | 'release_no_show' | 'waive_replacement' | 'decline_replacement' | 'approve_worker' | 'decline_worker' | 'withdraw_worker'
  | 'prepare_remaining';
export interface CancellationOccurrence {
  assignment_id: number; shift_id: number; slot_id: number; date: string; start_time: string; end_time: string;
  start_at: string; end_at: string; timezone: string; rate: string | null; agreed_pay: string | null;
  fee_percent: number; fee_amount: string; booking_kind?: 'BOOKING' | 'OWN_TEAM_POSTING';
  booking_source: string; source_visibility: string;
}
export interface CancellableBooking extends CancellationOccurrence {
  pharmacy_id: number; worker_id: number; party: CancellationParty; parties: CancellationParty[];
  pharmacy_name?: string; worker_name?: string;
  can_cancel: boolean; can_report_no_show: boolean;
}
export interface CancellationPreview {
  shift_id: number; pharmacy_id: number; worker_id: number; kind: CancellationKind; party: CancellationParty;
  occurrences: CancellationOccurrence[]; fee_amount: string; super_amount: string; fee_recipient: 'worker' | 'pharmacy' | 'none';
  policy_version: string; preview_token: string;
  manager_approval_required?: boolean; approval_mode?: 'standard' | 'urgent';
}
export interface WholePostPreviewDate {
  slot_id: number;
  date: string;
  start_at: string;
}
export interface WholePostCancellationPreview {
  shift_id: number;
  worker_previews: Array<Omit<CancellationPreview, 'preview_token' | 'party' | 'kind'> & {
    party: 'pharmacy';
    kind: 'cancel';
  }>;
  unassigned_future_occurrences: WholePostPreviewDate[];
  checkout_review_occurrences: WholePostPreviewDate[];
  released_booking_occurrences: Array<Omit<WholePostPreviewDate, 'start_at'> & { assignment_id: number }>;
  blocked_assignments: Array<{ assignment_id: number; reason: string }>;
  completed_assignment_ids: number[];
  has_offers_awaiting_payment: boolean;
  payment_review_note: string;
}

export type BookingCancellationState = 'awaiting_agreement' | 'awaiting_approval' | 'response_due' | 'cancelled'
  | 'disputed' | 'under_support_review' | 'resolved' | 'declined' | 'withdrawn';

export function cancellationCaseStatusLabel(state: BookingCancellationState): string {
  return state === 'under_support_review' ? 'Under support review' : state.replace(/_/g, ' ');
}

export interface BookingCancellationCase {
  id: string; shift_id: number | null; pharmacy_id: number | null; worker_id: number | null;
  pharmacy_name?: string; worker_name?: string;
  kind: CancellationKind; state: BookingCancellationState; reason: string; initiator: CancellationParty;
  snapshot: Omit<CancellationPreview, 'preview_token'> & { requested_at?: string; pharmacy_owner_user_id?: number | null;
    manager_approved_at?: string; pill_return?: { returned: number; review_required: boolean } };
  fee_amount: string; fee_state: string; incident_state: string; platform_remedy: string;
  cancelled_at: string | null; created_at: string; response_due_at: string | null;
  appeal_until: string | null; support_due_at: string | null; resolution_summary: string;
  can_agree: boolean; can_respond: boolean; can_dispute: boolean; can_appeal: boolean; can_invoice: boolean;
  can_request_remedy: boolean; can_release_no_show: boolean; can_waive_replacement: boolean; can_decline_replacement: boolean;
  can_review_worker_request?: boolean; can_withdraw_worker_request?: boolean; approval_requires_attestation?: boolean;
  available_remedies: Array<'refund' | 'repost'>; repost_audiences: string[]; invoice_id: number | null;
  platform_booking_fee_refund_amount_cents?: number;
  invoice_workspace?: 'issued' | 'received' | null;
  referral_url: string | null; replacement_worker_id: number | null; replacement_review_url: string | null;
  actions: Array<{ id: number; kind: string; summary: string; before: Record<string, unknown>; after: Record<string, unknown>; created_at: string }>;
  can_prepare_remaining?: boolean;
  remaining_work?: { original_assignment_id: number; original_slot_id: number; start_at: string; end_at: string;
    timezone: string; reason: string | null } | null;
  replacement_occurrences?: Array<{ id: number; original_assignment_id: number; slot_id: number; date: string;
    start_at: string; end_at: string; timezone: string; unpaid_break_minutes: number; request_key: string }>;
}
export interface CancellationReliability {
  qualifying_incidents: number; warning_active: boolean; warning_since: string | null; clears_at: string | null;
  pending_reviews: number; restriction: null;
}
export interface CancellationBoard {
  cases: BookingCancellationCase[]; bookings: CancellableBooking[]; reliability: CancellationReliability;
}
export interface CancellationFilters { pharmacy_id?: number; worker_id?: number; shift_id?: number; intent?: 'report_no_show' }
export interface CancellationSelection { assignment_ids: number[]; kind: CancellationKind; party: CancellationParty }
export interface CancellationActionInput {
  action: CancellationActionName; message?: string; evidence?: string; target_visibility?: string;
  notify_matches?: boolean; attested?: boolean;
  remaining_start_at?: string; remaining_unpaid_break_minutes?: number;
}
export interface CancellationActionOutcome { status: 'recorded' | 'refused' | 'uncertain' | 'not_started' }
export type PendingCancellationAction = CancellationActionInput & { request_key: string };
export interface CancellationReferral {
  shift_id: number; application_url: string; applied: boolean; already_suggested: boolean; can_consent: boolean;
}

const post = <T>(path: string, value: unknown) => fetchApi<T>(path, { method: 'POST', body: JSON.stringify(value) });
export const bookingCancellations = {
  list(filters: CancellationFilters = {}) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) if (value !== undefined) query.set(name, String(value));
    return fetchApi<CancellationBoard>(`/booking-cancellations/${query.size ? `?${query}` : ''}`);
  },
  preview: (shiftId: number, input: CancellationSelection) => post<CancellationPreview>(`/shifts/${shiftId}/cancellation-preview/`, input),
  create: (shiftId: number, input: CancellationSelection & { request_key: string; reason: string; preview_token: string }) =>
    post<BookingCancellationCase>(`/shifts/${shiftId}/cancellations/`, input),
  action: (caseId: string, input: CancellationActionInput & { request_key: string }) =>
    post<BookingCancellationCase>(`/booking-cancellations/${encodeURIComponent(caseId)}/`, input),
  referral: (token: string) => fetchApi<CancellationReferral>(`/booking-cancellation-referral/?token=${encodeURIComponent(token)}`),
  consent: (token: string, requestKey: string) => post<CancellationReferral>('/booking-cancellation-referral/',
    { token, request_key: requestKey, consent: true }),
};

/** GET-only: no confirmation token or permission to mutate a booking. */
export async function fetchWholePostCancellationPreview(
  shiftId: number,
  { signal, expectedSessionGeneration }: { signal?: AbortSignal; expectedSessionGeneration?: number } = {},
): Promise<WholePostCancellationPreview> {
  if (!Number.isSafeInteger(shiftId) || shiftId <= 0) throw new Error('A current posting is required.');
  const generation = getSessionGeneration();
  if (expectedSessionGeneration !== undefined && expectedSessionGeneration !== generation) {
    throw new Error('Session changed before loading the whole-post preview.');
  }
  if (signal?.aborted) throw new Error('Whole-post preview request was cancelled.');
  const preview = await fetchApi<WholePostCancellationPreview>(`/shifts/${shiftId}/whole-post-cancellation-preview/`, { method: 'GET', signal });
  if (signal?.aborted) throw new Error('Whole-post preview request was cancelled.');
  if (generation !== getSessionGeneration()) throw new Error('Session changed while loading the whole-post preview.');
  return preview;
}

export function cancellationErrorMessage(error: unknown): string {
  const value = error as { status?: number; message?: string; payload?: Record<string, unknown> };
  if (value?.status === 401) return 'Your session expired. Sign in again to review your bookings.';
  if (value?.status === 403 || value?.status === 404) return 'You no longer have access to this booking or action. Refresh your current account.';
  if (value?.status === 400 || value?.status === 409) {
    const messages = Object.values(value.payload ?? {}).flat().filter((row): row is string => typeof row === 'string');
    return messages.join(' ') || value.message || 'The booking changed. Review its current state before continuing.';
  }
  return 'The request could not be confirmed. Check your connection, then retry the same action or refresh to see its recorded result.';
}

export interface CancellationControllerState {
  data: CancellationBoard | null; loading: boolean; busy: boolean; slow: boolean; error: string; success: string;
  selected: number[]; kind: CancellationKind; party: CancellationParty; reason: string; preview: CancellationPreview | null;
}
export const initialCancellationState: CancellationControllerState = {
  data: null, loading: true, busy: false, slow: false, error: '', success: '', selected: [], kind: 'cancel', party: 'worker', reason: '', preview: null,
};

/** Shared operational controller; fee decisions and permissions remain server-owned. */
export function createCancellationController({ isCurrent, isOnline, newRequestKey, onChange, filters = {} }: {
  isCurrent: () => boolean; isOnline: () => boolean; newRequestKey: () => string;
  onChange: (state: CancellationControllerState) => void; filters?: CancellationFilters;
}) {
  const reporting = filters.intent === 'report_no_show';
  let state: CancellationControllerState = { ...initialCancellationState, selected: [],
    ...(reporting ? { kind: 'no_show', party: 'pharmacy' } : {}) };
  let active = true, running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempts = new Map<string, string>();
  const pendingActions = new Map<string, { input: PendingCancellationAction; fingerprint: string }>();
  const current = () => active && isCurrent();
  const publish = (next: Partial<CancellationControllerState>) => {
    if (current()) { state = { ...state, ...next }; onChange(state); }
  };
  const editable = () => current() && !running;
  const key = (fingerprint: string) => {
    let value = attempts.get(fingerprint);
    if (!value) { value = newRequestKey(); attempts.set(fingerprint, value); }
    return value;
  };
  const run = async <T>(operation: () => Promise<T>, success: (result: T) => void, loading = false,
    onRefused?: () => void): Promise<CancellationActionOutcome> => {
    if (!current() || running) return { status: 'not_started' };
    if (!isOnline()) { publish({ loading: false, error: 'You are offline. Reconnect before submitting or refreshing a cancellation.' }); return { status: 'not_started' }; }
    running = true;
    publish({ busy: true, loading, slow: false, error: '', success: '' });
    timer = setTimeout(() => publish({ slow: true }), 5000);
    try { const result = await operation(); if (current()) success(result); return { status: 'recorded' }; }
    catch (error) {
      const status = (error as { status?: number })?.status;
      const refused = [400, 401, 403, 404, 409, 422].includes(status ?? 0);
      if (current() && refused) onRefused?.();
      if (status === 401 || (loading && [403, 404].includes(status ?? 0))) {
        pendingActions.clear(); attempts.clear();
      }
      publish({ error: cancellationErrorMessage(error), ...([401, 403, 404].includes(status ?? 0) ? { data: null, preview: null } : {}) });
      return { status: refused ? 'refused' : 'uncertain' };
    }
    finally { clearTimeout(timer); timer = undefined; running = false; publish({ busy: false, loading: false, slow: false }); }
  };
  const selection = (): { rows: CancellableBooking[]; value: CancellationSelection } | null => {
    const rows = (state.data?.bookings ?? []).filter(row => state.selected.includes(row.assignment_id));
    if (!rows.length || rows.length !== state.selected.length || rows.some(row => row.shift_id !== rows[0].shift_id || row.worker_id !== rows[0].worker_id)) {
      publish({ error: 'Select occurrences for one worker on one posting.' }); return null;
    }
    if (reporting && (state.kind !== 'no_show' || state.party !== 'pharmacy'
      || !filters.shift_id || rows.some(row => row.shift_id !== filters.shift_id))) {
      publish({ error: 'Select confirmed work from this posting to report a no-show.' }); return null;
    }
    if (rows.some(row => !row.parties.includes(state.party) || (state.kind === 'no_show' ? !row.can_report_no_show || state.party !== 'pharmacy' : !row.can_cancel))) {
      publish({ error: 'Choose an available action and booking party for every selected occurrence.' }); return null;
    }
    return { rows, value: { assignment_ids: [...state.selected].sort((a, b) => a - b), kind: state.kind, party: state.party } };
  };
  const receivedCase = (result: BookingCancellationCase, message: string) => {
    const ids = new Set(result.snapshot.occurrences.map(row => row.assignment_id));
    const data = state.data ? { ...state.data,
      cases: [result, ...state.data.cases.filter(row => row.id !== result.id)],
      bookings: state.data.bookings.filter(row => !ids.has(row.assignment_id)),
    } : null;
    publish({ data, selected: [], preview: null, reason: '', success: message });
  };
  const acknowledgePreparedWindows = (data: CancellationBoard) => {
    for (const row of data.cases) {
      const pending = pendingActions.get(row.id);
      if (pending?.input.action !== 'prepare_remaining') continue;
      const start = Date.parse(pending.input.remaining_start_at ?? '');
      if (Number.isFinite(start) && row.replacement_occurrences?.some(mapping =>
        mapping.request_key === pending.input.request_key && Date.parse(mapping.start_at) === start
        && mapping.unpaid_break_minutes === pending.input.remaining_unpaid_break_minutes)) {
        pendingActions.delete(row.id); attempts.delete(pending.fingerprint);
      }
    }
  };
  return {
    load() {
      if (!editable()) return Promise.resolve();
      publish({ data: null, selected: [], preview: null });
      return run(() => bookingCancellations.list(filters), data => { acknowledgePreparedWindows(data); publish({ data }); }, true);
    },
    select(ids: number[]) {
      if (!editable()) return;
      const selected = [...new Set(ids)];
      const first = state.data?.bookings.find(row => row.assignment_id === selected[0]);
      publish({ selected, party: reporting ? 'pharmacy' : first?.parties.includes(state.party) ? state.party : first?.party ?? 'worker', preview: null, error: '', success: '' });
    },
    setKind(kind: CancellationKind) { if (editable() && !reporting) publish({ kind, preview: null, error: '' }); },
    setParty(party: CancellationParty) { if (editable() && !reporting) publish({ party, preview: null, error: '' }); },
    setReason(reason: string) { if (editable()) publish({ reason, error: '' }); },
    previewSelection() {
      if (!editable()) return Promise.resolve();
      const chosen = selection();
      if (!chosen) return Promise.resolve();
      return run(() => bookingCancellations.preview(chosen.rows[0].shift_id, chosen.value), preview => publish({ preview }));
    },
    confirmCancellation() {
      if (!editable()) return Promise.resolve();
      const chosen = selection(), preview = state.preview, reason = state.reason.trim();
      if (!chosen) return Promise.resolve();
      if (!preview || !reason || reason.length > 2000) {
        publish({ error: 'Review the current fee preview and enter a reason of 1–2000 characters.' }); return Promise.resolve();
      }
      const body = { ...chosen.value, preview_token: preview.preview_token, reason };
      const fingerprint = JSON.stringify({ shift: preview.shift_id, ...body });
      return run(async () => {
        const result = await bookingCancellations.create(preview.shift_id, { ...body, request_key: key(fingerprint) });
        if (result.shift_id !== preview.shift_id || result.worker_id !== preview.worker_id
          || JSON.stringify(result.snapshot.occurrences.map(row => row.assignment_id).sort((a, b) => a - b)) !== JSON.stringify(chosen.value.assignment_ids)) {
          throw new Error('The returned booking could not be verified.');
        }
        return result;
      }, result => {
        attempts.delete(fingerprint); receivedCase(result, result.kind === 'mutual' ? 'Your proposal is recorded. The other party must agree before work is cancelled.'
          : result.kind === 'no_show' ? 'The no-show report is recorded. The worker has 48 hours to respond.'
          : result.state === 'awaiting_approval' ? 'Your cancellation request is recorded. The booking stays confirmed until the pharmacy manager approves it.'
          : 'The cancellation is recorded. Its fee and retained history are shown below.');
      });
    },
    caseAction(caseId: string, input: CancellationActionInput) {
      if (!editable()) return Promise.resolve<CancellationActionOutcome>({ status: 'not_started' });
      // Compare values independently of property insertion order; retain the original wire body.
      const fingerprint = JSON.stringify([caseId, Object.entries(input).filter(([name]) => name !== 'request_key')
        .sort(([a], [b]) => a.localeCompare(b))]);
      const pending = pendingActions.get(caseId);
      if (pending && pending.fingerprint !== fingerprint) {
        publish({ error: 'The previous request is still unconfirmed. Retry the same action or refresh its recorded result before changing it.' });
        return Promise.resolve<CancellationActionOutcome>({ status: 'not_started' });
      }
      const clear = () => { attempts.delete(fingerprint); pendingActions.delete(caseId); };
      return run(async () => {
        const body = pending?.input ?? { ...input, request_key: key(fingerprint) };
        pendingActions.set(caseId, { input: { ...body }, fingerprint });
        const result = await bookingCancellations.action(caseId, { ...body });
        if (result.id !== caseId) throw new Error('The returned case could not be verified.');
        return result;
      }, result => {
        clear(); receivedCase(result, 'The action is recorded. Review the updated case and deadlines below.');
      }, false, clear);
    },
    getPendingAction(caseId: string): PendingCancellationAction | null {
      const pending = current() ? pendingActions.get(caseId) : undefined;
      return pending ? { ...pending.input } : null;
    },
    dispose() { active = false; clearTimeout(timer); attempts.clear(); pendingActions.clear(); },
  };
}
export type CancellationController = ReturnType<typeof createCancellationController>;
