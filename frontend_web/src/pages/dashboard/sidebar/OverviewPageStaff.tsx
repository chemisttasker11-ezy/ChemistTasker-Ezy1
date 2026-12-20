import DestinationSpot from "../../../components/ui/DestinationSpot";
import { Briefcase, CalendarDays, CircleUserRound, Clock, Heart, ReceiptText, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Box, Grid, Skeleton } from "@mui/material";
import { useNavigate } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { useWorkspace } from "../../../contexts/WorkspaceContext";
import { getExplorerDashboard, getPharmacistDashboard, getOtherStaffDashboard, getOnboardingDetail } from "@chemisttasker/shared-core";
import { dashboardGreetingName } from "../../../utils/displayName";
import { dashboardTitleForRole } from "../../../utils/roleLabels";
import DashboardOverviewTemplate, {
  type DashboardAction,
  type DashboardActivity,
  type DashboardMetric,
  type DashboardShiftPreview,
} from "../../../components/dashboard/DashboardOverviewTemplate";
import DashboardContentState from "../../../components/dashboard/DashboardContentState";
import WorkerOverviewWorkspace from "./WorkerOverviewWorkspace";
import { useWorkerSchedule } from "./useWorkerSchedule";
import { getSessionGeneration, watchSession } from "../../../../landing_next/shared/browser-session";

type User = {
  id: number;
  email: string;
  first_name?: string;
  username?: string;
  role?: string;
};

type DashboardData = {
  user?: User;
  message?: string;
  upcoming_shifts_count?: number;
  confirmed_shifts_count?: number;
  community_shifts_count?: number;
  bills_summary?: Record<string, string>;
  upcoming_stats?: { today?: number; week?: number; month?: number };
  shift_summary?: {
    upcoming_count?: number;
    confirmed_count?: number;
    community_count?: number;
    open_count?: number;
    all_count?: number;
  };
  invoice_summary?: { unpaid_count?: number; unpaid_total?: string; total_billed?: string };
  shifts?: DashboardShiftPreview[];
  recommended_shifts?: DashboardShiftPreview[];
  activity?: DashboardActivity[];
};

function hasExplorerOverview(result: unknown): result is DashboardData {
  if (typeof result !== "object" || result === null) return false;
  const data = result as DashboardData;
  // The Explorer read always supplies both lists, including when they are genuinely empty.
  return Array.isArray(data.shifts) && Array.isArray(data.recommended_shifts);
}

