import { fetchApi } from '../../transport/application';
import { buildQuery } from '../../utils/serialization';
import { rosterV2 } from './api';
import type { WorkerRequestTimingApi } from '../../types';

export interface TeamCoverInvitation {
  id: number; target_id: number; target_name: string;
  status: 'INVITED' | 'ACCEPTED' | 'DECLINED'; consent_current: boolean;
}
export interface TeamCoverRequest {
  id: number; assignment_id: number; requester_name: string; own: boolean;
  kind: 'SWAP' | 'COVER'; date: string; start_time: string; end_time: string; role: string; timezone: string;
  status: string; team_visible: boolean; can_invite: boolean; can_respond: boolean;
  note: string | null; candidates: Array<{ id: number; name: string }>; invitations: TeamCoverInvitation[];
  request_timing?: WorkerRequestTimingApi;
}
export interface TeamCoverBoard {
  pharmacy_id: number; pharmacy_name: string; can_manage: boolean; worker_publication_enabled: boolean;
  requests: TeamCoverRequest[];
}
export interface TeamCoverPreview {
  request_id: number; version: string; response: string | null;
  snapshot: {
    pharmacy_id: number; pharmacy_name: string;
    date: string; start_time: string; end_time: string; timezone: string; role: string;
    terms: { employment_type: string; payroll_enabled?: boolean; rates?: Record<string, string | null>; notice?: string };
  };
}

const base = '/attendance/roster/team-cover/';
const action = (id: number, body: Record<string, unknown>) => fetchApi(`${base}${id}/`, { method: 'POST', body: JSON.stringify(body) });
export const teamCover = {
  list: (pharmacyId: number) => fetchApi<TeamCoverBoard>(`${base}${buildQuery({ pharmacy_id: pharmacyId })}`),
  preview: (id: number) => fetchApi<TeamCoverPreview>(`${base}${id}/`),
  publish: (id: number) => action(id, { action: 'PUBLISH' }),
  invite: (id: number, targetId: number) => action(id, { action: 'INVITE', target_id: targetId }),
  respond: (id: number, decision: 'ACCEPTED' | 'DECLINED', version = '') => action(id, { action: decision, expected_version: version }),
  approve: (id: number, targetId: number) => rosterV2.approveReplacement(id, targetId),
};

/** Display only the canonical own-staff snapshot; never recalculate an award rate. */
export function teamCoverTerms(preview: TeamCoverPreview): string[] {
  const terms = preview.snapshot.terms;
  const lines = [`Your ${terms.employment_type.replace(/_/g, ' ').toLowerCase()} staff terms apply.`];
  if (!terms.rates) return [...lines, 'Your pharmacy manages pay outside ChemistTasker. Confirm any pay questions with your manager.'];
  const labels: Record<string, string> = { weekday: 'Weekday', saturday: 'Saturday', sunday: 'Sunday', public_holiday: 'Public holiday', early_morning: 'Early morning', late_night: 'Late night' };
  return [...lines, ...Object.entries(terms.rates).filter(([, rate]) => rate != null).map(([key, rate]) => `${labels[key] || key}: $${rate}/hour`)];
}
