import {
  isWorkerPersona,
  parseShiftLink,
  shiftPersonaFromRole,
  shiftRoute,
  type ShiftPersona,
} from '@/roles/shared/shifts/shiftSurface';
import { publicHubNativeRoute } from '@/features/explore/publicHubRoutes';

type NotificationPayload = Record<string, any>;

type ResolveRouteInput = {
  actionUrl?: string | null;
  payload?: NotificationPayload | null;
  userRole?: string | null;
  /** Organization membership from the authenticated user, never the notice payload. */
  organizationRole?: string | null;
  /** The active shell (shiftPersonaFromPath); wins over userRole so a delegated admin stays in /admin. */
  persona?: ShiftPersona | null;
  /** useAdminCan(): the capability check on the active admin pharmacy. /admin wins only when it allows the destination. */
  adminCan?: ((capability: string) => boolean) | null;
};

// The /admin route guards (app/_layout.tsx AuthGate, app/admin/_layout.tsx): shifts need MANAGE_ROSTER; calendar needs
// MANAGE_COMMUNICATIONS, MANAGE_STAFF or MANAGE_ROSTER. Without them the tap opens the base role's own screen.
const ADMIN_GUARDS = {
  shifts: ['MANAGE_ROSTER'],
  calendar: ['MANAGE_COMMUNICATIONS', 'MANAGE_STAFF', 'MANAGE_ROSTER'],
  hub: ['MANAGE_COMMUNICATIONS', 'MANAGE_STAFF', 'MANAGE_ROSTER'],
  membership: ['MANAGE_STAFF'],
} as const;

const activeShell = (
  persona: ShiftPersona | null | undefined,
  adminCan: ResolveRouteInput['adminCan'],
  area: keyof typeof ADMIN_GUARDS,
): ShiftPersona | null => {
  if (persona !== 'admin') return persona ?? null;
  return ADMIN_GUARDS[area].some((capability) => adminCan?.(capability)) ? persona : null;
};

const ROLE_CALENDAR_ROUTE_MAP: Record<string, string> = {
  owner: '/owner/calendar',
  pharmacist: '/pharmacist/calendar',
  otherstaff: '/otherstaff/calendar',
  explorer: '/explorer/calendar',
  organization: '/organization/calendar',
};

const ROLE_HUB_ROUTE_MAP: Record<string, string> = {
  owner: '/owner/hub',
  organization: '/organization/hub',
  admin: '/admin/hub',
  pharmacist: '/pharmacist/hub',
  otherstaff: '/otherstaff/hub',
};

const ROLE_MEMBERSHIP_ROUTE_MAP: Record<string, string> = {
  owner: '/owner/pharmacies',
  pharmacist: '/pharmacist/memberships',
  otherstaff: '/otherstaff/memberships',
  explorer: '/explorer/memberships',
  organization: '/organization/pharmacies',
  admin: '/admin/pharmacies',
};

const normalizeRoleSlug = (rawRole?: string | null): string | null => {
  if (!rawRole) return null;
  const upper = String(rawRole).toUpperCase();
  if (upper === 'OWNER') return 'owner';
  if (upper === 'PHARMACIST') return 'pharmacist';
  if (upper === 'OTHER_STAFF') return 'otherstaff';
  if (upper === 'EXPLORER') return 'explorer';
  if (upper.startsWith('ORG_')) return 'organization';
  if (upper === 'ORG_ADMIN') return 'organization';
  return rawRole.toLowerCase();
};

/** Undefined is unrelated; null quarantines unsupported marketplace notices from legacy fallbacks. */
export const resolveMarketplaceNotificationRoute = ({ actionUrl, payload }: ResolveRouteInput): string | null | undefined => {
  const kind = typeof payload?.kind === 'string' ? payload.kind : '';
  const known = ['marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation'].includes(kind);
  if (!known && !kind.startsWith('marketplace_') && payload?.category !== 'marketplace') return undefined;
  if (!known || typeof actionUrl !== 'string' || ![
    '/marketplace', '/marketplace/mine', '/marketplace/exchanges', '/marketplace/transfers',
    '/marketplace/catalogue', '/terms-of-service',
  ].includes(actionUrl)) return null;
  // Marketplace owns native terms acceptance; there is no independent native legal editor.
  return actionUrl === '/terms-of-service' ? '/marketplace' : actionUrl;
};

