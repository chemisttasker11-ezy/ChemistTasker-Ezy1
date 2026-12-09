import { useEffect, useState, useCallback, useRef } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { resolveDashboardPath } from "../../utils/dashboardPath";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { Check, ClipboardCheck, History, PencilLine, RefreshCw, X } from "lucide-react";
import { attendance, canManageKioskDevices, correctionTimestamp, fetchPharmaciesService, formatAttendanceMinutes, formatPharmacyShiftInstant } from "@chemisttasker/shared-core";
import PageHeader from "../../components/ui/PageHeader";
import KioskEvidenceReview from "./KioskEvidenceReview";
import ManagerWorkerPins from "./ManagerWorkerPins";
import DashboardContentState from "../../components/dashboard/DashboardContentState";
import { InitialsAvatar } from "../../components/ui/InitialsAvatar";
import { Pill } from "../../components/ui/Pill";
import { type StatusTone } from "../../components/ui/tone";
import { humanizeEnum } from "../../utils/labels";
import { getSessionGeneration, watchSession } from "../../../landing_next/shared/browser-session";


dayjs.extend(utc);
dayjs.extend(timezone);

const COVER_TYPES: Record<string, { label: string; tone: StatusTone; hint: string }> = {
  UNROSTERED_LOCAL: { label: "Not on the roster", tone: "blue", hint: "Worked at this pharmacy without a rostered shift." },
  CROSS_SITE_CHAIN: { label: "Cover from a sister store", tone: "violet", hint: "Usually works at another pharmacy in your chain." },
  CROSS_SITE_ORG: { label: "Cover from your organisation", tone: "amber", hint: "Usually works at another pharmacy in your organisation." },
  UNBOOKED_LOCUM_COVER: { label: "Unbooked locum cover", tone: "amber", hint: "No booking or pharmacy membership here. Approve before these hours are payable." },
};

const EVENT_TONES: Record<string, StatusTone> = { CLOCK_IN: "green", CLOCK_OUT: "navy" };
// A Sydney wall time can occur twice when daylight saving ends. Distinguish the
// recorded instants without changing their values or the existing correction rules.
const timeOf = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString("en-AU", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone, timeZoneName: "short",
});
const narrowTimeLabel = {
  display: { xs: "block", sm: "none" },
  fontWeight: 600,
  color: "var(--attendance-muted)",
  mb: 0.5,
} as const;
const darkAttendanceTimeline = {
  "--attendance-muted": "#A9B8D3",
  "--attendance-accent": "#B9A5F5",
  "--attendance-tint": "#262240",
  "--attendance-surface": "#142036",
  "--attendance-ink": "#EAF1FF",
  "--attendance-rule": "#354155",
  "--ct-status-green-bg": "#18372B",
  "--ct-status-green-fg": "#8EE0B3",
  "--ct-status-amber-bg": "#3C3224",
  "--ct-status-amber-fg": "#F6C77E",
} as const;

type PendingReview = {
  provisional_id: number;
  session_id: number;
  worker_id: number;
  worker_name: string;
  worker_email: string;
  started_at: string;
  ended_at: string | null;
  cover_type: "UNROSTERED_LOCAL" | "CROSS_SITE_CHAIN" | "CROSS_SITE_ORG" | "UNBOOKED_LOCUM_COVER";
  source_pharmacy_name: string | null;
  status: string;
  decision_reason: string | null;
  created_at: string;
};

type TimelineEvent = {
  break_kind?: 'PAID' | 'UNPAID' | '';
  event_id: number;
  event_type: string;
  original_timestamp: string;
  effective_timestamp: string;
  is_corrected: boolean;
  correction_id: number | null;
  correction_reason: string | null;
};

type SessionTimelineData = {
  session_id: number;
  pharmacy_id: number;
  pharmacy_name: string;
  pharmacy_timezone: string;
  worker_id: number;
  worker_name: string;
  is_provisional: boolean;
  timeline: TimelineEvent[];
};

type AttendancePharmacy = Awaited<ReturnType<typeof fetchPharmaciesService>>[number];

