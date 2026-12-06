import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useWorkspace } from "../../contexts/WorkspaceContext";
import { addDashboardScopeParams, isCancellationInvoiceRoute } from "../dashboardRouteScope";
import { fetchAccessibleOrganizationPharmacies, getOnboardingDetail, getOrganizationMembership, hasFavoriteStaffMembership, hasOrganizationAccess, hasVerifiedWorkerProfile, isAdminPersonaAssignment, isInternalPharmacyMembership, fetchPharmaciesService } from "@chemisttasker/shared-core";
import { collectPharmacies, type PharmacyOption } from "./shellModel";
import { getSessionGeneration, watchSession } from "../../../landing_next/shared/browser-session";

type WorkerVerification = "pending" | "allowed" | "denied" | "unavailable";
const workerScopeParams = ["workspace", "pharmacy_id", "pharmacy", "pharmacyId", "view"];
const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

export function workerShiftWorkspaceHref(base: string, section: "public" | "community", search: URLSearchParams, pharmacyId?: number | null) {
  const next = new URLSearchParams(search);
  for (const key of workerScopeParams) next.delete(key);
  next.set("workspace", section === "public" ? "platform" : "internal");
  if (section === "community" && pharmacyId != null) next.set("pharmacy_id", String(pharmacyId));
  return `${base}/${section}?${next}`;
}

function workerVerificationFromProfile(profile: any): WorkerVerification {
  if (hasVerifiedWorkerProfile(profile)) return "allowed";
  // The worker onboarding endpoint gives an explicit boolean. An empty or
  // malformed response is unavailable, not proof that work is restricted.
  const flags = [profile?.verified, profile?.ahpra_verified, profile?.data?.verified, profile?.data?.ahpra_verified]
    .filter(value => value != null);
  return flags.length && flags.every(value => value === false || value === 0 || value === "false" || value === "0")
    ? "denied" : "unavailable";
}

