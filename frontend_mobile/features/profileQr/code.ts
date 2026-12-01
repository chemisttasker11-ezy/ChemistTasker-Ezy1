const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const prefix = 'frontendmobile:///profile/network';

export function profileQrUrl(token: string | null): string | null {
  return token && uuid.test(token) ? `${prefix}?token=${token.toLowerCase()}` : null;
}

/** Never navigate to scanned URLs. Resolve only a token from our exact app route. */
export function parseProfileQr(value: string): string | null {
  if (typeof value !== 'string' || value.length > 250) return null;
  if (uuid.test(value)) return value.toLowerCase();
  const route = `${prefix}?token=`;
  if (!value.startsWith(route)) return null;
  const token = value.slice(route.length);
  return uuid.test(token) ? token.toLowerCase() : null;
}

const failures: Record<string, string> = {
  profile_qr_unavailable: 'This profile code is unavailable. Ask the person to open their current code.',
  profile_qr_ineligible: 'Complete your worker profile or obtain pharmacy staff-management access to use this code.',
  profile_qr_self: 'Scan another person’s profile code.',
  profile_qr_worker_required: 'Use your pharmacy worker account to submit an application.',
  profile_qr_no_pharmacies: 'No eligible pharmacy is currently available. Ask the owner to check the pharmacies shared by this code.',
  profile_qr_existing_membership: 'A membership or staff invitation already exists. Review it in Manage Pharmacy.',
  profile_qr_application_pending: 'An application is already awaiting review at this pharmacy. Your submitted details have been kept.',
  profile_qr_invitation_refused: 'This invitation could not be sent. Review existing memberships or applications.',
  profile_qr_request_changed: 'This request has already been used. Review the original result before starting again.',
};
export function profileQrError(error: any): string {
  const data = error?.payload ?? error?.response?.data;
  if (data?.code && failures[data.code]) return failures[data.code];
  if (error?.status === 401) return 'Your session ended. Sign in again to continue.';
  if (error?.status === 403 || error?.status === 404) return 'This profile or pharmacy is not currently available to your account.';
  // These are the applicant's own canonical form errors; no scanned identity is copied.
  for (const field of ['first_name', 'last_name', 'username', 'mobile_number', 'date_of_birth', 'pharmacy_ids']) {
    const value = data?.[field];
    if (Array.isArray(value) && typeof value[0] === 'string') return `${field.replaceAll('_', ' ')}: ${value[0]}`;
  }
  return 'The request could not be confirmed. Check your connection and try again.';
}
