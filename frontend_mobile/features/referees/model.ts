import type { RefereeResponseInput } from '@chemisttasker/shared-core';

export type RefereeDraft = Omit<RefereeResponseInput, 'would_rehire'> & { would_rehire: RefereeResponseInput['would_rehire'] | '' };
export type RefereeTextField = Exclude<keyof RefereeDraft, 'conduct_concerns'>;

export function emptyRefereeDraft(name = ''): RefereeDraft {
  return {
    referee_name: name, referee_position: '', relationship_to_candidate: '', association_period: '',
    contact_details: '', role_and_responsibilities: '', reliability_rating: '', professionalism_notes: '',
    skills_rating: '', skills_strengths_weaknesses: '', teamwork_communication_notes: '', feedback_conflict_notes: '',
    conduct_concerns: false, conduct_explanation: '', compliance_adherence: '', compliance_incidents: '',
    would_rehire: '', rehire_explanation: '', additional_comments: '',
  };
}

export const refereeFields: ReadonlyArray<{ key: RefereeTextField; label: string; maxLength?: number }> = [
  { key: 'referee_name', label: 'Your name', maxLength: 255 },
  { key: 'referee_position', label: 'Your position', maxLength: 255 },
  { key: 'relationship_to_candidate', label: 'Relationship to candidate', maxLength: 255 },
  { key: 'association_period', label: 'Period of association', maxLength: 100 },
  { key: 'contact_details', label: 'Contact phone (optional)', maxLength: 255 },
  { key: 'role_and_responsibilities', label: 'Role and main responsibilities' },
  { key: 'professionalism_notes', label: 'Professionalism and work ethic' },
  { key: 'skills_strengths_weaknesses', label: 'Strengths and areas for development' },
  { key: 'teamwork_communication_notes', label: 'Teamwork and communication' },
  { key: 'feedback_conflict_notes', label: 'Response to feedback or conflict' },
  { key: 'conduct_explanation', label: 'Explanation of conduct concerns' },
  { key: 'compliance_incidents', label: 'Safety or compliance incidents' },
  { key: 'rehire_explanation', label: 'Explanation of recommendation' },
  { key: 'additional_comments', label: 'Additional comments' },
];

export function reviewRefereeDraft(draft: RefereeDraft): { payload: RefereeResponseInput | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const field of refereeFields) {
    if (field.maxLength && draft[field.key].length > field.maxLength) errors[field.key] = `${field.label} must be ${field.maxLength} characters or fewer.`;
  }
  const would = draft.would_rehire;
  if (would !== 'yes' && would !== 'no' && would !== 'with reservations') {
    errors.would_rehire = 'Choose whether you would re-employ or recommend this candidate.';
    return { payload: null, errors };
  }
  return { payload: Object.keys(errors).length ? null : { ...draft, would_rehire: would }, errors };
}

export function refereeFailureStatus(failure: unknown): number | undefined {
  const row = failure as { status?: unknown; response?: { status?: unknown } } | null;
  const status = row?.status ?? row?.response?.status;
  return typeof status === 'number' ? status : undefined;
}

export function refereeValidationErrors(failure: unknown): Record<string, string> {
  const row = failure as { payload?: unknown; response?: { data?: unknown } } | null;
  const payload = row?.payload ?? row?.response?.data;
  if (!payload || typeof payload !== 'object') return {};
  const result: Record<string, string> = {};
  for (const key of Object.keys(emptyRefereeDraft())) {
    const value = (payload as Record<string, unknown>)[key];
    const messages = Array.isArray(value) ? value : [value];
    const text = messages.filter((item): item is string => typeof item === 'string').join(' ');
    if (text) result[key] = text;
  }
  return result;
}
