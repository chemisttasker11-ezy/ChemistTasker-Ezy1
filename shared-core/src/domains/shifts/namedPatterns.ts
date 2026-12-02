import type { PostingPatternInput, PostingPatternSettings } from './api';
import type { ShiftPostingDraft } from './postingDraft';

/** Shared Web/Expo pattern projection. Existing posting validation remains the final authority. */
const isClock = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function captureNamedPostingPattern(draft: ShiftPostingDraft, name: string,
  automaticEscalation: PostingPatternSettings['automaticEscalation']): PostingPatternInput {
  const { roleNeeded, employmentType, description, workloadTags, supportOnShift, mustHave, niceToHave, singleUserOnly, flexibleTiming } = draft;
  const windows = new Map<string, PostingPatternInput['clockWindows'][number]>();
  for (const { startTime, endTime } of draft.slots) {
    const start = startTime.slice(0, 5), end = endTime.slice(0, 5);
    if (isClock(start) && isClock(end) && start !== end) windows.set(`${start}/${end}`, { startTime: start, endTime: end });
  }
  const locum = ['LOCUM', 'CASUAL'].includes(employmentType);
  const locumPay = { paymentPreference: draft.paymentPreference, locumSuperIncluded: draft.locumSuperIncluded };
  const pay: PostingPatternSettings['pay'] = locum
    ? roleNeeded === 'PHARMACIST'
      ? { ...locumPay, rateType: draft.rateType, rateWeekday: draft.rateWeekday, rateSaturday: draft.rateSaturday,
        rateSunday: draft.rateSunday, ratePublicHoliday: draft.ratePublicHoliday,
        rateEarlyMorning: draft.rateEarlyMorning, rateLateNight: draft.rateLateNight }
      : { ...locumPay, ownerBonus: draft.ownerBonus }
    : draft.ftptPayMode === 'ANNUAL'
      ? { ftptPayMode: 'ANNUAL', minAnnual: draft.minAnnual, maxAnnual: draft.maxAnnual, superPercent: draft.superPercent }
      : { ftptPayMode: 'HOURLY', minHourly: draft.minHourly, maxHourly: draft.maxHourly };
  const audience: PostingPatternSettings['audience'] = {
    visibility: draft.visibility, escalationRegion: draft.escalationRegion,
    postAnonymously: draft.canPostAnonymously && draft.postAnonymously,
    notifyPharmacyStaff: draft.showNotifyPharmacyStaff && draft.notifyPharmacyStaff,
    notifyFavoriteStaff: draft.showNotifyFavoriteStaff && draft.notifyFavoriteStaff,
    notifyChainMembers: draft.showNotifyChainMembers && draft.notifyChainMembers,
  };
  return {
    name,
    settings: { pay, audience, automaticEscalation },
    job: { roleNeeded, employmentType, description, workloadTags, supportOnShift, mustHave, niceToHave, singleUserOnly, flexibleTiming },
    clockWindows: [...windows.values()],
  };
}

export function namedPatternAutomaticIssue(tiers: readonly string[], first: string, region: string, publicBlock: string | null) {
  const start = tiers.indexOf(first), later = start < 0 ? [] : tiers.slice(start + 1);
  if (!later.length) return 'Choose a current starting audience with another group to open to, or turn automatic widening off.';
  if (later.includes('REGION') && !region) return 'Choose a current organisation region before automatic widening, or turn it off.';
  if (later.includes('PLATFORM') && publicBlock) return 'Automatic widening cannot open to the public until the current proprietor is verified. Turn it off or complete verification.';
  return '';
}


export function intersectNamedPatternAudience<T extends string>(currentTiers: readonly T[], authoritativeTiers?: readonly string[]): T[] {
  return currentTiers.filter(tier => authoritativeTiers ? authoritativeTiers.includes(tier) : tier !== 'PLATFORM');
}

/** Named Review schedules use real elapsed time, never unzoned strings or a saved date. */
export function namedPatternAutomaticDates(tiers: readonly string[], first: string, everyHours: number, fromMs = Date.now()): Record<string, string> {
  const start = tiers.indexOf(first);
  if (start < 0 || ![12, 24, 48].includes(everyHours) || !Number.isFinite(fromMs)) return {};
  return Object.fromEntries(tiers.slice(start + 1).map((tier, index) => [
    tier, new Date(fromMs + (index + 1) * everyHours * 3_600_000).toISOString(),
  ]));
}