export function useDashboardWorkspaceScope(forceAdminScope: boolean) {
  const {
    user,
    activePersona,
    adminAssignments,
    activeAdminPharmacyId,
    isAdminUser,
    selectRolePersona,
    selectAdminPersona,
    setActivePersona,
  } = useAuth();
  const {
    workspace,
    setWorkspace,
    canUseInternal,
    selectedPharmacyId: workspaceSelectedPharmacyId,
    setSelectedPharmacyId: setWorkspacePharmacyId,
  } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const retainsInvoiceMode = isCancellationInvoiceRoute(location.pathname);
  const navigationScope = JSON.stringify([location.key, location.pathname, location.search]);
  const navigationScopeRef = useRef(navigationScope);
  navigationScopeRef.current = navigationScope;
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<number | null>(activeAdminPharmacyId ?? workspaceSelectedPharmacyId ?? null);
  const [mountedSession] = useState(getSessionGeneration);
  const [sessionInvalidated, setSessionInvalidated] = useState(false);
  const sessionIsCurrent = !sessionInvalidated && getSessionGeneration() === mountedSession;
  const [workerVerification, setWorkerVerification] = useState<{ scope: object; status: WorkerVerification } | null>(null);
  const [workerVerificationAttempt, setWorkerVerificationAttempt] = useState(0);
  const retryWorkerVerification = () => setWorkerVerificationAttempt(attempt => attempt + 1);
  useEffect(() => watchSession(() => {
    if (getSessionGeneration() !== mountedSession) setSessionInvalidated(true);
  }), [mountedSession]);

  const workerMatch = useMatch("/dashboard/:role/shifts/:section?");
  const routeWorker = workerMatch?.params.role?.toLowerCase();
  const section = workerMatch ? workerMatch.params.section?.toLowerCase() ?? "index" : null;
  const workerShiftRoute = (routeWorker === "pharmacist" || routeWorker === "otherstaff")
    && (section === "public" || section === "community" || section === "index") ? routeWorker : null;
  const workerShiftBase = workerShiftRoute ? `/dashboard/${workerShiftRoute}/shifts` : null;
  const routeMatchesWorker = workerShiftRoute !== null && workerShiftRoute ===
    (user?.role === "PHARMACIST" ? "pharmacist" : user?.role === "OTHER_STAFF" ? "otherstaff" : null);
  const workspaceParams = searchParams.getAll("workspace");
  const siteGroups = workerScopeParams.slice(1, 4).map(key => searchParams.getAll(key));
  const siteParams = siteGroups.flat();
  const siteParam = siteParams.length > 0 && new Set(siteParams).size === 1 && siteGroups.every(group => group.length < 2)
    && /^[1-9]\d*$/.test(siteParams[0]) ? Number(siteParams[0]) : null;
  const requestedMode = workspaceParams[0];
  const malformedWorkerLink = Boolean(workerShiftRoute && (
    workspaceParams.length > 1 || (requestedMode !== undefined && !["platform", "internal"].includes(requestedMode))
    || (siteParams.length > 0 && !Number.isSafeInteger(siteParam))
    || (section === "public" && (requestedMode === "internal" || siteParams.length > 0))
    || (requestedMode === "platform" && (section === "community" || siteParams.length > 0))
  ));
  const [otherStaffRoleType, setOtherStaffRoleType] = useState<string | null>(() => {
    return (user as any)?.other_staff_profile?.role_type ?? (user as any)?.otherStaffProfile?.roleType ?? null;
  });

  const [organizationPharmacies, setOrganizationPharmacies] = useState<PharmacyOption[]>([]);
  const [authorizedOwnerPharmacies, setAuthorizedOwnerPharmacies] = useState<PharmacyOption[] | null>(null);
  const organizationId = getOrganizationMembership(user)?.organization_id;
  useEffect(() => {
    if (!organizationId || workerShiftRoute) {
      setOrganizationPharmacies([]);
      return;
    }
    let active = true;
    setOrganizationPharmacies([]);
    fetchAccessibleOrganizationPharmacies(organizationId)
      .then((items) => { if (active) setOrganizationPharmacies(items); })
      .catch(() => { if (active) setOrganizationPharmacies([]); });
    return () => { active = false; };
  }, [organizationId, workerShiftRoute]);
  // The pharmacy API is the source of truth for accessible locations. OWNER admin rows are
  // a subset of that list on some older accounts and must not silently hide legitimate locations.
  useEffect(() => {
    if (String(user?.role || "").toUpperCase() !== "OWNER") {
      setAuthorizedOwnerPharmacies(null);
      return;
    }
    let active = true;
    setAuthorizedOwnerPharmacies(null);
    fetchPharmaciesService({})
      .then((items) => {
        if (!active) return;
        setAuthorizedOwnerPharmacies((items || [])
          .map((item: any) => ({ id: Number(item.id), name: String(item.name || "").trim() }))
          .filter((item) => Number.isFinite(item.id) && item.id > 0 && Boolean(item.name)));
      })
      .catch(() => { if (active) setAuthorizedOwnerPharmacies(null); });
    return () => { active = false; };
  }, [user?.id, user?.role]);

  const ownedPharmacyIds = useMemo(() => {
    const ids = new Set<number>();
    const add = (id: unknown) => { const number = Number(id); if (Number.isFinite(number) && number > 0) ids.add(number); };
    (user?.memberships ?? []).forEach((membership: any) => {
      if (["OWNER", "PHARMACY_OWNER"].includes(String(membership?.role || "").toUpperCase()) || membership?.is_pharmacy_owner === true) {
        add(membership.pharmacy_id ?? membership.pharmacyId ?? membership.pharmacy?.id);
      }
    });
    adminAssignments.filter((assignment) => String(assignment.admin_level || "").toUpperCase() === "OWNER")
      .forEach((assignment) => add(assignment.pharmacy_id));
    for (const key of ["owned_pharmacies", "owner_pharmacies"]) {
      const list = (user as any)?.[key];
      if (Array.isArray(list)) list.forEach((item: any) => add(item?.id));
    }
    return ids;
  }, [user, adminAssignments]);

  const pharmacies = useMemo(() => {
    const byId = new Map(collectPharmacies(user, adminAssignments).map((item) => [item.id, item]));
    organizationPharmacies.forEach((item) => byId.set(item.id, { ...item, helper: "Organization pharmacy" }));
    // The server-authorised list includes all owned and delegated pharmacies. Keep delegated
    // assignments visible but route their selection through the existing Admin persona.
    if (String(user?.role || "").toUpperCase() === "OWNER" && authorizedOwnerPharmacies !== null) {
      const authorised = new Set(authorizedOwnerPharmacies.map((item) => item.id));
      return authorizedOwnerPharmacies.map((item) => ({
        ...item,
        helper: ownedPharmacyIds.has(item.id) ? "Owner" :
          adminAssignments.some((assignment) => Number(assignment.pharmacy_id) === item.id && isAdminPersonaAssignment(assignment))
            ? "Admin access" : byId.get(item.id)?.helper ?? "Accessible pharmacy",
      })).filter((item) => authorised.has(item.id)).sort((a, b) => a.name.localeCompare(b.name));
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [user, adminAssignments, organizationPharmacies, authorizedOwnerPharmacies, ownedPharmacyIds]);
  const isOrgUser = hasOrganizationAccess(user);
  const isOwner = String(user?.role || "").toUpperCase() === "OWNER";
  const isWorker = ["PHARMACIST", "OTHER_STAFF"].includes(String(user?.role || "").toUpperCase());
  // Owners and explorers can also hold a delegated admin assignment at another pharmacy; they switch the same way.
  const hasOwnPersona = isWorker || ["OWNER", "EXPLORER"].includes(String(user?.role || "").toUpperCase());
  const delegatedAdminAssignments = useMemo(
    () => adminAssignments.filter((assignment) => isAdminPersonaAssignment(assignment)),
    [adminAssignments],
  );
  const isFavoriteStaff = useMemo(() => hasFavoriteStaffMembership(user), [user]);
  const workerVerificationScope = useMemo(() => ({}), [user, activePersona, activeAdminPharmacyId, mountedSession, workerVerificationAttempt]);
  const workerVerificationScopeRef = useRef(workerVerificationScope);
  workerVerificationScopeRef.current = workerVerificationScope;
  const workerVerificationStatus = workerVerification?.scope === workerVerificationScope ? workerVerification.status : "pending";
  const platformWorker = isWorker && user?.id != null && activePersona !== "admin" && !forceAdminScope;
  const canUsePlatformWorkspace = platformWorker && sessionIsCurrent && (workerVerificationStatus === "allowed" || isFavoriteStaff);
  const hidePharmacyScope = forceAdminScope || activePersona === "admin";
  // A role selection may land before the lazy delegated layout mounts. The
  // departing personal shell still holds the personal workspace provider.
  const waitingForDelegatedLayout = !forceAdminScope && activePersona === "admin";
  const showPharmacySelector = !hidePharmacyScope && (isOwner || isOrgUser || isWorker) && (pharmacies.length > 0 || canUsePlatformWorkspace);
  const selectedPharmacy = pharmacies.find((item) => item.id === selectedPharmacyId) ?? null;
  const communityPharmacies = useMemo(() => {
    const memberSites = new Set((user?.memberships ?? []).filter(isInternalPharmacyMembership)
      .map((membership: any) => Number(membership.pharmacy_id ?? membership.pharmacyId ?? membership.pharmacy?.id)));
    return pharmacies.filter(pharmacy => memberSites.has(pharmacy.id));
  }, [user, pharmacies]);
  const eligibleSite = (id: number | null | undefined) => id != null && communityPharmacies.some(site => site.id === id) ? id : null;
  const workerOverviewPath = user?.role === "PHARMACIST" ? "/dashboard/pharmacist/overview"
    : user?.role === "OTHER_STAFF" ? "/dashboard/otherstaff/overview" : null;
  // The explicit, eligible staff route already owns the scope. On cold
  // entry the old default Platform render must not clear its selection.
  const ownsWorkerOverviewScope = platformWorker && sessionIsCurrent
    && location.pathname.replace(/\/$/, "") === workerOverviewPath
    && workspaceParams.length === 1 && requestedMode === "internal"
    && siteParams.length === 1 && Number.isSafeInteger(siteParam) && eligibleSite(siteParam) !== null;
  // Community without a site is a real server-scoped aggregate, not a blank
  // selection to fill: eligible chain, region and organisation shifts may be
  // posted at a different pharmacy from the worker's own membership.
  const communityPharmacy = siteParam != null ? eligibleSite(siteParam)
    : section === "index" && requestedMode == null && workspace === "internal"
      ? eligibleSite(workspaceSelectedPharmacyId) : null;
  const requestedCommunitySiteUnavailable = siteParam !== null && communityPharmacy === null;
  useEffect(() => {
    if (!user || !platformWorker || !sessionIsCurrent || malformedWorkerLink || (workerShiftRoute && !routeMatchesWorker)) return;
    let cancelled = false;
    const isCurrent = () => !cancelled && workerVerificationScopeRef.current === workerVerificationScope
      && getSessionGeneration() === mountedSession;
    const roleKey = String(user.role).toUpperCase() === "PHARMACIST" ? "pharmacist" : "other_staff";

    if (!isCurrent()) return;
    getOnboardingDetail(roleKey)
      .then((onboarding: any) => {
        if (!isCurrent()) return;
        setWorkerVerification({ scope: workerVerificationScope, status: workerVerificationFromProfile(onboarding) });
        if (roleKey === "other_staff") {
          const roleType = onboarding?.role_type ?? onboarding?.data?.role_type ?? null;
          setOtherStaffRoleType(roleType);
        }
      })
      .catch(() => {
        if (isCurrent()) setWorkerVerification({ scope: workerVerificationScope, status: "unavailable" });
      });

    return () => {
      cancelled = true;
    };
  }, [user, platformWorker, sessionIsCurrent, mountedSession, workerVerificationScope, malformedWorkerLink, workerShiftRoute, routeMatchesWorker]);

  const requestsCommunity = section === "community" || (section === "index" && (
    requestedMode === "internal" || siteParam != null || (!requestedMode && workspace === "internal")
    || (!requestedMode && !canUsePlatformWorkspace && workerVerificationStatus === "denied" && online() && communityPharmacies.length > 0)
  ));
  const communityHref = workerShiftBase && !requestedCommunitySiteUnavailable
    ? workerShiftWorkspaceHref(workerShiftBase, "community", searchParams, communityPharmacy) : null;
  const internalReady = section === "community" && workspace === "internal" && communityPharmacy === workspaceSelectedPharmacyId
    && siteParam === communityPharmacy && requestedMode === "internal"
    && (communityPharmacy === null ? siteParams.length === 0 : siteParams.length === 1 && searchParams.has("pharmacy_id"));
  const publicLinkState = !workerShiftRoute ? "other" : !sessionIsCurrent ? "session" : malformedWorkerLink ? "invalid"
    : !platformWorker || !routeMatchesWorker ? "denied"
    : requestsCommunity ? (!communityPharmacies.length ? "no-community" : !communityHref ? "choose-community" : internalReady ? "ready" : "checking-community")
    : canUsePlatformWorkspace ? (workspace === "platform" && section === "public" ? "ready" : "checking")
    : workerVerificationStatus === "pending" ? "checking" : workerVerificationStatus;

  useEffect(() => {
    if (!workerShiftBase || !platformWorker || !sessionIsCurrent || malformedWorkerLink || !routeMatchesWorker
        || getSessionGeneration() !== mountedSession || navigationScopeRef.current !== navigationScope) return;
    if (requestsCommunity) {
      if (!communityPharmacies.length || !communityHref || internalReady) return;
      if (workspace !== "internal") setWorkspace("internal");
      setSelectedPharmacyId(communityPharmacy);
      if (workspaceSelectedPharmacyId !== communityPharmacy) setWorkspacePharmacyId(communityPharmacy);
      if (location.pathname + location.search !== communityHref) navigate(communityHref + location.hash, { replace: true });
    } else if (canUsePlatformWorkspace) {
      if (workspace !== "platform") {
        setWorkspace("platform");
        setSelectedPharmacyId(null);
        setWorkspacePharmacyId(null);
      }
      if (section === "index") navigate(workerShiftWorkspaceHref(workerShiftBase, "public", searchParams) + location.hash, { replace: true });
    }
  }, [workerShiftBase, platformWorker, sessionIsCurrent, malformedWorkerLink, routeMatchesWorker, mountedSession, navigationScope, requestsCommunity, communityPharmacy,
    communityHref, communityPharmacies.length, internalReady, workspace, workspaceSelectedPharmacyId, setWorkspace, setWorkspacePharmacyId, navigate, location, canUsePlatformWorkspace, section, searchParams]);

  useEffect(() => {
    if (hidePharmacyScope || workerShiftRoute) return;
    const rawPharmacyId =
      searchParams.get("pharmacy_id") ??
      searchParams.get("pharmacy") ??
      searchParams.get("pharmacyId");
    const nextPharmacyId = Number(rawPharmacyId);
    if (Number.isFinite(nextPharmacyId) && pharmacies.some((pharmacy) => pharmacy.id === nextPharmacyId)) {
      setWorkspace("internal");
      setSelectedPharmacyId(nextPharmacyId);
      setWorkspacePharmacyId(nextPharmacyId);
    }
  }, [hidePharmacyScope, workerShiftRoute, pharmacies, searchParams, setWorkspace, setWorkspacePharmacyId]);

  useEffect(() => {
    if (ownsWorkerOverviewScope || hidePharmacyScope || workerShiftRoute || workspace === "platform") return;
    if (workspaceSelectedPharmacyId != null && workspaceSelectedPharmacyId !== selectedPharmacyId) {
      setSelectedPharmacyId(workspaceSelectedPharmacyId);
    }
  }, [ownsWorkerOverviewScope, hidePharmacyScope, workerShiftRoute, selectedPharmacyId, workspace, workspaceSelectedPharmacyId]);

  useEffect(() => {
    if (ownsWorkerOverviewScope || waitingForDelegatedLayout || canUsePlatformWorkspace || workspace !== "platform") return;
    if (workerShiftRoute || (platformWorker && (!sessionIsCurrent || workerVerificationStatus !== "denied" || !online()))) return;
    setWorkspace("internal");
    // Preserve an explicit requested scope while the authorised pharmacy list loads.
    // Django validates access; normalisation must not widen the request to all locations.
    const urlPharmacyId = Number(searchParams.get("pharmacy_id") ?? searchParams.get("pharmacy") ?? searchParams.get("pharmacyId"));
    const urlPharmacy = Number.isFinite(urlPharmacyId) && urlPharmacyId > 0 ? urlPharmacyId : null;
    const fallbackPharmacyId = urlPharmacy ?? (isOrgUser ? null : selectedPharmacyId ?? workspaceSelectedPharmacyId ?? pharmacies[0]?.id ?? null);
    setSelectedPharmacyId(fallbackPharmacyId);
    setWorkspacePharmacyId(fallbackPharmacyId);
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (!retainsInvoiceMode) nextParams.set("workspace", "internal");
      // Leave explicit values, including invalid or duplicate ones, for the page to validate.
      // Keep page-level params: roster/calendar/post-shift read `pharmacy`, the pharmacy page reads `pharmacyId`.
      if (!nextParams.has("pharmacy_id") && fallbackPharmacyId != null) {
        nextParams.set("pharmacy_id", String(fallbackPharmacyId));
      }
      return nextParams;
    }, { replace: true });
  }, [
    ownsWorkerOverviewScope,
    waitingForDelegatedLayout,
    canUsePlatformWorkspace,
    isOrgUser,
    pharmacies,
    searchParams,
    selectedPharmacyId,
    setSearchParams,
    setWorkspace,
    setWorkspacePharmacyId,
    workspace,
    workspaceSelectedPharmacyId,
    workerShiftRoute,
    platformWorker,
    sessionIsCurrent,
    workerVerificationStatus,
    retainsInvoiceMode,
  ]);

  useEffect(() => {
    if (ownsWorkerOverviewScope || waitingForDelegatedLayout || workerShiftRoute) return;
    if (hidePharmacyScope) {
      setSelectedPharmacyId(activeAdminPharmacyId ?? null);
      setWorkspacePharmacyId(activeAdminPharmacyId ?? null);
      return;
    }
    if (workspace === "platform") {
      setSelectedPharmacyId(null);
      setWorkspacePharmacyId(null);
      return;
    }
    if (!isOrgUser && selectedPharmacyId == null && pharmacies[0]) {
      setSelectedPharmacyId(pharmacies[0].id);
      setWorkspacePharmacyId(pharmacies[0].id);
    }
  }, [activeAdminPharmacyId, ownsWorkerOverviewScope, waitingForDelegatedLayout, workerShiftRoute, hidePharmacyScope, isOrgUser, pharmacies, selectedPharmacyId, setWorkspacePharmacyId, workspace]);

  const applyScopeToCurrentUrl = (pharmacyId: number | null) => {
    setSearchParams((current) => {
      const scoped = addDashboardScopeParams(`${location.pathname}?${current.toString()}`, pharmacyId);
      const [, query = ""] = scoped.split("?");
      const nextParams = new URLSearchParams(query);
      return nextParams.toString() === current.toString() ? current : nextParams;
    }, { replace: true });
  };

  const platformSelectionIsCurrent = () => canUsePlatformWorkspace && getSessionGeneration() === mountedSession
    && workerVerificationScopeRef.current === workerVerificationScope && navigationScopeRef.current === navigationScope;

  const openPlatformFromCommunity = () => {
    if (!platformSelectionIsCurrent() || !workerShiftBase || !routeMatchesWorker || section !== "community") return;
    // The destination shell sets Platform after the route changes. Clearing
    // the workspace on this denied route first can remount the old read.
    navigate(workerShiftWorkspaceHref(workerShiftBase, "public", new URLSearchParams()));
  };

  const handleSelectPlatform = () => {
    if (!platformSelectionIsCurrent()) return;
    setWorkspace("platform");
    setSelectedPharmacyId(null);
    setWorkspacePharmacyId(null);
    if (workerShiftBase && routeMatchesWorker) {
      navigate(workerShiftWorkspaceHref(workerShiftBase, "public", searchParams));
      return;
    }
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (!retainsInvoiceMode) nextParams.set("workspace", "platform");
      nextParams.delete("pharmacy_id");
      nextParams.delete("pharmacy");
      nextParams.delete("pharmacyId");
      nextParams.delete("view");
      return nextParams;
    }, { replace: true });
  };

  const openCommunity = (pharmacyId?: number) => {
    if (!workerShiftBase || !routeMatchesWorker || !platformWorker || !canUseInternal || getSessionGeneration() !== mountedSession
        || workerVerificationScopeRef.current !== workerVerificationScope || navigationScopeRef.current !== navigationScope) return;
    const chosen = pharmacyId !== undefined ? eligibleSite(pharmacyId) : null;
    if (pharmacyId !== undefined && chosen === null) return;
    navigate(workerShiftWorkspaceHref(workerShiftBase, "community", new URLSearchParams(), chosen), { replace: true });
  };
  const canOpenCommunity = routeMatchesWorker && platformWorker && canUseInternal && communityPharmacies.length > 0 && sessionIsCurrent;

  const handleSelectPharmacy = (id: number) => {
    if (!pharmacies.some((pharmacy) => pharmacy.id === id)) return;
    if (workerShiftRoute) { openCommunity(id); return; }
    // A delegated assignment has its own capability-gated Admin workspace. Do not
    // silently treat it as Owner authority when selecting from the combined list.
    if (isOwner && !ownedPharmacyIds.has(id)) {
      const assignment = delegatedAdminAssignments.find((row) => Number(row.pharmacy_id) === id && row.id != null);
      if (assignment?.id != null) {
        selectAdminPersona(assignment.id);
          navigate(`/dashboard/admin/${id}/overview`);
        return;
      }
    }
    setWorkspace("internal");
    setSelectedPharmacyId(id);
    setWorkspacePharmacyId(id);
    applyScopeToCurrentUrl(id);
  };

  const handleSelectAllOrganizationPharmacies = () => {
    setWorkspace("internal");
    setSelectedPharmacyId(null);
    setWorkspacePharmacyId(null);
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (!retainsInvoiceMode) nextParams.set("workspace", "internal");
      nextParams.delete("pharmacy_id");
      nextParams.delete("pharmacy");
      nextParams.delete("pharmacyId");
      nextParams.delete("view");
      return nextParams;
    }, { replace: true });
  };

  return { user, activePersona, isAdminUser, selectRolePersona, selectAdminPersona, setActivePersona, navigate, workspace, canUseInternal, selectedPharmacyId, pharmacies, isOrgUser, hasOwnPersona, delegatedAdminAssignments, canUsePlatformWorkspace, showPharmacySelector, selectedPharmacy, otherStaffRoleType, handleSelectPlatform, openPlatformFromCommunity, handleSelectPharmacy, handleSelectAllOrganizationPharmacies, publicLinkState, retryWorkerVerification, canOpenCommunity, openCommunity, communityPharmacies, workerShiftRoute,
    workerDashboardHref: user?.role === "PHARMACIST" ? "/dashboard/pharmacist/overview" : user?.role === "OTHER_STAFF" ? "/dashboard/otherstaff/overview" : "/dashboard" };
}