const workerFinanceInvoiceKinds = new Set(['invoice_revision_requested', 'invoice_approved_for_payment']);
const workerFinanceInvoicePath = '/dashboard/invoices';
const workerFinanceInvoiceBase = (role: ResolveRouteInput['userRole']): string | null =>
  role === 'PHARMACIST' ? '/pharmacist/invoice' : role === 'OTHER_STAFF' ? '/otherstaff/invoice' : null;

/** A redacted device response may request verification, but can never choose the invoice. */
export const canVerifyWorkerFinanceInvoicePush = ({ actionUrl, payload, userRole }: ResolveRouteInput): boolean =>
  workerFinanceInvoiceKinds.has(String(payload?.kind))
    && actionUrl === workerFinanceInvoicePath && workerFinanceInvoiceBase(userRole) !== null;

const positiveInvoiceReference = (value: unknown): string | null => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const id = String(value);
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
};

export const verifiedAccountNotificationFamily = (payload?: NotificationPayload | null): string =>
  workerFinanceInvoiceKinds.has(String(payload?.kind)) || ['referee_request', 'booking_cancellation_update', 'booking_reliability_warning', 'booking_note_added', 'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn', 'offer_requirements_changed', 'timesheet_correction_requested', 'timesheet_correction_responded', 'pill_balance_changed', 'credential_problem', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind)) ? String(payload?.kind) : 'marketplace';

