import { fetchApi } from '../../transport/application';

export interface ShiftCompletionReview {
  assignment_id: number;
  version: string;
  worker_id: number;
  worker_name: string;
  date: string;
  ended_at: string;
  timezone: string;
  expect_invoice: boolean;
  review: { confirmed_worked: boolean; note: string; recorded_at: string } | null;
}
export interface ShiftCompletionReviewsPage {
  account_id: number;
  pharmacy_id: number;
  pharmacy_name: string;
  count: number;
  next: string | null;
  previous: string | null;
  results: ShiftCompletionReview[];
}
export interface ShiftCompletionReviewInput {
  pharmacy_id: number;
  assignment_id: number;
  version: string;
  confirmed_worked: boolean;
  note: string;
}
export function getShiftCompletionReviews(pharmacyId: number, page = 1) {
  return fetchApi<ShiftCompletionReviewsPage>(`/ratings/completed-shifts/?pharmacy_id=${pharmacyId}&page=${page}`);
}
export function recordShiftCompletionReview(payload: ShiftCompletionReviewInput) {
  return fetchApi<ShiftCompletionReview>('/ratings/completed-shifts/', { method: 'POST', body: JSON.stringify(payload) });
}
