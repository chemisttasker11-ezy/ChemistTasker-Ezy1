/** OD17 / GM24: a public emailed capability or an authenticated app request. */
import { ApiError } from '../../transport/client';

export interface RefereeRequestContext {
  state: 'OPEN' | 'SUBMITTED' | 'DECLINED';
  candidate_name: string;
  position_applied_for: string;
  referee_name: string;
}

export interface RefereeResponseInput {
  referee_name: string;
  referee_position: string;
  relationship_to_candidate: string;
  association_period: string;
  contact_details: string;
  role_and_responsibilities: string;
  reliability_rating: string;
  professionalism_notes: string;
  skills_rating: string;
  skills_strengths_weaknesses: string;
  teamwork_communication_notes: string;
  feedback_conflict_notes: string;
  conduct_concerns: boolean;
  conduct_explanation: string;
  compliance_adherence: string;
  compliance_incidents: string;
  would_rehire: 'yes' | 'no' | 'with reservations';
  rehire_explanation: string;
  additional_comments: string;
}

export function refereePathToken(value: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_:-]{1,256}$/.test(value)) {
    throw new ApiError('This reference link is invalid.', 400, null);
  }
  return value;
}

export function refereeUsesAccount(token: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(refereePathToken(token));
}

export function parseRefereeRequestContext(value: unknown): RefereeRequestContext {
  const row = value as Partial<RefereeRequestContext> | null;
  if (!row || !['OPEN', 'SUBMITTED', 'DECLINED'].includes(row.state ?? '') ||
      !(['candidate_name', 'position_applied_for', 'referee_name'] as const).every(key =>
        typeof row[key] === 'string' && row[key].length <= 255)) {
    throw new ApiError('The reference request could not be verified. Please retry.', 502, null);
  }
  return { state: row.state!, candidate_name: row.candidate_name!,
    position_applied_for: row.position_applied_for!, referee_name: row.referee_name! };
}

export function parseRefereeMutationContext(value: unknown): RefereeRequestContext {
  const context = parseRefereeRequestContext(value);
  if (context.state === 'OPEN') {
    throw new ApiError('The reference response could not be confirmed. Please refresh its status.', 502, null);
  }
  return context;
}
