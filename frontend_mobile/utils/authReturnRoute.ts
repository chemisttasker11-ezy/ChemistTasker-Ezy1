const ALLOWED_EXACT_PATHS = new Set(['/admin-invitations', '/explore', '/shifts/link']);

/** Emailed capabilities stay in memory; app notifications use an account-bound UUID. */
export function refereeToken(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_:-]{1,256}$/.test(value) ? value : null;
}

export function refereeUsesAccount(token: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token);
}

export function refereeDestination(token: string, mode: 'questionnaire' | 'decline' = 'questionnaire'): string | null {
  return refereeToken(token) ? `/${mode === 'decline' ? 'onboarding/referee-reject' : 'referee/questionnaire'}/${encodeURIComponent(token)}` : null;
}

export function refereeEntry(raw: unknown): { token: string; path: string; requiresAccount: boolean } | null {
  if (typeof raw !== 'string' || /[\\\s#]/.test(raw)) return null;
  const match = /^\/(referee\/questionnaire|onboarding\/referee-reject)\/([^/?]+)(?:\?[^#]*)?$/.exec(raw);
  if (!match) return null;
  try {
    const token = refereeToken(decodeURIComponent(match[2]));
    if (!token) return null;
    return { token, path: refereeDestination(token, match[1] === 'referee/questionnaire' ? 'questionnaire' : 'decline')!, requiresAccount: refereeUsesAccount(token) };
  } catch { return null; }
}

const SAFE_QUERY_PARAMS = new Set([
  'referral_code',
  'referral_event_id',
  'referral_shift_id',
  'reference_code',
  'source',
  'category',
  'role',
  'token',
]);

/**
 * Conservative internal return route helper.
 * Allows only known existing entrypoints:
 * - /membership/apply/[token]
 * - /admin-invitations
 * - /explore and /explore/*
 * - /offer-requirements/[positive offer id] (current account is checked by its detail API)
 * - /{admin,owner,organization}/pharmacies/[positive pharmacy id]/{staff,locums,edit}
 * Rejects external, protocol-relative, backslash, traversal, and encoded escape routes.
 */
export function sanitizeReturnTo(raw: unknown, mode?: 'session'): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'string' || /[\x00-\x1f\x7f\u2028\u2029]/.test(candidate)) return null;

  // Strip fragment junk
  const clean = candidate.split('#')[0].trim();
  if (!clean.startsWith('/') || clean.startsWith('//')) return null;

  // Only these two finite paths may contain a signed capability's colon. Ignore
  // untrusted candidate-name query hints; the current request API supplies them.
  const reference = refereeEntry(clean);
  if (reference) return reference.path;

  if (mode === 'session') {
    const path = clean.split('?')[0];
    // One character class makes rejection linear even for a long invalid
    // suffix; nested optional segment repetition caused exponential backtracking.
    if (!/^\/[a-z0-9_/-]*$/i.test(path) || path.includes('//')) return null;
    if (/\/(?:logout|sign-out|login|sign-in|register|welcome|verify-otp|mobile-verify|forgot-password|reset-password)(?:\/|$)/i.test(path)) return null;
    return clean;
  }

  // Reject control characters (ASCII 0-31, 127)
  if (/[\x00-\x1f\x7f]/.test(clean)) return null;

  // Reject backslashes, schemes, and double-slashes anywhere
  if (/[\\:]|\/\//.test(clean)) return null;

  // Reject malformed percent-encoding (% not followed by two hex digits)
  if (/%(?![0-9a-fA-F]{2})/.test(clean)) return null;

  // Reject double-encoded escapes (%252e, %252f, %255c, %2500, etc.)
  if (/%25(?:2e|2f|5c|00)/i.test(clean)) return null;

  // Reject directory traversal and encoded escape variants (%2e, %2f, %5c, %00)
  if (/(\.\.|\%2e|\%2f|\%5c|\%00)/i.test(clean)) return null;

  const [pathPart, queryPart] = clean.split('?');

  const cancellationCase = /^\/booking-cancellations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(pathPart);
  if (cancellationCase) return pathPart;
  if (pathPart === '/booking-cancellations' || pathPart === '/personal-calendar' || pathPart === '/notifications') return pathPart;
  if (pathPart === '/share/worker' || pathPart === '/share/scan') return pathPart;
  if (pathPart === '/booking-cancellations/referral') {
    const params = new URLSearchParams(queryPart || '');
    const values = params.getAll('token');
    if (values.length !== 1 || values[0].length > 1800 || !/^[A-Za-z0-9_.-]+:[A-Za-z0-9]+:[A-Za-z0-9_-]+$/.test(values[0])) return null;
    return `/booking-cancellations/referral?token=${encodeURIComponent(values[0])}`;
  }
  // Expo includes a dynamic segment in localParams during sign-in handoff.
  // Reconstruct the exact receipt path; never let query parameters select an offer.
  const offerRequirement = /^\/offer-requirements\/([1-9]\d*)$/.exec(pathPart);
  if (offerRequirement) return Number.isSafeInteger(Number(offerRequirement[1])) ? pathPart : null;

  // These protected routes still require the workspace and membership API
  // to authorize the current account. Never carry query context into them.
  const team = /^\/(?:admin|owner|organization)\/pharmacies\/([1-9]\d*)\/(?:staff|locums|edit)$/.exec(pathPart);
  if (team) return Number.isSafeInteger(Number(team[1])) ? pathPart : null;

  const isAllowedPath =
    ALLOWED_EXACT_PATHS.has(pathPart) ||
    /^\/membership\/apply\/[a-zA-Z0-9_-]+$/.test(pathPart) ||
    /^\/explore(?:\/[a-zA-Z0-9_%-]+)+$/.test(pathPart);

  if (!isAllowedPath) return null;

  if (!queryPart) {
    return pathPart;
  }

  // Preserve only safe, relevant query/referral context
  try {
    const params = new URLSearchParams(queryPart);
    const safeParams = new URLSearchParams();
    for (const [key, val] of params.entries()) {
      if (SAFE_QUERY_PARAMS.has(key) && /^[a-zA-Z0-9_.-]+$/.test(val)) {
        safeParams.set(key, val);
      }
    }
    const safeQuery = safeParams.toString();
    return safeQuery ? `${pathPart}?${safeQuery}` : pathPart;
  } catch {
    return pathPart;
  }
}

let currentSessionReturnRoute: string | null = null;

export function updateSessionReturnRoute(pathname: string, params: Record<string, string | string[] | undefined>, segments: readonly string[]) {
  // An unmatched link is not a legitimate post-authentication destination.
  if (segments[0] === '+not-found') {
    currentSessionReturnRoute = null;
    return;
  }
  const dynamicKeys = new Set(segments.filter(segment => segment.startsWith('['))
    .map(segment => segment.slice(1, -1).replace(/^\.\.\./, '')));
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || dynamicKeys.has(key)) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  const search = query.toString();
  currentSessionReturnRoute = sanitizeReturnTo(search ? `${pathname}?${search}` : pathname, 'session');
}

export const getSessionReturnRoute = () => currentSessionReturnRoute;
