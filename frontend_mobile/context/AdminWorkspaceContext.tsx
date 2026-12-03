import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useWorkspace } from './WorkspaceContext';
import { getSessionGeneration } from '@/utils/authSession';
import {
  getAdminAssignments,
  getAssignmentId,
  getAssignmentPharmacyId,
  getAssignmentPharmacyName,
  getSelectedAdminAssignment,
  readPersonaSelection,
  selectAdminPersona,
  type MobileAdminAssignment,
} from '@/utils/mobilePersona';

type AdminWorkspaceContextValue = {
  assignments: MobileAdminAssignment[];
  activeAssignment: MobileAdminAssignment | null;
  activePharmacyId: number | null;
  activePharmacyName: string;
  selectAssignment: (assignmentId: number) => Promise<void>;
  isLoading: boolean;
};

const AdminWorkspaceContext = createContext<AdminWorkspaceContextValue | null>(null);

export function AdminWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { reloadWorkspace, setSelectedPharmacyId, setSelectedPharmacyName } = useWorkspace();
  const assignments = useMemo(() => getAdminAssignments(user), [user]);
  const [activeAssignmentId, setActiveAssignmentId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const hydratedScope = useRef<{ identity: string; key: string } | null>(null);
  const identityKey = JSON.stringify([
    user?.id ?? user?.email ?? user?.username ?? null,
    user?.role ?? null,
  ]);
  const scopeKey = JSON.stringify([identityKey, assignments]);
  const renderedGeneration = getSessionGeneration();
  const currentScope = useRef(scopeKey);
  currentScope.current = scopeKey;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    // A profile refresh must not re-enter Admin while the user is leaving it.
    if (hydratedScope.current?.key === scopeKey) {
      setIsLoading(false);
      return;
    }
    let active = true;
    const current = () => active && renderedGeneration === getSessionGeneration();
    if (hydratedScope.current) hydratedScope.current.key = "";
    setIsLoading(true);
    void getSelectedAdminAssignment(user)
      .then(async (storedAssignment) => {
        if (!current()) return;
        if (hydratedScope.current?.identity === identityKey) {
          const stored = await readPersonaSelection(user);
          if (stored === 'ORGANIZATION' || stored?.startsWith('ROLE:')) return;
        }
        if (!current()) return;
        const assignment = await selectAdminPersona(user, getAssignmentId(storedAssignment));
        if (!current()) return;
        setActiveAssignmentId(getAssignmentId(assignment));
        await reloadWorkspace();
        if (!current()) return;
        const pharmacyId = getAssignmentPharmacyId(assignment);
        const pharmacyName = assignment ? getAssignmentPharmacyName(assignment) : null;
        await setSelectedPharmacyId(pharmacyId);
        await setSelectedPharmacyName(pharmacyName);
        if (current()) hydratedScope.current = { identity: identityKey, key: scopeKey };
      })
      .finally(() => {
        if (current()) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [identityKey, scopeKey, renderedGeneration, assignments, reloadWorkspace, setSelectedPharmacyId, setSelectedPharmacyName, user]);

  const activeAssignment = useMemo(
    () => activeAssignmentId == null
      ? null
      : assignments.find((assignment) => getAssignmentId(assignment) === activeAssignmentId) ?? null,
    [activeAssignmentId, assignments],
  );

  const selectAssignment = useCallback(async (assignmentId: number) => {
    const current = () => mounted.current && scopeKey === currentScope.current && renderedGeneration === getSessionGeneration();
    if (!current()) return;
    const selected = await selectAdminPersona(user, assignmentId);
    if (!selected || !current()) return;
    setActiveAssignmentId(getAssignmentId(selected));
    await reloadWorkspace();
    if (!current()) return;
    await setSelectedPharmacyId(getAssignmentPharmacyId(selected));
    if (!current()) return;
    await setSelectedPharmacyName(getAssignmentPharmacyName(selected));
  }, [renderedGeneration, reloadWorkspace, scopeKey, setSelectedPharmacyId, setSelectedPharmacyName, user]);

  const value = useMemo<AdminWorkspaceContextValue>(() => ({
    assignments,
    activeAssignment,
    activePharmacyId: getAssignmentPharmacyId(activeAssignment),
    activePharmacyName: getAssignmentPharmacyName(activeAssignment),
    selectAssignment,
    isLoading,
  }), [activeAssignment, assignments, isLoading, selectAssignment]);

  return <AdminWorkspaceContext.Provider value={value}>{children}</AdminWorkspaceContext.Provider>;
}

/** The admin workspace inside the /admin shell, null elsewhere (for hooks every persona shares). */
export function useOptionalAdminWorkspace() {
  return useContext(AdminWorkspaceContext);
}

/**
 * The admin capability check on the active admin pharmacy, for notification routes: the /admin shell's assignment,
 * else the pharmacy AdminWorkspaceProvider copied to the workspace (read only while the active shell is /admin).
 */
export function useAdminCan() {
  const { hasCapability } = useAuth();
  const { selectedPharmacyId } = useWorkspace();
  const pharmacyId = useOptionalAdminWorkspace()?.activePharmacyId ?? selectedPharmacyId;
  return useCallback(
    (capability: string) => Boolean(pharmacyId && hasCapability(capability, pharmacyId)),
    [hasCapability, pharmacyId],
  );
}

export function useAdminWorkspace() {
  const context = useContext(AdminWorkspaceContext);
  if (!context) {
    throw new Error('useAdminWorkspace must be used within AdminWorkspaceProvider');
  }
  return context;
}