/** Finite account destinations also use the authenticated receipt lookup before opening. */
export const resolveVerifiedAccountNotificationRoute = (input: ResolveRouteInput): string | null | undefined => {
  const { actionUrl, payload, userRole } = input;
  if (workerFinanceInvoiceKinds.has(String(payload?.kind))) {
    const base = workerFinanceInvoiceBase(userRole);
    if (!base || actionUrl !== workerFinanceInvoicePath) return null;
    // Only receipt data may select an invoice; 'invoice_issue' uses a different invoice model.
    const primary = payload?.finance_invoice_id;
    const alias = payload?.invoice_id;
    const id = positiveInvoiceReference(primary ?? alias);
    if (!id || (primary != null && alias != null && positiveInvoiceReference(alias) !== id)) return null;
    return `${base}?invoice=${id}`;
  }
  if (String(payload?.kind).startsWith('booking_cancellation') || payload?.kind === 'booking_reliability_warning') {
    if (payload?.kind === 'booking_reliability_warning') return actionUrl === '/dashboard/booking-cancellations/' ? '/booking-cancellations' : null;
    if (payload?.kind !== 'booking_cancellation_update' || typeof actionUrl !== 'string') return null;
    const match = /^\/dashboard\/booking-cancellations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(actionUrl);
    return match ? `/booking-cancellations/${match[1]}` : null;
  }
  if (String(payload?.kind).startsWith('referee_')) {
    const match = typeof actionUrl === 'string' && /^\/referee\/questionnaire\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(actionUrl);
    return payload?.kind === 'referee_request' && match
      && payload?.invitation_id === match[1] ? `/referee/questionnaire/${match[1]}` : null;
  }
  if (String(payload?.kind).startsWith('booking_note_')) {
    return payload?.kind === 'booking_note_added' && actionUrl === '/dashboard/alerts' ? '/notifications' : null;
  }
  if (String(payload?.kind).startsWith('offer_requirements_')) {
    const match = typeof actionUrl === 'string' && /^\/dashboard\/offer-requirements\/([1-9]\d*)$/.exec(actionUrl);
    return payload?.kind === 'offer_requirements_changed' && match && Number.isSafeInteger(Number(match[1]))
      && (payload?.offer_id == null || String(payload.offer_id) === match[1]) ? `/offer-requirements/${match[1]}` : null;
  }
  if (['timesheet_correction_requested', 'timesheet_correction_responded'].includes(String(payload?.kind))) {
    const manager = payload?.kind === 'timesheet_correction_requested';
    const path = manager ? '/dashboard/workforce/timesheets' : '/dashboard/my-hours';
    const match = typeof actionUrl === 'string' ? actionUrl.match(/^(.+)\?timesheet=([1-9]\d*)$/) : null;
    return match && actionUrl === `${path}?timesheet=${match[2]}` && Number.isSafeInteger(Number(match[2])) ? `${manager ? '/workforce-timesheets' : '/my-hours'}/${match[2]}` : null;
  }
  const postKind = String(payload?.kind);
  if (postKind.startsWith('shift_post_') || postKind === 'shift_interest_withdrawn') {
    return ['shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn'].includes(postKind)
      && actionUrl === '/dashboard/alerts' ? '/notifications' : null;
  }
  if (['platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'invoice_payment_recorded', 'invoice_payment_status_changed'].includes(String(payload?.kind))) return actionUrl === '/dashboard/alerts' ? '/notifications' : null;
  if (payload?.kind === 'pill_balance_changed') return actionUrl === '/dashboard/rewards/pills' ? '/rewards/pills' : null;
  if (payload?.kind === 'credential_problem') {
    if (actionUrl === '/dashboard/alerts') return '/notifications';
    const paths: Record<string, readonly [string, string]> = {
      OWNER: ['/dashboard/owner/onboarding', '/owner/onboarding/step2'],
      PHARMACIST: ['/onboarding/pharmacist?step=basic', '/pharmacist/profile-basic-info'],
      OTHER_STAFF: ['/onboarding/otherstaff?step=regulatory%20docs', '/otherstaff/profile-regulatory'],
    };
    const pair = paths[String(userRole || '').toUpperCase()];
    return pair && actionUrl === pair[0] ? pair[1] : null;
  }
  return resolveMarketplaceNotificationRoute(input);
};

/** Reconstruct a receipt destination only. The receipt API rechecks current pharmacy authority. */
export const resolveRatingNotificationRoute = ({ actionUrl, payload }: ResolveRouteInput): string | null | undefined => {
  const known = ['rating_received', 'rating_updated', 'repeat_feedback_received'].includes(String(payload?.kind || ''));
  if (typeof actionUrl !== 'string' || !actionUrl) return known ? null : undefined;
  let url: URL;
  try { url = new URL(actionUrl, 'https://chemisttasker.com.au'); }
  catch { return known ? null : undefined; }
  if (url.pathname !== '/dashboard/ratings') return known ? null : undefined;
  if (actionUrl !== actionUrl.trim() || /[\\\s]/.test(actionUrl) || actionUrl.startsWith('//')
    || (!actionUrl.startsWith('/') && !actionUrl.startsWith('https://')) || url.protocol !== 'https:'
    || !['chemisttasker.com.au', 'www.chemisttasker.com.au'].includes(url.hostname)
    || url.username || url.password || url.port || url.hash) return null;
  const ids = url.searchParams.getAll('pharmacy_id');
  if ([...url.searchParams.keys()].some(key => key !== 'pharmacy_id') || ids.length > 1) return null;
  if (!ids.length) return payload?.pharmacy_id == null ? '/ratings' : null;
  if (!/^[1-9]\d*$/.test(ids[0]) || !Number.isSafeInteger(Number(ids[0]))) return null;
  if (payload?.pharmacy_id != null && String(payload.pharmacy_id) !== ids[0]) return null;
  return `/ratings?pharmacy_id=${ids[0]}`;
};

/** Undefined is unrelated; null is a recognized billing notice that must not fall through to a calendar. */
export const resolveBillingNotificationRoute = ({ actionUrl, payload, userRole, organizationRole }: ResolveRouteInput): string | null | undefined => {
  const billingKind = ['subscription_payment_failed', 'subscription_grace_ended'].includes(String(payload?.kind || ''));
  const ownerPath = '/dashboard/owner/overview';
  const orgPath = '/dashboard/organization/overview';
  const role = String(userRole || '').toUpperCase();
  const organizationAdmin = String(organizationRole || (role === 'ORG_ADMIN' ? role : '')).toUpperCase() === 'ORG_ADMIN';
  const pharmacyId = (value: unknown): number | null => {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  };
  if (!actionUrl) {
    if (!billingKind) return undefined;
    if (role === 'OWNER') return '/owner/subscription-seats';
    const id = pharmacyId(payload?.pharmacy_id);
    return organizationAdmin && id ? `/organization/profile?billing=1&pharmacy_id=${id}` : null;
  }
  let url: URL;
  try { url = new URL(actionUrl, 'https://chemisttasker.com.au'); }
  catch { return billingKind ? null : undefined; }
  const owner = url.pathname === ownerPath && url.searchParams.get('view') === 'billing';
  const org = url.pathname === orgPath && url.searchParams.get('billing') === '1';
  if (!billingKind && !owner && !org) return undefined;
  if (actionUrl !== actionUrl.trim() || /[\\\s]/.test(actionUrl)
    || (!actionUrl.startsWith('/') && !actionUrl.startsWith('https://')) || actionUrl.startsWith('//') || url.protocol !== 'https:'
    || !['chemisttasker.com.au', 'www.chemisttasker.com.au'].includes(url.hostname)
    || url.username || url.password || url.port || url.hash) return null;
  if (owner && role === 'OWNER' && [...url.searchParams.keys()].join(',') === 'view') {
    return '/owner/subscription-seats';
  }
  const id = pharmacyId(url.searchParams.get('pharmacy_id'));
  if (org && payload?.pharmacy_id != null && pharmacyId(payload.pharmacy_id) !== id) return null;
  if (org && organizationAdmin && id && url.searchParams.getAll('billing').length === 1
    && url.searchParams.getAll('pharmacy_id').length === 1
    && [...url.searchParams.keys()].every(key => ['billing', 'pharmacy_id'].includes(key))) {
    return `/organization/profile?billing=1&pharmacy_id=${id}`;
  }
  return null;
};

const parseShiftFromActionUrl = (actionUrl?: string | null) => {
  const link = parseShiftLink(actionUrl);
  if (!link) return null;
  let searchParams: URLSearchParams | null = null;
  try {
    searchParams = new URL(actionUrl!, 'http://localhost').searchParams;
  } catch {
    // ignore malformed URLs: the path alone still names the shift
  }

  const shiftId = link.shiftId ?? NaN;
  const tab = searchParams?.get('tab') ?? null;
  const offerIdRaw = searchParams?.get('offer_id') ?? searchParams?.get('offerId') ?? null;
  const shiftIdFromQueryRaw = searchParams?.get('shift_id') ?? searchParams?.get('shiftId') ?? null;
  const offerId = offerIdRaw != null ? Number(offerIdRaw) : null;
  const shiftIdFromQuery = shiftIdFromQueryRaw != null ? Number(shiftIdFromQueryRaw) : null;

  return {
    link,
    shiftId: Number.isFinite(shiftId) ? shiftId : (Number.isFinite(shiftIdFromQuery) ? shiftIdFromQuery : null),
    tab,
    offerId: Number.isFinite(offerId) ? offerId : null,
  };
};

const parseShiftIdFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  const raw =
    payload.shift_id ??
    payload.shiftId ??
    payload.shift ??
    payload.shiftID ??
    null;
  const parsed = typeof raw === 'string' ? Number(raw) : raw;
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed);
};

const parseOfferIdFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  const raw = payload.offer_id ?? payload.offerId ?? null;
  const parsed = typeof raw === 'string' ? Number(raw) : raw;
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed);
};

const parseConversationIdFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  const raw =
    payload.conversation_id ??
    payload.conversationId ??
    payload.roomId ??
    payload.room_id ??
    payload.chat_room_id ??
    null;
  const parsed = typeof raw === 'string' ? Number(raw) : raw;
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed);
};

const parseConversationIdFromActionUrl = (actionUrl?: string | null) => {
  if (!actionUrl) return null;
  try {
    const url = new URL(actionUrl, 'http://localhost');
    const raw = url.searchParams.get('conversationId') || url.searchParams.get('conversation_id');
    const parsed = raw ? Number(raw) : null;
    if (!Number.isFinite(parsed)) return null;
    return Number(parsed);
  } catch {
    return null;
  }
};

const parseCalendarFromActionUrl = (actionUrl?: string | null) => {
  if (!actionUrl) return null;
  try {
    const url = new URL(actionUrl, 'http://localhost');
    if (!url.pathname.includes('/dashboard/calendar')) return null;
    return {
      pharmacyId: url.searchParams.get('pharmacy_id') || url.searchParams.get('pharmacyId') || null,
      date: url.searchParams.get('date') || null,
      noteId: url.searchParams.get('note_id') || url.searchParams.get('noteId') || null,
    };
  } catch {
    return null;
  }
};

const parseCalendarFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  const noteRaw = payload.note_id ?? payload.noteId ?? payload.work_note_id ?? payload.workNoteId ?? null;
  const pharmacyRaw = payload.pharmacy_id ?? payload.pharmacyId ?? null;
  const dateRaw = payload.date ?? null;
  return {
    pharmacyId: pharmacyRaw ? String(pharmacyRaw) : null,
    date: dateRaw ? String(dateRaw) : null,
    noteId: noteRaw ? String(noteRaw) : null,
  };
};

const parseHubFromActionUrl = (actionUrl?: string | null) => {
  if (!actionUrl) return null;
  try {
    const url = new URL(actionUrl, 'http://localhost');
    const publicPost = url.pathname.match(/^\/(?:explore\/)?hubs\/(?:posts|post)\/([^/]+)\/?$/);
    if (publicPost) return { scope: 'platform', postId: publicPost[1] };
    const publicHub = url.pathname.match(/^\/(?:explore\/)?hubs(?:\/([^/]+))?\/?$/);
    if (publicHub) return { scope: 'platform', platformHub: publicHub[1] || null };
    if (!url.pathname.includes('/dashboard/pharmacy-hub')) return null;
    return {
      scope: url.searchParams.get('scope') || null,
      pharmacyId: url.searchParams.get('pharmacy_id') || null,
      organizationId: url.searchParams.get('organization_id') || null,
      groupId: url.searchParams.get('group_id') || null,
      platformHub: url.searchParams.get('platform_hub') || null,
      postId: url.searchParams.get('post') || null,
    };
  } catch {
    return null;
  }
};

const parseHubFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  return {
    scope: payload.scope ? String(payload.scope) : null,
    pharmacyId: payload.pharmacy_id ?? payload.pharmacyId ?? null,
    organizationId: payload.organization_id ?? payload.organizationId ?? null,
    groupId: payload.group_id ?? payload.groupId ?? null,
    platformHub: payload.platform_hub ?? payload.platformHub ?? null,
    postId: payload.post_id ?? payload.postId ?? null,
  };
};

const parseMembershipFromActionUrl = (actionUrl?: string | null) => {
  if (!actionUrl) return null;
  try {
    const url = new URL(actionUrl, 'http://localhost');
    const path = url.pathname || '';
    if (!path.includes('/memberships') && !path.includes('/manage-pharmacies/my-pharmacies')) {
      return null;
    }
    const adminMatch = path.match(/\/dashboard\/admin\/(\d+)\/manage-pharmacies\/my-pharmacies\/?/);
    return {
      isWorkerMembershipPage: path.includes('/memberships'),
      pharmacyId:
        url.searchParams.get('pharmacyId') ||
        url.searchParams.get('pharmacy_id') ||
        adminMatch?.[1] ||
        null,
    };
  } catch {
    return null;
  }
};

const parseMembershipFromPayload = (payload?: NotificationPayload | null) => {
  if (!payload) return null;
  const pharmacyId = payload.pharmacy_id ?? payload.pharmacyId ?? null;
  const membershipId = payload.membership_id ?? payload.membershipId ?? null;
  if (pharmacyId == null && membershipId == null) return null;
  return {
    isWorkerMembershipPage: true,
    pharmacyId: pharmacyId != null ? String(pharmacyId) : null,
  };
};

