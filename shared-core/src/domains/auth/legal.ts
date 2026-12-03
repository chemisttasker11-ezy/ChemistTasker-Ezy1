import manifest from './legalDocuments.json';
import { fetchApi } from '../../transport/application';
import { createApiClient } from '../../transport/client';

export type LegalDocumentKey = keyof typeof manifest;
export type LegalDocument = {
  title: string;
  effective_date: string;
  sections: { heading: string; blocks: { kind: string; text: string }[] }[];
};
export type LegalVersions = Record<string, string>;
export type LegalDocumentManifest = Record<string, { current: string; versions: Record<string, LegalDocument> }>;
export type LegalAgreementStatus = {
  current_versions: LegalVersions;
  requires_acceptance: boolean;
  agreements: { document: string; version: string; content_sha256: string; accepted_at: string }[];
};
const documents: LegalDocumentManifest = manifest;

/** The actual bundled text presented by this client, never an inferred server version. */
export function presentedLegalVersions(): LegalVersions {
  return Object.fromEntries(Object.entries(documents).map(([key, item]) => [key, item.current]));
}

export function legalDocument(key: LegalDocumentKey, version = documents[key].current): LegalDocument | null {
  return documents[key].versions[version] ?? null;
}

export function legalDocumentPath(key: LegalDocumentKey, version = documents[key].current): string {
  return `/${key}?version=${encodeURIComponent(version)}`;
}

export function versionsFromLegalDocuments(value: LegalDocumentManifest): LegalVersions {
  const keys = Object.keys(documents);
  if (Object.keys(value).length !== keys.length || keys.some(key => !value[key]?.versions?.[value[key].current])) {
    throw new Error('The legal documents could not be loaded. Please update or reload the app and try again.');
  }
  return Object.fromEntries(keys.map(key => [key, value[key].current]));
}

export function getLegalDocuments(transport?: { baseUrl: string; fetchImpl?: typeof fetch }) {
  if (transport) return createApiClient(transport).request<LegalDocumentManifest>(
    '/users/legal/documents/', { auth: false },
  );
  return fetchApi<LegalDocumentManifest>('/users/legal/documents/', { skipAuth: true });
}

function validateAgreementStatus(value: unknown): LegalAgreementStatus {
  const status = value as LegalAgreementStatus | null;
  const keys = Object.keys(documents);
  const version = (item: unknown): item is string => typeof item === 'string' && item.trim().length > 0;
  const versions = status?.current_versions;
  if (!status || typeof status !== 'object' || !versions || typeof versions !== 'object' || Array.isArray(versions)
    || Object.keys(versions).length !== keys.length || keys.some(key => !version(versions[key]))
    || typeof status.requires_acceptance !== 'boolean' || !Array.isArray(status.agreements)
    || status.agreements.some(row => !row || typeof row !== 'object' || !keys.includes(row.document)
      || !version(row.version) || typeof row.content_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.content_sha256)
      || typeof row.accepted_at !== 'string' || !Number.isFinite(Date.parse(row.accepted_at)))
    || (!status.requires_acceptance && keys.some(key => !status.agreements.some(row => row.document === key && row.version === versions[key])))) {
    throw new Error('The legal agreement status could not be verified. Reload and try again.');
  }
  return status;
}

export async function getLegalAgreements(signal?: AbortSignal) {
  return validateAgreementStatus(await fetchApi<unknown>('/users/legal/agreements/', { cache: 'no-store', signal }));
}

export async function acceptLegalAgreements(versions: LegalVersions) {
  return validateAgreementStatus(await fetchApi<unknown>('/users/legal/agreements/', {
    method: 'POST', body: JSON.stringify({ accepted: true, legal_versions: versions }),
  }));
}
