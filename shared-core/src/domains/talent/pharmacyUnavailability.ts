import { fetchApi } from '../../transport/application';
import { buildQuery, fetchAllPages } from '../../utils/serialization';
import type { Collection } from '../../contracts/common';

export interface PharmacyUnavailableTeam { id: number; name: string; timezone: string }
export interface PharmacyUnavailableInput {
  pharmacy: number;
  date: string;
  start_time: string;
  end_time: string;
  is_all_day: boolean;
}
export interface PharmacyUnavailableWindow extends PharmacyUnavailableInput {
  id: number;
  pharmacy_name: string;
  timezone: string;
  created_at: string;
}

/** Own-team preferences only; no public availability or leave mutation. */
export const pharmacyUnavailability = {
  teams: () => fetchApi<PharmacyUnavailableTeam[]>('/pharmacy-unavailability/teams/'),
  list: (pharmacy: number) => fetchAllPages(page => fetchApi<Collection<PharmacyUnavailableWindow>>(
    `/pharmacy-unavailability/${buildQuery({ pharmacy, page })}`,
  )),
  create: (body: PharmacyUnavailableInput) => fetchApi<PharmacyUnavailableWindow>('/pharmacy-unavailability/', {
    method: 'POST', body: JSON.stringify(body),
  }),
  remove: (id: number) => fetchApi(`/pharmacy-unavailability/${id}/`, { method: 'DELETE' }),
};
