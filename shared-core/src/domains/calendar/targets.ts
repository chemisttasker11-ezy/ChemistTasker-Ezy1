import { fetchApi } from '../../transport/application';

export type TargetPeriod = 'daily' | 'weekly' | 'monthly' | 'custom';
export type TargetUnit = 'count' | 'aud';
export type TargetStatus = 'active' | 'paused' | 'ended' | 'scheduled' | 'completed';
export const targetRoles = [
    ['PHARMACIST', 'Pharmacist'], ['INTERN', 'Intern'], ['TECHNICIAN', 'Technician'],
    ['ASSISTANT', 'Assistant'], ['STUDENT', 'Student'],
] as const;
export const targetPeriods = [
    ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['custom', 'Custom dates'],
] as const;

export type TargetPreset = { id: string; title: string; unit: TargetUnit; roles: string[]; roles_locked?: boolean };
export type PharmacyTarget = {
    id: number; title: string; goal: string; unit: TargetUnit; period: TargetPeriod; period_start: string;
    period_end: string; total: string; mine: string; can_record: boolean;
    status?: TargetStatus; can_manage?: boolean; can_adjust_next?: boolean;
    next_goal?: { goal: string; effective_on: string } | null;
};
export type TargetList = { items: PharmacyTarget[]; presets: TargetPreset[]; today: string; can_manage: boolean };
export type TargetPortfolioStore = { id: number; name: string; today: string };
export type TargetPortfolioRow = PharmacyTarget & { pharmacy_id: number; pharmacy_name: string; comparison_key: string };
export type TargetPortfolio = { pharmacies: TargetPortfolioStore[]; items: TargetPortfolioRow[] };
export type TargetManagement = { action: 'adjust'; goal: string; effective: 'current' | 'next' }
    | { action: 'pause' | 'resume' | 'end' };
export type TargetComparison = { id: string; title: string; period_start: string; period_end: string; rows: TargetPortfolioRow[] };
export type TargetFields = {
    title: string; preset: string; unit: TargetUnit; goal: string; starts_on: string;
    ends_on: string | null; period: TargetPeriod; repeats: boolean; roles: string[];
};
export type TargetEntry = { id: number; value: string; recorded_at: string; voided_at: string | null; actor: string | null };

export const newTarget = (today: string): TargetFields => ({
    title: '', preset: '', unit: 'count', goal: '', starts_on: today, ends_on: null,
    period: 'monthly', repeats: true, roles: [],
});

export function validTargetAmount(value: string, unit: TargetUnit) {
    return (unit === 'aud' ? /^\d{1,10}(\.\d{1,2})?$/ : /^\d{1,10}$/).test(value) && Number(value) > 0;
}

export function targetAmount(value: string, unit: TargetUnit) {
    return new Intl.NumberFormat('en-AU', unit === 'aud' ? { style: 'currency', currency: 'AUD' } : {}).format(Number(value));
}

export function targetDay(value: string) {
    return new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(`${value}T00:00:00Z`));
}

export function targetFormReady(fields: TargetFields) {
    const civilDate = /^\d{4}-\d{2}-\d{2}$/;
    return Boolean(fields.title.trim() && civilDate.test(fields.starts_on) && validTargetAmount(fields.goal, fields.unit)
        && (fields.unit === 'aud' || fields.roles.length)
        && (fields.period !== 'custom' || (fields.ends_on && civilDate.test(fields.ends_on) && fields.ends_on >= fields.starts_on)));
}

const base = (pharmacy: number) => `/calendar-targets/${pharmacy}/`;
const entries = (pharmacy: number, id: number) => `${base(pharmacy)}${id}/contributions/`;
const query = (date?: string) => date ? '?' + new URLSearchParams({ date }) : '';
export async function listTargets(pharmacy: number, date?: string, signal?: AbortSignal) {
    const data = await fetchApi<TargetList>(base(pharmacy) + query(date), { signal });
    if (!Array.isArray(data?.items) || !Array.isArray(data?.presets)) throw new Error('Targets are unavailable.');
    return data;
}

export function createTarget(pharmacy: number, fields: TargetFields) {
    return fetchApi<{ id: number }>(base(pharmacy), { method: 'POST', body: JSON.stringify(fields) });
}

export function recordTargetContribution(pharmacy: number, id: number, value: string, request_id: string, period_start: string) {
    return fetchApi<{ id: number }>(entries(pharmacy, id), { method: 'POST', body: JSON.stringify({ value, request_id, period_start }) });
}

export function listTargetContributions(pharmacy: number, id: number, date?: string) {
    return fetchApi<{ items: TargetEntry[] }>(entries(pharmacy, id) + query(date));
}

export function voidTargetContribution(pharmacy: number, id: number, entry: number) {
    return fetchApi<{ id: number }>(`${entries(pharmacy, id)}${entry}/void/`, { method: 'POST', body: '{}' });
}

export async function listTargetPortfolio(date?: string, signal?: AbortSignal) {
    const data = await fetchApi<TargetPortfolio>('/calendar-targets/portfolio/' + query(date), { signal });
    if (!Array.isArray(data?.pharmacies) || !Array.isArray(data?.items)) throw new Error('Store comparison is unavailable.');
    return data;
}

export function createTargetsForStores(pharmacy_ids: number[], target: TargetFields) {
    return fetchApi<{ items: Array<{ id: number; pharmacy_id: number }> }>('/calendar-targets/portfolio/', {
        method: 'POST', body: JSON.stringify({ pharmacy_ids, target }),
    });
}

export function manageTarget(pharmacy: number, id: number, fields: TargetManagement) {
    return fetchApi<{ id: number }>(`${base(pharmacy)}${id}/manage/`, { method: 'POST', body: JSON.stringify(fields) });
}

/** Compare only server-matched measures at equal period boundaries, once per store. */
export function groupTargetPortfolio(items: readonly TargetPortfolioRow[]): TargetComparison[] {
    const groups = new Map<string, TargetComparison>();
    for (const row of items) {
        if (!row.comparison_key) continue;
        const id = JSON.stringify([row.comparison_key, row.unit, row.period, row.period_start, row.period_end]);
        const group = groups.get(id);
        if (group) group.rows.push(row);
        else groups.set(id, { id, title: row.title, period_start: row.period_start, period_end: row.period_end, rows: [row] });
    }
    return [...groups.values()]
        .filter(group => group.rows.length > 1 && group.rows.length === new Set(group.rows.map(row => row.pharmacy_id)).size)
        .map(group => ({ ...group, rows: group.rows.sort((a, b) => a.pharmacy_name.localeCompare(b.pharmacy_name, 'en-AU') || a.pharmacy_id - b.pharmacy_id) }))
        .sort((a, b) => a.title.localeCompare(b.title, 'en-AU') || b.period_start.localeCompare(a.period_start) || a.id.localeCompare(b.id));
}
