import type { WorkerRequestTiming, WorkerRequestTimingApi } from '../../types';

const LATE_MESSAGE = 'This shift is today or has already started. Contact your pharmacy manager directly as well as sending this request.';
const CLOSED_MESSAGE = 'Cover and swap requests close 24 hours after the shift ends. Contact your pharmacy manager directly.';

/** Present server-owned instants; the server checks the window again on writes. */
export function workerRequestTimingState(window: WorkerRequestTiming | WorkerRequestTimingApi | null | undefined, now = Date.now()) {
  if (!window) return { state: 'OPEN' as const, canSubmit: true, message: '' };
  const lateAt = 'lateAt' in window ? window.lateAt : window.late_at;
  const closesAt = 'closesAt' in window ? window.closesAt : window.closes_at;
  const canSubmit = 'canSubmit' in window ? window.canSubmit : window.can_submit;
  if (!Number.isFinite(Date.parse(lateAt)) || !Number.isFinite(Date.parse(closesAt))) {
    return { state: 'CLOSED' as const, canSubmit: false, message: 'Refresh the roster to check the request deadline. Contact your pharmacy manager directly if you need help.' };
  }
  const closed = !canSubmit || window.state === 'CLOSED' || now >= Date.parse(closesAt);
  const late = !closed && (window.state === 'LATE' || now >= Date.parse(lateAt));
  return {
    state: closed ? 'CLOSED' as const : late ? 'LATE' as const : 'OPEN' as const,
    canSubmit: !closed,
    message: closed ? CLOSED_MESSAGE : late ? LATE_MESSAGE : '',
  };
}
