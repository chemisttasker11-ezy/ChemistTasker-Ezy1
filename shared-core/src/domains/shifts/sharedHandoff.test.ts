import { expect, it } from 'vitest';
import { resolveSharedShiftDestination, sharedShiftDestinationPath, sharedShiftManagementContext } from './sharedHandoff';

const admin = { id: 10, pharmacy_id: 42, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] };
it.each(['OWNER', 'ORG_ADMIN', 'PHARMACY_MANAGER'])('unrelated %s keeps the shared view instead of selecting a role dashboard', role => {
  expect(resolveSharedShiftDestination({ user: { role }, shiftId: 8 })).toBeNull();
  expect(resolveSharedShiftDestination({ user: { role }, shiftId: 8, targetPharmacyId: 42, canManageShift: false })).toBeNull();
});
it('a current owner context opens that shift and a cancellation proof requires current target ownership', () => {
  const user = { role: 'OWNER', memberships: [{ pharmacy_id: 42, role: 'OWNER' }] };
  const destination = resolveSharedShiftDestination({ user, shiftId: 8, targetPharmacyId: 42, canManageShift: true });
  expect(destination).toEqual({ persona: 'owner', pharmacyId: 42, shiftId: 8 });
  expect(sharedShiftDestinationPath(destination!, 'web')).toBe('/dashboard/owner/shifts/8');
  expect(resolveSharedShiftDestination({ user, shiftId: 8, targetPharmacyId: 91, canManageShift: true })).toBeNull();
});
it('delegated management chooses the target assignment, not the first different pharmacy', () => {
  const user = { role: 'PHARMACY_MANAGER', admin_assignments: [{ ...admin, id: 20, pharmacy_id: 91 }, admin] };
  const destination = resolveSharedShiftDestination({ user, shiftId: 8, targetPharmacyId: 42, canManageShift: true, managementPersona: 'admin' });
  expect(destination).toEqual({ persona: 'admin', pharmacyId: 42, shiftId: 8, adminAssignmentId: 10 });
  expect(sharedShiftDestinationPath(destination!, 'web')).toBe('/dashboard/admin/42/shifts/8');
  expect(sharedShiftDestinationPath(destination!, 'native')).toBe('/admin/shifts/8');
});
it('a revoked, unrelated or non-roster admin assignment never supplies a manager route', () => {
  for (const assignment of [{ ...admin, is_active: false }, { ...admin, pharmacy_id: 91 }, { ...admin, capabilities: ['MANAGE_COMMS'] }, { ...admin, status: 'PENDING' }]) {
    expect(resolveSharedShiftDestination({ user: { role: 'PHARMACY_MANAGER', admin_assignments: [assignment] }, shiftId: 8,
      targetPharmacyId: 42, canManageShift: true, managementPersona: 'admin' })).toBeNull();
  }
});
it('organization destination requires target-scoped current roster authority', () => {
  const user = { role: 'ORG_ADMIN', memberships: [{ organization_id: 1, role: 'ORG_ADMIN', capabilities: ['MANAGE_ROSTER'], organization_pharmacies: [{ id: 42 }] }] };
  expect(resolveSharedShiftDestination({ user, shiftId: 8, targetPharmacyId: 42, canManageShift: true, managementPersona: 'organization' })?.persona).toBe('organization');
  expect(resolveSharedShiftDestination({ user, shiftId: 8, targetPharmacyId: 91, canManageShift: true, managementPersona: 'organization' })).toBeNull();
});
it('workers use their personal route and legacy Explorer administrator data never changes it', () => {
  for (const [role, persona] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff'], ['EXPLORER', 'explorer']]) {
    expect(resolveSharedShiftDestination({ user: { role }, shiftId: 8 })).toEqual({ shiftId: 8, persona });
  }
  expect(resolveSharedShiftDestination({ user: { role: 'EXPLORER', admin_assignments: [admin] }, shiftId: 8,
    targetPharmacyId: 42, canManageShift: true, managementPersona: 'admin' })).toEqual({ shiftId: 8, persona: 'explorer' });
});
it('manager metadata parses only safe positive target ids and known server personas', () => {
  expect(sharedShiftManagementContext({ management_context: { pharmacy_id: 42, persona: 'admin' } })).toEqual({ pharmacyId: 42, persona: 'admin' });
  expect(sharedShiftManagementContext({ managementContext: { pharmacyId: 42, persona: 'owner' } })).toEqual({ pharmacyId: 42, persona: 'owner' });
  for (const context of [null, { pharmacy_id: -1, persona: 'owner' }, { pharmacy_id: '../91', persona: 'admin' }, { pharmacy_id: 42, persona: 'superuser' }]) {
    expect(sharedShiftManagementContext({ management_context: context })).toBeNull();
  }
  expect(resolveSharedShiftDestination({ user: { role: 'PHARMACIST' }, shiftId: '../8' })).toBeNull();
});
