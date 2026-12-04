import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getAdminPersonaAssignments,
  hasOrganizationAccess as sharedHasOrganizationAccess,
  resolveAdminPersonaAssignmentId,
  resolvePersonaSelection,
  type AuthorityUser,
  type NormalizedAdminAssignment,
} from '@chemisttasker/shared-core';

export type MobileAdminAssignment = NormalizedAdminAssignment;

const PERSONA_KEY_PREFIX = 'ct-active-persona';

function storageKey(user: AuthorityUser | null | undefined) {
  const id = String(user?.id ?? '');
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? `${PERSONA_KEY_PREFIX}:${id}` : null;
}

async function rememberPersona(user: AuthorityUser | null | undefined, selection: string) {
  const key = storageKey(user);
  if (!key) return;
  try {
    await AsyncStorage.setItem(key, selection);
  } catch {
    // Routing must remain usable even if persistence is unavailable.
  }
}

export function hasOrganizationAccess(user: AuthorityUser | null | undefined) {
  if (!user) return false;
  const memberships = user.memberships?.filter(membership => membership && membership.is_active !== false &&
    membership.isActive !== false && (!membership.status || String(membership.status).toUpperCase() === 'ACCEPTED'));
  return sharedHasOrganizationAccess({ ...user, memberships });
}

export function getAdminAssignments(user: AuthorityUser | null | undefined): MobileAdminAssignment[] {
  // Mobile admin workspaces, like web, expose only delegated admin personas.
  // OWNER-level assignments remain authority records handled by owner routes.
  return getAdminPersonaAssignments(user);
}

export function getAssignmentId(assignment?: MobileAdminAssignment | null) {
  const raw = assignment?.id;
  return raw == null ? null : Number(raw);
}

export function getAssignmentPharmacyId(assignment?: MobileAdminAssignment | null) {
  const value = Number(assignment?.pharmacy_id);
  return Number.isFinite(value) ? value : null;
}

export function getAssignmentPharmacyName(assignment?: MobileAdminAssignment | null) {
  const pharmacyId = getAssignmentPharmacyId(assignment);
  return assignment?.pharmacy_name ?? (pharmacyId ? `Pharmacy #${pharmacyId}` : 'Admin pharmacy');
}

export function getRoleHome(role?: string | null) {
  switch (String(role || '').toUpperCase()) {
    case 'OWNER':
      return '/owner/dashboard';
    case 'PHARMACIST':
      return '/pharmacist/dashboard';
    case 'OTHER_STAFF':
      return '/otherstaff/dashboard';
    case 'EXPLORER':
      return '/explorer/dashboard';
    case 'ORGANIZATION':
    case 'ORG_ADMIN':
    case 'ORG_OWNER':
    case 'ORG_STAFF':
    case 'CHIEF_ADMIN':
    case 'REGION_ADMIN':
      return '/organization/dashboard';
    case 'PHARMACY_MANAGER':
      return '/admin-invitations';
    default:
      return '/login';
  }
}

export async function readPersonaSelection(user: AuthorityUser | null | undefined) {
  const key = storageKey(user);
  if (!key) return null;
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function selectRolePersona(user: AuthorityUser | null | undefined) {
  const role = String(user?.role || '').toUpperCase();
  await rememberPersona(user, `ROLE:${role}`);
  return getRoleHome(role);
}

export async function selectOrganizationPersona(user: AuthorityUser | null | undefined) {
  if (!hasOrganizationAccess(user)) return null;
  await rememberPersona(user, 'ORGANIZATION');
  return '/organization/dashboard';
}

export async function selectAdminPersona(user: AuthorityUser | null | undefined, assignmentId?: number | null) {
  const assignments = getAdminAssignments(user);
  const resolvedId = assignmentId != null
    ? Number(assignmentId)
    : resolveAdminPersonaAssignmentId(user);
  const selected = resolvedId != null
    ? assignments.find((assignment) => getAssignmentId(assignment) === resolvedId)
    : null;
  const id = getAssignmentId(selected);
  if (!selected || id == null) return null;
  await rememberPersona(user, `ADMIN:${id}`);
  return selected;
}

export async function getSelectedAdminAssignment(user: AuthorityUser | null | undefined) {
  const assignments = getAdminAssignments(user);
  if (!assignments.length) return null;

  const stored = await readPersonaSelection(user);
  const selection = resolvePersonaSelection(user, stored);
  if (selection.mode === 'admin' && selection.assignmentId != null) {
    return assignments.find((assignment) => getAssignmentId(assignment) === selection.assignmentId) ?? assignments[0] ?? null;
  }
  return null;
}

export async function resolveWorkspacePersona(user: AuthorityUser | null | undefined) {
  const role = String(user?.role || '').toUpperCase();
  const stored = await readPersonaSelection(user);
  if (stored === 'ORGANIZATION' && hasOrganizationAccess(user)) return stored;

  // The stored value selects a route, never grants authority. Validate the exact delegated assignment.
  const selection = resolvePersonaSelection(user, /^ADMIN:[1-9]\d*$/.test(stored ?? '') ? stored : null);
  if (selection.mode === 'admin' && selection.assignmentId != null) return `ADMIN:${selection.assignmentId}`;

  return getRoleHome(role) === '/login' && hasOrganizationAccess(user) ? 'ORGANIZATION' : `ROLE:${role}`;
}

export async function resolveInitialWorkspace(user: AuthorityUser | null | undefined) {
  const selection = await resolveWorkspacePersona(user);
  if (selection === 'ORGANIZATION') return '/organization/dashboard';
  if (selection.startsWith('ADMIN:')) return '/admin';
  return getRoleHome(user?.role);
}
