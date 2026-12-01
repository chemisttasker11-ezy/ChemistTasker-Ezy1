/** Opaque profile discovery; all authority and membership decisions remain server-owned. */
import { fetchApi } from '../../transport/application';

export type ProfileQrKind = 'worker' | 'pharmacy';
export type ProfileQrPharmacy = { id: number; name: string; suburb: string; state: string };
export type ProfileQrOwn = {
  kind: ProfileQrKind;
  token: string | null;
  enabled: boolean;
  pharmacy_ids: number[];
  eligible_pharmacies: ProfileQrPharmacy[];
  available_kinds: ProfileQrKind[];
};
export type ProfileQrResolution = {
  kind: ProfileQrKind;
  profile: { display_name: string; role: string };
  pharmacies: ProfileQrPharmacy[];
};
export type ProfileQrApplicationInput = {
  first_name?: string;
  last_name?: string;
  username?: string;
  mobile_number?: string;
  date_of_birth?: string;
  pharmacist_award_level?: string | null;
  otherstaff_classification_level?: string | null;
  intern_half?: string | null;
  student_year?: string | null;
};
export type ProfileQrRequest = { token: string; pharmacy_id: number; request_id: string };
export type ProfileQrActionResult = {
  kind: 'invitation' | 'application';
  id: number;
  pharmacy_id: number;
  status: string;
  replayed: boolean;
};

export function getProfileQr(kind?: ProfileQrKind) {
  return fetchApi<ProfileQrOwn>(`/profile-qr/${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`);
}
export function createProfileQr(kind: ProfileQrKind) {
  return fetchApi<ProfileQrOwn>('/profile-qr/', { method: 'POST', body: JSON.stringify({ kind }) });
}
export function updateProfileQr(data: { kind: ProfileQrKind; enabled?: boolean; pharmacy_ids?: number[] }) {
  return fetchApi<ProfileQrOwn>('/profile-qr/', { method: 'PATCH', body: JSON.stringify(data) });
}
export function rotateProfileQr(kind: ProfileQrKind) {
  return fetchApi<ProfileQrOwn>('/profile-qr/rotate/', { method: 'POST', body: JSON.stringify({ kind }) });
}
export function resolveProfileQr(token: string) {
  return fetchApi<ProfileQrResolution>('/profile-qr/resolve/', { method: 'POST', body: JSON.stringify({ token }) });
}
export function inviteProfileQr(data: ProfileQrRequest) {
  return fetchApi<ProfileQrActionResult>('/profile-qr/invite/', { method: 'POST', body: JSON.stringify(data) });
}
export function applyProfileQr(data: ProfileQrRequest & { application?: ProfileQrApplicationInput }) {
  return fetchApi<ProfileQrActionResult>('/profile-qr/apply/', { method: 'POST', body: JSON.stringify(data) });
}
