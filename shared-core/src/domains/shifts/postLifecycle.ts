import type { ShiftPostingStateApi } from '../../types';
import { fetchApi } from '../../transport/application';

export type PostLifecycleState = ShiftPostingStateApi;
export interface PostLifecycleChange {
  action: 'withdraw' | 'reopen';
  expected_revision: number;
  request_id: string;
  reason?: string;
}

/** Versioned changes preserve the post identity and return the current state on exact receipt replay. */
export const postLifecycle = {
  detail: (shiftId: number) => fetchApi<PostLifecycleState>(`/shifts/${shiftId}/posting-state/`),
  change: (shiftId: number, body: PostLifecycleChange) => fetchApi<PostLifecycleState>(`/shifts/${shiftId}/posting-state/`, {
    method: 'POST', body: JSON.stringify(body),
  }),
};

export function postLifecycleReasonValid(reason: string): boolean {
  return reason.trim().length <= 1000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(reason);
}
