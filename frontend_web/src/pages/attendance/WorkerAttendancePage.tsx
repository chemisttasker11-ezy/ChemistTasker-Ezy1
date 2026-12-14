import { formatSlotDate, formatSlotHours, formatSlotLabel } from '@chemisttasker/shared-core';
import { BRAND_COLORS } from "../../constants/brandTheme";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
  Alert,
} from "@mui/material";
import { CalendarCheck, Clock, Coffee, FileText, KeyRound, LogOut, Pause, Play, QrCode } from "lucide-react";
import moment from "moment";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { attendance, rosterV2, formatAttendanceMinutes } from "@chemisttasker/shared-core";
import type { ShiftOffer, WorkerCoverTerms, PlannedRosterBreakApi } from "@chemisttasker/shared-core";
import ShiftEngagementTermsDialog from "../dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog";
import PageHeader from "../../components/ui/PageHeader";
import IconTile from "../../components/ui/IconTile";
import DashboardContentState from "../../components/dashboard/DashboardContentState";
import { Hint } from "../../components/ui/Hint";
import { Pill } from "../../components/ui/Pill";
import { humanizeEnum } from "../../utils/labels";
import { getSessionGeneration } from "../../../landing_next/shared/browser-session";

const cardSx = { borderRadius: "var(--ct-card-radius)", border: "1px solid var(--ct-border-color)", boxShadow: "none", bgcolor: "var(--ct-surface-bg)", overflow: "hidden" };
const cardTitleSx = { fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: 19, lineHeight: 1.25, color: "var(--ct-text-primary)" };
const PAGE_SUBTITLE = "Clock in at the pharmacy counter, manage your kiosk PIN and acknowledge your published shifts.";


export interface WorkerRosterShift {
  planned_breaks?: PlannedRosterBreakApi[];
  planned_break_minutes?: number;
  assignment_id: number;
  period_id: number | null;
  pharmacy_id: number;
  pharmacy_name: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  role: string;
  is_acknowledged: boolean;
  can_acknowledge?: boolean;
  published_at?: string | null;
}

type RenderedWorkerRoster = { account: string; generation: number; verifiedWorker: boolean; shifts: WorkerRosterShift[] };

type WorkerClockStatus = {
  has_active_session: boolean;
  session_id?: number | null;
  pharmacy_id?: number | null;
  pharmacy_name?: string | null;
  started_at?: string | null;
  is_provisional?: boolean;
  is_on_break?: boolean;
  cover_type?: string | null;
};
type ClockScope = { account: string; generation: number };
type ClockStatusRead = ClockScope & (
  { kind: "pending" | "failed" } | { kind: "confirmed"; status: WorkerClockStatus }
);

// The cover-terms API is snake_case; the shared terms dialog reads the camelCase offer preview.
const camelize = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(camelize)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), camelize(item)]))
      : value;

const canAcceptCover = (cover: WorkerCoverTerms) => {
  const terms = cover.engagement_terms_preview;
  return !terms.blocked && terms.acceptance_required && terms.settlement_channel === "INVOICE";
};

