import type { ShiftWorkProfile } from '../../types';
import { camelCaseKeysDeep } from '../../utils/serialization';

/** Reveal responses and already-mapped member/interest projections share this domain seam. */
export function normalizeShiftWorkProfile(value: unknown): ShiftWorkProfile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return camelCaseKeysDeep(value) as ShiftWorkProfile;
}


/** Optional candidate context only; unknown or withheld data must not imply missing cover. */
export function candidateIndemnityLabel(status: unknown): string | null {
  switch (status) {
    case 'shown': return 'Indemnity cover: shown';
    case 'expired': return 'Indemnity cover: expired';
    case 'missing': return 'Indemnity cover: not shown';
    default: return null;
  }
}