function knownAttendanceZone(value?: string | null) {
  if (!value) return undefined;
  try {
    new Intl.DateTimeFormat("en-AU", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

const clockOutRequired = "The worker needs to clock out before you can approve these hours.";
const hasValidClockRange = (row: PendingReview) => {
  const start = Date.parse(row.started_at);
  const end = row.ended_at ? Date.parse(row.ended_at) : NaN;
  return Number.isFinite(start) && Number.isFinite(end) && end >= start;
};
const lostAttendanceAccess = (error: unknown) => [401, 403, 404].includes((error as { status?: number } | null)?.status ?? 0);

export default function ManagerAttendanceReviewPage() {
  const { pharmacyId } = useParams<{ pharmacyId?: string }>();
  const [query] = useSearchParams();
  const requested = query.getAll("pharmacy_id");
  const values = [...(pharmacyId == null ? [] : [pharmacyId]), ...requested];
  const exact = values[0];
  const invalid = requested.length > 1 || (exact != null && (
    !/^[1-9]\d*$/.test(exact) || !Number.isSafeInteger(Number(exact)) || values.some(value => value !== exact)
  ));
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const remembered = location.state?.attendanceSelection;
  const sessionGeneration = getSessionGeneration();
  const rememberedPharmacyId = user?.id != null && remembered?.userId === user.id
    && remembered.role === user.role && remembered.sessionGeneration === sessionGeneration
    && Number.isSafeInteger(remembered.pharmacyId) && remembered.pharmacyId > 0
    ? remembered.pharmacyId as number : null;
  const rememberPharmacy = (id: number) => {
    if (user?.id == null) return;
    // Keep selection on this history entry so Back works without pinning the picker to a URL.
    const { pathname, search, hash, state } = location;
    navigate({ pathname, search, hash }, {
      replace: true,
      state: { ...state, attendanceSelection: { userId: user.id, role: user.role, sessionGeneration, pharmacyId: id } },
    });
  };
  const openDashboard = () => navigate(resolveDashboardPath(user?.role));
  if (invalid) return <DashboardContentState kind="error" title="Attendance link is unavailable"
    description="This link doesn’t identify one pharmacy. Open attendance from your workspace."
    actionLabel="Open dashboard" onAction={openDashboard} />;
  const pinnedPharmacyId = exact == null ? null : Number(exact);
  return <ManagerAttendanceReview
    key={pinnedPharmacyId ?? "workspace"}
    pinnedPharmacyId={pinnedPharmacyId}
    rememberedPharmacyId={rememberedPharmacyId}
    onRememberPharmacy={rememberPharmacy}
    onExit={openDashboard}
  />;
}

function ManagerAttendanceReview({ pinnedPharmacyId, rememberedPharmacyId, onRememberPharmacy, onExit }: {
  pinnedPharmacyId: number | null;
  rememberedPharmacyId: number | null;
  onRememberPharmacy: (id: number) => void;
  onExit: () => void;
}) {
  const { user } = useAuth();
  // Only seed the selection when mounting; a picker change already clears the old queue.
  const [preferredPharmacyId] = useState(rememberedPharmacyId);
  const [pharmacies, setPharmacies] = useState<AttendancePharmacy[]>([]);
  const [selection, setSelection] = useState<{ pharmacyId: number | ""; epoch: number }>({ pharmacyId: "", epoch: 0 });
  const { pharmacyId: selectedPharmacyId, epoch: scopeEpoch } = selection;
  const selectedPharmacy = pharmacies.find(row => row.id === selectedPharmacyId);
  const queueZone = knownAttendanceZone(selectedPharmacy?.resolvedTimezone);

  const [pendingReviews, setPendingReviews] = useState<PendingReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [alertMsg, setAlertMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [decisionFailed, setDecisionFailed] = useState(false);
  const [reviewsForbidden, setReviewsForbidden] = useState(false);

  // Approval Dialog
  const [approvingItem, setApprovingItem] = useState<PendingReview | null>(null);
  const [approvalReason, setApprovalReason] = useState("");
  const [isApproving, setIsApproving] = useState(false);

  // Rejection Dialog
  const [rejectingItem, setRejectingItem] = useState<PendingReview | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);

  // Timeline / Correction Modal
  const [timelineSessionId, setTimelineSessionId] = useState<number | null>(null);
  const [timelineData, setTimelineData] = useState<SessionTimelineData | null>(null);
  const pharmacyTimezone = knownAttendanceZone(timelineData?.pharmacy_timezone);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [timelineIssue, setTimelineIssue] = useState<"retry" | "unavailable" | null>(null);
  const focusTimelineOnLoad = useRef(false);
  const timelineTable = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (timelineData && focusTimelineOnLoad.current) {
      focusTimelineOnLoad.current = false;
      timelineTable.current?.focus();
    }
  }, [timelineData]);
  const [pharmaciesLoading, setPharmaciesLoading] = useState(true);
  const [pharmaciesFailed, setPharmaciesFailed] = useState(false);
  const [reviewsFailed, setReviewsFailed] = useState(false);

  // Manual Correction sub-state
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [correctedTimestamp, setCorrectedTimestamp] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [submittingCorrection, setSubmittingCorrection] = useState(false);

  const selectedRef = useRef(selection);
  const pharmacyRequest = useRef(0);
  const pendingRequest = useRef(0);
  const currentApprovalRows = useRef<PendingReview[]>([]);
  const timelineRequest = useRef(0);
  const writeInFlight = useRef(false);
  const mounted = useRef(false);
  const [sessionGeneration] = useState(getSessionGeneration);
  const [sessionInvalidated, setSessionInvalidated] = useState(false);
  const sessionIsCurrent = useCallback(() => mounted.current && getSessionGeneration() === sessionGeneration, [sessionGeneration]);
  const scopeIsCurrent = useCallback(() => sessionIsCurrent() && selectedRef.current.pharmacyId === selectedPharmacyId
    && selectedRef.current.epoch === scopeEpoch, [selectedPharmacyId, scopeEpoch, sessionIsCurrent]);

  const clearTimeline = useCallback(() => {
    timelineRequest.current++;
    focusTimelineOnLoad.current = false;
    setTimelineSessionId(null);
    setTimelineData(null);
    setLoadingTimeline(false);
    setTimelineIssue(null);
    setEditingEventId(null);
    setCorrectedTimestamp("");
    setCorrectionReason("");
  }, []);

  const selectPharmacy = useCallback((pharmacyId: number | "") => {
    if (!sessionIsCurrent() || writeInFlight.current || selectedRef.current.pharmacyId === pharmacyId) return false;
    const next = { pharmacyId, epoch: selectedRef.current.epoch + 1 };
    selectedRef.current = next;
    pendingRequest.current++;
    currentApprovalRows.current = [];
    setSelection(next);
    setPendingReviews([]);
    setLoadingReviews(Boolean(pharmacyId));
    setReviewsFailed(false);
    setReviewsForbidden(false);
    setDecisionFailed(false);
    setAlertMsg(null);
    setApprovingItem(null);
    setApprovalReason("");
    setRejectingItem(null);
    setRejectionReason("");
    clearTimeline();
    return true;
  }, [clearTimeline, sessionIsCurrent]);

  // Fetch pharmacies managed by this user.
  const loadPharmacies = useCallback(async () => {
    if (!sessionIsCurrent()) return;
    const request = ++pharmacyRequest.current;
    const mayApply = () => sessionIsCurrent() && request === pharmacyRequest.current;
    setPharmaciesLoading(true);
    setPharmaciesFailed(false);
    try {
      const list = await fetchPharmaciesService({});
      if (!mayApply()) return;
      setPharmacies(list);
      if (pinnedPharmacyId !== null) {
        selectPharmacy(list.some(({ id }) => id === pinnedPharmacyId) ? pinnedPharmacyId : "");
      } else if (!list.some(({ id }) => id === selectedRef.current.pharmacyId)) {
        selectPharmacy(preferredPharmacyId === null ? list[0]?.id ?? ""
          : list.some(({ id }) => id === preferredPharmacyId) ? preferredPharmacyId : "");
      }
    } catch {
      if (mayApply()) setPharmaciesFailed(true);
    } finally {
      if (mayApply()) setPharmaciesLoading(false);
    }
  }, [pinnedPharmacyId, preferredPharmacyId, selectPharmacy, sessionIsCurrent]);

  useEffect(() => {
    mounted.current = true;
    const stopWatching = watchSession(() => {
      if (getSessionGeneration() !== sessionGeneration) setSessionInvalidated(true);
    });
    void loadPharmacies();
    return () => {
      stopWatching();
      mounted.current = false;
      pharmacyRequest.current++;
      pendingRequest.current++;
      currentApprovalRows.current = [];
      timelineRequest.current++;
    };
  }, [loadPharmacies, sessionGeneration]);

  const fetchPending = useCallback(async (clearAlert = true) => {
    if (!selectedPharmacyId || !scopeIsCurrent()) return;
    const request = ++pendingRequest.current;
    currentApprovalRows.current = [];
    setApprovingItem(null);
    setApprovalReason("");
    setRejectingItem(null);
    setRejectionReason("");
    setDecisionFailed(false);
    const mayApply = () => scopeIsCurrent() && request === pendingRequest.current;
    try {
      setLoadingReviews(true);
      if (clearAlert) setAlertMsg(null);
      const rows = await attendance.getManagerPending(selectedPharmacyId);
      if (!mayApply()) return;
      if (!Array.isArray(rows)) throw new Error();
      currentApprovalRows.current = rows as PendingReview[];
      setPendingReviews(currentApprovalRows.current);
      setReviewsFailed(false);
      setReviewsForbidden(false);
    } catch (error) {
      if (!mayApply()) return;
      if (lostAttendanceAccess(error)) {
        setPendingReviews([]);
        setReviewsForbidden(true);
        clearTimeline();
      }
      setReviewsFailed(true);
      setAlertMsg({ type: "error", text: "We couldn't refresh attendance. Decisions are paused until this list updates." });
    } finally {
      if (mayApply()) setLoadingReviews(false);
    }
  }, [selectedPharmacyId, scopeIsCurrent, clearTimeline]);

  useEffect(() => {
    if (selectedPharmacyId) void fetchPending();
  }, [selectedPharmacyId, fetchPending]);

  // Handle Approval
  const approvalRead = pendingRequest.current;
  const canReview = (row: PendingReview) => scopeIsCurrent() && approvalRead === pendingRequest.current
    && currentApprovalRows.current.includes(row);
  const canApprove = (row: PendingReview) => canReview(row) && hasValidClockRange(row);
  const reviewFailed = (error: unknown) => {
    if (!scopeIsCurrent()) return;
    currentApprovalRows.current = [];
    if (lostAttendanceAccess(error)) {
      setApprovingItem(null);
      setRejectingItem(null);
      setApprovalReason("");
      setRejectionReason("");
      setPendingReviews([]);
      setReviewsFailed(true);
      setReviewsForbidden(true);
      setAlertMsg(null);
      clearTimeline();
    } else {
      setDecisionFailed(true);
    }
  };
  const handleConfirmApproval = async () => {
    if (!approvingItem || !canApprove(approvingItem) || writeInFlight.current) return;
    writeInFlight.current = true;
    setIsApproving(true);
    try {
      await attendance.approve(
        approvingItem.provisional_id,
        approvalReason.trim() || "Approved cover shift by pharmacy manager."
      );
      if (!scopeIsCurrent()) return;
      setAlertMsg({
        type: "success",
        text: `Approved hours for ${approvingItem.worker_name}.`,
      });
      setApprovingItem(null);
      setApprovalReason("");
      void fetchPending(false);
    } catch (error) {
      reviewFailed(error);
    } finally {
      writeInFlight.current = false;
      if (scopeIsCurrent()) setIsApproving(false);
    }
  };

  // Handle Rejection
  const handleConfirmRejection = async () => {
    if (!rejectingItem || !rejectionReason.trim() || !canReview(rejectingItem) || writeInFlight.current) return;
    writeInFlight.current = true;
    setIsRejecting(true);
    try {
      await attendance.reject(rejectingItem.provisional_id, rejectionReason.trim());
      if (!scopeIsCurrent()) return;
      setAlertMsg({
        type: "success",
        text: `Rejected hours for ${rejectingItem.worker_name}. The original clock records are unchanged.`,
      });
      setRejectingItem(null);
      setRejectionReason("");
      void fetchPending(false);
    } catch (error) {
      reviewFailed(error);
    } finally {
      writeInFlight.current = false;
      if (scopeIsCurrent()) setIsRejecting(false);
    }
  };

  // Open Timeline
  const openTimeline = async (sessionId: number, keyboardRecovery = false) => {
    if (!scopeIsCurrent()) return;
    focusTimelineOnLoad.current = keyboardRecovery;
    const request = ++timelineRequest.current;
    const mayApply = () => scopeIsCurrent() && request === timelineRequest.current;
    setTimelineSessionId(sessionId);
    setLoadingTimeline(true);
    setTimelineIssue(null);
    setTimelineData(null);
    setEditingEventId(null);
    try {
      const data = await attendance.getManagerTimeline(sessionId) as SessionTimelineData;
      if (!mayApply()) return;
      if (!data || !Array.isArray(data.timeline)) throw new Error("Invalid clock history");
      if (data.pharmacy_id === selectedPharmacyId && data.session_id === sessionId) setTimelineData(data);
      else setTimelineIssue("unavailable");
    } catch (error) {
      if (mayApply()) setTimelineIssue(lostAttendanceAccess(error) ? "unavailable" : "retry");
    } finally {
      if (mayApply()) setLoadingTimeline(false);
    }
  };

  // Submit Manual Event Correction
  const handleSubmitCorrection = async () => {
    if (!editingEventId || !correctedTimestamp || !correctionReason.trim() || !scopeIsCurrent() || writeInFlight.current) return;
    const original = timelineData?.timeline.find((event) => event.event_id === editingEventId)?.effective_timestamp;
    if (!original || !pharmacyTimezone) return;
    writeInFlight.current = true;
    setSubmittingCorrection(true);
    try {
      await attendance.correct(
        editingEventId,
        correctionTimestamp(correctedTimestamp, original, pharmacyTimezone),
        correctionReason.trim()
      );
      if (!scopeIsCurrent()) return;
      setAlertMsg({
        type: "success",
        text: "Clock time corrected. The original record is unchanged.",
      });
      setEditingEventId(null);
      setCorrectedTimestamp("");
      setCorrectionReason("");
      // Refresh timeline
      if (timelineSessionId) {
        openTimeline(timelineSessionId);
      }
    } catch (err: any) {
      if (!scopeIsCurrent()) return;
      setAlertMsg({
        type: "error",
        text: err?.message || "Failed to save correction.",
      });
    } finally {
      writeInFlight.current = false;
      if (scopeIsCurrent()) setSubmittingCorrection(false);
    }
  };

  // A same-user sign-in can keep this route mounted. Do not rebind its old
  // approvals or dialogs to that new browser session.
  if (sessionInvalidated || getSessionGeneration() !== sessionGeneration) {
    return <DashboardContentState
      kind="error"
      title="Your session changed"
      description="Reload to check attendance approvals."
      actionLabel="Reload"
      onAction={() => window.location.reload()}
    />;
  }

  const selectionUnavailable = preferredPharmacyId !== null && !selectedPharmacyId;
  const pharmacyPicker = pinnedPharmacyId === null && (pharmacies.length > 1 || (selectionUnavailable && pharmacies.length > 0)) ? (
    <FormControl sx={{ minWidth: { xs: 0, sm: 240 }, width: { xs: "100%", sm: "auto" } }} size="small">
      <InputLabel>Pharmacy</InputLabel>
      <Select value={selectedPharmacyId} label="Pharmacy" inputProps={{ "aria-label": "Pharmacy" }} disabled={isApproving || isRejecting || submittingCorrection} onChange={(e) => {
        const id = Number(e.target.value);
        if (pharmacies.some(pharmacy => pharmacy.id === id) && selectPharmacy(id)) onRememberPharmacy(id);
      }}>
        {pharmacies.map((p) => (
          <MenuItem key={p.id} value={p.id}>
            {p.name}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  ) : undefined;

  const actionsFor = (row: PendingReview) => (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <Button size="small" variant="outlined" startIcon={<History size={16} />} disabled={!canReview(row)}
        onClick={() => { if (canReview(row)) void openTimeline(row.session_id); }} sx={{ minHeight: 44 }}>
        Clock times
      </Button>
      <Button size="small" variant="contained" color="success" startIcon={<Check size={16} />} disabled={!canApprove(row)}
        onClick={() => { if (canApprove(row) && !writeInFlight.current) setApprovingItem(row); }} sx={{ minHeight: 44 }}>
        Approve
      </Button>
      <Button size="small" variant="outlined" color="error" startIcon={<X size={16} />} disabled={!canReview(row)}
        onClick={() => { if (canReview(row) && !writeInFlight.current) setRejectingItem(row); }} sx={{ minHeight: 44 }}>
        Reject
      </Button>
    </Stack>
  );

  let body;
  if (pharmaciesLoading || (loadingReviews && pendingReviews.length === 0)) {
    body = <DashboardContentState kind="loading" title="Loading attendance to approve…" />;
  } else if (pharmaciesFailed) {
    body = (
      <DashboardContentState
        kind="error"
        title="We couldn't load your pharmacies"
        description="Check your connection and try again."
        actionLabel="Try again"
        onAction={() => void loadPharmacies()}
      />
    );
  } else if (!selectedPharmacyId) {
    body = pinnedPharmacyId !== null || selectionUnavailable
      ? <DashboardContentState kind="error" title="Attendance access is unavailable"
          description={selectionUnavailable && pinnedPharmacyId === null && pharmacies.length > 0
            ? "This pharmacy isn’t in your current workspace. Choose another pharmacy above or open your dashboard."
            : "This pharmacy isn’t in your current workspace. Open attendance for a pharmacy you manage."}
          actionLabel="Open dashboard" onAction={onExit} />
      : <DashboardContentState kind="empty" icon={<ClipboardCheck size={26} />} title="No pharmacies to review"
          description="Attendance approvals appear here for pharmacies you manage."
          actionLabel="Open dashboard" onAction={onExit} />;
  } else if (reviewsFailed && pendingReviews.length === 0) {
    body = (
      <DashboardContentState
        kind="error"
        title={reviewsForbidden ? "Attendance access is unavailable" : "We couldn't load attendance to approve"}
        cardTitleLevel={reviewsForbidden ? "h2" : undefined}
        description={reviewsForbidden ? "If your permissions are restored, you can check this pharmacy again." : "Check your connection and try again."}
        actionLabel={reviewsForbidden ? "Open dashboard" : "Try again"}
        onAction={reviewsForbidden ? onExit : () => void fetchPending()}
        secondaryAction={reviewsForbidden ? { label: "Try again", onAction: () => void fetchPending() } : undefined}
        stableActionFocus
      />
    );
  } else if (pendingReviews.length === 0) {
    body = (
      <DashboardContentState
        kind="empty"
        icon={<ClipboardCheck size={26} />}
        title="Nothing to approve"
        description="Hours worked off the roster or by cover from another site appear here for you to approve."
      />
    );
  } else {
    body = (
      <Stack spacing={1.25} aria-busy={loadingReviews}>
        {pendingReviews.map((row) => {
          const start = Date.parse(row.started_at);
          const end = row.ended_at ? Date.parse(row.ended_at) : NaN;
          const durationMinutes = Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 60000 : null;
          const waitingForClockOut = row.ended_at == null;
          const unavailableTime = !Number.isFinite(start) || (!waitingForClockOut && durationMinutes === null);
          const cover = COVER_TYPES[row.cover_type] ?? { label: humanizeEnum(row.cover_type), tone: "neutral" as StatusTone, hint: "" };

          return (
            <Paper
              key={row.provisional_id}
              component="article"
              aria-label={row.worker_name}
              variant="outlined"
              sx={{ p: { xs: 1.75, md: 2 }, borderRadius: "var(--ct-card-radius)", borderColor: "var(--ct-border-color)", display: "flex", alignItems: { md: "center" }, flexDirection: { xs: "column", md: "row" }, justifyContent: "space-between", gap: 1.5 }}
            >
              <Stack direction="row" spacing={1.5} alignItems="flex-start" sx={{ minWidth: 0 }}>
                <InitialsAvatar name={row.worker_name} size={40} />
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography component="h3" sx={{ fontWeight: 600, fontSize: 16, color: "var(--ct-text-primary)", overflowWrap: "anywhere" }}>
                      {row.worker_name}
                    </Typography>
                    <Pill tone={waitingForClockOut || unavailableTime ? "amber" : "blue"}
                      label={waitingForClockOut ? "Needs clock-out" : unavailableTime ? "Check clock times" : "Ready to review"} />
                    <Pill tone={cover.tone} label={cover.label} title={cover.hint || undefined} />
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
                    {row.worker_email}
                    {row.source_pharmacy_name ? ` · usually at ${row.source_pharmacy_name}` : ""}
                  </Typography>
                  <Typography variant="body2" sx={{ mt: 0.5, color: "var(--ct-text-primary)", fontVariantNumeric: "tabular-nums" }}>
                    {formatPharmacyShiftInstant(row.started_at, queueZone ?? "UTC") ?? "Start time unavailable"} – {row.ended_at
                      ? formatPharmacyShiftInstant(row.ended_at, queueZone ?? "UTC") ?? "Clock-out time unavailable" : "still clocked in"}
                    {(durationMinutes !== null || unavailableTime) && <>{" · "}
                      <strong>{durationMinutes === null ? "Time unavailable" : formatAttendanceMinutes(durationMinutes)}</strong>
                    </>}
                  </Typography>
                  {waitingForClockOut ? (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: .5 }}>{clockOutRequired}</Typography>
                  ) : unavailableTime && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: .5 }}>Check the recorded clock times before choosing what to do.</Typography>
                  )}
                  {row.cover_type === "UNBOOKED_LOCUM_COVER" && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: .5, overflowWrap: "anywhere" }}>{cover.hint}</Typography>
                  )}
                </Box>
              </Stack>
              {actionsFor(row)}
            </Paper>
          );
        })}
      </Stack>
    );
  }

  return (
    <Box>
      <PageHeader
        title="Attendance approvals"
        subtitle={selectedPharmacy
          ? <><strong>{selectedPharmacy.name}</strong> · Check who still needs to clock out and review their completed hours.</>
          : "Check who still needs to clock out and review their completed hours."}
        actions={pharmacyPicker}
      />

      {/* Feedback Alerts */}
      {alertMsg && !(reviewsFailed && pendingReviews.length === 0) && (
        <Alert severity={alertMsg.type} sx={{ mb: 2 }} onClose={() => setAlertMsg(null)}>
          {alertMsg.text}
        </Alert>
      )}

      {selectedPharmacyId && !pharmaciesLoading && !reviewsForbidden && (
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" sx={{ mb: 1.5, gap: 1.5 }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ minWidth: 0 }}>
            <Typography component="h2" sx={{ fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: 22, color: "var(--ct-text-primary)" }}>
              Hours needing attention
            </Typography>
            {pendingReviews.length > 0 && <Pill tone="blue" label={`${pendingReviews.length} to check`} />}
          </Stack>
          <Button
            size="small"
            variant="outlined"
            onClick={() => void fetchPending()}
            disabled={loadingReviews}
            startIcon={loadingReviews ? <CircularProgress size={14} color="inherit" /> : <RefreshCw size={16} />}
            sx={{ minHeight: 44 }}
          >
            Refresh
          </Button>
        </Stack>
      )}
      {selectedPharmacyId && pendingReviews.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {queueZone ? "Pharmacy local time" : "Pharmacy time zone unavailable. Recorded times are shown in UTC."}
        </Typography>
      )}

      {body}
      {selectedPharmacyId && !pharmaciesLoading && !reviewsForbidden && (
        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} spacing={1} sx={{ mt: 2, mb: 2 }}>
          <Typography variant="body2" color="text.secondary">Missing a clock-out on a rostered shift? Review its timesheet instead.</Typography>
          <Button component={Link} to={`/dashboard/workforce/timesheets?pharmacy_id=${selectedPharmacyId}`} size="small" sx={{ minHeight: 44 }}>
            Open rostered timesheets
          </Button>
        </Stack>
      )}

      {selectedPharmacyId && !pharmaciesLoading && !reviewsForbidden && (
        <>
          <KioskEvidenceReview key={selectedPharmacyId} pharmacyId={Number(selectedPharmacyId)} />
          {canManageKioskDevices(user, Number(selectedPharmacyId)) && (
            <ManagerWorkerPins key={`pins-${selectedPharmacyId}`} pharmacyId={Number(selectedPharmacyId)} />
          )}
        </>
      )}

      {/* Approval Confirmation Dialog */}
      <Dialog open={!!approvingItem} onClose={isApproving ? undefined : () => setApprovingItem(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Approve {approvingItem?.worker_name}'s hours?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            This records completed work on the roster. It does not pay the worker or create pharmacy membership.
          </Typography>
          {decisionFailed && <Alert severity="warning" sx={{ mb: 2 }}>We couldn’t confirm the result. Refresh this pharmacy’s list before trying again. No decision is retried automatically.</Alert>}
          <TextField
            label="Note (optional)"
            placeholder="e.g. Confirmed cover by phone with the area manager."
            value={approvalReason}
            disabled={decisionFailed || isApproving}
            onChange={(e) => setApprovalReason(e.target.value)}
            fullWidth
            multiline
            rows={2}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setApprovingItem(null)} disabled={isApproving}>Cancel</Button>
          {decisionFailed ? <Button variant="contained" sx={{ minHeight: 44 }} onClick={() => void fetchPending()}>Refresh review list</Button> : <Button
            variant="contained"
            color="success"
            onClick={handleConfirmApproval}
            disabled={isApproving || !approvingItem || !canApprove(approvingItem)}
            startIcon={isApproving ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Approve hours
          </Button>}
        </DialogActions>
      </Dialog>

      {/* Rejection Confirmation Dialog */}
      <Dialog open={!!rejectingItem} onClose={isRejecting ? undefined : () => setRejectingItem(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Reject {rejectingItem?.worker_name}'s hours?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            The hours won't be added to the roster. The original clock records are kept for audit and disputes.
          </Typography>
          {decisionFailed && <Alert severity="warning" sx={{ mb: 2 }}>We couldn’t confirm the result. Refresh this pharmacy’s list before trying again. No decision is retried automatically.</Alert>}
          <TextField
            label="Reason"
            placeholder="e.g. Not authorised by the store manager."
            value={rejectionReason}
            disabled={decisionFailed || isRejecting}
            onChange={(e) => setRejectionReason(e.target.value)}
            helperText="Required."
            fullWidth
            required
            multiline
            rows={3}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setRejectingItem(null)} disabled={isRejecting}>Cancel</Button>
          {decisionFailed ? <Button variant="contained" sx={{ minHeight: 44 }} onClick={() => void fetchPending()}>Refresh review list</Button> : <Button
            variant="contained"
            color="error"
            onClick={handleConfirmRejection}
            disabled={isRejecting || !rejectionReason.trim() || !rejectingItem || !canReview(rejectingItem)}
            startIcon={isRejecting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Reject hours
          </Button>}
        </DialogActions>
      </Dialog>

      {/* Timeline and Corrections Modal */}
      <Dialog open={!!timelineSessionId} onClose={submittingCorrection ? undefined : clearTimeline} maxWidth="md" fullWidth
        slotProps={{ paper: { sx: { mx: { xs: 1.5, sm: 4 }, width: { xs: "calc(100% - 24px)", sm: "calc(100% - 64px)" } } } }}>
        <DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
          <span>Clock times</span>
          {timelineData && (
            <Pill
              tone={timelineData.is_provisional ? "amber" : "green"}
              label={timelineData.is_provisional ? "Off the roster" : "Rostered"}
            />
          )}
        </DialogTitle>
        <DialogContent dividers sx={{ px: { xs: 2, sm: 3 } }}>
          {loadingTimeline ? (
            <DashboardContentState compact kind="loading" title="Loading clock times…" />
          ) : timelineIssue || !timelineData ? (
            <DashboardContentState
              compact
              kind="error"
              title={timelineIssue === "unavailable" ? "Clock times unavailable" : "Couldn’t load clock times"}
              description={timelineIssue === "unavailable"
                ? "These records aren’t available for this review. Close to return to the list."
                : "Reload to see the clock times for this review."}
              actionLabel={timelineIssue === "retry" ? "Reload clock times" : undefined}
              stableActionFocus
              onAction={timelineIssue === "retry" ? () => timelineSessionId && void openTimeline(timelineSessionId, true) : undefined}
            />
          ) : (
            <Stack spacing={2.5}>
              <Typography variant="body2" color="text.secondary">
                <strong>{timelineData.worker_name}</strong> at <strong>{timelineData.pharmacy_name}</strong>. Corrections are added
                on top of the original records, which are never changed.
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {pharmacyTimezone ? "Pharmacy local time" : "Pharmacy time zone unavailable. Recorded times are shown in UTC."}
              </Typography>

              <TableContainer ref={timelineTable} role="region" aria-label="Recorded and corrected clock times" tabIndex={0}
                sx={{ border: "1px solid var(--ct-border-color)", borderRadius: "14px", containerType: { xs: "inline-size", sm: "normal" },
                  "&:focus-visible": { outline: "2px solid var(--ct-accent-strong)", outlineOffset: -2 } }}>
                <Table role="table" size="small" sx={(theme) => ({
                  "& .MuiTableCell-root": { px: { xs: 1, sm: 2 } },
                  [theme.breakpoints.down("sm")]: {
                    // The direct route uses system mode; the dashboard's explicit setting takes priority.
                    "--attendance-muted": "#5E6B8D",
                    "--attendance-accent": "#3C18A8",
                    "--attendance-tint": "#EFE9FD",
                    "--attendance-surface": "#F7F8FC",
                    "--attendance-ink": "#06123A",
                    "--attendance-rule": "#E5ECF7",
                    "--ct-status-green-bg": "#E4F5EA",
                    "--ct-status-green-fg": "#17663A",
                    "--ct-status-amber-bg": "#FDF0D9",
                    "--ct-status-amber-fg": "#8A4B00",
                    "--ct-tone-violet-bg": "var(--attendance-tint)",
                    "--ct-tone-violet-fg": "var(--attendance-accent)",
                    "html[data-ct-theme='dark'] &": darkAttendanceTimeline,
                    "@media (prefers-color-scheme: dark)": {
                      "html:not([data-ct-theme]) &": darkAttendanceTimeline,
                    },
                    display: "block",
                    "& thead": { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" },
                    "& tbody": { display: "block" },
                    "& tbody tr": {
                      display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gridTemplateAreas: "'event action' 'recorded effective'",
                      alignItems: "stretch", columnGap: 1, rowGap: 0.75,
                      p: 1.25, borderBottom: "1px solid var(--attendance-rule)",
                      "&:last-of-type": { borderBottom: 0 },
                    },
                    "& tbody td": {
                      display: "block", minWidth: 0, p: 0, border: 0,
                      color: "var(--attendance-ink)",
                      fontFamily: "var(--ct-font-body, Inter, Segoe UI, sans-serif)",
                      overflowWrap: "anywhere", lineHeight: 1.35,
                    },
                    "& tbody td:nth-of-type(1)": { gridArea: "event", alignSelf: "center" },
                    "& tbody td:nth-of-type(2), & tbody td:nth-of-type(3)": {
                      bgcolor: "var(--attendance-surface)", p: 1, borderRadius: 2,
                    },
                    "& tbody td:nth-of-type(2)": { gridArea: "recorded" },
                    "& tbody td:nth-of-type(3)": { gridArea: "effective" },
                    "& tbody td:nth-of-type(4)": { gridArea: "action", alignSelf: "center" },
                    "@container (max-width: 18rem)": {
                      "& tbody tr": { gridTemplateAreas: "'event action' 'recorded recorded' 'effective effective'" },
                    },
                  },
                })}>
                  <TableHead role="rowgroup">
                    <TableRow role="row">
                      <TableCell role="columnheader" scope="col">Event</TableCell>
                      <TableCell role="columnheader" scope="col">Recorded</TableCell>
                      <TableCell role="columnheader" scope="col">Counts as</TableCell>
                      <TableCell role="columnheader" scope="col" align="right"><Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Correct</Box></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody role="rowgroup">
                    {timelineData.timeline.map((ev) => (
                      <TableRow key={ev.event_id} role="row">
                        <TableCell role="cell">
                          <Pill tone={EVENT_TONES[ev.event_type] ?? "amber"} label={humanizeEnum(ev.event_type)} />
                          {ev.event_type === "BREAK_START" && (
                            <Typography variant="body2" sx={(theme) => ({
                              [theme.breakpoints.down("sm")]: { color: "var(--attendance-muted)" },
                            })}>{ev.break_kind === 'PAID' ? 'Paid' : ev.break_kind === 'UNPAID' ? 'Unpaid' : 'Legacy untyped'}</Typography>
                          )}
                        </TableCell>
                        <TableCell role="cell" sx={{ fontVariantNumeric: "tabular-nums" }}>
                          <Box component="span" aria-hidden="true" sx={narrowTimeLabel}>Recorded</Box>
                          {timeOf(ev.original_timestamp, pharmacyTimezone ?? "UTC")}
                        </TableCell>
                        <TableCell role="cell" sx={{ fontVariantNumeric: "tabular-nums" }}>
                          <Box component="span" aria-hidden="true" sx={narrowTimeLabel}>Counts as</Box>
                          {ev.is_corrected ? (
                            <Stack spacing={0.5} alignItems="flex-start">
                              <Box component="span" sx={(theme) => ({
                                fontWeight: 600, color: "var(--ct-accent-strong)",
                                [theme.breakpoints.down("sm")]: { color: "var(--attendance-accent)" },
                              })}>{timeOf(ev.effective_timestamp, pharmacyTimezone ?? "UTC")}</Box>
                              <Pill tone="violet" label="Corrected" title={ev.correction_reason || undefined} />
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary"
                              sx={{ color: { xs: "var(--attendance-muted)", sm: "text.secondary" } }}>Same</Typography>
                          )}
                        </TableCell>
                        <TableCell role="cell" align="right">
                          <Tooltip title="Correct this time">
                            <IconButton
                              aria-label={`Correct ${humanizeEnum(ev.event_type).toLowerCase()} time`}
                              disabled={!pharmacyTimezone}
                              onClick={() => {
                                if (!pharmacyTimezone) return;
                                setEditingEventId(ev.event_id);
                                // Both directions use pharmacy wall time even when the manager's browser is elsewhere.
                                setCorrectedTimestamp(dayjs(ev.effective_timestamp).tz(pharmacyTimezone).format("YYYY-MM-DDTHH:mm"));
                                setCorrectionReason("");
                              }}
                              sx={(theme) => ({
                                width: 44, height: 44,
                                [theme.breakpoints.down("sm")]: {
                                  color: "var(--attendance-accent)",
                                  bgcolor: "var(--attendance-tint)",
                                  borderRadius: "12px",
                                  "&:focus-visible": {
                                    outline: "2px solid var(--attendance-accent)",
                                    outlineOffset: 2,
                                  },
                                },
                              })}
                            >
                              <PencilLine size={18} aria-hidden="true" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Sub-form for editing an event timestamp */}
              {editingEventId && (
                <Paper variant="outlined" sx={{ p: 2.5, bgcolor: "var(--ct-tone-violet-bg)", borderColor: "var(--ct-border-color)", borderRadius: "14px" }}>
                  <Typography sx={{ fontWeight: 600, color: "var(--ct-text-primary)", mb: 1.5 }}>
                    Correct the {humanizeEnum(timelineData.timeline.find((ev) => ev.event_id === editingEventId)?.event_type).toLowerCase() || "event"} time
                  </Typography>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Correct date and time"
                        type="datetime-local"
                        value={correctedTimestamp}
                        onChange={(e) => setCorrectedTimestamp(e.target.value)}
                        fullWidth
                        size="small"
                        InputLabelProps={{ shrink: true }}
                        helperText="Unchanged times keep their recorded offset. Edited repeated times use the earlier occurrence."
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Reason"
                        placeholder="e.g. CCTV shows arrival at 8:55 AM"
                        value={correctionReason}
                        onChange={(e) => setCorrectionReason(e.target.value)}
                        fullWidth
                        size="small"
                        required
                      />
                    </Grid>
                  </Grid>
                  <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
                    <Button size="small" onClick={() => setEditingEventId(null)} disabled={submittingCorrection}>
                      Cancel
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      onClick={handleSubmitCorrection}
                      disabled={submittingCorrection || !correctionReason.trim()}
                      startIcon={submittingCorrection ? <CircularProgress size={14} color="inherit" /> : undefined}
                    >
                      Save correction
                    </Button>
                  </Stack>
                </Paper>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={clearTimeline} disabled={submittingCorrection} sx={{ minHeight: 44 }}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
