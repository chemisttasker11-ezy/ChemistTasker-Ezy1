import { fetchApi } from '../../transport/application';

export type TargetPeriod = 'daily' | 'weekly' | 'monthly' | 'custom';
export type TargetUnit = 'count' | 'aud';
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
};
export type TargetList = { items: PharmacyTarget[]; presets: TargetPreset[]; today: string; can_manage: boolean };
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
