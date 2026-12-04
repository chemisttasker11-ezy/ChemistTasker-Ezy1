import type { WorkforceLeavePayTreatment } from '../../contracts/workforce';

const labels: Record<string, string> = { PAID: 'Paid', UNPAID: 'Unpaid', UNKNOWN: 'Unknown', MIXED: 'Mixed — review each period' };
const moment = (value: string, timeZone?: string) => {
  try { return new Date(value).toLocaleString('en-AU', { timeZone: timeZone || 'UTC', dateStyle: 'medium', timeStyle: 'short' }); }
  catch { return value; }
};

export function leavePayTreatmentLines(value?: WorkforceLeavePayTreatment | null): string[] {
  const saved = value?.version === 1 && value.policy === 'EMPLOYMENT_LEAVE_CLASSIFICATION_V1';
  const classification = saved && value && labels[value.classification] ? value.classification : 'UNKNOWN';
  return [
    `Leave pay classification: ${labels[classification]}.`,
    ...(classification === 'MIXED' ? (value?.intervals || []).map(row =>
      `${moment(row.start_at, value?.timezone)} – ${moment(row.end_at, value?.timezone)} (${value?.timezone || 'UTC'}): ${labels[row.classification] || 'Unknown'}.`) : []),
    classification === 'UNKNOWN'
      ? saved ? 'The saved employment evidence does not establish a paid or unpaid employee classification for this leave.'
        : 'This historical approval has no saved pay classification.'
      : 'Based on the employment terms saved with approval.',
    'This classification does not add leave pay to reviewed hours or payroll exports. Review leave amounts and balances in your payroll process.',
  ];
}
