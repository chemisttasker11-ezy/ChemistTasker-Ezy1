import { fetchApi } from '../../transport/application';

export type OfferRequirementMode = 'PROFILE' | 'VERIFIED' | 'SHOWN';
export type OfferRequirementSection = 'identity' | 'regulatory' | 'skills';
export interface OfferRequirementChoice { code: string; mode: OfferRequirementMode }
export interface OfferRequirementOption {
  code: string; label: string; modes: OfferRequirementMode[]; profile_section: OfferRequirementSection;
}
export interface OfferRequirementState extends OfferRequirementChoice {
  label: string; profile_section: OfferRequirementSection | null; met: boolean; state: string;
}
/** Current private projection. These operations deliberately preserve the raw wire names. */
export interface OfferRequirements {
  offer_id: number; shift_id: number; worker_name: string; worker_role: string; status: string; version: number;
  requirements: OfferRequirementState[]; options: OfferRequirementOption[];
  created_at: string | null; reviewed_at: string | null; declined_at: string | null;
  can_manage: boolean; can_edit: boolean; can_review: boolean; can_decline: boolean;
  edit_blocked_reason: string | null;
}
export interface OfferRequirementsChange {
  request_id: string; expected_version: number; requirements: OfferRequirementChoice[];
}
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const offerRequirements = {
  list: (shiftId: number) => fetchApi<OfferRequirements[]>(`/shifts/${shiftId}/offer-requirements/`),
  mine: () => fetchApi<OfferRequirements[]>('/shift-offer-requirements/'),
  detail: (offerId: number) => fetchApi<OfferRequirements>(`/shift-offers/${offerId}/requirements/`),
  request: (offerId: number, change: OfferRequirementsChange) =>
    fetchApi<OfferRequirements>(`/shift-offers/${offerId}/requirements/`, post(change)),
  review: (offerId: number, version: number) =>
    fetchApi<OfferRequirements>(`/shift-offers/${offerId}/review-requirements/`, post({ version })),
  decline: (offerId: number, version: number) =>
    fetchApi<{ detail: string }>(`/shift-offers/${offerId}/decline/`, post({ requirements_version: version })),
};
