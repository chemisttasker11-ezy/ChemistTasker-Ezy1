import { getPharmacyById, rosterV2 } from "@chemisttasker/shared-core";
import { Box, Button, Stack, Typography } from "@mui/material";
import { visuallyHidden } from "@mui/utils";
import { CalendarDays, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getSessionGeneration, watchSession } from "../../../landing_next/shared/browser-session";
import SectionCard, { ViewAllLink } from "../ui/SectionCard";
import { rosterOutlook, rosterOutlookDates, rosterTime } from "./rosterOutlookModel";

const muted = "var(--ct-text-secondary)";
const ink = "var(--ct-text-primary)";
const dateLabel = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", timeZone: "UTC" });

type Props = {
  pharmacyId: number;
  pharmacyName: string;
  scopeKey: string;
  timezone?: string | null;
  onOpenRoster: () => void;
};
type Outlook = NonNullable<ReturnType<typeof rosterOutlook>>;
type Result = { status: "loading" | "error" | "denied" | "timezone" } |
  { status: "ready"; value: Outlook; timezone: string };

function ResultView({ value, timezone }: { value: Outlook; timezone: string }) {
  const highest = Math.max(1, ...value.days.map(({ rostered, open }) => rostered + open));
  const visible = value.todayRows.slice(0, 4);
  return <Stack spacing={2} sx={{ minWidth: 0 }}>
    <Box>
      <Typography component="h3" sx={{ color: ink, fontSize: 14, fontWeight: 700 }}>Today’s team</Typography>
      <Typography sx={{ color: muted, fontSize: 12.5, mt: 0.25 }}>Scheduled work, not live attendance. Times are local to this pharmacy.</Typography>
      {visible.length ? <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, mt: 0.75 }}>
        {visible.map((row) => <Box component="li" key={row.id} sx={{
          display: "flex", justifyContent: "space-between", flexWrap: "wrap", columnGap: 1, rowGap: 0.25,
          py: 0.65, borderTop: "1px solid var(--ct-border-color)", minWidth: 0,
        }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 650, color: ink, overflowWrap: "anywhere" }}>{row.name}</Typography>
            <Typography sx={{ fontSize: 12.5, color: muted, textTransform: "capitalize" }}>{row.role?.toLowerCase().replaceAll("_", " ") || "Staff"}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 13, color: ink }}>{row.carryOver ? "Overnight · " : ""}{rosterTime(row.start)} to {rosterTime(row.end)}</Typography>
            <Typography sx={{ fontSize: 12.5, color: muted }}>{row.status}</Typography>
          </Box>
        </Box>)}
      </Box> : <Typography sx={{ color: muted, fontSize: 13, mt: 0.75 }}>No staff listed on today’s roster.</Typography>}
      {value.todayRows.length > visible.length && <Typography sx={{ color: muted, fontSize: 12.5, mt: 0.5 }}>
        {value.todayRows.length - visible.length} more on the roster.
      </Typography>}
    </Box>
    <Box>
      <Typography component="h3" sx={{ color: ink, fontSize: 14, fontWeight: 700 }}>Next 7 days</Typography>
      <Typography sx={{ color: muted, fontSize: 12.5, mt: 0.25 }}>Assigned · unassigned roster slots. Includes unpublished plans.</Typography>
      <Box component="ul" aria-label={`Seven-day roster coverage, ${timezone}`} sx={{ listStyle: "none", p: 0, m: 0, mt: 0.75 }}>
        {value.days.map(({ date, rostered, open }) => <Box component="li" key={date} sx={{
          display: "grid", gridTemplateColumns: "minmax(52px,auto) minmax(12px,1fr) auto",
          alignItems: "center", gap: 0.75, py: 0.35, minWidth: 0,
        }}>
          <Typography component="time" dateTime={date} sx={{ fontSize: 12.5, color: ink }}>{dateLabel.format(new Date(`${date}T00:00:00Z`))}</Typography>
          <Box aria-hidden="true" sx={{ height: 5, borderRadius: 1, bgcolor: "var(--ct-border-color)", display: "flex", overflow: "hidden" }}>
            <Box data-roster-coverage-segment="assigned" sx={{ width: `${(rostered / highest) * 100}%`, bgcolor: "var(--ct-tone-violet-fg)" }} />
            <Box data-roster-coverage-segment="unassigned" sx={{ width: `${(open / highest) * 100}%`, bgcolor: "var(--ct-status-amber-fg)" }} />
          </Box>
          <Box sx={{ color: muted, fontSize: 12.5, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            <span aria-hidden="true">{rostered} · {open}</span>
            <Box component="span" sx={visuallyHidden}>{rostered} assigned, {open} unassigned</Box>
          </Box>
        </Box>)}
      </Box>
    </Box>
  </Stack>;
}

function ScopedRosterOutlook({ pharmacyId, pharmacyName, timezone, onOpenRoster }: Props) {
  const [result, setResult] = useState<Result>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let current = true;
    let dayCheck: number | undefined;
    const session = getSessionGeneration();
    const controller = new AbortController();
    const valid = () => current && session === getSessionGeneration();
    const stopWatching = watchSession(() => {
      if (current && session !== getSessionGeneration()) {
        current = false;
        controller.abort();
        setResult({ status: "denied" });
      }
    });
    setResult({ status: "loading" });
    void (async () => {
      const resolved = timezone ?? (await getPharmacyById(pharmacyId, controller.signal))?.resolved_timezone ?? null;
      if (!valid()) return;
      const now = new Date();
      const dates = rosterOutlookDates(now, resolved);
      if (!dates || !resolved) { setResult({ status: "timezone" }); return; }
      const periods = await Promise.all(dates.weeks.map((week) => rosterV2.getPeriod(pharmacyId, week)));
      if (!valid()) return;
      const value = rosterOutlook(pharmacyId, dates, periods);
      setResult(value ? { status: "ready", value, timezone: resolved } : { status: "error" });
      if (value) dayCheck = window.setInterval(() => {
        if (valid() && rosterOutlookDates(new Date(), resolved)?.today !== dates.today) {
          window.clearInterval(dayCheck);
          setAttempt((n) => n + 1);
        }
      }, 60_000);
    })().catch((error: unknown) => {
      if (!valid()) return;
      const status = typeof error === "object" && error && "status" in error ? error.status : null;
      setResult({ status: status === 401 || status === 403 || status === 404 ? "denied" : "error" });
    });
    return () => {
      current = false;
      controller.abort();
      window.clearInterval(dayCheck);
      stopWatching();
    };
  }, [attempt, pharmacyId, timezone]);

  return <SectionCard title={<span ref={title} tabIndex={-1}>Roster outlook</span>} icon={result.status === "ready" ? <Users /> : <CalendarDays />} dense
    action={<ViewAllLink onClick={onOpenRoster} destination="roster">Open roster</ViewAllLink>}>
    <Typography sx={{ color: muted, fontSize: 12.5, mb: 1, overflowWrap: "anywhere" }}>{pharmacyName}</Typography>
    {result.status === "ready" ? <ResultView value={result.value} timezone={result.timezone} /> :
      result.status === "loading" ? <Typography role="status" sx={{ color: muted, fontSize: 13 }}>Checking the roster…</Typography> :
      result.status === "error" ? <Stack spacing={0.5} alignItems="flex-start">
        <Typography role="status" sx={{ color: muted, fontSize: 13 }}>The roster outlook couldn’t load.</Typography>
        <Button onClick={() => { title.current?.focus(); setAttempt((n) => n + 1); }} sx={{ minHeight: 44 }}>Retry roster outlook</Button>
      </Stack> :
      <Typography role="status" sx={{ color: muted, fontSize: 13 }}>{result.status === "timezone"
        ? "This pharmacy’s time zone isn’t available. Open the roster to review the schedule."
        : "This roster outlook isn’t available in your current scope."}</Typography>}
  </SectionCard>;
}

export default function PharmacyRosterOutlook(props: Props) {
  return <ScopedRosterOutlook key={`${props.scopeKey}:${props.pharmacyId}:${props.timezone ?? ""}`} {...props} />;
}
