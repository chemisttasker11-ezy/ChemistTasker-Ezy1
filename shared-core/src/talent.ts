import { getExplorerPosts, getExplorerPostDetail } from './domains/talent/api';
import { asList, camelCaseKeysDeep } from './utils/serialization';
import { getSessionGeneration } from './transport/application';
import type { TalentFilters } from './domains/talent/presentation';

export async function getExplorerPostForEditing(id?: number) {
  if (id !== undefined) return camelCaseKeysDeep(await getExplorerPostDetail(id));
  const posts = asList(await getExplorerPosts({ mine: true }));
  return posts.length ? camelCaseKeysDeep(posts[0]) : null;
}

export type TalentPage<T> = T[] | { count?: number; results?: T[] };

export type TalentFacets = {
  roles: string[]; states: string[]; work_types: string[];
  role_skills: Record<string, string[]>; software: string[];
};
export type TalentFeedPage<T = Record<string, any>> = {
  count: number; results: T[]; facets: TalentFacets; next?: string | null; previous?: string | null;
};
export const EMPTY_TALENT_FACETS: TalentFacets = {
  roles: [], states: [], work_types: [], role_skills: {}, software: [],
};

/** Every client sends the same filters to the visible-card query before pagination. */
export function talentFeedParams(filters: TalentFilters, page = 1, pageSize = 10, referenceCode?: string | null): Record<string, unknown> {
  const params: Record<string, unknown> = { page, page_size: pageSize };
  if (filters.search.trim()) params.search = filters.search.trim();
  for (const [key, values] of Object.entries({ roles: filters.roles, states: filters.states, work_types: filters.workTypes, skills: filters.skills })) {
    if (values.length) params[key] = JSON.stringify([...new Set(values)].sort());
  }
  if (filters.willingToTravel) params.willing_to_travel = true;
  if (filters.placementSeeker) params.placement_seeker = true;
  if (filters.savedOnly) params.saved_only = true;
  if (filters.availabilityStart) params.availability_start = filters.availabilityStart;
  if (filters.availabilityEnd) params.availability_end = filters.availabilityEnd;
  if (filters.minHourlyRate?.trim()) params.min_hourly_rate = filters.minHourlyRate.trim();
  if (filters.maxHourlyRate?.trim()) params.max_hourly_rate = filters.maxHourlyRate.trim();
  if (filters.maxDistanceKm?.trim() && filters.originLatitude != null && filters.originLongitude != null) {
    params.max_distance_km = filters.maxDistanceKm.trim();
    params.origin_latitude = filters.originLatitude;
    params.origin_longitude = filters.originLongitude;
  }
  if (referenceCode) params.reference_code = referenceCode;
  return params;
}

/** Capture account changes even when an outstanding public request has no token. */
export function talentFeedSessionIsCurrent() {
  const generation = getSessionGeneration();
  return () => generation === getSessionGeneration();
}

export type TalentPublishingUser = {
  role?: string | null;
  is_active?: boolean | null;
  isActive?: boolean | null;
  is_mobile_verified?: boolean | null;
  isMobileVerified?: boolean | null;
};

export type TalentPublishingProfile = {
  verified?: boolean | null;
  ahpra_verified?: boolean | null;
  ahpraVerified?: boolean | null;
  ahpra_expiry_date?: string | null;
  ahpraExpiryDate?: string | null;
};

function normalizeTalentRole(value: unknown): string {
  return String(value ?? '').trim().replace(/-/g, '_').toUpperCase();
}

function localDateIso(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Mirrors the backend publishing gate used by Talent Hub.
 * The backend remains authoritative; this helper keeps web and mobile UX aligned.
 */
export function canPublishTalent(
  user: TalentPublishingUser | null | undefined,
  profile: TalentPublishingProfile | null | undefined,
  today = localDateIso(),
): boolean {
  const role = normalizeTalentRole(user?.role);
  if (role === 'EXPLORER') return true;
  if (role !== 'PHARMACIST' && role !== 'OTHER_STAFF') return false;
  if (user?.is_active === false || user?.isActive === false) return false;

  const mobileVerified = user?.is_mobile_verified ?? user?.isMobileVerified ?? false;
  if (!mobileVerified || profile?.verified !== true) return false;

  if (role === 'PHARMACIST') {
    const ahpraVerified = profile?.ahpra_verified ?? profile?.ahpraVerified ?? false;
    if (!ahpraVerified) return false;
    const expiry = profile?.ahpra_expiry_date ?? profile?.ahpraExpiryDate ?? null;
    if (expiry && expiry < today) return false;
  }

  return true;
}

/**
 * Compatibility helper for callers that explicitly require a full collection.
 * Live talent boards use talentFeedParams and request one filtered page.
 */
export async function loadAllTalentPages<T>(
  fetchPage: (page: number) => Promise<TalentPage<T>>,
  concurrency = 4,
  onPage?: (rows: readonly T[]) => void,
): Promise<T[]> {
  const generation = getSessionGeneration();
  const assertSession = () => {
    if (generation !== getSessionGeneration()) throw new Error('Session changed during pagination');
  };
  const first = await fetchPage(1);
  assertSession();
  if (Array.isArray(first)) { onPage?.(first); return first; }

  const rows = Array.isArray(first?.results) ? [...first.results] : [];
  onPage?.(rows.slice());
  if (!rows.length) return rows;

  const count = Number(first.count ?? rows.length);
  if (!Number.isFinite(count) || count <= rows.length) return rows;

  const pageCount = Math.ceil(count / rows.length);
  const batchSize = Math.max(1, Math.floor(concurrency));

  for (let start = 2; start <= pageCount; start += batchSize) {
    assertSession();
    const pages = await Promise.all(
      Array.from(
        { length: Math.min(batchSize, pageCount - start + 1) },
        (_, index) => fetchPage(start + index),
      ),
    );
    for (const page of pages) {
      assertSession();
      rows.push(...(Array.isArray(page) ? page : page.results ?? []));
      onPage?.(rows.slice());
    }
  }

  assertSession();
  return rows;
}
