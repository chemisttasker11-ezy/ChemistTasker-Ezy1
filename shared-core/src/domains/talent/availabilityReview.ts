import { fetchApi } from '../../transport/application';

export interface AvailabilityReviewState {
  account_id: number;
  version: number;
  fingerprint: string;
  count: number;
  last_changed_at: string | null;
  confirmed_at: string | null;
  remind_at: string | null;
  is_current: boolean;
}
export interface AvailabilityReviewInput {
  version: number;
  fingerprint: string;
  client_request_id: string;
  remind_after_days: 7 | 30 | 60 | null;
}
export function getAvailabilityReview() {
  return fetchApi<AvailabilityReviewState>('/user-availability/review/');
}
export function confirmAvailabilityReview(payload: AvailabilityReviewInput) {
  return fetchApi<AvailabilityReviewState>('/user-availability/review/', { method: 'POST', body: JSON.stringify(payload) });
}
