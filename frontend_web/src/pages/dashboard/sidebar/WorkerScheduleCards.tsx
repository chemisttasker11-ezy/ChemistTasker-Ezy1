import { Box, Button, Skeleton, Stack, Typography } from "@mui/material";
import { ArrowRight, CalendarClock, CalendarDays } from "lucide-react";
import { useEffect, useState } from "react";
import { formatPharmacyWallMinute } from "@chemisttasker/shared-core";
import SectionCard, { ViewAllLink } from "../../../components/ui/SectionCard";
import { formatShiftTimeRange } from "../../../utils/shiftDisplay";
import { scheduleDateLabel, workerScheduleAt } from "./workerSchedule.model";
import type { ScheduleRead } from "./useWorkerSchedule";

export function useScheduleNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}

export type ScheduleCardProps = {
  read: ScheduleRead;
  internal: boolean;
  now: number;
  retry: () => void;
  openSchedule: () => void;
  openBooking: (id: number) => void;
};

const muted = { color: "var(--ct-text-secondary)" } as const;

export function NextWorkerShift({ read, internal, now, retry, openSchedule, openBooking }: ScheduleCardProps) {
  const value = read.kind === "ready" ? workerScheduleAt(read.value, now, formatPharmacyWallMinute) : null;
  const next = value?.next;
  const label = internal ? "See the published roster" : "See all confirmed bookings";
  const heading = next && read.kind === "ready" && read.value.incomplete ? "Upcoming shift" : "Next shift";
  return (
    <SectionCard title={heading} icon={<CalendarClock />} dense>
      {read.kind === "loading" ? (
        <Box role="status" aria-label="Loading your schedule"><Skeleton width="75%" /><Skeleton width="45%" /></Box>
      ) : read.kind === "error" ? (
        <Stack alignItems="flex-start" spacing={0.5}>
          <Typography variant="body2" sx={muted}>We couldn’t load your {internal ? "published roster" : "confirmed bookings"}.</Typography>
          <Button sx={{ minHeight: 44 }} onClick={retry}>Try again</Button>
        </Stack>
      ) : next ? (
        <Stack gap={1} alignItems="flex-start" sx={{
          px: 1.5, py: 1.1, borderRadius: 1.5, border: "1px solid var(--ct-border-color)",
          backgroundImage: "linear-gradient(108deg, var(--ct-tone-cyan-bg), var(--ct-soft-primary))",
        }}>
          <Stack spacing={0.35} sx={{ minWidth: 0 }}>
            <Typography variant="body2" component="p" sx={{ color: "var(--ct-tone-cyan-fg)", fontWeight: 650 }}>
              {internal ? "Published roster" : next.start <= now ? "Scheduled now" : "Confirmed booking"}
            </Typography>
            <Typography component="p" sx={{ color: "var(--ct-text-primary)", fontWeight: 700, fontSize: { xs: 17, sm: 19 }, overflowWrap: "anywhere" }}>
              {next.pharmacy}
            </Typography>
            <Typography variant="body2" sx={muted}>
              {scheduleDateLabel(next.date)} · {formatShiftTimeRange(next.startTime, next.endTime)} (pharmacy time)
            </Typography>
            {read.kind === "ready" && read.value.incomplete && <Typography variant="body2" sx={muted}>
              Some shift times aren’t available here. Check your full schedule to see the rest.
            </Typography>}
          </Stack>
          <Button variant="outlined" endIcon={<ArrowRight size={16} />} sx={{ minHeight: 44 }}
            onClick={() => next.bookingId ? openBooking(next.bookingId) : openSchedule()}>
            {next.bookingId ? "View shift" : "Review this shift in my roster"}
          </Button>
        </Stack>
      ) : (
        <Stack alignItems="flex-start" spacing={0.5}>
          <Typography variant="body2" sx={muted}>{read.kind === "ready" && read.value.incomplete
            ? "Some shift times aren’t available here. Open your full schedule to check your next shift."
            : internal ? "No upcoming published shifts found in this roster preview." : "You don’t have any upcoming confirmed bookings."}</Typography>
          <ViewAllLink onClick={openSchedule}>{label}</ViewAllLink>
        </Stack>
      )}
    </SectionCard>
  );
}

export function WorkerWeek({ read, internal, now, openSchedule }: ScheduleCardProps) {
  if (read.kind !== "ready") return null;
  const { week } = workerScheduleAt(read.value, now, formatPharmacyWallMinute);
  const viewLabel = internal ? "See full weekly roster" : "See full booking schedule";
  return (
    <SectionCard title="My week" icon={<CalendarDays />} dense>
      <Typography variant="body2" sx={{ ...muted, mb: 0.75 }}>Next 7 days · pharmacy-local dates</Typography>
      {week.length === 0 ? (
        <Typography variant="body2" sx={muted}>{read.value.incomplete
          ? "This view may be incomplete. Check your full schedule."
          : internal ? "No published shifts at this pharmacy in the next 7 days." : "No confirmed bookings in the next 7 days."}</Typography>
      ) : (
        <Stack component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {week.map(([day, rows], index) => (
            <Box component="li" key={day} sx={{ py: 0.85, borderTop: index === 0 ? undefined : "1px solid var(--ct-border-color)" }}>
              <Typography component="h3" variant="body2" fontWeight={700}>{scheduleDateLabel(day)}</Typography>
              {rows.map(row => (
                <Typography key={row.key} variant="body2" sx={{ ...muted, mt: 0.3, overflowWrap: "anywhere" }}>
                  {formatShiftTimeRange(row.startTime, row.endTime)}{!internal && ` · ${row.pharmacy}`}
                </Typography>
              ))}
            </Box>
          ))}
        </Stack>
      )}
      <Box sx={{ mt: 0.5 }}><ViewAllLink onClick={openSchedule}>{viewLabel}</ViewAllLink></Box>
    </SectionCard>
  );
}