export const resolveChatNotificationRoomId = ({
  actionUrl,
  payload,
}: ResolveRouteInput): number | null => {
  return parseConversationIdFromPayload(payload) ?? parseConversationIdFromActionUrl(actionUrl);
};

export const resolveShiftNotificationRoute = ({
  actionUrl,
  payload,
  userRole,
  persona,
  adminCan,
}: ResolveRouteInput): string | null => {
  if (String(payload?.kind).startsWith('shift_post_') || payload?.kind === 'shift_interest_withdrawn') return null;
  // These private receipts must pass their own current-account lookup and finite route check.
  if (String(payload?.kind).startsWith('offer_requirements_') || String(payload?.kind).startsWith('booking_note_') || String(payload?.kind).startsWith('referee_')) return null;
  // These notices must retain their pharmacy scope in the team-cover screen.
  if (String(payload?.kind).startsWith('offer_requirements_') || ['roster_cover_invited', 'roster_cover_responded', 'employment_terms_expiring', 'award_rates_updated'].includes(String(payload?.kind || ''))) return null;
  const actionMatch = parseShiftFromActionUrl(actionUrl);
  const shiftId = actionMatch?.shiftId ?? parseShiftIdFromPayload(payload);
  const offerId = actionMatch?.offerId ?? parseOfferIdFromPayload(payload);
  const incomingTab = actionMatch?.tab ?? null;

  // The active shell first (when its guard allows it), then the signed-in role, and the URL's role slug only when
  // neither is known: backend action URLs can name another role (an owner's link reaching a delegated admin).
  const target =
    activeShell(persona, adminCan, 'shifts') ??
    (userRole ? shiftPersonaFromRole(userRole) : actionMatch?.link.persona ?? null);
  if (!target) return null;
  const baseRoute = `/${target}/shifts`;

  const link = actionMatch?.link;
  const suffix = link?.suffix ?? '';
  const shouldOpenOffers = isWorkerPersona(target) && (incomingTab === 'accepted' || offerId != null);
  if (shouldOpenOffers) {
    // Merge the offer params into the incoming query (fragment kept), so other params survive.
    const hashAt = suffix.indexOf('#');
    const params = new URLSearchParams(hashAt < 0 ? suffix : suffix.slice(0, hashAt));
    params.set('tab', 'accepted');
    if (shiftId != null) params.set('shift_id', String(shiftId));
    if (offerId != null) params.set('offer_id', String(offerId));
    return shiftRoute(target, { section: link?.section, suffix: `?${params.toString()}${hashAt < 0 ? '' : suffix.slice(hashAt)}` });
  }

  // A detail path keeps its query; a shift id taken from the query (an offer link) opens the bare detail.
  if (shiftId) return shiftRoute(target, { shiftId, suffix: link?.shiftId != null ? suffix : '' });
  // Section and board links (/shift-center/active, /shifts/roster) open that section, query kept.
  return link ? shiftRoute(target, { section: link.section, suffix }) : null;
};

/**
 * Timesheet correction and leave notices (payload pharmacy_id + timesheet_id / leave_request_id). Managers of that
 * pharmacy's roster open the manager screen; a worker's leave decision opens My leave. Undefined = not a workforce
 * notice; null = a workforce notice this user cannot open (the calendar/membership resolvers must not take it).
 */
