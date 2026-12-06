import type { FinanceInvoice } from '@chemisttasker/shared-core';

export type InvoicePaymentInput = {
  request_key: string;
  date: string;
  amount: string;
  reference: string;
  fund_payment_confirmed: boolean;
};

export function ownedInvoicePaymentId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function paymentCents(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
  const [dollars, cents = ''] = value.split('.');
  return Number(dollars) * 100 + Number(cents.padEnd(2, '0'));
}

export function paymentHttpStatus(error: unknown): number | undefined {
  const value = error as { response?: { status?: number }; status?: number } | null;
  return value?.response?.status ?? value?.status;
}

export function paymentAccessUnavailable(status: number | undefined) {
  return status === 401 || status === 403 || status === 404;
}

export function isOwnedPaymentInvoice(invoice: FinanceInvoice | null, id: number): invoice is FinanceInvoice {
  return !!invoice && invoice.id === id && typeof invoice.number === 'string'
    && (invoice.kind === 'invoice' || invoice.kind === 'super_request') && !!invoice.payload
    && (invoice.status === 'draft' || invoice.status === 'sent' || invoice.status === 'paid' || invoice.status === 'void')
    && paymentCents(invoice.balance) !== null
    && Array.isArray(invoice.payments) && invoice.payments.every(row => row != null
      && Number.isSafeInteger(row.id) && row.id > 0 && typeof row.date === 'string'
      && (row.reference == null || typeof row.reference === 'string'));
}

export function canRecordInvoicePayment(invoice: FinanceInvoice) {
  return !invoice.voided && (invoice.status === 'draft' || invoice.status === 'sent')
    && (paymentCents(invoice.balance) ?? 0) > 0;
}

// The explicit write response, not a later read or a balance change, can confirm
// that this submission added a matching record. GET does not return request keys.
export function confirmsInvoicePayment(
  before: FinanceInvoice, result: FinanceInvoice | null, input: InvoicePaymentInput,
): result is FinanceInvoice {
  if (!isOwnedPaymentInvoice(result, before.id)) return false;
  const existing = new Set(before.payments.map(row => row.id));
  return result.payments.some(row => Number.isSafeInteger(row.id) && row.id > 0 && !existing.has(row.id)
    && row.date === input.date && paymentCents(row.amount) === paymentCents(input.amount)
    && (row.reference ?? '') === input.reference);
}
