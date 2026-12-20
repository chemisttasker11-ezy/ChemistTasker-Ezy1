import { fetchApi, getSessionGeneration } from '../../transport/application';
import type { PublicPharmacistAdvertisingStatus, RegionalEscalationPolicy } from '../../contracts/organizations';

export function getRegionalEscalationPolicy(organizationId: number, signal?: AbortSignal) {
  return fetchApi<RegionalEscalationPolicy>(`/organizations/${organizationId}/regional-escalation/`, { signal });
}
export function setRegionalEscalationPolicy(organizationId: number, enabled: boolean, expectedRevision: number) {
  return fetchApi<RegionalEscalationPolicy>(`/organizations/${organizationId}/regional-escalation/`, {
    method: 'POST', body: JSON.stringify({ enabled, expected_revision: expectedRevision }),
  });
}
export function organizationPolicySessionIsCurrent() {
  const generation = getSessionGeneration();
  return () => generation === getSessionGeneration();
}
export function regionalEscalationChoices(pharmacy: unknown): string[] {
  const p = pharmacy as { regional_escalation?: unknown; regionalEscalation?: unknown } | null;
  const policy = (p?.regional_escalation ?? p?.regionalEscalation) as Partial<RegionalEscalationPolicy> | undefined;
  return policy?.enabled === true && Array.isArray(policy.regions)
    ? [...new Set(policy.regions.filter((value): value is string => typeof value === 'string' && Boolean(value.trim())))].sort()
    : [];
}

export function pharmacistAdvertisingMessage(pharmacy: unknown, role: string, visibility: string): string | null {
  if (role !== 'PHARMACIST' || visibility !== 'PLATFORM') return null;
  const p = pharmacy as { publicPharmacistAdvertising?: { ready?: boolean; detail?: string }; public_pharmacist_advertising?: { ready?: boolean; detail?: string } } | null;
  const status = p?.publicPharmacistAdvertising ?? p?.public_pharmacist_advertising;
  return status?.ready === true ? null : status?.detail || 'Before public pharmacist advertising, complete the current proprietor’s mobile confirmation and AHPRA check in pharmacy details. You can save this form as a private draft.';
}

/** Only the server’s explicit publication refusal supersedes cached readiness. */
export function refusedPublicPharmacistAdvertising(error: unknown): PublicPharmacistAdvertisingStatus | null {
  const request = error as { payload?: unknown; response?: { data?: unknown } } | null;
  const body = (request?.payload ?? request?.response?.data) as { code?: unknown; detail?: unknown; proprietor_state?: unknown } | null;
  if (body?.code !== 'PROPRIETOR_VERIFICATION_REQUIRED') return null;
  const state = body.proprietor_state;
  return {
    ready: false,
    state: state === 'MISSING' || state === 'REJECTED' || state === 'EXPIRED' || state === 'REVOKED' ? state : 'PENDING',
    detail: typeof body.detail === 'string' && body.detail.trim()
      ? body.detail : 'Open Pharmacy details to check what’s needed before publishing this shift.',
  };
}