export default function OverviewPageStaff() {
  const { user, activePersona } = useAuth() as { user: User; activePersona?: string };
  const { canUseInternal, selectedPharmacyId, workspace } = useWorkspace();
  const navigate = useNavigate();
  const session = useSyncExternalStore(watchSession, getSessionGeneration);
  const [searchParams] = useSearchParams();
  const urlPharmacyId = Number(searchParams.get("pharmacy_id") ?? searchParams.get("pharmacy") ?? searchParams.get("pharmacyId"));
  const effectivePharmacyId =
    workspace === "internal" && selectedPharmacyId
      ? selectedPharmacyId
      : workspace === "internal" && Number.isSafeInteger(urlPharmacyId) && urlPharmacyId > 0
        ? urlPharmacyId
        : null;

  const role = (user?.role || "").toLowerCase();
  const isPharmacist = role === "pharmacist";
  const isOtherStaff = role === "other_staff";
  const isExplorer = role === "explorer";
  const roleSegment = isExplorer ? "explorer" : isPharmacist ? "pharmacist" : "otherstaff";

  // Explorer always reads the public dashboard; workspace hydration must not replay it.
  const dashboardWorkspace = isExplorer ? "platform" : workspace;
  const dashboardPharmacyId = isExplorer ? null : effectivePharmacyId;

  const [data, setData] = useState<DashboardData | null>(null);
  const [loadState, setLoadState] = useState<{ scope: string; state: "ready" | "error" | "denied" } | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const scope = isPharmacist || isOtherStaff
    ? JSON.stringify([user?.id, user?.role, session, workspace, effectivePharmacyId, activePersona, retryToken])
    : JSON.stringify([user?.id, user?.role, session, retryToken]);
  const state = loadState?.scope === scope ? loadState.state : "loading";
  const [otherStaffRoleType, setOtherStaffRoleType] = useState<string | null>(
    () => (user as any)?.other_staff_profile?.role_type ?? (user as any)?.otherStaffProfile?.roleType ?? null
  );

  useEffect(() => {
    if (!isOtherStaff) {
      setOtherStaffRoleType(null);
      return;
    }
    let cancelled = false;
    getOnboardingDetail("other_staff")
      .then((onboarding: any) => {
        if (!cancelled) {
          setOtherStaffRoleType(onboarding?.data?.role_type ?? onboarding?.role_type ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOtherStaffRoleType(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOtherStaff, user?.id]);

  useEffect(() => {
    let cancelled = false;
    const current = () => !cancelled && getSessionGeneration() === session;

    const load = async () => {
      if (!current()) return;
      try {
        const dashboardParams =
          workspace === "internal" && selectedPharmacyId
            ? { workspace: "internal", pharmacy_id: selectedPharmacyId }
            : workspace === "internal" && effectivePharmacyId
              ? { workspace: "internal", pharmacy_id: effectivePharmacyId }
            : { workspace: "platform" };
        const result = isPharmacist
          ? await getPharmacistDashboard(dashboardParams)
          : isOtherStaff
            ? await getOtherStaffDashboard(dashboardParams)
            : await getExplorerDashboard();
        if (!current()) return;
        if (isExplorer && !hasExplorerOverview(result)) {
          setData(null);
          setLoadState({ scope, state: "error" });
          return;
        }
        setData(result as DashboardData);
        setLoadState({ scope, state: "ready" });
      } catch (err: any) {
        if (!isExplorer && (err?.response?.status === 403 || err?.status === 403)) {
          try {
            const fallback = await getExplorerDashboard();
            if (current()) {
              setData(fallback as any);
              setLoadState({ scope, state: "denied" });
            }
            return;
          } catch {
            // fall through
          }
        }
        if (current()) {
          setData(null);
          setLoadState({ scope, state: (err?.response?.status ?? err?.status) === 403 ? "denied" : "error" });
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isPharmacist, isOtherStaff, isExplorer, dashboardWorkspace, dashboardPharmacyId, scope, session]);

  const selectedPharmacyName = useMemo(() => {
    const memberships = Array.isArray((user as any)?.memberships) ? (user as any).memberships : [];
    const match = memberships.find((membership: any) => Number(membership?.pharmacy_id ?? membership?.pharmacyId ?? membership?.pharmacy?.id) === Number(effectivePharmacyId));
    return match?.pharmacy_name ?? match?.pharmacyName ?? match?.pharmacy?.name ?? (effectivePharmacyId ? `Pharmacy #${effectivePharmacyId}` : "All pharmacies");
  }, [effectivePharmacyId, user]);

  const isInternalWorkspace = !isExplorer && workspace === "internal" && Boolean(effectivePharmacyId);
  const openShiftPath = `/dashboard/${roleSegment}/shifts/${isInternalWorkspace ? "community" : "public"}`;
  const publishAvailabilityPath = (() => {
    const params = new URLSearchParams(searchParams);
    params.set("publish_availability", "1");
    return `/dashboard/${roleSegment}/interests?${params.toString()}`;
  })();

  const workerId = Number(user?.id);
  const schedule = useWorkerSchedule(
    (isPharmacist || isOtherStaff) && state === "ready" && activePersona !== "admin" &&
      Number.isSafeInteger(workerId) && workerId > 0 && (workspace === "platform" || isInternalWorkspace)
      ? { workerId, pharmacyId: isInternalWorkspace ? effectivePharmacyId : null, internal: isInternalWorkspace, session }
      : null,
  );
  const openRoster = canUseInternal || isInternalWorkspace ? () => navigate(
    `/dashboard/${roleSegment}/shifts/roster${isInternalWorkspace ? `?pharmacy=${effectivePharmacyId}` : ""}`
  ) : undefined;

  if (isPharmacist || isOtherStaff) {
    const workerData = state === "ready" ? data : null;
    return (
      <WorkerOverviewWorkspace
        pharmacist={isPharmacist}
        context={isInternalWorkspace ? selectedPharmacyName : "Public platform"}
        firstName={user?.first_name?.trim()}
        internal={isInternalWorkspace}
        chooseWorkspace={canUseInternal ? () => {
          const picker = document.getElementById("dashboard-workspace-selector");
          if (picker instanceof HTMLButtonElement) {
            picker.focus();
            picker.click();
          } else {
            navigate(`/dashboard/${roleSegment}/memberships`);
          }
        } : undefined}
        state={state}
        schedule={schedule.read}
        retrySchedule={schedule.retry}
        data={workerData ? {
          shifts: Array.isArray(workerData.shifts) ? workerData.shifts : undefined,
          recommendedShifts: Array.isArray(workerData.recommended_shifts) ? workerData.recommended_shifts : undefined,
          activeCount: workerData.shift_summary?.all_count ?? workerData.shift_summary?.upcoming_count ?? workerData.upcoming_shifts_count,
          confirmedCount: workerData.shift_summary?.confirmed_count ?? workerData.confirmed_shifts_count,
          matchedCount: workerData.shift_summary?.open_count,
          upcoming: workerData.upcoming_stats,
          invoices: {
            count: workerData.invoice_summary?.unpaid_count,
            totalUnpaid: workerData.invoice_summary?.unpaid_total,
            totalBilled: workerData.invoice_summary?.total_billed ?? workerData.bills_summary?.total_billed,
          },
          activity: Array.isArray(workerData.activity) ? workerData.activity : undefined,
        } : null}
        retry={() => setRetryToken(token => token + 1)}
        browse={() => navigate(openShiftPath)}
        updateAvailability={() => navigate(`/dashboard/${roleSegment}/availability`)}
        publishAvailability={() => navigate(publishAvailabilityPath)}
        openShift={shift => navigate(`/dashboard/${roleSegment}/shifts/${shift.id}`)}
        openConfirmed={() => navigate(`/dashboard/${roleSegment}/shifts/confirmed`)}
        openRoster={openRoster}
        openInvoices={activePersona === "admin" ? undefined : () => navigate(`/dashboard/${roleSegment}/invoice`)}
        openActivity={path => navigate(path)}
      />
    );
  }

  if (state === "loading") {
    return (
      <Box sx={{ width: "100%", maxWidth: 1660, mx: "auto", py: { xs: 3, md: 4 }, display: "flex", flexDirection: "column", gap: { xs: 3, md: 4 } }}>
        <Skeleton variant="rounded" height={290} sx={{ borderRadius: "22px" }} />
        <Grid container spacing={2.5}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <Grid size={{ xs: 12, sm: 6, md: 3 }} key={idx}>
              <Skeleton variant="rounded" height={196} sx={{ borderRadius: "20px" }} />
            </Grid>
          ))}
        </Grid>
      </Box>
    );
  }

  if (state === "error" || state === "denied") {
    const denied = state === "denied";
    const browse = () => navigate(openShiftPath);
    return (
      <Box sx={{ maxWidth: 900, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 3, md: 6 } }}>
        <DashboardContentState
          kind="error"
          cardTitleLevel="h2"
          title={denied ? "This overview isn’t available to your account." : "We couldn’t load your overview."}
          description={denied ? "If you think this is a mistake, contact the pharmacy’s owner or admin. You can still see what’s open on the public shift board." : "Try loading it again, or go straight to the public shift board."}
          actionLabel={denied ? "Browse opportunities" : "Reload overview"}
          onAction={denied ? browse : () => setRetryToken(token => token + 1)}
          secondaryAction={denied ? undefined : { label: "Browse opportunities", onAction: browse }}
          stableActionFocus
        />
      </Box>
    );
  }

  const displayName = dashboardGreetingName(user);
  const upcoming = {
    today: Number(data?.upcoming_stats?.today ?? 0),
    week: Number(data?.upcoming_stats?.week ?? data?.upcoming_shifts_count ?? 0),
    month: Number(data?.upcoming_stats?.month ?? data?.upcoming_shifts_count ?? 0),
  };
  const dashboardTitle = dashboardTitleForRole(user?.role, otherStaffRoleType);
  const dashboardSubtitle = isExplorer
    ? "Browse the public ChemistTasker platform, resources and opportunities"
    : effectivePharmacyId
      ? `Working inside ${selectedPharmacyName}`
      : "Review shifts, availability and pharmacy opportunities";
  const openShiftActionTitle = isInternalWorkspace ? "Community Shifts" : "Public Shifts";
  const openShiftActionDescription = isInternalWorkspace ? "View this pharmacy's open shifts" : "View open platform shifts";

  const actions: DashboardAction[] = isExplorer
    ? [
        { title: "Find Opportunities", description: "Browse current pharmacy opportunities", icon: <DestinationSpot name="find-work" />, onClick: () => navigate(`/dashboard/${roleSegment}/shifts/public`), tone: "cyan" },
        { title: "Set Availability", description: "Show when you are available for suitable opportunities", icon: <Clock />, onClick: () => navigate(`/dashboard/${roleSegment}/availability`), tone: "pink" },
        { title: "Complete Profile", description: "Keep your entry-level profile ready for pharmacies", icon: <CircleUserRound />, onClick: () => navigate(`/dashboard/${roleSegment}/onboarding`), tone: "purple" },
        { title: "Talent Hub", description: "Publish interests and explore the pharmacy community", icon: <Heart />, onClick: () => navigate(`/dashboard/${roleSegment}/interests`), tone: "cyan" },
      ]
    : [
        { title: openShiftActionTitle, description: openShiftActionDescription, icon: <DestinationSpot name="find-work" />, onClick: () => navigate(openShiftPath), tone: "cyan" },
        { title: "Publish Availability", description: "Make your next available times visible", icon: <Clock />, onClick: () => navigate(publishAvailabilityPath), tone: "pink" },
        { title: "My Roster", description: "See the shifts your pharmacy expects you on", icon: <CalendarDays />, onClick: () => navigate(`/dashboard/${roleSegment}/shifts/roster`), tone: "purple" },
        { title: "Confirmed Shifts", description: "Review work that is locked in", icon: <ShieldCheck />, onClick: () => navigate(`/dashboard/${roleSegment}/shifts/confirmed`), tone: "cyan" },
      ];

  const metrics: DashboardMetric[] = [
    {
      label: "Recommended Shifts",
      value: data?.shift_summary?.open_count ?? 0,
      helper: "Matches your availability",
      icon: <CalendarDays />,
      tone: "blue",
    },
    { label: "Confirmed Shifts", value: data?.shift_summary?.confirmed_count ?? data?.confirmed_shifts_count ?? 0, helper: "Booked work", icon: <ShieldCheck />, tone: "purple" },
    {
      label: "My Active Shifts",
      value: data?.shift_summary?.all_count ?? data?.shift_summary?.upcoming_count ?? data?.upcoming_shifts_count ?? 0,
      helper: "Applied, interested or committed",
      icon: <Briefcase />,
      tone: "cyan",
    },
    {
      label: isExplorer ? "Public Opportunities" : "Unpaid Invoices",
      value: isExplorer ? data?.community_shifts_count ?? data?.shift_summary?.community_count ?? 0 : data?.invoice_summary?.unpaid_count ?? 0,
      helper: isExplorer ? "Opportunities for people new to pharmacy" : data?.invoice_summary?.unpaid_total ?? "$0.00",
      icon: isExplorer ? <Heart /> : <ReceiptText />,
      tone: "pink",
    },
  ];
  const activityItems = Array.isArray(data?.activity) ? data.activity : [];

  return (
    <DashboardOverviewTemplate
      title={dashboardTitle}
      badge={effectivePharmacyId ? "Internal workspace" : "Public platform"}
      subtitle={dashboardSubtitle}
      heroTitle={`Welcome back, ${displayName}!`}
      heroSubtitle={isExplorer ? data?.message || "Start with the opportunities and profile details that move you closer to suitable pharmacy work." : "Start with what needs attention now: upcoming work, availability and confirmed commitments."}
      primaryAction={{ label: isExplorer ? "Browse opportunities" : `View ${openShiftActionTitle.toLowerCase()}`, icon: <DestinationSpot name="find-work" />, onClick: () => navigate(openShiftPath) }}
      secondaryAction={{ label: isExplorer ? "Set availability" : "Publish Availability", icon: <CalendarDays />, onClick: () => navigate(isExplorer ? `/dashboard/${roleSegment}/availability` : publishAvailabilityPath) }}
      actions={actions}
      workerShifts={data?.shifts ?? []}
      recommendedShifts={data?.recommended_shifts ?? []}
      onOpenWorkerShift={(shift) => navigate(`/dashboard/${roleSegment}/shifts/${shift.id}`)}
      onBrowseRecommendations={() => navigate(openShiftPath)}
      onUpdateAvailability={() => navigate(`/dashboard/${roleSegment}/availability`)}
      upcoming={upcoming}
      upcomingTitle="My Shift Commitments"
      activity={activityItems}
      metrics={metrics}
      stackNarrowMetrics={isExplorer}
      invoicePanel={isExplorer || activePersona === "admin" ? undefined : {
        title: "Invoices",
        total: data?.invoice_summary?.total_billed ?? data?.bills_summary?.total_billed ?? "$0.00",
        totalLabel: "Total income this month",
        unpaidCount: data?.invoice_summary?.unpaid_count ?? 0,
        unpaidTotal: data?.invoice_summary?.unpaid_total ?? "$0.00",
        buttonLabel: "Invoices",
        onClick: () => navigate(`/dashboard/${roleSegment}/invoice`),
      }}
      onOpenShifts={() => navigate(isExplorer ? `/dashboard/${roleSegment}/shifts/public` : `/dashboard/${roleSegment}/shifts/confirmed`)}
      onOpenActivity={() => navigate(openShiftPath)}
    />
  );
}
