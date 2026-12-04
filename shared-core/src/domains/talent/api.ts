import type { UserAvailabilityApi, ExplorerPostApi } from '../../types';
import type { Collection } from '../../contracts/common';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi } from '../../transport/application';
import { asList, buildQuery, fetchAllPages } from '../../utils/serialization';
import { mapUserAvailability } from './mappers';
import type { OfflineAvailabilityChange, OfflineAvailabilityResult } from '../../contracts/offlineActions';

export function submitOfflineAvailabilityChange(change: OfflineAvailabilityChange) {
    return fetchApi<OfflineAvailabilityResult>('/user-availability/offline-change/', {
        method: 'POST', body: JSON.stringify(change),
    });
}
export function getUserAvailability() {
    return fetchApi<Collection<UserAvailabilityApi>>('/user-availability/');
}
export function getUserAvailabilityDetail(id: number | string) {
    return fetchApi<UserAvailabilityApi>(`/user-availability/${id}/`);
}
export function createUserAvailability(data: unknown) {
    return fetchApi<UserAvailabilityApi>('/user-availability/', { method: 'POST', body: JSON.stringify(data) });
}
export function updateUserAvailability(id: number | string, data: unknown) {
    return fetchApi<UserAvailabilityApi>(`/user-availability/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}
export function deleteUserAvailability(id: number | string) {
    return fetchApi(`/user-availability/${id}/`, { method: 'DELETE' });
}
export async function fetchUserAvailabilityService() {
    const rows = await fetchAllPages((page) =>
        fetchApi<Collection<UserAvailabilityApi>>(`/user-availability/?page=${page}`)
    );
    return rows.map(mapUserAvailability);
}
export async function createUserAvailabilityService(payload: unknown) {
    const data = await createUserAvailability(payload);
    return mapUserAvailability(data);
}
export async function updateUserAvailabilityService(id: number | string, payload: unknown) {
    const data = await updateUserAvailability(id, payload);
    return mapUserAvailability(data);
}
export async function deleteUserAvailabilityService(id: number | string) {
    await deleteUserAvailability(id);
}
export function getExplorerPosts(params?: Record<string, unknown>) {
    return fetchApi<Collection<ExplorerPostApi>>(`/explorer-posts/${buildQuery(params)}`);
}
export function getExplorerPostDetail(id: number | string) {
    return fetchApi<ExplorerPostApi>(`/explorer-posts/${id}/`);
}
export function getExplorerPostFeed(params?: Record<string, unknown>, signal?: AbortSignal) {
    const query = buildQuery(params);
    return fetchApi<Collection<ExplorerPostApi>>(`/explorer-posts/feed/${query}`, { signal });
}
export function getPublicTalentFeed(params?: Record<string, unknown>, signal?: AbortSignal) {
    const query = buildQuery(params);
    return fetchApi<Collection<ExplorerPostApi>>(`/explorer-posts/public-feed/${query}`, { skipAuth: true, signal });
}
export function getExplorerPostsByProfile(profileId: number | string) {
    return fetchApi<Collection<ExplorerPostApi>>(`/explorer-posts/by-profile/${profileId}/`);
}
export function addExplorerPostView(id: number | string) {
    return fetchApi(`/explorer-posts/${id}/view/`, { method: 'POST' });
}
export function likeExplorerPost(id: number | string) {
    return fetchApi(`/explorer-posts/${id}/like/`, { method: 'POST' });
}
export function unlikeExplorerPost(id: number | string) {
    return fetchApi(`/explorer-posts/${id}/unlike/`, { method: 'POST' });
}
export function createExplorerPost(data: unknown, idempotencyKey?: string, signal?: AbortSignal) {
    const body = data instanceof FormData ? data : JSON.stringify(data);
    return fetchApi<ExplorerPostApi>('/explorer-posts/', { method: 'POST', body, signal,
        ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
    });
}
export function updateExplorerPost(id: number | string, data: unknown) {
    const body = data instanceof FormData ? data : JSON.stringify(data);
    return fetchApi<ExplorerPostApi>(`/explorer-posts/${id}/`, { method: 'PATCH', body });
}
export function renewExplorerPost(id: number | string, signal?: AbortSignal) {
    return fetchApi<{ id: number; expires_at: string }>(`/explorer-posts/${id}/renew/`, { method: 'POST', signal });
}
export function confirmExplorerAvailability(id: number | string, signal?: AbortSignal) {
    return fetchApi<{ id: number; expires_at: string; availability_confirmation_due_at: string; availability_expires_at: string }>(`/explorer-posts/${id}/confirm-availability/`, { method: 'POST', signal });
}
export function deleteExplorerPost(id: number | string) {
    return fetchApi(`/explorer-posts/${id}/`, { method: 'DELETE' });
}


export type SavedProfessionalContact = {
 id: number;
 kind: 'WORKER_LISTING' | 'ORGANIZATION';
 reference: string;
 saved_at: string;
};
export function listSavedProfessionalContacts() {
 return fetchApi<SavedProfessionalContact[]>('/saved-professional-contacts/');
}
export function saveProfessionalContact(payload: Pick<SavedProfessionalContact, 'kind'|'reference'>) {
 return fetchApi<SavedProfessionalContact>('/saved-professional-contacts/',{
  method:'POST',body:JSON.stringify(payload),
 });
}
export function deleteSavedProfessionalContact(id: number) {
 if(!Number.isSafeInteger(id)||id<=0)throw new Error('Invalid saved contact ID.');
 return fetchApi('/saved-professional-contacts/'+id+'/',{method:'DELETE'});
}


export function offerShiftByTalentReference(referenceCode: string, shiftId: number, slotId?: number, slotDate?: string) {
    return fetchApi<{ offerId: number; detail: string }>('/explorer-posts/offer-by-reference/', {
        method: 'POST',
        body: JSON.stringify({ reference_code: referenceCode, shift_id: shiftId, slot_id: slotId, slot_date: slotDate }),
    });
}
