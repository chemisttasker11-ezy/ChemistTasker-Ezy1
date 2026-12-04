import type { CancellationOccurrence } from '@chemisttasker/shared-core';

export const money = (value: string) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(Number(value));
export const humanize = (value: string) => value.replace(/_/g, ' ');
export const instant = (value: string, zone?: string) => new Date(value).toLocaleString('en-AU', zone ? { timeZone: zone } : undefined);
export const occurrenceLabel = (row: CancellationOccurrence) => `${instant(row.start_at, row.timezone)} – ${instant(row.end_at, row.timezone)} (${row.timezone})`;
export const audienceLabels: Record<string, string> = { FULL_PART_TIME: 'Own staff', LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };
