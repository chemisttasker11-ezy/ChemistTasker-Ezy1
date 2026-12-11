const leaveTypeNames = new Map([
  ['ANNUAL', 'Annual leave'],
  ['SICK', 'Sick leave'],
  ['CARER', 'Carer leave'],
  ['UNPAID', 'Unpaid leave'],
  ['OTHER', 'Other leave'],
  ['STUDY', 'Study leave'],
  ['COMPASSIONATE', 'Compassionate leave'],
]);

export function leaveCodeSentenceCase(code: string) {
  return code.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
}

export function leaveStatusName(code: string) {
  return leaveCodeSentenceCase(code);
}

export function leaveTypeName(code: string) {
  return leaveTypeNames.get(code) ?? leaveCodeSentenceCase(code);
}