export default function WorkerAttendancePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const accountKey = String(user?.id ?? user?.email ?? user?.role ?? '');
  const accountRef = useRef(accountKey);
  accountRef.current = accountKey;
  const clockBusy = useRef(false);
  const roleSegment = user?.role === "OTHER_STAFF" ? "otherstaff" : user?.role === "PHARMACIST" ? "pharmacist" : null;
  const openPaymentProfile = roleSegment ? () => navigate(`/dashboard/${roleSegment}/onboarding?step=payment`) : undefined;
  const rosterGeneration = getSessionGeneration();
  const [clockStatusRead, setClockStatusRead] = useState<ClockStatusRead | null>(null);
  const clockStatusRequest = useRef<ClockScope | null>(null);
  const currentClockRead = clockStatusRead?.account === accountKey && clockStatusRead.generation === rosterGeneration
    ? clockStatusRead : null;
  const statusInfo = currentClockRead?.kind === "confirmed" ? currentClockRead.status : null;
  const statusFailed = currentClockRead?.kind === "failed";
  const [covers, setCovers] = useState<WorkerCoverTerms[]>([]);
  const [coversFailed, setCoversFailed] = useState(false);
  const [coverDialogId, setCoverDialogId] = useState<number | null>(null);
  const [acceptingCover, setAcceptingCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const dialogCover = covers.find((cover) => cover.assignment_id === coverDialogId);
  const dialogOffers = useMemo(
    () => (dialogCover ? ([{ engagementTermsPreview: camelize(dialogCover.engagement_terms_preview) }] as unknown as ShiftOffer[]) : null),
    [dialogCover],
  );
  const [elapsedDuration, setElapsedDuration] = useState<string>(() => formatAttendanceMinutes(0));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Scan QR Modal state
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanAction, setScanAction] = useState<"CLOCK_IN" | "CLOCK_OUT">("CLOCK_IN");
  const [qrInputToken, setQrInputToken] = useState("");
  const [clockOutNote, setClockOutNote] = useState("");
  const [clockSessionId, setClockSessionId] = useState<number | undefined>();
  const [confirmDialog, setConfirmDialog] = useState<{ message: string; action: "CLOCK_IN" | "CLOCK_OUT"; token: string; observedSessionId: number; note: string } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  useEffect(() => {
    setClockOutNote('');
    setClockSessionId(undefined);
    setConfirmDialog(null);
    setScanModalOpen(false);
  }, [accountKey, statusInfo?.session_id]);

  // Kiosk PIN self-service state
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [submittingPin, setSubmittingPin] = useState(false);
  const [pinLoadError, setPinLoadError] = useState<string | null>(null);
  const [pinSaveError, setPinSaveError] = useState<string | null>(null);
  const [loadingPinPharmacies, setLoadingPinPharmacies] = useState(false);
  const [pinPharmaciesLoaded, setPinPharmaciesLoaded] = useState(false);
  const [pinPharmacies, setPinPharmacies] = useState<Array<{ id: number; name: string }>>([]);
  const [pinPharmacyId, setPinPharmacyId] = useState('');
  const [pinReadAttempt, setPinReadAttempt] = useState(0);

  useEffect(() => {
    if (!pinModalOpen) return;
    let active = true;
    setLoadingPinPharmacies(true);
    setPinPharmaciesLoaded(false);
    setPinPharmacies([]);
    setPinPharmacyId('');
    setPinLoadError(null);
    setPinSaveError(null);
    attendance.getPinPharmacies().then((data: any) => {
      if (!active) return;
      const pharmacies = data?.pharmacies;
      if (!Array.isArray(pharmacies)) throw new Error('Invalid pharmacy list');
      setPinPharmacies(pharmacies);
      setPinPharmaciesLoaded(true);
      if (pharmacies.length === 1) setPinPharmacyId(String(pharmacies[0].id));
    }).catch(() => {
      if (active) {
        setPinLoadError('Unable to load the pharmacy list.');
        setPinPharmaciesLoaded(false);
      }
    }).finally(() => {
      if (active) setLoadingPinPharmacies(false);
    });
    return () => { active = false; };
  }, [pinModalOpen, pinReadAttempt]);

  // Published Roster Shifts state
  const [renderedRoster, setRenderedRoster] = useState<RenderedWorkerRoster | null>(null);
  const rosterRef = useRef<RenderedWorkerRoster | null>(null);
  const rosterRequest = useRef(0);
  const ackInFlight = useRef<symbol | null>(null);
  const currentRoster = renderedRoster?.account === accountKey && renderedRoster.generation === rosterGeneration ? renderedRoster : null;
  const rosterShifts = currentRoster?.shifts ?? [];
  const [loadingShifts, setLoadingShifts] = useState(false);
  const [shiftsFailed, setShiftsFailed] = useState(false);
  const [acknowledgingPeriodId, setAcknowledgingPeriodId] = useState<number | null>(null);
  const [rosterNotice, setRosterNotice] = useState<{ severity: 'info' | 'error' | 'success'; text: string } | null>(null);

  const handleUpdatePin = async () => {
    if (!pinPharmacyId) { setPinSaveError('Select a pharmacy.'); return; }
    if (newPin.length < 4 || newPin.length > 6) {
      setPinSaveError("PIN must be between 4 and 6 numeric digits.");
      return;
    }
    if (newPin !== confirmNewPin) {
      setPinSaveError("PINs do not match. Please re-enter.");
      return;
    }

    setSubmittingPin(true);
    setPinSaveError(null);
    try {
      await attendance.updatePin(Number(pinPharmacyId), newPin);
      setSuccessMsg("Attendance PIN updated for the selected pharmacy. Connect its terminal to the internet when first using the new PIN.");
      setPinModalOpen(false);
      setNewPin("");
      setConfirmNewPin("");
    } catch (err: any) {
      setPinSaveError(err?.message || "Failed to update PIN.");
    } finally {
      setSubmittingPin(false);
    }
  };

  // Read before showing a clock action. A missing flag is not an inactive session.
  const fetchStatus = async () => {
    if (accountRef.current !== accountKey || getSessionGeneration() !== rosterGeneration) return;
    const previous = clockStatusRequest.current;
    if (previous?.account === accountKey && previous.generation === rosterGeneration) return;
    const scope = { account: accountKey, generation: rosterGeneration };
    clockStatusRequest.current = scope;
    const isCurrent = () => clockStatusRequest.current === scope && accountRef.current === scope.account
      && getSessionGeneration() === scope.generation;
    setClockStatusRead({ ...scope, kind: "pending" });
    setErrorMsg(null);
    try {
      const status = await attendance.getWorkerStatus();
      if (!isCurrent()) return;
      if (typeof status?.has_active_session !== "boolean") throw new Error("Invalid clock status");
      setClockStatusRead({ ...scope, kind: "confirmed", status });
    } catch {
      if (isCurrent()) setClockStatusRead({ ...scope, kind: "failed" });
    } finally {
      if (clockStatusRequest.current === scope) clockStatusRequest.current = null;
    }
  };

  // Fetch published roster shifts for the worker
  const fetchRosterShifts = async () => {
    if (accountRef.current !== accountKey || getSessionGeneration() !== rosterGeneration) return;
    const request = ++rosterRequest.current;
    rosterRef.current = null;
    const isCurrent = () => request === rosterRequest.current && accountRef.current === accountKey && getSessionGeneration() === rosterGeneration;
    try {
      setLoadingShifts(true);
      const data = await rosterV2.getWorkerRoster({}) as { worker_id?: number; shifts?: WorkerRosterShift[] };
      if (!isCurrent()) return;
      if (!Array.isArray(data?.shifts) || data.shifts.some(row => typeof row?.start_time !== 'string' || typeof row?.end_time !== 'string' || typeof row?.slot_date !== 'string') ||
        (user?.id != null && String(data.worker_id) !== String(user.id))) throw new Error('Unexpected roster response');
      const next = {
        account: accountKey, generation: rosterGeneration,
        verifiedWorker: user?.id != null && String(data?.worker_id) === String(user.id),
        shifts: data.shifts,
      };
      rosterRef.current = next;
      setRenderedRoster(next);
      setShiftsFailed(false);
      return next;
    } catch {
      if (isCurrent()) {
        setRenderedRoster(null);
        setShiftsFailed(true);
      }
    } finally {
      if (isCurrent()) setLoadingShifts(false);
    }
  };

  // Approved emergency cover is closed, so it is listed apart from the live clock-in status.
  const fetchCovers = async () => {
    try {
      setCovers(await attendance.getWorkerCoverTerms());
      setCoversFailed(false);
    } catch {
      setCoversFailed(true);
    }
  };

  const handleAcceptCover = async (payload: { engagementTermsAccepted?: boolean; independentContractorStatusConfirmed?: boolean }) => {
    if (coverDialogId == null) return;
    setAcceptingCover(true);
    setCoverError(null);
    try {
      const shown = covers.find((cover) => cover.assignment_id === coverDialogId);
      await attendance.acceptWorkerCoverTerms(coverDialogId, {
        ...payload, termsVersion: shown?.engagement_terms_preview.terms_version,
      });
      setCoverDialogId(null);
      setSuccessMsg("Engagement terms accepted for your approved cover.");
      await fetchCovers();
    } catch (err: any) {
      if (err?.status === 409 && err?.payload?.code === "TERMS_CHANGED") {
        // Discard the rejected preview before fetching a new version and consents.
        setCovers((current) => current.filter((cover) => cover.assignment_id !== coverDialogId));
        setCoverError("These terms have changed. Review the updated terms and confirm both agreements again.");
        await fetchCovers();
      } else {
        setCoverError(err?.message || "Could not accept the terms. Try again.");
      }
    } finally {
      setAcceptingCover(false);
    }
  };

  // Send only the version this worker could review in the fully rendered roster.
  const handleAcknowledgePeriod = async (periodId: number, publishedAt: string, snapshot: RenderedWorkerRoster | null) => {
    if (!snapshot || !snapshot.verifiedWorker || rosterRef.current !== snapshot || ackInFlight.current ||
      accountRef.current !== snapshot.account || getSessionGeneration() !== snapshot.generation) return;
    const action = Symbol();
    ackInFlight.current = action;
    const isCurrent = () => ackInFlight.current === action && accountRef.current === snapshot.account && getSessionGeneration() === snapshot.generation;
    setAcknowledgingPeriodId(periodId);
    setRosterNotice(null);
    try {
      const receipt = await rosterV2.acknowledge({ period_id: periodId, published_at: publishedAt }) as { status?: string; period_id?: number };
      if (!isCurrent()) return;
      if (receipt?.status !== 'ACKNOWLEDGED' || receipt.period_id !== periodId) {
        setRosterNotice({ severity: 'error', text: 'We could not confirm your acknowledgement. Check the updated roster before trying again.' });
        await fetchRosterShifts();
        return;
      }
      const refreshed = await fetchRosterShifts();
      if (!isCurrent() || !refreshed || rosterRef.current !== refreshed) return;
      const reviewedRows = refreshed.shifts.filter((row) => row.period_id === periodId);
      if (reviewedRows.length && reviewedRows.every((row) => row.published_at === publishedAt && row.is_acknowledged)) {
        setRosterNotice({ severity: 'success', text: 'Roster acknowledged.' });
      } else {
        setRosterNotice({ severity: 'info', text: 'Your roster changed. Review the updated shifts before acknowledging this week.' });
      }
    } catch (err: any) {
      if (!isCurrent()) return;
      if (err?.status === 409) {
        setRosterNotice({ severity: 'info', text: 'Your roster changed. Review the updated shifts before acknowledging this week.' });
        await fetchRosterShifts();
      } else if ([401, 403, 404].includes(err?.status)) {
        rosterRef.current = null;
        setRenderedRoster(null);
        setShiftsFailed(true);
      } else {
        setRosterNotice({ severity: 'error', text: 'We could not confirm your acknowledgement. Check your connection and try again.' });
      }
    } finally {
      if (isCurrent()) {
        ackInFlight.current = null;
        setAcknowledgingPeriodId(null);
      }
    }
  };

  useEffect(() => {
    void fetchStatus();
    return () => { clockStatusRequest.current = null; };
  }, [accountKey, rosterGeneration]);

  useEffect(() => {
    void fetchCovers();
  }, []);

  useEffect(() => {
    setRosterNotice(null);
    setAcknowledgingPeriodId(null);
    void fetchRosterShifts();
    return () => {
      rosterRequest.current++;
      rosterRef.current = null;
      ackInFlight.current = null;
    };
  }, [accountKey, rosterGeneration]);

  // Live stopwatch timer
  useEffect(() => {
    if (!statusInfo?.has_active_session || !statusInfo?.started_at) {
      setElapsedDuration(formatAttendanceMinutes(0));
      return;
    }

    const updateTimer = () => {
      const startMs = new Date(statusInfo.started_at!).getTime();
      const diffSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      const minutes = Math.floor(diffSec / 60);
      setElapsedDuration(formatAttendanceMinutes(minutes));
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [statusInfo]);

  // Handle Break Start
  const handleStartBreak = async (kind: 'PAID' | 'UNPAID') => {
    try {
      setSubmittingAction(true);
      setErrorMsg(null);
      await attendance.breakStart(kind);
      setSuccessMsg("Break started.");
      await fetchStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to start break.");
    } finally {
      setSubmittingAction(false);
    }
  };

  // Handle Break End
  const handleEndBreak = async () => {
    try {
      setSubmittingAction(true);
      setErrorMsg(null);
      await attendance.breakEnd();
      setSuccessMsg("Break ended. Resumed shift.");
      await fetchStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to end break.");
    } finally {
      setSubmittingAction(false);
    }
  };

  // Open Modal for QR Scan (Clock in or Clock out)
  const openQrModal = (action: "CLOCK_IN" | "CLOCK_OUT") => {
    setScanAction(action);
    setQrInputToken("");
    setErrorMsg(null);
    setClockSessionId(statusInfo?.session_id ?? undefined);
    setScanModalOpen(true);
  };

  // Submit Clock In / Out
  const handleQrSubmit = async (confirmOpposite = false) => {
    if (clockBusy.current) return;
    const requestedAccount = accountKey;
    const stillCurrent = () => accountRef.current === requestedAccount;
    const token = confirmDialog?.token || qrInputToken.trim();
    if (!token) {
      setErrorMsg("Please scan or paste the kiosk QR code token.");
      return;
    }

    setSubmittingAction(true);
    clockBusy.current = true;
    setErrorMsg(null);

    const action = confirmDialog?.action || scanAction;
    const note = confirmDialog?.note ?? clockOutNote;

    try {
      if (action === "CLOCK_IN") {
        const data = await attendance.clockIn(token, confirmOpposite ? { confirm_opposite: true, expected_action: action, observed_session_id: confirmDialog?.observedSessionId } : undefined) as any;
        if (!stillCurrent()) return;
        setSuccessMsg(
          data.is_provisional
            ? `Clocked in provisionally at ${data.pharmacy_name}. Pending manager review.`
            : `Clocked in successfully at ${data.pharmacy_name}.`
        );
      } else {
        const data = await attendance.clockOut(token, {
          note,
          observed_session_id: confirmDialog?.observedSessionId ?? clockSessionId,
          ...(confirmOpposite ? { confirm_opposite: true, expected_action: action } : {}),
        }) as any;
        if (!stillCurrent()) return;
        setSuccessMsg(`Clocked out successfully from ${data.pharmacy_name}.`);
        setClockOutNote('');
      }
      setScanModalOpen(false);
      setConfirmDialog(null);
      await fetchStatus();
    } catch (err: any) {
      if (!stillCurrent()) return;
      // shared-core ApiError carries the server body in `payload`.
      const errData = err?.payload;
      const is409 = err?.status === 409 && errData?.code === 'CONFIRM_OPPOSITE_ACTION';
      if (is409) {
        setConfirmDialog({
          message: errData?.message || (action === "CLOCK_IN" ? "You just clocked out. Clock in now?" : "You just clocked in. Clock out now?"),
          action,
          token,
          observedSessionId: errData.observed_session_id,
          note,
        });
        return;
      }
      setConfirmDialog(null);
      if (err?.status === 409 && errData?.code === 'STALE_CONFIRMATION') {
        setScanModalOpen(false);
        setQrInputToken("");
        await fetchStatus();
      }
      setErrorMsg(err?.payload?.error || err?.message || "QR verification or clock transition failed.");
    } finally {
      clockBusy.current = false;
      if (stillCurrent()) setSubmittingAction(false);
    }
  };

  if (!clockStatusRead || !currentClockRead) {
    return (
      <Box>
        <PageHeader title="My attendance" subtitle={PAGE_SUBTITLE} />
        <DashboardContentState kind="loading" title="Loading your attendance…" />
      </Box>
    );
  }

  const isClockedIn = statusInfo?.has_active_session;
  const isOnBreak = statusInfo?.is_on_break;
  const shiftsByPeriod = new Map<number, WorkerRosterShift[]>();
  for (const shift of rosterShifts) {
    if (shift.period_id == null) continue;
    const group = shiftsByPeriod.get(shift.period_id) ?? [];
    group.push(shift);
    shiftsByPeriod.set(shift.period_id, group);
  }
  const acknowledgementByAssignment = new Map<number, { periodId: number; publishedAt: string }>();
  if (currentRoster?.verifiedWorker) {
    for (const [periodId, shifts] of shiftsByPeriod) {
      const first = shifts[0];
      const publishedAt = first.published_at;
      if (typeof publishedAt === 'string' && Number.isFinite(Date.parse(publishedAt)) &&
        shifts.every(row => row.can_acknowledge === true && !row.is_acknowledged && row.published_at === publishedAt)) {
        acknowledgementByAssignment.set(first.assignment_id, { periodId, publishedAt });
      }
    }
  }
  const toAcknowledge = acknowledgementByAssignment.size;

  const shownCovers = covers.filter((cover) =>
    cover.status === "APPROVED"
    && (cover.engagement_terms_accepted_at || cover.engagement_terms_preview.payment_profile_incomplete
      || cover.engagement_terms_preview.pricing_missing || canAcceptCover(cover)));
  const statusPill = isClockedIn
    ? isOnBreak
      ? <Pill tone="amber" label="On break" />
      : <Pill tone="green" label="Clocked in" />
    : <Pill tone="neutral" label="Not clocked in" />;

  return (
    <Box>
      <PageHeader title="My attendance" subtitle={PAGE_SUBTITLE} />

      {/* Notifications */}
      {errorMsg && !scanModalOpen && !statusFailed && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErrorMsg(null)}>
          {errorMsg}
        </Alert>
      )}
      {successMsg && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccessMsg(null)}>
          {successMsg}
        </Alert>
      )}

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1.6fr) minmax(0, 1fr)" }, alignItems: "start" }}>
        {/* Clock-in status */}
        {currentClockRead.kind === "pending" ? (
          <DashboardContentState kind="loading" title="Checking your clock-in status…" />
        ) : statusFailed ? (
          <DashboardContentState
            kind="error"
            title="We couldn't check whether you're clocked in"
            description="Try again before clocking in or out."
            actionLabel="Try again"
            stableActionFocus
            onAction={() => void fetchStatus()}
          />
        ) : (
        <Paper sx={{ ...cardSx, ...(isClockedIn ? { borderColor: isOnBreak ? "var(--ct-status-amber-fg)" : "var(--ct-status-green-fg)" } : {}) }}>
            <>
              <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between" sx={{ p: { xs: 2, md: 2.5 }, borderBottom: "1px solid var(--ct-border-color)", gap: 1.5 }}>
                <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                  <IconTile icon={isOnBreak ? <Coffee size={22} /> : <Clock size={22} />} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography component="h2" sx={cardTitleSx}>Clock-in status</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
                      {isClockedIn ? `At ${statusInfo?.pharmacy_name || "your pharmacy"}` : "No active clock-in"}
                    </Typography>
                  </Box>
                </Stack>
                {statusPill}
              </Stack>

              <Box sx={{ p: { xs: 2.5, md: 3.5 } }}>
                {isClockedIn ? (
                  <Stack spacing={3} alignItems="center" textAlign="center">
                    {statusInfo?.is_provisional && (
                      <Alert severity="warning" sx={{ width: "100%", textAlign: "left" }}>
                        <strong>Provisional attendance.</strong> This shift wasn't on the roster (or is cover at another
                        site). Your hours are still recorded and sent to the pharmacy manager to review.
                        {statusInfo.cover_type === "UNBOOKED_LOCUM_COVER" && " A manager must approve it before it is payable."}
                      </Alert>
                    )}

                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        {isOnBreak ? "On break · shift time so far" : "Shift time so far"}
                      </Typography>
                      <Typography
                        aria-live="off"
                        sx={{
                          fontFamily: "var(--ct-font-display)",
                          fontWeight: 500,
                          fontSize: { xs: 44, md: 56 },
                          lineHeight: 1.1,
                          fontVariantNumeric: "tabular-nums",
                          color: isOnBreak ? "var(--ct-status-amber-fg)" : "var(--ct-text-primary)",
                          my: 0.5,
                        }}
                      >
                        {elapsedDuration}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Started at{" "}
                        {new Date(statusInfo?.started_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </Typography>
                    </Box>

                    <Divider sx={{ width: "100%" }} />

                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ width: "100%", maxWidth: 460 }}>
                      {isOnBreak ? (
                        <Button
                          fullWidth
                          variant="contained"
                          color="warning"
                          startIcon={submittingAction ? <CircularProgress size={16} color="inherit" /> : <Play size={18} />}
                          onClick={handleEndBreak}
                          disabled={submittingAction}
                          sx={{ minHeight: 48 }}
                        >
                          End break
                        </Button>
                      ) : (
                        <Stack spacing={1}><Button
                          fullWidth
                          variant="outlined"
                          color="warning"
                          startIcon={submittingAction ? <CircularProgress size={16} color="inherit" /> : <Pause size={18} />}
                          onClick={() => void handleStartBreak('PAID')}
                          disabled={submittingAction}
                          sx={{ minHeight: 48 }}
                        >
                          Paid break (10 min)
                        </Button>
                        <Button fullWidth variant="outlined" disabled={submittingAction} onClick={() => void handleStartBreak('UNPAID')}>Unpaid break (30 min)</Button></Stack>
                      )}
                      <Button
                        fullWidth
                        variant="contained"
                        color="error"
                        startIcon={<LogOut size={18} />}
                        onClick={() => openQrModal("CLOCK_OUT")}
                        disabled={submittingAction}
                        sx={{ minHeight: 48 }}
                      >
                        Clock out
                      </Button>
                    </Stack>
                  </Stack>
                ) : (
                  <Stack spacing={2.5} alignItems="center" textAlign="center" sx={{ py: { xs: 1, md: 2 } }}>
                    <IconTile icon={<QrCode size={28} />} size={60} />
                    <Box>
                      <Typography component="h3" sx={{ ...cardTitleSx, fontSize: 22 }}>Ready to start?</Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420, mx: "auto", mt: 0.75, textWrap: "balance" }}>
                        Scan the QR code on the pharmacy's counter screen to clock in.
                      </Typography>
                    </Box>
                    <Button
                      variant="contained"
                      startIcon={<QrCode size={18} />}
                      onClick={() => openQrModal("CLOCK_IN")}
                      sx={{ minHeight: 48, px: 4 }}
                    >
                      Scan pharmacy QR
                    </Button>
                  </Stack>
                )}
              </Box>
            </>
        </Paper>
        )}

        {/* Kiosk PIN */}
        <Paper sx={{ ...cardSx, p: { xs: 2, md: 2.5 } }}>
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <IconTile icon={<KeyRound size={22} />} tone="magenta" />
            <Box sx={{ minWidth: 0 }}>
              <Typography component="h2" sx={cardTitleSx}>Kiosk PIN</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Your 4–6 digit PIN for clocking in or out on a pharmacy's counter screen.
              </Typography>
            </Box>
          </Stack>
          <Button
            variant="outlined"
            startIcon={<KeyRound size={18} />}
            onClick={() => {
              setNewPin("");
              setConfirmNewPin("");
              setPinLoadError(null);
              setPinSaveError(null);
              setPinPharmaciesLoaded(false);
              setLoadingPinPharmacies(true);
              setPinModalOpen(true);
            }}
            sx={{ mt: 2, minHeight: 44 }}
          >
            Change PIN
          </Button>
        </Paper>
      </Box>

      {/* Approved cover awaiting the worker's engagement terms */}
      {(coversFailed || shownCovers.length > 0) && (
        <Paper component="section" aria-labelledby="cover-terms-heading" sx={{ ...cardSx, p: { xs: 2, md: 2.5 }, mt: 3 }}>
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <IconTile icon={<FileText size={22} />} tone="blue" />
            <Box sx={{ minWidth: 0 }}>
              <Typography id="cover-terms-heading" component="h2" sx={cardTitleSx}>Approved cover</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Accept the engagement terms for cover a manager approved so it can be invoiced.
              </Typography>
            </Box>
          </Stack>
          {coversFailed && (
            <Alert severity="error" sx={{ mt: 2 }} action={<Button color="inherit" size="small" onClick={() => void fetchCovers()}>Try again</Button>}>
              Unable to load your approved cover terms.
            </Alert>
          )}
          <Stack spacing={1.5} sx={{ mt: 2 }}>
            {shownCovers.map((cover) => {
              const terms = cover.engagement_terms_preview;
              const first = terms.occurrences[0];
              return (
                <Box key={cover.assignment_id} sx={{ border: "1px solid var(--ct-border-color)", borderRadius: "var(--ct-card-radius)", p: 1.5 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" sx={{ gap: 1 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography fontWeight={600}>{cover.pharmacy_name}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {humanizeEnum(cover.cover_type)}
                        {first ? ` · ${formatSlotLabel({ date: first.date, startTime: first.start_time, endTime: first.end_time })}` : ""}
                      </Typography>
                    </Box>
                    {cover.engagement_terms_accepted_at ? (
                      <Pill tone="green" label="Terms accepted" />
                    ) : terms.blocked ? null : (
                      <Button variant="contained" sx={{ minHeight: 44 }} onClick={() => { setCoverError(null); setCoverDialogId(cover.assignment_id); }}>
                        Accept terms
                      </Button>
                    )}
                  </Stack>
                  {!cover.engagement_terms_accepted_at && terms.payment_profile_incomplete && (
                    <Alert
                      severity="warning"
                      sx={{ mt: 1.5 }}
                      action={openPaymentProfile ? <Button color="inherit" size="small" onClick={openPaymentProfile}>Complete payment profile</Button> : undefined}
                    >
                      {terms.notice || "Your payment details are incomplete."}
                    </Alert>
                  )}
                  {!cover.engagement_terms_accepted_at && terms.pricing_missing && (
                    <Alert severity="info" sx={{ mt: 1.5 }}>
                      {terms.notice || "Ask the pharmacy to set its pay rates before you can accept these terms."}
                    </Alert>
                  )}
                </Box>
              );
            })}
          </Stack>
        </Paper>
      )}
      {dialogOffers && (
        <ShiftEngagementTermsDialog
          open
          offers={dialogOffers}
          loading={acceptingCover}
          error={coverError}
          onClose={() => setCoverDialogId(null)}
          onConfirm={handleAcceptCover}
          onOpenPaymentProfile={openPaymentProfile}
        />
      )}

      {/* Published shifts & acknowledgements */}
      <Box component="section" aria-labelledby="published-shifts-heading" sx={{ mt: 3 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          sx={{ mb: 1.5, gap: 1.5 }}
        >
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
            <IconTile icon={<CalendarCheck size={22} />} tone="blue" />
            <Box sx={{ minWidth: 0 }}>
              <Typography id="published-shifts-heading" component="h2" sx={cardTitleSx}>Published shifts</Typography>
              <Typography variant="body2" color="text.secondary">
                Acknowledge each published week so your manager knows you've seen it.
              </Typography>
            </Box>
          </Stack>
          {toAcknowledge > 0 && <Pill tone="amber" label={`${toAcknowledge} to acknowledge`} />}
        </Stack>

        <Box>
          {currentRoster && rosterNotice && <Alert severity={rosterNotice.severity} sx={{ mb: 1.25 }}>{rosterNotice.text}</Alert>}
          {loadingShifts && rosterShifts.length === 0 ? (
            <DashboardContentState compact kind="loading" title="Loading your published shifts…" />
          ) : shiftsFailed ? (
            <DashboardContentState
              compact
              kind="error"
              title="We couldn't load your published shifts"
              description="Check your connection and try again."
              actionLabel="Try again"
              onAction={() => void fetchRosterShifts()}
            />
          ) : rosterShifts.length === 0 ? (
            <DashboardContentState
              compact
              kind="empty"
              icon={<CalendarCheck size={26} />}
              title="No published shifts yet"
              description="Your shifts appear here once your pharmacy manager publishes the roster."
            />
          ) : (
            <Stack spacing={1.25} aria-busy={loadingShifts}>
              {rosterShifts.map((shift) => {
                const timeBand = formatSlotHours({ startTime: shift.start_time, endTime: shift.end_time });
                const isAck = shift.is_acknowledged;
                const acknowledgement = acknowledgementByAssignment.get(shift.assignment_id);
                const acknowledging = acknowledgingPeriodId === shift.period_id;

                return (
                  <Paper
                    key={shift.assignment_id}
                    variant="outlined"
                    sx={{ p: 1.75, borderRadius: "14px", borderColor: "var(--ct-border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
                  >
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                      <Box sx={{ px: 1.25, py: 0.75, borderRadius: "12px", bgcolor: "var(--ct-subtle-bg)", textAlign: "center", minWidth: 64, flexShrink: 0 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: "var(--ct-text-secondary)", textTransform: "uppercase" }}>
                          {moment(shift.slot_date).format("ddd")}
                        </Typography>
                        <Typography sx={{ fontSize: 15, fontWeight: 600, color: "var(--ct-text-primary)" }}>
                          {moment(shift.slot_date).format("D MMM")}
                        </Typography>
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Typography component="h3" sx={{ fontWeight: 600, fontSize: 16, color: "var(--ct-text-primary)", overflowWrap: "anywhere" }}>
                            {shift.pharmacy_name}
                          </Typography>
                          <Pill tone="navy" label={humanizeEnum(shift.role)} />
                        </Stack>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, fontVariantNumeric: "tabular-nums" }}>
                          {formatSlotDate(shift.slot_date)} · {timeBand}
                        </Typography>
                        {shift.planned_breaks?.map((row,index)=><Typography key={index} variant="body2">Planned {row.kind==='PAID'?'paid':'unpaid'} break: {row.minutes} min at {row.start_time} (pharmacy local time)</Typography>)}
                      </Box>
                    </Stack>

                    <Stack direction="row" spacing={1} alignItems="center">
                      {isAck ? (
                        <Pill tone="green" label="Acknowledged" />
                      ) : (
                        <>
                          {shift.can_acknowledge === false ? <Pill tone="neutral" label="Read-only roster" /> : <Pill tone="amber" label="Not acknowledged" />}
                          {acknowledgement && (
                            <Hint title="Tells your manager you've seen this week's roster.">
                              <span>
                                <Button
                                  variant="contained"
                                  size="small"
                                  onClick={() => void handleAcknowledgePeriod(acknowledgement.periodId, acknowledgement.publishedAt, currentRoster)}
                                  disabled={loadingShifts || acknowledgingPeriodId !== null}
                                  startIcon={acknowledging ? <CircularProgress size={14} color="inherit" /> : undefined}
                                  sx={{ minHeight: 40 }}
                                >
                                  Acknowledge week
                                </Button>
                              </span>
                            </Hint>
                          )}
                        </>
                      )}
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Box>
      </Box>

      {/* QR Code Input / Scanner Modal */}
      <Dialog open={scanModalOpen} onClose={submittingAction ? undefined : () => setScanModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {scanAction === "CLOCK_IN" ? "Clock in with the pharmacy QR" : "Clock out with the pharmacy QR"}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Point your camera at the QR code on the pharmacy's counter screen, or paste the code you scanned.
          </Typography>
          {errorMsg && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMsg}
            </Alert>
          )}

          <TextField
            label="QR code"
            placeholder="Paste the scanned code"
            value={qrInputToken}
            onChange={(e) => setQrInputToken(e.target.value)}
            fullWidth
            multiline
            rows={3}
            autoFocus
            sx={{ mt: 1 }}
          />
          {scanAction === 'CLOCK_OUT' && <TextField
            label="Clock-out note (optional)" value={clockOutNote}
            onChange={(event) => setClockOutNote(event.target.value)}
            helperText="Explain an early or late finish, or another attendance concern. Your manager can see this note."
            inputProps={{ maxLength: 1000 }} disabled={submittingAction || Boolean(confirmDialog)}
            multiline minRows={2} fullWidth sx={{ mt: 2 }}
          />}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setScanModalOpen(false)} disabled={submittingAction}>Cancel</Button>
          <Button
            variant="contained"
            color={scanAction === "CLOCK_IN" ? "primary" : "error"}
            onClick={() => void handleQrSubmit()}
            disabled={submittingAction || !qrInputToken.trim()}
            startIcon={submittingAction ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {scanAction === "CLOCK_IN" ? "Clock in" : "Clock out"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Double Clock Confirmation Dialog */}
      <Dialog open={Boolean(confirmDialog)} onClose={() => setConfirmDialog(null)}>
        <DialogTitle>Confirm Clock Action</DialogTitle>
        <DialogContent>
          <Typography>{confirmDialog?.message}</Typography>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setConfirmDialog(null)} disabled={submittingAction}>
            Cancel
          </Button>
          <Button
            onClick={() => void handleQrSubmit(true)}
            variant="contained"
            color="primary"
            disabled={submittingAction}
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>

      {/* Change Kiosk PIN Modal */}
      <Dialog open={pinModalOpen} onClose={submittingPin ? undefined : () => setPinModalOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Change kiosk PIN</DialogTitle>
        <DialogContent tabIndex={pinLoadError ? 0 : undefined}
          role={pinLoadError ? "region" : undefined}
          aria-label={pinLoadError ? "Pharmacy list recovery" : undefined}>
          {!pinLoadError && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Choose a 4–6 digit PIN for clocking in on this pharmacy's counter screen.
            </Typography>
          )}
          {pinLoadError && (
            <Stack spacing={1} sx={{ mb: 2 }}>
              <Alert severity="error" sx={{ "& .MuiAlert-message": {
                minWidth: 0, overflowWrap: "anywhere", overflow: "visible",
              } }}>{pinLoadError}</Alert>
              <Button variant="outlined" sx={{ alignSelf: "flex-start", minHeight: 44 }} onClick={() => {
                setLoadingPinPharmacies(true);
                setPinLoadError(null);
                setPinReadAttempt(attempt => attempt + 1);
              }}>
                Try again
              </Button>
            </Stack>
          )}
          {pinSaveError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {pinSaveError}
            </Alert>
          )}
          {loadingPinPharmacies && (
            <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
              <CircularProgress size={24} aria-label="Loading pharmacies" />
            </Box>
          )}
          {!loadingPinPharmacies && pinPharmaciesLoaded && !pinLoadError && pinPharmacies.length === 0 && (
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              <Box
                sx={{
                  p: 2,
                  borderRadius: "var(--ct-card-radius, 12px)",
                  bgcolor: "var(--ct-subtle-bg, rgba(0, 0, 0, 0.03))",
                  border: "1px solid var(--ct-border-color, rgba(0, 0, 0, 0.12))",
                }}
              >
                <Typography variant="body2" sx={{ color: "var(--ct-text-primary, inherit)", lineHeight: 1.6, mb: 1.5 }}>
                  Setting a kiosk PIN requires an accepted staff membership at that pharmacy.
                </Typography>
                <Typography variant="body2" sx={{ color: "var(--ct-text-primary, inherit)", lineHeight: 1.6, mb: 1.5 }}>
                  Booked locums clock in using the mobile app by scanning the pharmacy QR code on the counter terminal.
                </Typography>
                <Typography variant="body2" sx={{ color: "var(--ct-text-secondary, text.secondary)", lineHeight: 1.6 }}>
                  Have a pending invite? Check your{" "}
                  <a
                    href="/dashboard/admin-invitations"
                    style={{ color: `var(--ct-primary, ${BRAND_COLORS.cyan})`, fontWeight: 600, textDecoration: "underline" }}
                  >
                    invitations
                  </a>{" "}
                  to accept it.
                </Typography>
              </Box>
            </Stack>
          )}
          {!loadingPinPharmacies && pinPharmaciesLoaded && !pinLoadError && pinPharmacies.length > 0 && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField select label="Pharmacy" value={pinPharmacyId} onChange={e => setPinPharmacyId(e.target.value)} disabled={submittingPin} fullWidth>
                {pinPharmacies.map(pharmacy => <MenuItem key={pharmacy.id} value={String(pharmacy.id)}>{pharmacy.name}</MenuItem>)}
              </TextField>
              <TextField
                label="New PIN (4–6 digits)"
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                fullWidth
                autoFocus
                inputProps={{ maxLength: 6, inputMode: "numeric" }}
              />
              <TextField
                label="Confirm new PIN"
                type="password"
                value={confirmNewPin}
                onChange={(e) => setConfirmNewPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                error={confirmNewPin.length > 0 && confirmNewPin !== newPin}
                helperText={confirmNewPin.length > 0 && confirmNewPin !== newPin ? "PINs don't match yet" : " "}
                fullWidth
                inputProps={{ maxLength: 6, inputMode: "numeric" }}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setPinModalOpen(false)} disabled={submittingPin}>
            {!loadingPinPharmacies && pinPharmaciesLoaded && !pinLoadError && pinPharmacies.length === 0 ? "Close" : "Cancel"}
          </Button>
          {!loadingPinPharmacies && pinPharmaciesLoaded && !pinLoadError && pinPharmacies.length > 0 && (
            <Button
              variant="contained"
              onClick={handleUpdatePin}
              disabled={submittingPin || !pinPharmacyId || newPin.length < 4 || newPin !== confirmNewPin}
              startIcon={submittingPin ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              Save PIN
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}
