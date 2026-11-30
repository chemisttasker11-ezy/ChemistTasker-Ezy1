/** Shared-link navigation follows the current target pharmacy's authority. */
import { getAdminPersonaAssignments, getOwnedPharmacyIds, hasAdminCapability, hasOrganizationAccess, type AuthorityUser } from '../../policy/accessPolicy';

export type SharedShiftPersona = 'owner' | 'organization' | 'admin' | 'pharmacist' | 'otherstaff' | 'explorer';
export type SharedShiftManagementPersona = 'owner' | 'organization' | 'admin';
export interface SharedShiftManagementContext { pharmacyId: number; persona: SharedShiftManagementPersona }
export interface SharedShiftDestination { shiftId: number; persona: SharedShiftPersona; pharmacyId?: number; adminAssignmentId?: number }
const positiveId = (value: unknown): number | null => {
  const id = typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** Only the authenticated server projection can provide a manager context. */
export function sharedShiftManagementContext(shift: unknown): SharedShiftManagementContext | null {
  if (!shift || typeof shift !== 'object') return null;
  const row = shift as Record<string, any>;
  const context = row.management_context ?? row.managementContext;
  if (!context || typeof context !== 'object') return null;
  const pharmacyId = positiveId(context.pharmacy_id ?? context.pharmacyId);
  return pharmacyId && ['owner', 'organization', 'admin'].includes(context.persona)
    ? { pharmacyId, persona: context.persona } : null;
}

export function resolveSharedShiftDestination(input: {
  user?: AuthorityUser | null;
  shiftId: number | string;
  targetPharmacyId?: number | null;
  /** Fresh case/share response grants management of this exact target. */
  canManageShift?: boolean;
  managementPersona?: SharedShiftManagementPersona | null;
}): SharedShiftDestination | null {
  const { user } = input;
  const shiftId = positiveId(input.shiftId);
  if (!user || !shiftId) return null;
  const role = String(user.role || '').toUpperCase();
  const worker = ({ PHARMACIST: 'pharmacist', OTHER_STAFF: 'otherstaff', EXPLORER: 'explorer' } as Record<string, SharedShiftPersona>)[role];
  const pharmacyId = positiveId(input.targetPharmacyId);
  if (input.canManageShift === true && pharmacyId && role !== 'EXPLORER') {
    const currentUser = { ...user, admin_assignments: (user.admin_assignments || []).filter(row => {
      const state = row as typeof row & { is_active?: boolean; isActive?: boolean; status?: string };
      return state.is_active !== false && state.isActive !== false && (!state.status || state.status === 'ACCEPTED');
    }) };
    const assignment = getAdminPersonaAssignments(currentUser).find(row => row.pharmacy_id === pharmacyId &&
      row.capabilities.includes('MANAGE_ROSTER') && positiveId(row.id));
    const requested = input.managementPersona;
    if ((requested === 'owner' && role === 'OWNER') || (!requested && getOwnedPharmacyIds(user).includes(pharmacyId))) {
      return { shiftId, persona: 'owner', pharmacyId };
    }
    if ((!requested || requested === 'admin') && assignment?.id) {
      return { shiftId, persona: 'admin', pharmacyId, adminAssignmentId: assignment.id };
    }
    if ((!requested || requested === 'organization') && hasOrganizationAccess(user) &&
        hasAdminCapability(user, 'MANAGE_ROSTER', { pharmacyId })) {
      return { shiftId, persona: 'organization', pharmacyId };
    }
    // A stale manager assignment must be refreshed before it selects a workspace.
  }
  return worker ? { shiftId, persona: worker } : null;
}

export function sharedShiftDestinationPath(destination: SharedShiftDestination, surface: 'web' | 'native'): string {
  const scope = destination.persona === 'admin' && surface === 'web'
    ? `admin/${destination.pharmacyId}` : destination.persona;
  return `${surface === 'web' ? '/dashboard' : ''}/${scope}/shifts/${destination.shiftId}`;
}
