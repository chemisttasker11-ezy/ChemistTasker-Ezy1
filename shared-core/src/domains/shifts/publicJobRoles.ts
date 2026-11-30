/** Public browsing labels map to canonical booking role codes without granting eligibility. */
export const PUBLIC_JOB_ROLE_LABELS = ['Pharmacist', 'Intern', 'Assistant', 'Technician', 'Student', 'New to pharmacy'] as const;

export function publicJobRoleCode(label: string): string {
  const value = label.trim().replace(/\s+/g, '_').toUpperCase();
  return value === 'NEW_TO_PHARMACY' ? 'EXPLORER' : value;
}
