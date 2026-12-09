/** Only a local screen path belongs in an access request; never forward query credentials or redirects. */
export function accessRequestPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const path = value.split(/[?#]/, 1)[0];
  if (!path || path.length > 256 || !/^\/[a-z0-9_/-]*$/i.test(path) || path.includes('//')) return null;
  return path;
}

export function accessRequestContext(value: unknown) {
  const path = accessRequestPath(value);
  return {
    path,
    subject: 'Access request',
    message: `${path ? `Please review my access to ${path}.` : 'Please review my account access.'}\n\nI need access because: `,
  };
}

export function accessRequestHref(value: unknown): string {
  const path = accessRequestPath(value);
  return `/contact?request=access${path ? `&path=${encodeURIComponent(path)}` : ''}`;
}

/** Why a page is closed. Only `account` is something ChemistTasker support can act on. */
export type AccessDeniedReason = 'role' | 'permission' | 'account';

/** Pharmacy access is granted by the pharmacy, never by support. Names a role only, never a person. */
export const PHARMACY_ACCESS_HELP = 'If you think this is a mistake, contact the pharmacy’s owner or admin.';

const AUDIENCE_BY_AREA: Record<string, string> = {
  owner: 'pharmacy owners', setup: 'pharmacy owners', pharmacist: 'pharmacists', otherstaff: 'pharmacy staff',
  explorer: 'explorers', organization: 'organisation teams', admin: 'pharmacy admins',
  'next-shifts': 'pharmacists and pharmacy staff',
};

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'a pharmacy owner', PHARMACIST: 'a pharmacist', OTHER_STAFF: 'pharmacy staff', EXPLORER: 'an explorer',
  PHARMACY_MANAGER: 'a pharmacy admin', ORGANIZATION: 'an organisation team member', ORG_ADMIN: 'an organisation team member',
  ORG_OWNER: 'an organisation team member', ORG_STAFF: 'an organisation team member', CHIEF_ADMIN: 'an organisation team member',
  REGION_ADMIN: 'an organisation team member',
};

/** Unknown or tampered reasons fall back to the role message, which offers no support action. */
export function accessDeniedReason(value: unknown): AccessDeniedReason {
  return value === 'permission' || value === 'account' ? value : 'role';
}

/** One wording for web and Expo. `detail` replaces the first permission sentence on pages that already have one. */
export function accessDeniedCopy(reason: AccessDeniedReason, { path, role, detail }: { path?: unknown; role?: unknown; detail?: string } = {}) {
  if (reason === 'account') {
    return {
      title: 'Account Access Paused',
      message: 'Your account is temporarily paused pending AHPRA registration review. Please review and update your registration details to restore access.',
      contactSupport: true,
    };
  }
  if (reason === 'permission') {
    return { title: 'Access unavailable', message: `${detail || 'You don’t have access to this at the pharmacy.'} ${PHARMACY_ACCESS_HELP}`, contactSupport: false };
  }
  const area = (accessRequestPath(path) || '').replace(/^\/(dashboard|onboarding)(?=\/)/, '').split('/')[1] || '';
  const audience = AUDIENCE_BY_AREA[area] || 'a different type of account';
  const current = ROLE_LABELS[String(role || '').toUpperCase()] || 'another type of account';
  return { title: 'Access unavailable', message: `This page is for ${audience}. You’re signed in as ${current}.`, contactSupport: false };
}
