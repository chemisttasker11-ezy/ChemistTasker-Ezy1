import { formatSlotHours } from '@chemisttasker/shared-core';
import DestinationSpot from "../../../components/ui/DestinationSpot";
import { Alert, Box, Button, ButtonBase, Chip, Skeleton, Stack, Typography } from "@mui/material";
import { ArrowRight, CalendarDays, Clock, ReceiptText } from "lucide-react";
import { useRef } from "react";
import type { DashboardActivity, DashboardShiftPreview } from "../../../components/dashboard/DashboardOverviewTemplate";
import ActivityList from "../../../components/ui/ActivityList";
import SectionCard, { ViewAllLink } from "../../../components/ui/SectionCard";
import { formatShiftDate } from "../../../utils/shiftDisplay";
import { NextWorkerShift, WorkerWeek, useScheduleNow } from "./WorkerScheduleCards";
import type { ScheduleRead } from "./useWorkerSchedule";

// The worker's masthead echoes the original ChemistTasker indigo/blue hero, but
// keeps the schedule in sight. The drawn contour is not a control or status.
const workerMasthead = [
  "radial-gradient(ellipse at 103% 134%, #06658E 0%, transparent 61%)",
  "linear-gradient(113deg, #111D54 4%, #29217D 61%, #292882 100%)",
].join(", ");

function WorkerMastheadArt({ pharmacist }: { pharmacist: boolean }) {
  return (
    <Box aria-hidden="true" sx={{
      position: "absolute", insetBlock: 0, right: 0, width: { xs: 124, md: 234 },
      pointerEvents: "none", "& svg": { width: "100%", height: "100%", display: "block" },
    }}>
      <svg viewBox="0 0 224 112" preserveAspectRatio="xMaxYMid slice" fill="none" focusable="false">
        <path d="M72 116c9-52 39-87 92-108 30-12 64-15 83-12v120Z" fill="#67DBEC" opacity=".12" />
        <path d="M20 116C47 59 83 41 127 40c34-1 62-15 98-48" stroke="#B9A5F5" strokeOpacity=".62" strokeWidth="1.1" />
        <path d="M52 118c35-36 69-50 104-50 35 0 54-9 75-30" stroke="#76E3E9" strokeOpacity=".64" strokeWidth="1.1" />
        <svg x="111" y="9" width="53" height="53" viewBox="0 0 80 80" fill="none" stroke="#021F4C" strokeWidth="2.1"
          strokeLinejoin="round" strokeLinecap="round" focusable="false" data-worker-art={pharmacist ? "coat" : "counter"}>
        {pharmacist ? (
          <g>
            {/* Stand collar, offset stud fastening and chest pocket of a Ben Casey tunic. */}
            <path fill="#FFFFFF" stroke="#FFFFFF" d="M29 15 16 20Q12 22 10 29L6 42l13 4 3-10-1 34Q39 74 59 70l-1-34 3 10 13-4-4-13q-2-7-6-9l-13-5Z" />
            <path d="M29 15V9Q40 5 51 9v6q-5 5-11 5t-11-5Z" fill="#FFFFFF" />
            <path d="M29 9q11 6 22 0M40 20l-10 6v45M8 38l12 4m40 0 12-4M22 36l-2-10m38 10 2-10" />
            <path stroke="#021F4C" fill="#01C2D9" d="M41 32h12v10l-6 3-6-3ZM41 35h12" />
            {[29, 39, 49, 59].map(y => <circle key={y} cx="34" cy={y} r="1.65" fill="#021F4C" stroke="none" />)}
          </g>
        ) : (
          <g>
            <path fill="#FFFFFF" stroke="#FFFFFF" d="M11 47h58v22H11z" />
            <rect x="6" y="41" width="68" height="9" rx="3" fill="#4CE8F4" />
            <path d="M19 57h42M19 63h25" />
            <rect x="13" y="16" width="24" height="25" rx="5" fill="#FFFFFF" />
            <rect x="14" y="9" width="22" height="8" rx="2" fill="#4CE8F4" />
            <path d="M14 24h22v10H14z" fill="#421CAD" />
            <path stroke="#FFFFFF" d="M20 29h10" />
            <path fill="#FFFFFF" d="M48 17h13v5l5 5v14H43V27l5-5Z" />
            <rect x="46" y="11" width="17" height="7" rx="2" fill="#FFFFFF" />
            <path d="M44 30h21v6H44z" fill="#4CE8F4" />
          </g>
        )}
        </svg>
        <circle cx="185" cy="77" r="4" fill="#76E3E9" />
        <circle cx="185" cy="77" r="9" stroke="#76E3E9" strokeOpacity=".58" />
        <circle cx="201" cy="18" r="2" fill="#DDD3FA" />
      </svg>
    </Box>
  );
}

