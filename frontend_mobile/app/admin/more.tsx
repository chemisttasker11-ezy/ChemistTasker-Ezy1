import React, { useCallback } from 'react';
import { getOwnerDashboard } from '@chemisttasker/shared-core';
import { History } from 'lucide-react-native';
import { MoreScreen } from '@/components/shell';
import { SectionCard } from '@/components/ui';
import { useAdminWorkspace } from '@/context/AdminWorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { type DashboardPayload, usePersonaSwitch } from '@/roles/shared/dashboard/dashboardScope';
import { BlockNote } from '@/roles/shared/dashboard/ManagerHome';
import { RecentActivity } from '@/roles/shared/dashboard/RecentActivity';

/** Admin More: the shell groups plus the activity feed of the active pharmacy, which used to sit on Home. */
export default function AdminMore() {
  const { activePharmacyId: pharmacyId, isLoading } = useAdminWorkspace();
  const { hasCapability, user } = useAuth();
  const { openRoleWorkspace } = usePersonaSwitch(user?.role);
  const canRoster = Boolean(pharmacyId && hasCapability('MANAGE_ROSTER', pharmacyId));
  const canComms = canRoster || Boolean(pharmacyId && (hasCapability('MANAGE_STAFF', pharmacyId) || hasCapability('MANAGE_COMMUNICATIONS', pharmacyId)));
  const load = useCallback(
    async () => pharmacyId == null
      ? null
      : (await getOwnerDashboard({ workspace: 'internal', pharmacy_id: pharmacyId })) as DashboardPayload,
    [pharmacyId],
  );
  return (
    <MoreScreen>
      {!isLoading && (pharmacyId == null ? (
        <SectionCard title="Recent activity" icon={<History />} flush dense>
          <BlockNote
            dense
            text="No pharmacy is selected. Activity is shown separately for each pharmacy."
            action="Return to my workspace"
            onAction={openRoleWorkspace}
          />
        </SectionCard>
      ) : (
        <RecentActivity load={load} scopeKey={`admin:${user?.id}:${pharmacyId}`} persona="admin" canRoster={canRoster} canComms={canComms} />
      ))}
    </MoreScreen>
  );
}
