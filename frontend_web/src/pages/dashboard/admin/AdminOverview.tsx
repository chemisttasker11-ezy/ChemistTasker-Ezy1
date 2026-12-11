import DestinationSpot from "../../../components/ui/DestinationSpot";
import { fetchPillBalanceService, getOwnerDashboard } from "@chemisttasker/shared-core";
import { Alert, Box, Button, Skeleton, Stack, Typography } from "@mui/material";
import { CalendarCheck, CalendarDays, ClipboardList, MessageSquareText, Pill } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import PharmacyRosterOutlook from "../../../components/dashboard/PharmacyRosterOutlook";
import ChooseAccountTypeCard from "../../../components/ChooseAccountTypeCard";
import ActivityList, { type ActivityEntry } from "../../../components/ui/ActivityList";
import MetricStrip, { type MetricItem } from "../../../components/ui/MetricStrip";
import SectionCard, { ViewAllLink } from "../../../components/ui/SectionCard";
import StatList from "../../../components/ui/StatList";
import { useAdminScope } from "../../../contexts/AdminScopeContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  ADMIN_CAPABILITY_MANAGE_COMMUNICATIONS,
  ADMIN_CAPABILITY_MANAGE_ROSTER,
  ADMIN_CAPABILITY_MANAGE_STAFF,
} from "../../../constants/adminCapabilities";

type Activity = Omit<ActivityEntry, "onOpen"> & { action_url?: string; actionUrl?: string; target_type?: string };
type Overview = {
  shift_summary?: { open_count?: number; upcoming_confirmed_count?: number; all_count?: number };
  workspace_upcoming_stats?: { today?: number; week?: number; month?: number };
  activity?: Activity[];
};
type ReadState<T> = { status: "loading" | "unavailable" | "denied" } | { status: "ready"; data: T };

const ink = "var(--ct-text-primary)";
const muted = "var(--ct-text-secondary)";
const readableCount = (value?: number) => typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-AU") : "—";

function useOverviewRead<T>(request: () => Promise<T>, enabled = true) {
  const [state, setState] = useState<ReadState<T>>({ status: "loading" });
  const readRef = useRef<{ alive: boolean; pending: boolean }>({ alive: false, pending: false });
  const reload = useCallback(() => {
    const read = readRef.current;
    if (!enabled || !read.alive || read.pending) return;
    read.pending = true;
    setState({ status: "loading" });
    void request().then((data) => {
      if (read.alive) setState({ status: "ready", data });
    }).catch((error: unknown) => {
      if (!read.alive) return;
      const status = typeof error === "object" && error != null && "status" in error ? error.status : null;
      setState({ status: status === 403 ? "denied" : "unavailable" });
    }).finally(() => {
      read.pending = false;
    });
  }, [enabled, request]);

  useEffect(() => {
    const read = { alive: true, pending: false };
    readRef.current = read;
    reload();
    return () => { read.alive = false; };
  }, [reload]);

  return { state, reload };
}

export default function AdminOverview() {
  const { user, hasCapability, unreadCount } = useAuth();
  const { assignment, pharmacyId } = useAdminScope();
  const canManageRoster = hasCapability(ADMIN_CAPABILITY_MANAGE_ROSTER, pharmacyId);
  const canManageStaff = hasCapability(ADMIN_CAPABILITY_MANAGE_STAFF, pharmacyId);
  const canManageCommunications =
    hasCapability(ADMIN_CAPABILITY_MANAGE_COMMUNICATIONS, pharmacyId) || canManageStaff || canManageRoster;
  return (
    <ScopedAdminOverview
      key={`${user?.id}:${assignment.id}:${pharmacyId}`}
      pharmacyId={pharmacyId}
      rosterScopeKey={`admin:${user?.id}:${assignment.id}`}
      pharmacyName={assignment.pharmacy_name || `Pharmacy #${pharmacyId}`}
      canManageRoster={canManageRoster}
      canManageStaff={canManageStaff}
      canManageCommunications={canManageCommunications}
      unreadCount={unreadCount}
    />
  );
}