function KnownCount({ label, value }: { label: string; value?: number }) {
  const known = typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="dt" variant="body2" sx={{ color: "var(--ct-text-secondary)" }}>{label}</Typography>
      <Typography component="dd" sx={{ m: 0, mt: 0.3, fontSize: known ? 20 : 14, fontWeight: known ? 600 : 400, fontVariantNumeric: "tabular-nums" }}>
        {known ? value : "Not available"}
      </Typography>
    </Box>
  );
}

function WorkRows({ shifts, open, recommendations = false, featured = false }: {
  shifts: DashboardShiftPreview[];
  open: (shift: DashboardShiftPreview) => void;
  recommendations?: boolean;
  featured?: boolean;
}) {
  return (
    <Stack component="ul" sx={{ p: 0, m: 0, listStyle: "none" }}>
      {shifts.map((shift, index) => {
        const status = shift.status || "In progress";
        const booked = status === "Confirmed";
        const when = [formatShiftDate(shift.date), shift.start_time && shift.end_time ? formatSlotHours({ startTime: shift.start_time, endTime: shift.end_time }) : null, shift.suburb].filter(Boolean).join(" · ");
        return (
          <Box component="li" key={shift.id} sx={{ borderTop: index > 0 ? "1px solid var(--ct-border-color)" : undefined }}>
            <ButtonBase
              onClick={() => open(shift)}
              sx={{ width: "100%", minHeight: 44, px: featured ? 1.15 : 0.5, py: { xs: 1, sm: 1.25 }, gap: 1,
                display: "flex", justifyContent: "space-between", textAlign: "left", borderRadius: 1,
                "&:hover": { bgcolor: "var(--ct-hover-bg)" },
                "&:focus-visible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: -2 } }}
            >
              <Box component="span" sx={{ minWidth: 0, display: "block" }}>
                <Stack component="span" direction="row" useFlexGap flexWrap="wrap" alignItems="center" gap={0.65}>
                  <Typography component="span" sx={{ color: "var(--ct-text-primary)", fontWeight: featured ? 680 : 600, overflowWrap: "anywhere" }}>
                    {shift.pharmacy_name || "Pharmacy shift"}
                  </Typography>
                  {!recommendations && <Chip component="span" label={status} size="small" sx={{
                    height: 22, fontWeight: 600, fontSize: 11.5, bgcolor: booked ? "var(--ct-tone-cyan-bg)" : "var(--ct-tone-violet-bg)",
                    color: booked ? "var(--ct-tone-cyan-fg)" : "var(--ct-tone-violet-fg)",
                  }} />}
                </Stack>
                {when && <Typography component="span" variant="body2" sx={{ display: "block", color: "var(--ct-text-secondary)", mt: 0.3 }}>{when}</Typography>}
                {shift.reason && <Typography component="span" variant="body2" sx={{ display: "block", color: "var(--ct-text-secondary)", mt: 0.3 }}>{shift.reason}</Typography>}
              </Box>
              <Box component="span" aria-hidden="true" sx={{ display: "inline-flex", color: featured ? "var(--ct-tone-cyan-fg)" : "var(--ct-accent-strong)", flexShrink: 0 }}><ArrowRight size={18} /></Box>
            </ButtonBase>
          </Box>
        );
      })}
    </Stack>
  );
}

const muted = { color: "var(--ct-text-secondary)" } as const;
const workSummaryGrid = {
  m: 0,
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  columnGap: 1,
  "& dd": { overflowWrap: "anywhere" },
  "@media (width >= 360px)": {
    "& > div": { display: "grid", gridRow: "span 2", gridTemplateRows: "subgrid" },
  },
  "@media (width < 360px)": {
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0.5,
    "& > div": { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1 },
    "& dd": { mt: 0, fontSize: 14, textAlign: "right" },
  },
} as const;

export default function WorkerOverviewWorkspace({
  pharmacist, context, firstName, internal, canChooseWorkspace, state, data, schedule, retrySchedule, retry, browse, updateAvailability, publishAvailability, openShift, openConfirmed, openRoster, openInvoices, openActivity,
}: {
  pharmacist: boolean;
  context: string;
  firstName?: string;
  internal: boolean;
  canChooseWorkspace: boolean;
  state: "loading" | "ready" | "error" | "denied";
  data: {
    shifts?: DashboardShiftPreview[];
    recommendedShifts?: DashboardShiftPreview[];
    activeCount?: number;
    confirmedCount?: number;
    matchedCount?: number;
    upcoming?: { today?: number; week?: number; month?: number };
    invoices?: { count?: number; totalUnpaid?: string; totalBilled?: string };
    activity?: DashboardActivity[];
  } | null;
  schedule: ScheduleRead | null;
  retrySchedule: () => void;
  retry: () => void;
  browse: () => void;
  updateAvailability: () => void;
  publishAvailability: () => void;
  openShift: (shift: DashboardShiftPreview) => void;
  openConfirmed: () => void;
  openRoster?: () => void;
  openInvoices?: () => void;
  openActivity: (path: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const now = useScheduleNow(state === "ready" && schedule?.kind === "ready");
  const scheduleProps = schedule && {
    read: schedule, internal, now, retry: retrySchedule,
    openSchedule: internal && openRoster ? openRoster : openConfirmed,
    openBooking: (id: number) => openShift({ id }),
  };
  // Established shift actions stay near the top when the separate schedule is empty or unavailable.
  const nextScheduled = schedule?.kind === "ready" ? schedule.value.rows.find(row => row.end > now) : undefined;
  const shifts = data?.shifts;
  // Preserve the server's ordering within each group. Applied/committed are not confirmed.
  const confirmed = shifts?.filter(shift =>
    shift.status === "Confirmed" && !(nextScheduled?.bookingId === shift.id && nextScheduled.date === shift.date?.slice(0, 10))
  ) ?? [];
  const inProgress = shifts?.filter(shift => shift.status !== "Confirmed") ?? [];
  const recommendations = data?.recommendedShifts;
  const hasPeriodCounts = data?.upcoming && Object.values(data.upcoming).some(value => value !== undefined);
  const browseLabel = internal ? "Browse community shifts" : "Browse public shifts";
  return (
    <Box data-worker-overview sx={{ width: "100%", maxWidth: 1440, mx: "auto", minWidth: 0 }}>
      <Box
        component="header"
        data-worker-masthead
        sx={{ mb: { xs: 1.5, md: 2 }, position: "relative", overflow: "hidden", isolation: "isolate",
          px: { xs: 1.75, md: 2.4 }, py: { xs: 1.2, md: 1.35 }, pr: { xs: 7, md: 20 },
          bgcolor: "#111D54", backgroundImage: workerMasthead, color: "#FFFFFF",
          borderRadius: "14px", border: "1px solid #5545A0", boxShadow: "0 7px 18px rgba(20, 23, 72, .22)" }}
      >
        <WorkerMastheadArt pharmacist={pharmacist} />
        <Box sx={{ position: "relative", minWidth: 0 }}>
          <Typography ref={heading} tabIndex={-1} component="h1" sx={{
            fontFamily: "var(--ct-font-display)", fontSize: { xs: 29, md: 36 }, fontWeight: 600,
            letterSpacing: "-.025em", lineHeight: 1.12,
            "&:focus-visible": { outline: "2px solid #A2EDF2", outlineOffset: 3, borderRadius: 1 },
          }}>
            My work
          </Typography>
          <Stack direction={{ xs: "row", md: "column" }} useFlexGap flexWrap="wrap"
            alignItems={{ xs: "baseline", md: "flex-start" }} columnGap={1.5} rowGap={{ xs: 0.25, md: 0.35 }} sx={{ mt: 0.4 }}>
            {state === "ready" && firstName && <Typography variant="body2" sx={{ color: "#E6E0FF", overflowWrap: "anywhere" }}>
              Welcome back, {firstName}.
            </Typography>}
            <Typography component="p" sx={{ color: "#D4F5FC", fontSize: 12.5, fontWeight: 600, lineHeight: 1.4, m: 0, overflowWrap: "anywhere" }}>
              {context}
            </Typography>
          </Stack>
        </Box>
      </Box>
      {state === "loading" ? (
        <Box role="status" aria-label="Loading your overview">
          <Skeleton variant="rounded" height={170} sx={{ borderRadius: "var(--ct-card-radius)" }} />
        </Box>
      ) : state !== "ready" ? (
        <Alert severity={state === "denied" ? "info" : "error"}>
          <Typography fontWeight={600}>{state === "denied" ? "You don’t have access to this overview." : "We couldn’t load your overview."}</Typography>
          {state === "denied" ? (
            canChooseWorkspace
              ? <Button color="inherit" variant="outlined" onClick={updateAvailability} sx={{ mt: 1, minHeight: 44 }}>Edit availability</Button>
              : <Button color="inherit" variant="outlined" onClick={browse} sx={{ mt: 1, minHeight: 44 }}>{browseLabel}</Button>
          ) : (
            <Button color="inherit" variant="outlined" onClick={() => { heading.current?.focus(); retry(); }} sx={{ mt: 1, minHeight: 44 }}>Reload overview</Button>
          )}
        </Alert>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1.55fr) minmax(0, 1fr)" }, gap: 2, alignItems: "start" }}>
          <Stack spacing={{ xs: 1.5, md: 2 }} sx={{ minWidth: 0 }}>
            {scheduleProps && nextScheduled && <NextWorkerShift {...scheduleProps} />}
            <SectionCard title="My shifts" icon={<DestinationSpot name="shift-center" size={20} inheritInk />} dense>
              {!shifts ? <Typography variant="body2" sx={muted}>Shift details aren’t available right now.</Typography>
                : shifts.length === 0 ? <Typography variant="body2" sx={muted}>{nextScheduled ? "No other shift activity." : "No upcoming applications, offers or bookings."}</Typography>
                  : confirmed.length === 0 && inProgress.length === 0
                    ? <Typography variant="body2" sx={muted}>Your next confirmed booking is shown above.</Typography>
                    : (
                    <Stack spacing={0.75}>
                      {confirmed.length > 0 && <Box
                        data-worker-confirmed-tray
                        sx={{
                          borderRadius: 1.5, border: "1px solid var(--ct-border-color)", pt: 0.6,
                          backgroundImage: "linear-gradient(110deg, var(--ct-tone-cyan-bg), var(--ct-soft-primary))",
                        }}
                      >
                        <Stack direction="row" alignItems="center" gap={0.65} sx={{ px: 1.15 }}>
                          <Box aria-hidden="true" sx={{ display: "inline-flex", color: "var(--ct-tone-cyan-fg)" }}><CalendarDays size={14} /></Box>
                          <Typography component="h3" variant="body2" fontWeight={700}>Confirmed work</Typography>
                        </Stack>
                        <WorkRows shifts={confirmed.slice(0, 4)} open={openShift} featured />
                      </Box>}
                      {inProgress.length > 0 && confirmed.length < 4 && <Box sx={{ mt: confirmed.length ? 0.5 : 0 }}>
                        <Typography component="h3" variant="body2" fontWeight={700}>Other shift activity</Typography>
                        <WorkRows shifts={inProgress.slice(0, 4 - confirmed.length)} open={openShift} />
                      </Box>}
                    </Stack>
                  )}
              <Stack direction="row" columnGap={1.5} rowGap={{ xs: 0.5, md: 1.5 }} useFlexGap flexWrap="wrap" sx={{ mt: 0.75 }}>
                <ViewAllLink onClick={openConfirmed} destination="shift-center">View confirmed shifts</ViewAllLink>
                {openRoster && <ViewAllLink onClick={openRoster} destination="roster">Open my roster</ViewAllLink>}
              </Stack>
            </SectionCard>
            {scheduleProps && !nextScheduled && <NextWorkerShift {...scheduleProps} />}
            <SectionCard title="Find work" subtitle={internal ? "Shifts from your pharmacy that fit your availability." : "Shifts that fit your availability and travel preferences."} icon={<DestinationSpot name="find-work" size={20} inheritInk />} dense>
              {!recommendations ? <Stack alignItems="flex-start">
                  <Typography variant="body2" sx={muted}>We couldn’t load your matches.</Typography>
                  <Button onClick={() => { heading.current?.focus(); retry(); }} sx={{ minHeight: 44 }}>Try again</Button>
                </Stack>
                : recommendations.length === 0 ? <Typography variant="body2" sx={muted}>No matching shifts right now.</Typography>
                  : <WorkRows shifts={recommendations.slice(0, 4)} open={openShift} recommendations />}
              <Stack alignItems="flex-start" gap={0.75} useFlexGap sx={{ mt: 1.25 }}>
                <Button variant="contained" onClick={browse} startIcon={<DestinationSpot name="find-work" size={22} inheritInk />} sx={{ minHeight: 44, "--ct-sidebar-spot-base": "transparent", "--ct-sidebar-spot-accent": "#021F4C" }}>{browseLabel}</Button>
                <Stack direction="row" alignItems="center" columnGap={1} rowGap={0.5} flexWrap="wrap" useFlexGap>
                  <Button size="small" onClick={updateAvailability} sx={{ minHeight: 44, px: 1 }}>Edit my availability</Button>
                  <Button size="small" onClick={publishAvailability} sx={{ minHeight: 44, px: 1 }}>Publish availability</Button>
                </Stack>
              </Stack>
            </SectionCard>
          </Stack>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            {scheduleProps && <WorkerWeek {...scheduleProps} />}
            <SectionCard title="Work summary" icon={<Clock />} dense>
              <Box component="dl" sx={workSummaryGrid}>
                <KnownCount label="Active shifts" value={data?.activeCount} />
                <KnownCount label="Confirmed shifts" value={data?.confirmedCount} />
                <KnownCount label="Matching shifts" value={data?.matchedCount} />
              </Box>
              {hasPeriodCounts && <Box component="dl" sx={{ ...workSummaryGrid, mt: 1.5, pt: 1.5, borderTop: "1px solid var(--ct-border-color)" }}>
                <KnownCount label="Today" value={data?.upcoming?.today} />
                <KnownCount label="This week" value={data?.upcoming?.week} />
                <KnownCount label="This month" value={data?.upcoming?.month} />
              </Box>}
            </SectionCard>
            {openInvoices && <SectionCard title="Invoices" icon={<ReceiptText />} dense>
              <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 118px), 1fr))", gap: 1.5 }}>
                <KnownCount label="Unpaid invoices" value={data?.invoices?.count} />
                <Box>
                  <Typography component="dt" variant="body2" sx={muted}>Unpaid total</Typography>
                  <Typography component="dd" sx={{ m: 0, mt: 0.3, fontWeight: 600, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>{data?.invoices?.totalUnpaid || "Not available"}</Typography>
                </Box>
              </Box>
              {data?.invoices?.totalBilled && <Typography variant="body2" sx={{ ...muted, mt: 1.5 }}>Total billed: {data.invoices.totalBilled}</Typography>}
              <Box sx={{ mt: 0.75 }}><ViewAllLink onClick={openInvoices} destination="invoice">Open invoices</ViewAllLink></Box>
            </SectionCard>}
            <SectionCard title="Recent activity" dense>
              {!data?.activity ? <Typography variant="body2" sx={muted}>Recent activity isn’t available right now.</Typography>
                : data.activity.length === 0 ? <Typography variant="body2" sx={muted}>No recent activity yet.</Typography>
                  : <ActivityList entries={data.activity.map(event => {
                    const path = event.actionUrl || event.action_url;
                    return { title: event.title, description: event.description, time: event.time, kind: event.kind, onOpen: path ? () => openActivity(path) : undefined };
                  })} />}
            </SectionCard>
          </Stack>
        </Box>
      )}
    </Box>
  );
}
