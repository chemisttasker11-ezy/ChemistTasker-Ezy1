import React from 'react';
import { Stack } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { getRoleHome } from '@/utils/mobilePersona';
import { RoleWorkspaceProvider, type RoleWorkspaceProps } from './WorkspaceSwitch';

/** Same workspace props the persona layouts pass, so root routes offer the same pharmacy choices. */
export function rootWorkspaceFor(role: string): RoleWorkspaceProps {
  const home = getRoleHome(role);
  if (home.startsWith('/organization/')) return { personaRole: role, scopeRole: 'ORGANIZATION', allOrganizationPharmacies: true };
  if (/^\/(owner|pharmacist|otherstaff)\//.test(home)) return { personaRole: role.toUpperCase(), scopeRole: role.toUpperCase() };
  return { personaRole: role };
}

/** Root attendance-review and roster routes sit outside the persona shell; keep their stack and add the pharmacy switch. */
export default function RootPharmacyLayout() {
  const { user } = useAuth();
  return (
    <RoleWorkspaceProvider {...rootWorkspaceFor(String(user?.role || ''))}>
      <Stack screenOptions={{ headerShown: false, gestureEnabled: true, animation: 'slide_from_right' }} />
    </RoleWorkspaceProvider>
  );
}
