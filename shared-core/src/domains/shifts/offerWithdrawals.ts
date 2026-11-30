import { fetchApi } from '../../transport/application';

export interface WithdrawableOffer {
  id: number;
  worker_name: string;
  status: 'PENDING' | 'ACCEPTED_AWAITING_PAYMENT';
  date: string | null;
  created_at: string;
}

export const offerWithdrawals = {
  list: (shiftId: number) => fetchApi<WithdrawableOffer[]>(`/shifts/${shiftId}/withdrawable-offers/`),
  withdraw: (offerId: number, reason: string) => fetchApi<{
    detail: string;
    withdrawal: { id: string; offer_id: number; reason: string; withdrawn_at: string };
  }>(`/shift-offers/${offerId}/withdraw/`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

export function withdrawalReasonValid(reason: string): boolean {
  return reason.trim().length > 0 && reason.trim().length <= 2000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(reason);
}
