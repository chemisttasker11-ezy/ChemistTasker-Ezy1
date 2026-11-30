interface RatingTarget {
    targetType: string;
    targetId: number;
    page?: number;
}
import type { CamelCasedPropertiesDeep, ShiftRatingCommentApi, ShiftRatingSummaryApi } from '../../types';
import type { Collection } from '../../contracts/common';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi } from '../../transport/application';
import { asList, buildQuery, camelCaseKeysDeep, toPaginatedList } from '../../utils/serialization';
import { mapShiftRatingComment, mapShiftRatingSummary } from '../shifts/mappers';
export function getRatings(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi<Collection<ShiftRatingCommentApi>>(`/ratings/${query}`);
}
export function createRating(data: unknown) {
    return fetchApi<ShiftRatingCommentApi>('/ratings/', { method: 'POST', body: JSON.stringify(data) });
}
export function getRatingsSummary(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi<ShiftRatingSummaryApi>(`/ratings/summary/${query}`);
}
export function getMyRatings(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi<Collection<ShiftRatingCommentApi>>(`/ratings/mine/${query}`);
}
export function getPendingRatings() {
    return fetchApi('/ratings/pending/');
}
export async function fetchRatingsSummaryService(params: RatingTarget) {
    const data = await getRatingsSummary({
        target_type: params.targetType,
        target_id: params.targetId,
    });
    return mapShiftRatingSummary(data);
}
export async function fetchRatingsPageService(params: RatingTarget) {
    const data = await getRatings({
        target_type: params.targetType,
        target_id: params.targetId,
        page: params.page,
    });
    return toPaginatedList(data, mapShiftRatingComment);
}

export interface ReceivedRatingApi extends ShiftRatingCommentApi {
    direction: 'OWNER_TO_WORKER' | 'WORKER_TO_PHARMACY';
    rater_user_id: number;
    ratee_user_id?: number;
    ratee_pharmacy_id?: number;
    updated_at: string;
}
export interface ReceivedRatingsPageApi {
    target_type: 'worker' | 'pharmacy';
    target_id: number;
    count: number;
    next: string | null;
    previous: string | null;
    results: ReceivedRatingApi[];
    summary: ShiftRatingSummaryApi;
}
export type ReceivedRatingsPage = CamelCasedPropertiesDeep<ReceivedRatingsPageApi>;
export async function fetchReceivedRatingsService(params: { pharmacyId?: number; page?: number } = {}): Promise<ReceivedRatingsPage> {
    const data = await fetchApi<ReceivedRatingsPageApi>(`/ratings/received/${buildQuery({
        pharmacy_id: params.pharmacyId, page: params.page,
    })}`);
    return camelCaseKeysDeep(data);
}
export async function fetchMyRatingForTargetService(params: RatingTarget) {
    const data = await getMyRatings({
        target_type: params.targetType,
        target_id: params.targetId,
    });
    const list = asList(data);
    if (list.length > 0) {
        return mapShiftRatingComment(list[0]);
    }
    if (data && typeof data === 'object' && 'id' in data) {
        return mapShiftRatingComment(data as unknown as ShiftRatingCommentApi);
    }
    return null;
}
export async function createRatingService(payload: unknown) {
    const data = await createRating(payload);
    return mapShiftRatingComment(data);
}
export async function reportRatingService(ratingId: number | string, reason: string) {
    return fetchApi(`/ratings/${ratingId}/report/`, { method: 'POST', body: JSON.stringify({ reason }) });
}

export type RepeatWorkPrompt = { mode: 'initial' | 'complete' } | { mode: 'followup'; assignment_id: number; date: string };
export function getRepeatWorkPrompt(target: { target_type: 'worker' | 'pharmacy'; target_id: number }) {
    return fetchApi<RepeatWorkPrompt>(`/ratings/work-again/${buildQuery(target)}`);
}
export function submitRepeatWorkResponse(payload: { target_type: 'worker' | 'pharmacy'; target_id: number; assignment_id: number; would_work_again: boolean }) {
    return fetchApi<{ recorded: boolean }>('/ratings/work-again/', { method: 'POST', body: JSON.stringify(payload) });
}

export type PharmacyWorkerBlock = { pharmacy_id: number; worker_id: number; blocked: boolean };
export function getPharmacyWorkerBlock(pharmacyId: number, workerId: number) {
    return fetchApi<PharmacyWorkerBlock>(`/ratings/pharmacy-worker-blocks/${pharmacyId}/${workerId}/`);
}
export function setPharmacyWorkerBlock(pharmacyId: number, workerId: number, blocked: boolean) {
    return fetchApi<PharmacyWorkerBlock>(`/ratings/pharmacy-worker-blocks/${pharmacyId}/${workerId}/`, {
        method: 'PUT', body: JSON.stringify({ blocked }),
    });
}
