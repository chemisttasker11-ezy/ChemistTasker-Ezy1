import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchApi } from '../../transport/application';
import { bookingCancellations, createCancellationController, initialCancellationState,
  type BookingCancellationCase, type CancellationBoard, type CancellationControllerState, type CancellationPreview } from './cancellations';

vi.mock('../../transport/application', () => ({ fetchApi: vi.fn() }));
const api = vi.mocked(fetchApi);
const occurrence = { assignment_id: 17, shift_id: 5, slot_id: 7, date: '2026-12-04',
  start_time: '09:00:00', end_time: '17:00:00', start_at: '2026-12-04T09:00:00+10:00', end_at: '2026-12-04T17:00:00+10:00',
  timezone: 'Australia/Brisbane', rate: '60.00', agreed_pay: '480.00', fee_percent: 15, fee_amount: '72.00',
  booking_source: 'PUBLIC', source_visibility: 'PLATFORM' };
const preview: CancellationPreview = { shift_id: 5, pharmacy_id: 9, worker_id: 2, party: 'pharmacy', kind: 'cancel',
  occurrences: [occurrence], fee_amount: '72.00', super_amount: '0.00', fee_recipient: 'worker', policy_version: 'test', preview_token: 'server-token' };
const result = { id: 'case-one', shift_id: 5, pharmacy_id: 9, worker_id: 2, kind: 'cancel', snapshot: preview, actions: [],
  fee_amount: '72.00', state: 'cancelled' } as unknown as BookingCancellationCase;