function ScopedAdminOverview({ pharmacyId, pharmacyName, rosterScopeKey, canManageRoster, canManageStaff, canManageCommunications, unreadCount }: {
  pharmacyId: number;
  pharmacyName: string;
  rosterScopeKey: string;
  canManageRoster: boolean;
  canManageStaff: boolean;
  canManageCommunications: boolean;
  unreadCount: number;
}) {
  const navigate = useNavigate();
  const adminBasePath = `/dashboard/admin/${pharmacyId}`;
  const to = (route: string) => () => navigate(`${adminBasePath}/${route}`);
  const openRoster = to("manage-pharmacies/roster");
  const openShifts = to("shift-center/active");
  const openHub = () => navigate("/dashboard/pharmacy-hub");
  const titleRef = useRef<HTMLHeadingElement>(null);
  const pillTitleRef = useRef<HTMLDivElement>(null);

  const readDashboard = useCallback(async () => {
    const data = await getOwnerDashboard({ workspace: "internal", pharmacy_id: pharmacyId });
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data as Overview;
  }, [pharmacyId]);
  const readPills = useCallback(async () => {
    const data = await fetchPillBalanceService();
    if (!Number.isFinite(data?.balance)) throw new Error();
    return data;
  }, []);
  const dashboard = useOverviewRead(readDashboard);
  const pills = useOverviewRead(readPills, canManageRoster);
  const overview = dashboard.state.status === "ready" ? dashboard.state.data : undefined;
  const upcoming = overview?.workspace_upcoming_stats;
  const shifts = overview?.shift_summary;
  const rosterReady = overview != null && shifts != null && upcoming != null;
  const loading = dashboard.state.status === "loading";

  const primary = canManageRoster
    ? { label: "Post a shift", icon: <DestinationSpot name="post-shift" size={20} inheritInk />, action: to("post-shift") }
    : canManageStaff
      ? { label: "Manage pharmacy", icon: <DestinationSpot name="pharmacy" size={20} inheritInk />, action: to("manage-pharmacies") }
      : canManageCommunications
        ? { label: "Open Pharmacy Hub", icon: <MessageSquareText size={18} />, action: openHub }
        : { label: "Open chat", icon: <DestinationSpot name="chat" size={20} inheritInk />, action: to("chat") };

  const metrics: MetricItem[] = [
    { label: "Open shifts", value: readableCount(shifts?.open_count), icon: <CalendarDays />, tone: "blue", onClick: openShifts },
    { label: "Upcoming confirmed cover", value: readableCount(shifts?.upcoming_confirmed_count), icon: <CalendarCheck />, tone: "violet", onClick: to("shift-center/confirmed") },
    { label: "Active shifts", value: readableCount(shifts?.all_count), icon: <ClipboardList />, tone: "cyan", onClick: openShifts },
    { label: "Shifts today", value: readableCount(upcoming?.today), icon: <CalendarDays />, tone: "magenta", onClick: openRoster },
  ];
  const activity = Array.isArray(overview?.activity) ? overview.activity.flatMap((entry): ActivityEntry[] => {
    if (typeof entry?.title !== "string") return [];
    const path = entry.actionUrl || entry.action_url || "";
    const kind = entry.kind?.toLowerCase();
    if (kind === "invoice" || entry.target_type === "invoice" || path.startsWith("/dashboard/owner/invoice")) return [];
    if (kind === "hub") {
      return canManageCommunications ? [{
        ...entry,
        onOpen: path.startsWith("/dashboard/pharmacy-hub?") ? () => navigate(path) : openHub,
      }] : [];
    }
    if (!canManageRoster) return [];
    const shift = /^\/dashboard\/owner\/shifts\/(\d+)$/.exec(path);
    return [{ ...entry, onOpen: shift ? to(`shifts/${shift[1]}`) : null }];
  }).slice(0, 5) : undefined;

  const retryDashboard = () => {
    titleRef.current?.focus();
    dashboard.reload();
  };

  return (
    <Stack data-ct-tokens="" spacing={{ xs: 2, md: 2.5 }} sx={{ maxWidth: 1600, mx: "auto", minWidth: 0 }}>
      <Stack
        component="header"
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        spacing={1.25}
        sx={{ pt: 0.5 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h1" component="h1" ref={titleRef} tabIndex={-1} sx={{ color: ink, fontSize: { xs: 28, md: 34 }, lineHeight: 1.12 }}>
            Pharmacy operations
          </Typography>
          <Typography sx={{ color: muted, fontSize: 14, mt: 0.5, overflowWrap: "anywhere" }}>{pharmacyName}</Typography>
        </Box>
        <Button variant="contained" onClick={primary.action} startIcon={primary.icon} sx={{ minHeight: 44, flexShrink: 0 }}>{primary.label}</Button>
      </Stack>

      {dashboard.state.status === "denied" && (
        <Alert severity="warning">
          <Typography sx={{ fontSize: "inherit" }}>
            You don’t have access to this pharmacy’s overview. Ask the pharmacy owner to check your access.
          </Typography>
          <Button color="inherit" onClick={() => navigate("/dashboard/admin-invitations")} sx={{ minHeight: 44, px: 0 }}>
            View invitations
          </Button>
        </Alert>
      )}
      {dashboard.state.status === "unavailable" && (
        <Alert
          severity="error"
          sx={{ alignItems: "center", "& .MuiAlert-action": { alignItems: "center", pt: 0 } }}
          action={<Button color="inherit" variant="outlined" onClick={retryDashboard} aria-label="Reload pharmacy overview" sx={{ minHeight: 44, whiteSpace: "nowrap" }}>Reload</Button>}
        >
          The pharmacy overview couldn’t load. Your other tools are still available.
        </Alert>
      )}
      {loading && <Typography role="status" sx={{ color: muted, fontSize: 14 }}>Checking the pharmacy overview…</Typography>}

      {canManageRoster && (loading || rosterReady) && <MetricStrip label="Staffing figures" compact loading={loading} items={metrics} />}
      {canManageRoster && overview && !rosterReady && (
        <Alert severity="info">Staffing figures weren’t available for this pharmacy. Open the roster to review coverage.</Alert>
      )}
      {!canManageRoster && canManageCommunications && (
        <Typography sx={{ color: muted, fontSize: 14 }}>{unreadCount === 1 ? "1 unread message" : `${unreadCount} unread messages`}</Typography>
      )}

      {(canManageRoster || canManageStaff || (canManageCommunications && primary.action !== openHub)) && (
        <Stack direction="row" gap={{ xs: 0.75, sm: 1.25 }} flexWrap="wrap">
          {canManageRoster && <Button variant="text" onClick={openRoster} aria-label="Open roster" sx={{ minHeight: 44 }}>Roster</Button>}
          {canManageRoster && <Button variant="text" onClick={openShifts} sx={{ minHeight: 44 }}>Shift Centre</Button>}
          {canManageRoster && canManageStaff && <Button variant="text" onClick={to("manage-pharmacies")} sx={{ minHeight: 44 }}>Manage pharmacy</Button>}
          {canManageCommunications && primary.action !== openHub && <Button variant="text" onClick={openHub} aria-label="Pharmacy Hub" sx={{ minHeight: 44 }}>Hub</Button>}
        </Stack>
      )}

      {overview && (canManageRoster || canManageCommunications) && (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 1fr) minmax(0, 1fr)" }, gap: { xs: 2, md: 2.5 }, alignItems: "start" }}>
          {canManageRoster && upcoming && (
            <SectionCard title="Upcoming shifts" icon={<CalendarDays />} dense>
              <StatList rows={[
                { label: "This week", value: readableCount(upcoming.week) },
                { label: "This month", value: readableCount(upcoming.month) },
              ]} />
            </SectionCard>
          )}
          <Box sx={{ gridColumn: canManageRoster && upcoming ? undefined : "1 / -1", minWidth: 0 }}>
            <SectionCard title="Recent activity" icon={<ClipboardList />} dense>
              {activity?.length
                ? <ActivityList entries={activity} />
                : activity
                  ? <Typography sx={{ color: muted, fontSize: 14 }}>No recent activity yet.</Typography>
                  : <Stack spacing={0.75} alignItems="flex-start">
                      <Typography sx={{ color: muted, fontSize: 14 }}>Recent activity couldn’t load.</Typography>
                      <Button variant="outlined" onClick={retryDashboard} sx={{ minHeight: 44 }}>Reload activity</Button>
                    </Stack>}
            </SectionCard>
          </Box>
        </Box>
      )}

      {canManageRoster && overview && <PharmacyRosterOutlook
        pharmacyId={pharmacyId}
        pharmacyName={pharmacyName}
        scopeKey={rosterScopeKey}
        onOpenRoster={openRoster}
      />}

      {canManageRoster && (
        <SectionCard title={<span ref={pillTitleRef} tabIndex={-1}>Your pill balance</span>} icon={<Pill />} dense
          action={pills.state.status === "ready" ? <ViewAllLink onClick={to("pills")}>View pills</ViewAllLink> : undefined}
        >
          {pills.state.status === "loading" && (
            <Stack role="status" spacing={0.5}><Typography sx={{ color: muted, fontSize: 14 }}>Checking your pill balance…</Typography><Skeleton width={64} /></Stack>
          )}
          {pills.state.status === "ready" && (
            <Typography sx={{ color: muted, fontSize: 14 }}>
              {readableCount(pills.state.data?.balance)} pills
              {Number.isFinite(pills.state.data?.shift_post_cost) && ` · ${readableCount(pills.state.data.shift_post_cost)} pills per shift post`}
            </Typography>
          )}
          {pills.state.status === "unavailable" && (
            <Stack spacing={0.75} alignItems="flex-start">
              <Typography sx={{ color: muted, fontSize: 14 }}>Your pill balance couldn’t load.</Typography>
              <Button variant="outlined" onClick={() => { pillTitleRef.current?.focus(); pills.reload(); }} sx={{ minHeight: 44 }}>Reload pill balance</Button>
            </Stack>
          )}
          {pills.state.status === "denied" && <Typography sx={{ color: muted, fontSize: 14 }}>You don’t have access to this pill balance.</Typography>}
        </SectionCard>
      )}

      <ChooseAccountTypeCard pharmacyId={pharmacyId} />
    </Stack>
  );
}
