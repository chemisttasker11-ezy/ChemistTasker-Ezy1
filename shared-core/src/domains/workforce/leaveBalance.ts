import type { WorkforceLeaveBalanceAccount, WorkforceLeaveBalanceEstimate } from '../../contracts/workforce';

/** Display exact server quantities without a floating-point or legal-policy calculation. */
export function leaveBalanceQuantity(value: string | null | undefined, unit?: string): string {
  if (value == null) return 'Not initialized';
  const amount = /^-?\d+(\.\d+)?$/.test(value) ? value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : value;
  const label = unit === 'hours' && /^-?0*1$/.test(amount) ? 'hour' : unit;
  return label ? `${amount} ${label}` : amount;
}

export function leaveBalanceAccountLines(account: WorkforceLeaveBalanceAccount): string[] {
  if (account.status !== 'READY' || account.available == null) return ['Certified opening balance not yet recorded.'];
  return [
    `Posted: ${leaveBalanceQuantity(account.posted, account.unit)}`,
    `Approved commitments: ${leaveBalanceQuantity(account.approved_commitments, account.unit)}`,
    `Available: ${leaveBalanceQuantity(account.available, account.unit)}`,
  ];
}

export function leaveBalanceApprovalBlocked(value?: WorkforceLeaveBalanceEstimate): boolean {
  // Unconfigured coverage remains an explicit implementation/activation gap,
  // not an invented zero entitlement or a new gate on an unrelated category.
  if (value?.status === 'READY') return !value.approval_token?.trim();
  return Boolean(value && value.status !== 'NOT_CONFIGURED');
}

export function leaveBalanceEstimateMessage(value?: WorkforceLeaveBalanceEstimate): string {
  if (!value || value.status === 'NOT_CONFIGURED') return value?.message || 'An authoritative leave balance is not available yet.';
  if (value.status === 'HISTORICAL_NOT_RECORDED') return 'No balance reservation was recorded for this historical approval.';
  if (value.status === 'CORRECTED') return value.message || 'The original approval was withdrawn with its linked balance corrections. Existing cover and payroll history remain recorded.';
  if (value.status === 'COMMITTED') return value.reversed ? 'The balance reservation was reversed by an authorized correction.' : `Reserved: ${leaveBalanceQuantity(value.requested_quantity, value.unit)}.`;
  if (value.status === 'TAKEN') return `Reconciled as taken: ${leaveBalanceQuantity(value.requested_quantity, value.unit)}. The approved reservation was released without a second deduction.`;
  if (value.status === 'INSUFFICIENT') return `Requested: ${leaveBalanceQuantity(value.requested_quantity, value.unit)}. Available entitlement is insufficient.`;
  if (value.status === 'READY') return value.approval_token?.trim()
    ? `Approval will reserve ${leaveBalanceQuantity(value.requested_quantity, value.unit)} from the displayed balance.`
    : 'Refresh to obtain the current balance estimate before approval.';
  return value.message || 'The certified balance and work-time evidence need review before approval.';
}

export function leaveBalanceProjectionLines(value?: WorkforceLeaveBalanceEstimate): string[] {
  const projection = value?.projection;
  if (!projection) return [];
  return [
    `Source: ${projection.source_mode === 'STANDALONE' ? 'Standalone certified ordinary service' : 'External certified balance; no future accrual assumed'}.`,
    `Accrued through: ${projection.accrued_through}.`,
    `Eligible at the requested start after earlier commitments: ${leaveBalanceQuantity(projection.available_at_leave, value?.unit)}.`,
    ...(projection.advance_agreement_id ? [`Specific retained annual advance: ${leaveBalanceQuantity(projection.advance_used, value?.unit)} required for this request.`] : []),
    ...(projection.source_mode === 'STANDALONE' ? ['Future eligible service is projected separately; it is not posted as earned credit. Changes in service or employment can require review.'] : []),
  ];
}
