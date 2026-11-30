import type { OfferRequirementMode } from '@chemisttasker/shared-core';

export const requirementModeLabel: Record<OfferRequirementMode, string> = {
  PROFILE: 'Shown in profile',
  VERIFIED: 'Verified badge',
  SHOWN: 'Current cover shown',
};

/** Existing private profile editors; a receipt cannot supply a destination. */
export function requirementProfilePath(role: string | undefined, section: string): string | null {
  const roles: Record<string, string> = { PHARMACIST: 'pharmacist', OTHER_STAFF: 'otherstaff', EXPLORER: 'explorer' };
  const slug = roles[String(role).toUpperCase()];
  if (!slug) return null;
  const step = section === 'identity' ? 'identity'
    : section === 'skills' && slug !== 'explorer' ? 'skills'
      : section === 'regulatory' && slug === 'pharmacist' ? 'profile'
        : section === 'regulatory' && slug === 'otherstaff' ? 'regulatory docs' : null;
  return step ? `/onboarding/${slug}?step=${encodeURIComponent(step)}` : null;
}

export function positiveOfferId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}