export const resolveWorkforceNotificationRoute = ({
  actionUrl,
  payload,
  canManageRoster,
}: ResolveRouteInput & { canManageRoster?: ((pharmacyId: number) => boolean) | null }): string | null | undefined => {
  if (payload?.kind === 'availability_review_due') {
    const match = typeof actionUrl === 'string' && /^\/dashboard\/(pharmacist|otherstaff|explorer)\/availability$/.exec(actionUrl);
    return match ? `/${match[1]}/availability` : null;
  }
  if (['employment_terms_expiring', 'award_rates_updated'].includes(String(payload?.kind || ''))) {
    // The receipt is pharmacy scoped. Never replace it with the currently
    // selected workspace, or accept another destination from push metadata.
    const match = typeof actionUrl === 'string'
      ? /^\/dashboard\/workforce\/settings\?pharmacy_id=([1-9]\d*)&tab=employment$/.exec(actionUrl) : null;
    if (!match || !Number.isSafeInteger(Number(match[1]))
        || (payload?.pharmacy_id != null && String(payload.pharmacy_id) !== match[1])) return null;
    return `/workforce/employment-engagements?pharmacy_id=${match[1]}`;
  }
  if (payload?.kind === 'shift_completion_review_due') {
    const match = typeof actionUrl === 'string' && /^\/dashboard\/shift-reviews\?pharmacy_id=([1-9]\d*)$/.exec(actionUrl);
    return match && Number.isSafeInteger(Number(match[1])) ? `/shift-reviews?pharmacy_id=${match[1]}` : null;
  }
  if (['roster_cover_invited', 'roster_cover_responded'].includes(String(payload?.kind || ''))) {
    if (typeof actionUrl !== 'string' || actionUrl !== actionUrl.trim() || /[\\\s]/.test(actionUrl) || actionUrl.startsWith('//')) return null;
    try {
      const url = new URL(actionUrl, 'https://chemisttasker.com.au');
      if ((!actionUrl.startsWith('/') && !actionUrl.startsWith('https://')) || url.protocol !== 'https:'
          || !['chemisttasker.com.au', 'www.chemisttasker.com.au'].includes(url.hostname)
          || url.username || url.password || url.port || url.hash
          || url.pathname !== '/dashboard/team-cover'
          || [...url.searchParams.keys()].join(',') !== 'pharmacy_id') return null;
      const id = url.searchParams.get('pharmacy_id') || '';
      if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
      if (payload?.pharmacy_id != null && String(payload.pharmacy_id) !== id) return null;
      // A deep link is not authority. The private API rechecks the current
      // account's own team or manager scope before returning any request.
      return `/team-cover?pharmacy_id=${id}`;
    } catch { return null; }
  }
  let timesheetId = Number(payload?.timesheet_id ?? payload?.timesheetId);
  if (!(timesheetId > 0) && actionUrl) {
    try {
      const url = new URL(actionUrl, 'http://localhost');
      if (url.pathname.includes('/workforce/timesheets')) {
        timesheetId = Number(url.searchParams.get('timesheet'));
      }
    } catch {
      // not a timesheet link
    }
  }
  const leaveId = payload?.leave_request_id ?? payload?.leaveRequestId ?? null;
  if (!(timesheetId > 0) && leaveId == null) return undefined;
  const pharmacyId = Number(payload?.pharmacy_id ?? payload?.pharmacyId);
  const manages = pharmacyId > 0 && Boolean(canManageRoster?.(pharmacyId));
  if (timesheetId > 0) return manages ? `/workforce-timesheets/${timesheetId}` : null;
  return manages ? `/workforce/leave-requests?pharmacy_id=${pharmacyId}` : '/my-leave';
};

export const resolveCalendarNotificationRoute = ({
  actionUrl,
  payload,
  userRole,
  persona,
  adminCan,
}: ResolveRouteInput): string | null => {
  const actionParams = parseCalendarFromActionUrl(actionUrl);
  // Shift notifications (cancellations carry shift_id + date) open the shift, never the calendar.
  if (!actionParams && (parseShiftLink(actionUrl) || parseShiftIdFromPayload(payload) != null || parseOfferIdFromPayload(payload) != null)) {
    return null;
  }
  const payloadParams = parseCalendarFromPayload(payload);
  const merged = {
    pharmacyId: actionParams?.pharmacyId ?? payloadParams?.pharmacyId ?? null,
    date: actionParams?.date ?? payloadParams?.date ?? null,
    noteId: actionParams?.noteId ?? payloadParams?.noteId ?? null,
  };

  if (!merged.pharmacyId && !merged.date && !merged.noteId) return null;

  const roleSlug = normalizeRoleSlug(userRole);
  // Every shell has a calendar (/admin/calendar too); the active shell wins over the role when its guard allows it.
  const shell = activeShell(persona, adminCan, 'calendar');
  // Base-role fallback by persona so CHIEF_ADMIN / REGION_ADMIN reach /organization/calendar.
  const rolePersona = shiftPersonaFromRole(userRole);
  const baseRoute = shell
    ? `/${shell}/calendar`
    : (rolePersona ? ROLE_CALENDAR_ROUTE_MAP[rolePersona] : null) ?? (roleSlug ? ROLE_CALENDAR_ROUTE_MAP[roleSlug] : null);
  if (!baseRoute) return null;

  const params = new URLSearchParams();
  if (merged.pharmacyId) params.set('pharmacy_id', String(merged.pharmacyId));
  if (merged.date) params.set('date', String(merged.date));
  if (merged.noteId) params.set('note_id', String(merged.noteId));

  const query = params.toString();
  return query ? `${baseRoute}?${query}` : baseRoute;
};

