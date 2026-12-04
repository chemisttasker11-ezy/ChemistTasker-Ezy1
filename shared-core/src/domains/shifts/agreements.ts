import { fetchApi, performApiRequest } from '../../transport/application';

export interface BookingAgreementSummary {
  id: string; offer_id: number; version: string; worker_name: string;
  created_at: string; current: boolean; email_status: string;
}
export const bookingAgreements = {
  list: (shiftId: number) => fetchApi<BookingAgreementSummary[]>(`/shifts/${shiftId}/agreements/`),
  pdf: async (id: string): Promise<Blob> => {
    const response = await performApiRequest(`/shift-agreements/${encodeURIComponent(id)}/pdf/`);
    if (!response.headers.get('content-type')?.includes('application/pdf')) throw new Error('The agreement could not be opened as a PDF.');
    return response.blob();
  },
};
export function agreementEmailStatus(status: string): string {
  if (status === 'sent') return 'Email accepted by the provider';
  if (['pending', 'preparing'].includes(status)) return 'Email is being prepared';
  if (['sending', 'uncertain'].includes(status)) return 'Email acceptance is not yet confirmed; the PDF is available here';
  if (status === 'failed') return 'Email preparation failed; the PDF is available here';
  return 'The PDF is available here';
}