function board(): CancellationBoard {
  return { cases: [], bookings: [{ ...occurrence, worker_id: 2, pharmacy_id: 9, party: 'pharmacy', parties: ['pharmacy'],
    can_cancel: true, can_report_no_show: false }], reliability: { qualifying_incidents: 0, warning_active: false,
    pending_reviews: 0, warning_since: null, clears_at: null, restriction: null } };
}
function deferred<T>() { let resolve!: (value: T) => void, reject!: (value: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function controller() {
  let current = true, online = true, state: CancellationControllerState = initialCancellationState;
  const states: CancellationControllerState[] = [], nextKey = vi.fn(() => `uuid-${Math.random()}`);
  const control = createCancellationController({ isCurrent: () => current, isOnline: () => online,
    newRequestKey: nextKey, onChange: next => { state = next; states.push(next); } });
  return { control, nextKey, states, get state() { return state; }, revoke: () => { current = false; }, offline: () => { online = false; } };
}
async function prepared() {
  const harness = controller();
  api.mockResolvedValueOnce(board()); await harness.control.load();
  harness.control.select([17]); harness.control.setReason('Unable to attend');
  api.mockResolvedValueOnce(preview); await harness.control.previewSelection();
  return harness;
}
beforeEach(() => { api.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('canonical cancellation client journey', () => {
  it('requires explicit preview and displays the server fee without calculating another schedule', async () => {
    const h = await prepared(); expect(h.state.preview?.fee_amount).toBe('72.00');
    api.mockResolvedValueOnce(result); await h.control.confirmCancellation();
    const [path, request] = api.mock.calls[2];
    expect(path).toBe('/shifts/5/cancellations/');
    expect(JSON.parse(String(request?.body))).toMatchObject({ assignment_ids: [17], kind: 'cancel', party: 'pharmacy',
      reason: 'Unable to attend', preview_token: 'server-token' });
    expect(h.state.data?.cases[0].id).toBe('case-one'); expect(h.state.data?.bookings).toEqual([]);
    expect(h.state.success).toContain('recorded'); h.control.dispose();
  });
  it('acknowledges a worker request without saying the confirmed booking was cancelled', async () => {
    const h = controller(), data = board();
    data.bookings[0] = { ...data.bookings[0], party: 'worker', parties: ['worker'], fee_amount: '0.00', fee_percent: 0 };
    const workerPreview: CancellationPreview = { ...preview, party: 'worker', fee_amount: '0.00', fee_recipient: 'none',
      occurrences: [{ ...occurrence, fee_amount: '0.00', fee_percent: 0 }], manager_approval_required: true, approval_mode: 'urgent' };
    api.mockResolvedValueOnce(data); await h.control.load(); h.control.select([17]); h.control.setReason('Unable to attend');
    api.mockResolvedValueOnce(workerPreview); await h.control.previewSelection();
    api.mockResolvedValueOnce({ ...result, snapshot: workerPreview, state: 'awaiting_approval', cancelled_at: null, fee_amount: '0.00' });
    await h.control.confirmCancellation();
    expect(h.state.data?.cases[0].state).toBe('awaiting_approval');
    expect(h.state.success).toContain('booking stays confirmed');
    expect(h.state.success).not.toContain('cancellation is recorded'); h.control.dispose();
  });
  it('reuses the same request key after an ambiguous network failure and coalesces double presses', async () => {
    const h = await prepared(), response = deferred<BookingCancellationCase>();
    api.mockReturnValueOnce(response.promise);
    const first = h.control.confirmCancellation(), duplicate = h.control.confirmCancellation();
    expect(api).toHaveBeenCalledTimes(3);
    response.reject(new TypeError('Synthetic disconnect')); await Promise.all([first, duplicate]);
    expect(h.state.error).toContain('could not be confirmed');
    api.mockResolvedValueOnce(result); await h.control.confirmCancellation();
    expect(JSON.parse(String(api.mock.calls[2][1]?.body)).request_key).toBe(JSON.parse(String(api.mock.calls[3][1]?.body)).request_key);
    expect(h.nextKey).toHaveBeenCalledTimes(1); h.control.dispose();
  });
  it('does not issue mutations from a stale account and ignores an old account response', async () => {
    const h = await prepared(), response = deferred<BookingCancellationCase>();
    api.mockReturnValueOnce(response.promise); const pending = h.control.confirmCancellation();
    h.revoke(); const count = h.states.length; response.resolve(result); await pending;
    await h.control.confirmCancellation(); expect(h.states).toHaveLength(count); expect(api).toHaveBeenCalledTimes(3); h.control.dispose();
  });
  it('quarantines a late initial read after unmount', async () => {
    const h = controller(), response = deferred<CancellationBoard>();
    api.mockReturnValueOnce(response.promise); const pending = h.control.load(); h.control.dispose();
    const count = h.states.length; response.resolve(board()); await pending; expect(h.states).toHaveLength(count);
  });
  it('rejects mixed worker selection and an empty reason before sending cancellation', async () => {
    const h = controller(), data = board(); data.bookings.push({ ...data.bookings[0], assignment_id: 18, worker_id: 3 });
    api.mockResolvedValueOnce(data); await h.control.load(); h.control.select([17, 18]); await h.control.previewSelection();
    expect(h.state.error).toContain('one worker'); expect(api).toHaveBeenCalledTimes(1);
    h.control.select([17]); api.mockResolvedValueOnce(preview); await h.control.previewSelection(); await h.control.confirmCancellation();
    expect(h.state.error).toContain('reason'); expect(api).toHaveBeenCalledTimes(2); h.control.dispose();
  });
  it('requires an ended occurrence to use the pharmacy no-show flow', async () => {
    const h = controller(), data = board(); data.bookings[0] = { ...data.bookings[0], party: 'pharmacy', parties: ['pharmacy'],
      can_cancel: false, can_report_no_show: true };
    api.mockResolvedValueOnce(data); await h.control.load(); h.control.select([17]); await h.control.previewSelection();
    expect(api).toHaveBeenCalledTimes(1); h.control.setKind('no_show');
    api.mockResolvedValueOnce({ ...preview, kind: 'no_show', party: 'pharmacy' }); await h.control.previewSelection();
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toMatchObject({ kind: 'no_show', party: 'pharmacy' }); h.control.dispose();
  });
  it('does not queue offline writes and gives a separate slow connection state', async () => {
    const offline = await prepared(); offline.offline(); await offline.control.confirmCancellation();
    expect(offline.state.error).toContain('offline'); expect(api).toHaveBeenCalledTimes(2); offline.control.dispose();
    vi.useFakeTimers(); const h = controller(), response = deferred<CancellationBoard>(); api.mockReturnValueOnce(response.promise);
    const pending = h.control.load(); await vi.advanceTimersByTimeAsync(5000); expect(h.state.slow).toBe(true);
    response.resolve(board()); await pending; expect(h.state.slow).toBe(false); h.control.dispose();
  });
  it('clears private data when current authority is denied', async () => {
    const h = await prepared(); api.mockRejectedValueOnce({ status: 403 }); await h.control.caseAction('case-one', { action: 'refund' });
    expect(h.state.data).toBeNull(); expect(h.state.preview).toBeNull(); expect(h.state.error).toContain('no longer have access'); h.control.dispose();
  });
  it('keeps the explicit audience, notification and proof payload stable on action retry', async () => {
    const h = await prepared(); const input = { action: 'repost' as const, target_visibility: 'PLATFORM', notify_matches: true };
    api.mockRejectedValueOnce(new TypeError('Synthetic timeout')); await h.control.caseAction('case-one', input);
    api.mockResolvedValueOnce(result); await h.control.caseAction('case-one', input);
    expect(api.mock.calls[2][1]?.body).toEqual(api.mock.calls[3][1]?.body);
    expect(JSON.parse(String(api.mock.calls[3][1]?.body))).toMatchObject(input); h.control.dispose();
  });
  it('rejects a response belonging to another case without exposing it', async () => {
    const h = await prepared(); api.mockResolvedValueOnce({ ...result, id: 'wrong-case' });
    await h.control.caseAction('case-one', { action: 'dispute', message: 'Review', evidence: 'Private proof' });
    expect(h.state.data?.cases).toEqual([]); expect(h.state.error).toContain('could not be confirmed'); h.control.dispose();
  });
  it('represents an empty result and session expiry without retaining a previous board', async () => {
    const h = controller(); api.mockResolvedValueOnce({ ...board(), bookings: [] }); await h.control.load();
    expect(h.state.data?.bookings).toEqual([]); api.mockRejectedValueOnce({ status: 401 }); await h.control.load();
    expect(h.state.data).toBeNull(); expect(h.state.error).toContain('session expired'); h.control.dispose();
  });
  it('encodes referral tokens and sends explicit candidate consent through its authenticated API', async () => {
    api.mockResolvedValue({}); await bookingCancellations.referral('signed:token/with+characters');
    expect(api.mock.calls[0][0]).toBe('/booking-cancellation-referral/?token=signed%3Atoken%2Fwith%2Bcharacters');
    await bookingCancellations.consent('token', 'key'); expect(JSON.parse(String(api.mock.calls[1][1]?.body)))
      .toEqual({ token: 'token', request_key: 'key', consent: true });
  });
});

describe('uncertain remaining-work preparation', () => {
  const input = { action: 'prepare_remaining' as const, remaining_start_at: '2026-12-04T12:00:00+10:00',
    remaining_unpaid_break_minutes: 15, attested: true };
  const withCase = () => ({ ...board(), cases: [result] });
  it('retains the exact body and UUID through a refresh that has not observed the POST yet', async () => {
    const h = controller(); api.mockResolvedValueOnce(withCase()); await h.control.load();
    api.mockRejectedValueOnce(new TypeError('Response lost'));
    expect(await h.control.caseAction(result.id, input)).toEqual({ status: 'uncertain' });
    const pending = h.control.getPendingAction(result.id);
    expect(pending).toMatchObject(input);
    api.mockResolvedValueOnce(withCase()); await h.control.load();
    expect(h.control.getPendingAction(result.id)).toEqual(pending);
    api.mockResolvedValueOnce(result);
    expect(await h.control.caseAction(result.id, input)).toEqual({ status: 'recorded' });
    expect(api.mock.calls[1][1]?.body).toBe(api.mock.calls[3][1]?.body);
    expect(h.control.getPendingAction(result.id)).toBeNull(); h.control.dispose();
  });
  it('prevents a changed window or another action while preparation is uncertain', async () => {
    const h = controller(); api.mockResolvedValueOnce(withCase()); await h.control.load();
    api.mockRejectedValueOnce({ status: 503 }); await h.control.caseAction(result.id, input);
    expect(await h.control.caseAction(result.id, { ...input, remaining_unpaid_break_minutes: 0 })).toEqual({ status: 'not_started' });
    expect(await h.control.caseAction(result.id, { action: 'refund' })).toEqual({ status: 'not_started' });
    expect(api).toHaveBeenCalledTimes(2); expect(h.state.error).toContain('same action'); h.control.dispose();
  });
  it('returns a copy and never discloses a prior account request', async () => {
    const h = controller(); api.mockResolvedValueOnce(withCase()); await h.control.load();
    api.mockRejectedValueOnce({ status: 502 }); await h.control.caseAction(result.id, input);
    const pending = h.control.getPendingAction(result.id)!; pending.remaining_unpaid_break_minutes = 900;
    expect(h.control.getPendingAction(result.id)?.remaining_unpaid_break_minutes).toBe(15);
    h.revoke(); expect(h.control.getPendingAction(result.id)).toBeNull(); h.control.dispose();
    expect(h.control.getPendingAction(result.id)).toBeNull();
  });
  it.each([400, 401, 403, 404, 409, 422])('clears a definitive %s refusal and permits a new reviewed body', async status => {
    const h = controller(); api.mockResolvedValueOnce(withCase()); await h.control.load();
    api.mockRejectedValueOnce({ status }); expect(await h.control.caseAction(result.id, input)).toEqual({ status: 'refused' });
    expect(h.control.getPendingAction(result.id)).toBeNull();
    api.mockResolvedValueOnce(result); await h.control.caseAction(result.id, { ...input, remaining_unpaid_break_minutes: 0 });
    expect(h.nextKey).toHaveBeenCalledTimes(2); h.control.dispose();
  });
  it('only accepts an authoritative mapping with the same UUID and complete prepared window', async () => {
    const h = controller(); api.mockResolvedValueOnce(withCase()); await h.control.load();
    api.mockRejectedValueOnce({ status: 504 }); await h.control.caseAction(result.id, input);
    const pending = h.control.getPendingAction(result.id)!;
    const mapping = { id: 20, original_assignment_id: 17, slot_id: 18, date: '2026-12-04',
      start_at: '2026-12-04T02:00:00Z', end_at: occurrence.end_at, timezone: occurrence.timezone,
      unpaid_break_minutes: 15, request_key: pending.request_key };
    api.mockResolvedValueOnce({ ...board(), cases: [{ ...result, replacement_occurrences: [{ ...mapping, unpaid_break_minutes: 0 }] }] });
    await h.control.load(); expect(h.control.getPendingAction(result.id)).toEqual(pending);
    api.mockResolvedValueOnce({ ...board(), cases: [{ ...result, replacement_occurrences: [{ ...mapping, request_key: 'another-request' }] }] });
    await h.control.load(); expect(h.control.getPendingAction(result.id)).toEqual(pending);
    api.mockResolvedValueOnce({ ...board(), cases: [{ ...result, replacement_occurrences: [mapping] }] });
    await h.control.load(); expect(h.control.getPendingAction(result.id)).toBeNull(); h.control.dispose();
  });
  it('does not create pending requests offline or on duplicate taps and retains a mismatched response as uncertain', async () => {
    const h = controller(); h.offline(); expect(await h.control.caseAction(result.id, input)).toEqual({ status: 'not_started' });
    expect(h.control.getPendingAction(result.id)).toBeNull(); expect(api).not.toHaveBeenCalled(); h.control.dispose();
    const live = controller(), response = deferred<BookingCancellationCase>(); api.mockReturnValueOnce(response.promise);
    const first = live.control.caseAction(result.id, input);
    expect(await live.control.caseAction(result.id, input)).toEqual({ status: 'not_started' });
    response.resolve({ ...result, id: 'foreign-case' }); expect(await first).toEqual({ status: 'uncertain' });
    expect(live.control.getPendingAction(result.id)).toMatchObject(input); expect(api).toHaveBeenCalledTimes(1); live.control.dispose();
  });
});
