import DestinationSpot from "../../../../components/ui/DestinationSpot";
import { fetchPillBalanceService } from '@chemisttasker/shared-core';
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import {
  Banknote,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../../../contexts/AuthContext";
import type { PharmacyDTO } from "./types";

import { formatShiftDate } from "../../../../utils/shiftDisplay";
import PharmacyRosterOutlook from "../../../../components/dashboard/PharmacyRosterOutlook";
import type { ComponentProps } from "react";
import ActivityList from "../../../../components/ui/ActivityList";
import IconTile from "../../../../components/ui/IconTile";
import MetricStrip, { type MetricItem } from "../../../../components/ui/MetricStrip";
import SectionCard, { ViewAllLink } from "../../../../components/ui/SectionCard";
import StatList from "../../../../components/ui/StatList";
import OwnerOverviewArt from "./OwnerOverviewArt";
type ShiftRecord = {
  id: number;
  pharmacy_name?: string | null;
  date?: string | null;
};
type ActivityRecord = {
  title: string;
  description?: string;
  time?: string;
  kind?: string;
  action_url?: string;
  actionUrl?: string;
};
type OwnerData = {
  shift_summary?: {
    open_count?: number;
    confirmed_count?: number;
    upcoming_confirmed_count?: number;
    all_count?: number;
  };
  upcoming_stats?: { today?: number; week?: number; month?: number };
  workspace_upcoming_stats?: { today?: number; week?: number; month?: number };
  invoice_summary?: {
    unpaid_count?: number;
    unpaid_total?: string;
    total_billed?: string;
  };
  shifts?: ShiftRecord[];
  activity?: ActivityRecord[];
};
const ink = "var(--ct-text-primary)";
const muted = "var(--ct-text-secondary)";
const line = "var(--ct-border-color)";

function readableCount(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-AU") : "—";
}

function readableDate(raw?: string | null): string {
  return formatShiftDate(raw) ?? "Date not provided";
}

function safeActivityUrl(record: ActivityRecord): string | null {
  const path = record.actionUrl || record.action_url || "";
  return path.startsWith("/dashboard/") && !path.startsWith("//") ? path : null;
}

export default function OwnerOverviewHome({
  pharmacies,
  selectedPharmacyId,
  workspace,
  dashboardData,
  dashboardLoading,
  dashboardError,
  onRetryDashboard,
  onOpenManage,
  onOpenRoster,
  rosterOutlook,
  onOpenShifts,
  onOpenConfirmed,
  onPostShift,
  onOpenSettings,
  onOpenPills,
}: {
  pharmacies: PharmacyDTO[];
  selectedPharmacyId: number | null;
  workspace: "internal" | "platform";
  dashboardData?: OwnerData | null;
  dashboardLoading: boolean;
  dashboardError: string | null;
  onRetryDashboard: () => void;
  onOpenManage: () => void;
  onOpenRoster: () => void;
  rosterOutlook?: ComponentProps<typeof PharmacyRosterOutlook> | null;
  onOpenShifts: () => void;
  onOpenConfirmed: () => void;
  onPostShift: () => void;
  onOpenSettings: () => void;
  onOpenPills: () => void;
}) {
  const { activePersona } = useAuth();
  const navigate = useNavigate();
  const canSeeOwnerFinance = activePersona !== "admin";
  const [pillBalance, setPillBalance] = useState<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!canSeeOwnerFinance) return;
    let mounted = true;
    setPillBalance(null);
    fetchPillBalanceService()
      .then((data) => {
        const amount = Number(data?.balance);
        if (mounted) setPillBalance(Number.isFinite(amount) ? amount : null);
      })
      .catch(() => {
        if (mounted) setPillBalance(null);
      });
    return () => { mounted = false; };
  }, [canSeeOwnerFinance]);

  const selectedPharmacy = useMemo(
    () => pharmacies.find((pharmacy) => Number(pharmacy.id) === Number(selectedPharmacyId)) ?? null,
    [pharmacies, selectedPharmacyId],
  );
  const scopeName = workspace === "platform"
    ? "Public platform"
    : selectedPharmacy?.name ?? (selectedPharmacyId != null ? "Selected pharmacy" : "All pharmacies");
  const shiftSummary = dashboardData?.shift_summary;
  const upcoming = workspace === "internal" ? dashboardData?.workspace_upcoming_stats ?? dashboardData?.upcoming_stats : dashboardData?.upcoming_stats;
  const invoiceSummary = dashboardData?.invoice_summary;
  const upcomingShifts = Array.isArray(dashboardData?.shifts) ? dashboardData.shifts.slice(0, 5) : [];
  const activity = Array.isArray(dashboardData?.activity) ? dashboardData.activity.slice(0, 5) : [];
  const ready = !dashboardLoading && !dashboardError && Boolean(dashboardData);
  const count = (value?: number) => ready ? readableCount(value) : "—";
  const outstandingCount = invoiceSummary?.unpaid_count;

  const metrics: MetricItem[] = [
    {
      label: "Open shifts",
      value: count(shiftSummary?.open_count),
      icon: <CalendarDays />,
      onClick: onOpenShifts,
      tone: "blue",
    },
    {
      label: "Confirmed cover",
      value: count(workspace === "internal" ? shiftSummary?.upcoming_confirmed_count : shiftSummary?.confirmed_count),
      icon: <ShieldCheck />,
      onClick: onOpenConfirmed,
      tone: "violet",
    },
    {
      label: "Shifts today",
      value: count(upcoming?.today),
      icon: <Briefcase />,
      onClick: workspace === "internal" ? onOpenRoster : onOpenShifts,
      tone: "cyan",
    },
    canSeeOwnerFinance
      ? {
          label: "Outstanding invoices",
          value: <Box component="span" sx={{ fontSize: { xs: 18, md: 22 } }}>{ready ? invoiceSummary?.unpaid_total ?? "—" : "—"}</Box>,
          caption: ready && typeof outstandingCount === "number"
            ? (
                <>
                  {readableCount(outstandingCount)} unpaid {outstandingCount === 1 ? "invoice" : "invoices"}
                  <Box component="span" sx={{ display: "block", color: "var(--ct-accent-strong)", fontWeight: 600, mt: 0.25 }}>
                    View invoices
                  </Box>
                </>
              )
            : <Box component="span" sx={{ color: "var(--ct-accent-strong)", fontWeight: 600 }}>View invoices</Box>,
          icon: <Banknote />,
          onClick: () => navigate("/dashboard/owner/invoice"),
          tone: "magenta",
        }
      : {
          label: "Active shifts",
          value: count(shiftSummary?.all_count),
          icon: <ClipboardList />,
          onClick: onOpenShifts,
          tone: "magenta",
        },
  ];

  return (
    <Stack data-ct-tokens="" spacing={{ xs: 2, md: 2.5 }} sx={{ maxWidth: 1600, mx: "auto", minWidth: 0 }}>
      <Stack
        component="header"
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        spacing={{ xs: 1.25, sm: 2 }}
        sx={{
          position: "relative",
          isolation: "isolate",
          overflow: "hidden",
          px: { xs: 2, sm: 2.75, md: 3 },
          py: { xs: 1.65, sm: 2, md: 2.2 },
          borderRadius: "var(--ct-card-radius)",
          border: "1px solid #6054a2",
          bgcolor: "#172357",
          backgroundImage: [
            "radial-gradient(ellipse at 90% 118%, rgb(35 140 167 / 47%), transparent 59%)",
            "radial-gradient(ellipse at 94% -50%, rgb(152 102 227 / 68%), transparent 64%)",
            "linear-gradient(108deg, #09214d 0%, #252164 52%, #492b8d 100%)",
          ].join(", "),
          boxShadow: "0 9px 22px rgb(17 25 75 / 14%)",
          "&::before": {
            content: '""',
            position: "absolute",
            top: 0,
            left: "6%",
            right: "6%",
            height: "1px",
            background: "linear-gradient(90deg, transparent, rgb(155 217 237 / 71%), rgb(180 146 243 / 70%), transparent)",
            pointerEvents: "none",
          },
        }}
      >
        <OwnerOverviewArt />
        <Box sx={{ minWidth: 0, position: "relative" }}>
          <Typography variant="h1" component="h1" ref={titleRef} tabIndex={-1} sx={{
            color: "#fff",
            fontSize: { xs: 28, md: 34 },
            lineHeight: 1.12,
            "&:focus-visible": { outline: "2px solid #b3f0e9", outlineOffset: 3, borderRadius: "4px" },
          }}>
            {workspace === "platform" ? "Public shift operations" : "Pharmacy operations"}
          </Typography>
          <Typography sx={{
            color: "#ebe5fa",
            fontSize: 14,
            mt: 0.55,
            overflowWrap: "anywhere",
            textShadow: "0 1px 3px #10214f",
          }}>{scopeName}</Typography>
        </Box>
        <Button variant="contained" onClick={onPostShift} startIcon={<DestinationSpot name="post-shift" size={20} inheritInk />} sx={{
          position: "relative",
          minHeight: 44,
          flexShrink: 0,
          bgcolor: "#fff",
          color: "#421CAD",
          boxShadow: "0 3px 10px rgb(9 15 52 / 23%)",
          "&:hover": { bgcolor: "#f1edfd", boxShadow: "0 4px 12px rgb(9 15 52 / 28%)" },
          "&:focus-visible": { outline: "2px solid #b3f0e9", outlineOffset: 3 },
        }}>
          Post a shift
        </Button>
      </Stack>

      {dashboardLoading && <Box component="span" role="status" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>Checking your overview…</Box>}
      {dashboardError && (
        <Alert
          severity="error"
          action={<Button variant="outlined" color="inherit" aria-label="Reload overview" onClick={() => {
            titleRef.current?.focus();
            onRetryDashboard();
          }} sx={{ minHeight: 44, fontWeight: 600, borderColor: "currentColor" }}>Reload</Button>}
        >
          {dashboardError}
        </Alert>
      )}

      <Box sx={{
        "& > section": {
          backgroundImage: [
            "radial-gradient(ellipse at 0 0, color-mix(in srgb, var(--ct-tone-blue-bg) 62%, transparent), transparent 46%)",
            "radial-gradient(ellipse at 100% 100%, color-mix(in srgb, var(--ct-tone-magenta-bg) 54%, transparent), transparent 46%)",
            "radial-gradient(ellipse at 60% 100%, color-mix(in srgb, var(--ct-tone-cyan-bg) 42%, transparent), transparent 55%)",
          ].join(", "),
          boxShadow: "0 4px 12px color-mix(in srgb, var(--ct-text-primary) 5%, transparent)",
        },
      }}>
        <MetricStrip label="Operational overview" loading={dashboardLoading} compact items={metrics} />
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", lg: "minmax(0,1.45fr) minmax(310px,1fr)" }, gap: 2.5, alignItems: "start" }}>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <SectionCard
            title="Upcoming shifts"
            dense
            action={<ViewAllLink onClick={onOpenShifts} destination="shift-center">Shift Centre</ViewAllLink>}
          >
            {dashboardLoading && <Stack spacing={1.2}>{[1, 2, 3].map((n) => <Skeleton key={n} height={58} />)}</Stack>}
            {!dashboardLoading && !ready && <Typography sx={{ color: muted, fontSize: 14 }}>Shift details are unavailable.</Typography>}
            {ready && upcomingShifts.length === 0 && (
              <Typography sx={{ color: muted, fontSize: 14 }}>No upcoming shifts in this view.</Typography>
            )}
            {ready && upcomingShifts.length > 0 && (
              <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
                {upcomingShifts.map((shift) => (
                  <Box key={shift.id} component="li" sx={{ borderTop: "1px solid " + line }}>
                    <ButtonBase
                      component={Link}
                      to={`/dashboard/owner/shifts/${shift.id}`}
                      sx={{
                        width: "100%",
                        minHeight: 44,
                        textAlign: "left",
                        gap: 1.5,
                        px: 0.75,
                        py: 1.15,
                        backgroundImage: "linear-gradient(90deg, color-mix(in srgb, var(--ct-tone-violet-bg) 46%, transparent), transparent 78%)",
                        borderBottomLeftRadius: 8,
                        borderBottomRightRadius: 8,
                        "@media (width < 360px)": {
                          gap: 0.5,
                          "& > :first-child": { width: 28, height: 28 },
                        },
                        "&:hover": { bgcolor: "var(--ct-hover-bg)" },
                        "&:focus-visible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: -2 },
                      }}
                    >
                      <IconTile icon={<CalendarDays />} tone="violet" size={32} />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography sx={{ color: ink, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{shift.pharmacy_name || "Pharmacy shift"}</Typography>
                        <Typography sx={{ color: muted, fontSize: 13 }}>{readableDate(shift.date)}</Typography>
                      </Box>
                      <ChevronRight size={16} aria-hidden="true" style={{ color: "var(--ct-accent-strong)", flexShrink: 0 }} />
                    </ButtonBase>
                  </Box>
                ))}
              </Box>
            )}
          </SectionCard>

          <SectionCard title="Recent activity" icon={<ClipboardList />} dense>
            {dashboardLoading && <Stack spacing={1.2}>{[1, 2].map((n) => <Skeleton key={n} height={52} />)}</Stack>}
            {!dashboardLoading && !ready && <Typography sx={{ color: muted, fontSize: 14 }}>Activity could not be loaded.</Typography>}
            {ready && activity.length === 0 && <Typography sx={{ color: muted, fontSize: 14 }}>No recent activity to show in this workspace.</Typography>}
            {ready && activity.length > 0 && (
              <ActivityList
                entries={activity.map((record) => {
                  const url = safeActivityUrl(record);
                  return {
                    title: record.title,
                    description: record.description,
                    time: record.time,
                    kind: record.kind,
                    onOpen: url ? () => navigate(url) : null,
                  };
                })}
              />
            )}
          </SectionCard>
        </Stack>

        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <SectionCard title="Shift outlook" icon={<CalendarCheck />} dense
            action={<ViewAllLink onClick={workspace === "internal" ? onOpenRoster : onOpenShifts} destination={workspace === "internal" ? "roster" : "shift-center"}>
              {workspace === "internal" ? "Open roster" : "Open Shift Centre"}
            </ViewAllLink>}
          >
            <StatList
              loading={dashboardLoading}
              rows={[
                { label: "Next 7 days", value: count(upcoming?.week) },
                { label: "Next 30 days", value: count(upcoming?.month) },
              ]}
            />
          </SectionCard>

          {rosterOutlook && <PharmacyRosterOutlook {...rosterOutlook} />}

          <SectionCard title="Workspace tools" icon={<Settings />} dense>
            <Stack direction="row" flexWrap="wrap" useFlexGap gap={1}>
              <Button onClick={onOpenManage} startIcon={<DestinationSpot name="pharmacy" size={21} />} sx={{ minHeight: 44 }}>Manage pharmacies</Button>
              {canSeeOwnerFinance && (
                <Button onClick={onOpenSettings} startIcon={<Settings size={17} aria-hidden="true" />} sx={{ minHeight: 44 }}>Workforce settings</Button>
              )}
            </Stack>
            {canSeeOwnerFinance && (
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ borderTop: "1px solid " + line, pt: 0.75, mt: 1 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ color: muted, fontSize: 13 }}>Pill balance</Typography>
                  <Typography sx={{ color: ink, fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>
                    {pillBalance === null ? "—" : `${readableCount(pillBalance)} pills`}
                  </Typography>
                </Box>
                <ViewAllLink onClick={onOpenPills}>View pill activity</ViewAllLink>
              </Stack>
            )}
          </SectionCard>
        </Stack>
      </Box>
    </Stack>
  );
}
