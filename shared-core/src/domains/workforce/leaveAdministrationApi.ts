import { API_ENDPOINTS } from '../../constants/endpoints';
import { operationalRequest } from '../../transport/operational';
import { performApiRequest } from '../../transport/application';
import type { WorkforceLeaveBalanceAccount } from '../../contracts/workforce';
import type { LeaveAdministrationCommands, LeaveAdministrationCommandKind, LeaveAdministrationScope,
  LeaveAdministrationState, LeaveOpeningPreview, LeaveOpeningPreviewCommand } from '../../contracts/workforceLeave';

export const leaveAdministration = {
  getLeaveAdministrationScopes: (after?: number) => operationalRequest<{ pharmacies: LeaveAdministrationScope[]; next_cursor: number | null }>(
    API_ENDPOINTS.workforce.leaveAdministrationScopes, { query: after === undefined ? undefined : { after } }),
  getLeaveAdministration: (pharmacyId: number, query: { after_membership_id?: number; membership_id?: number; before_grant_id?: number; after_admin_user_id?: number } = {}) =>
    operationalRequest<LeaveAdministrationState>(API_ENDPOINTS.workforce.leaveAdministration, { query: { pharmacy_id: pharmacyId, ...query } }),
  previewLeaveOpenings: (body: LeaveOpeningPreviewCommand) => operationalRequest<LeaveOpeningPreview>(
    API_ENDPOINTS.workforce.leaveAdministrationCommand('opening-preview'), { method: 'POST', body }),
  submitLeaveAdministration: <K extends LeaveAdministrationCommandKind>(kind: K, body: LeaveAdministrationCommands[K]) =>
    operationalRequest<Record<string, unknown>>(API_ENDPOINTS.workforce.leaveAdministrationCommand(kind), { method: 'POST', body }),
  getLeaveBalanceHistory: (accountId: number, before?: number) => operationalRequest<WorkforceLeaveBalanceAccount>(
    API_ENDPOINTS.workforce.leaveBalanceHistory(accountId), { query: before === undefined ? undefined : { before } }),
  downloadLeaveLedgerCsv: async (pharmacyId: number): Promise<{ csv: string; filename: string }> => {
    const response = await performApiRequest(`${API_ENDPOINTS.workforce.leaveAdministrationCommand('export')}?pharmacy_id=${pharmacyId}`);
    return { csv: await response.text(), filename: `leave-ledger-${pharmacyId}.csv` };
  },
};