export const resolveHubNotificationRoute = ({
  actionUrl,
  payload,
  userRole,
  persona,
  adminCan,
}: ResolveRouteInput): string | null => {
  const actionParams = parseHubFromActionUrl(actionUrl);
  const payloadParams = parseHubFromPayload(payload);
  const merged = {
    scope: actionParams?.scope ?? payloadParams?.scope ?? null,
    pharmacyId: actionParams?.pharmacyId ?? payloadParams?.pharmacyId ?? null,
    organizationId: actionParams?.organizationId ?? payloadParams?.organizationId ?? null,
    groupId: actionParams?.groupId ?? payloadParams?.groupId ?? null,
    platformHub: actionParams?.platformHub ?? payloadParams?.platformHub ?? null,
    postId: actionParams?.postId ?? payloadParams?.postId ?? null,
  };

  if (!merged.scope && !merged.postId) return null;
  // Wider community is public and browser-owned for every persona, including
  // Explorers without an internal Hub shell. Never route it through team context.
  if (merged.scope === 'platform') {
    try { return publicHubNativeRoute(merged.platformHub, merged.postId); }
    catch { return null; }
  }

  const roleSlug = normalizeRoleSlug(userRole);
  const permittedShell = activeShell(persona, adminCan, 'hub');
  // Internal pharmacy, organization and group hubs keep their current native scope.
  const baseRoute = permittedShell && ROLE_HUB_ROUTE_MAP[permittedShell]
    ? ROLE_HUB_ROUTE_MAP[permittedShell]
    : roleSlug ? ROLE_HUB_ROUTE_MAP[roleSlug] : null;
  if (!baseRoute) return null;

  const params = new URLSearchParams();
  if (merged.scope) params.set('scope', String(merged.scope));
  if (merged.pharmacyId != null) params.set('pharmacy_id', String(merged.pharmacyId));
  if (merged.organizationId != null) params.set('organization_id', String(merged.organizationId));
  if (merged.groupId != null) params.set('group_id', String(merged.groupId));
  if (merged.platformHub) params.set('platform_hub', String(merged.platformHub));
  if (merged.postId != null) params.set('post', String(merged.postId));

  const query = params.toString();
  return query ? `${baseRoute}?${query}` : baseRoute;
};

export const resolveMembershipNotificationRoute = ({
  actionUrl,
  payload,
  userRole,
  persona,
  adminCan,
}: ResolveRouteInput): string | null => {
  const roleSlug = normalizeRoleSlug(userRole);
  const parsed = parseMembershipFromActionUrl(actionUrl) ?? parseMembershipFromPayload(payload);
  if (!parsed) return null;
  const targetRole = activeShell(persona, adminCan, 'membership') ?? roleSlug;
  if (!targetRole) return null;

  if (targetRole === 'pharmacist' || targetRole === 'otherstaff') {
    return ROLE_MEMBERSHIP_ROUTE_MAP[targetRole];
  }

  const pharmacyId = parsed.pharmacyId ?? payload?.pharmacy_id ?? payload?.pharmacyId ?? null;
  if (['owner', 'organization', 'admin'].includes(targetRole) && pharmacyId != null) {
    return `/${targetRole}/pharmacies/${pharmacyId}`;
  }

  return ROLE_MEMBERSHIP_ROUTE_MAP[targetRole] ?? null;
};
