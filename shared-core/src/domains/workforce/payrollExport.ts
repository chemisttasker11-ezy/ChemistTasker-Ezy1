import { API_ENDPOINTS } from '../../constants/endpoints';
import { performApiRequest } from '../../transport/application';

/** Server owns settlement selection, immutable reviewed time and CSV safety. */
export async function downloadPayrollCsv(periodId: number | string): Promise<{ csv: string; filename: string }> {
  const response = await performApiRequest(API_ENDPOINTS.workforce.timesheetPayrollExport(periodId));
  const filename = response.headers.get('content-disposition')?.match(/filename="(chemisttasker-payroll-[a-zA-Z0-9-]+\.csv)"/)?.[1]
    ?? `chemisttasker-payroll-${Number(periodId)}.csv`;
  return { csv: await response.text(), filename };
}
