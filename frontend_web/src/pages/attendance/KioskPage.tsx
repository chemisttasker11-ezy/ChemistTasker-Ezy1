import { useEffect, useState, useRef, useCallback } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
  Alert,
} from "@mui/material";
import { QRCodeSVG } from "qrcode.react";
import { formatPharmacyShiftInstant } from "@chemisttasker/shared-core";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import DialpadIcon from "@mui/icons-material/Dialpad";
import QrCode2Icon from "@mui/icons-material/QrCode2";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import SettingsIcon from "@mui/icons-material/Settings";
import BackspaceIcon from "@mui/icons-material/Backspace";
import VpnKeyIcon from "@mui/icons-material/VpnKey";
import EmailIcon from "@mui/icons-material/Email";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import RestaurantIcon from "@mui/icons-material/Restaurant";
import CoffeeIcon from "@mui/icons-material/Coffee";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import RefreshIcon from "@mui/icons-material/Refresh";
import KioskSetup from "../../kiosk/KioskSetup";
import { API_BASE_URL } from "../../constants/api";
import { clearTokens } from "../../utils/tokenService";
import {
  getDesktopKioskStatus,
  getDesktopOnlineQr,
  getDesktopPendingCount,
  verifyDesktopDashboardPin,
  disconnectDesktopKiosk,
  syncDesktopNow,
  isDesktopKiosk,
  pairDesktopKiosk,
  captureDesktopPinAttendance,
  prepareDesktopCaptureRequest,
  confirmDesktopCaptureReceipt,
} from "../../kiosk/desktopBridge";
import {
  kioskClient,
  KIOSK_TOKEN_KEY,
  KIOSK_PHARMACY_NAME_KEY,
  KIOSK_PHARMACY_ID_KEY,
} from "./KioskPage.runtime";
import KioskActivationView from "./KioskActivationView";
import KioskBreakDialog, { type KioskStaffLookup } from "./KioskBreakDialog";

// The shared counter runs at a distance and in changing pharmacy lighting.
const counter = {
  backdrop: "#edf1f5",
  ink: "#021F4C",
  muted: "#435970",
  line: "#cfdae5",
  accent: "#028DE0",
  key: "#f4f7fa",
  focus: "#01C2D9",
};
const counterAction = {
  minHeight: 44,
  color: counter.accent,
  borderColor: "#8fa6bd",
  bgcolor: "#fff",
  borderRadius: 2,
  textTransform: "none",
  fontWeight: 650,
  "&:hover": { bgcolor: "#e8f0f8", borderColor: counter.accent },
  "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
  "&.Mui-disabled": { color: counter.muted, borderColor: counter.line },
} as const;

// Manager-only tools keep the counter's navy/teal identity, with color reserved
// for the current queue, its result and actions that change the terminal.
const managerSettings = {
  surface: "#122235",
  raised: "#192e44",
  edge: "#38526a",
  ink: "#f3f8fd",
  muted: "#c3d2e1",
  accent: "#79e3ee",
  caution: "#ffda9a",
  danger: "#ffc6c2",
  statusEdge: { error: "#86535a", warning: "#786442", info: "#4a707f", success: "#4c775f" },
  statusInk: { error: "#ffd4d0", warning: "#ffda9a", info: "#bee9f2", success: "#bfedcc" },
};
const managerAction = {
  minWidth: 0,
  minHeight: 44,
  borderRadius: 2,
  px: { xs: 1, sm: 2 },
  textTransform: "none",
  lineHeight: 1.25,
  fontWeight: 750,
  "&.Mui-focusVisible": { outline: `2px solid ${managerSettings.accent}`, outlineOffset: 2 },
};

type DesktopStartup = 'checking' | 'unavailable' | 'unpaired' | 'paired';

type PharmacyClockSource = {
  pharmacy_id?: number | null;
  installation_id?: string | null;
  pharmacy_timezone?: string | null;
};
type PharmacyClockScope = { pharmacyId: number | null; installationId: string | null };

type AttendanceAction = "CLOCKED_IN" | "CLOCKED_OUT" | "BREAK_START" | "BREAK_END";
type AttendanceReceipt = {
  action: AttendanceAction;
  workerName: string;
  instant?: string | null;
  clockScope: PharmacyClockScope;
  source?: "server" | "local";
  queued?: boolean;
  recovered?: boolean;
  isProvisional?: boolean;
  customMessage?: string;
};

const actionLabel: Record<AttendanceAction, string> = {
  CLOCKED_IN: "Clock-in",
  CLOCKED_OUT: "Clock-out",
  BREAK_START: "Break start",
  BREAK_END: "Break end",
};

const unconfirmedAttendanceGuidance = "Ask your manager to check attendance before entering it again.";
const unconfirmedAttendance = `This kiosk couldn’t confirm the result. ${unconfirmedAttendanceGuidance}`;

function desktopAttendanceError(error: unknown): string {
  const message = String(error);
  if (message.includes("KIOSK_REVOKED")) return "This kiosk can’t record attendance. Tell your manager.";
  // Keep actionable, known local rejections. Do not expose transport/storage
  // diagnostics or imply that an interrupted response means no entry exists.
  const known: Record<string, string> = {
    "Invalid worker PIN": "Check your staff PIN. If you need a reset, use the ChemistTasker app.",
    "Worker PIN is temporarily locked on this kiosk": "This PIN is temporarily locked. Tell your manager.",
    "This kiosk already has you clocked in; choose Clock Out": "This kiosk already has you clocked in. Choose Clock Out if you’re leaving.",
    "This kiosk does not have an active local session; choose Clock In or reconnect for reconciliation": "This kiosk has no active clock-in. If you already clocked in, ask your manager to check before entering it again.",
    "A break can start only while clocked in and not already on break": "You can start a break only after clocking in and when no break is active.",
    "This kiosk does not have an active break to end": "This kiosk has no active break to end. If you already started a break, tell your manager.",
    "Local attendance state requires online reconciliation before another action": "Reconnect this kiosk before recording another entry. Tell your manager if it can’t reconnect.",
  };
  return Object.prototype.hasOwnProperty.call(known, message) ? known[message] : unconfirmedAttendance;
}

type SyncFeedback = { severity: "info" | "success" | "warning"; lines: string[] };

function syncFeedback(receipt: unknown, pending: number | null): SyncFeedback {
  const results: unknown[] | null = receipt && typeof receipt === "object"
    && "results" in receipt && Array.isArray(receipt.results) ? receipt.results : null;
  const revoked = Boolean(receipt && typeof receipt === "object"
    && "device_revoked" in receipt && receipt.device_revoked === true);
  const counts = { accepted: 0, already_received: 0, needs_review: 0, rejected: 0 };
  let unconfirmed = results === null;
  for (const row of results ?? []) {
    const outcome = row && typeof row === "object" && "result" in row ? row.result : null;
    if (outcome === "accepted" || outcome === "already_received" || outcome === "needs_review" || outcome === "rejected") {
      counts[outcome]++;
    } else {
      unconfirmed = true;
    }
  }

  const { accepted, already_received: received, needs_review: review, rejected } = counts;
  const events = (n: number) => `${n} attendance event${n === 1 ? "" : "s"}`;
  const messages: string[] = [];
  if (revoked) messages.push("This kiosk registration was revoked.");
  if (accepted) messages.push(`${events(accepted)} accepted by ChemistTasker in this sync.`);
  if (review) messages.push(`${events(review)} ${review === 1 ? "needs" : "need"} manager review and did not count as attendance yet.`);
  if (rejected) messages.push(`${events(rejected)} ${rejected === 1 ? "was" : "were"} rejected and ${rejected === 1 ? "was" : "were"} not applied. Check the attendance records in ChemistTasker.`);
  if (received) messages.push(`${events(received)} ${received === 1 ? "was" : "were"} already received. Attendance status was not confirmed by this sync.`);
  if (unconfirmed) messages.push(`${accepted || received || review || rejected ? "Some sync results" : "Sync results"} could not be confirmed. Check the connection and try Sync Now again.`);
  if (pending) messages.push(`${events(pending)} still waiting to upload.${unconfirmed ? "" : " Try Sync Now again when connected."}`);

  return {
    severity: revoked || review || rejected || unconfirmed || pending ? "warning" : accepted && !received ? "success" : "info",
    lines: messages.length > 0 ? messages : ["No new attendance results from this sync."],
  };
}

export default function KioskPage() {
  const desktopRuntime = isDesktopKiosk();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  // Device state
  const [deviceToken, setDeviceToken] = useState<string | null>(
    () => desktopRuntime ? null : localStorage.getItem(KIOSK_TOKEN_KEY)
  );
  const [desktopStartup, setDesktopStartup] = useState<DesktopStartup>('checking');
  const desktopStatusRequest = useRef<object | null>(null);
  const desktopStartupRegion = useRef<HTMLElement | null>(null);
  const [pharmacyName, setPharmacyName] = useState<string>(
    localStorage.getItem(KIOSK_PHARMACY_NAME_KEY) || "Pharmacy Counter"
  );
  const [pharmacyTimeZone, setPharmacyTimeZone] = useState<string | null>(null);
  const clockScope = useRef<PharmacyClockScope>({
    pharmacyId: desktopRuntime ? null : (Number(localStorage.getItem(KIOSK_PHARMACY_ID_KEY)) || null),
    installationId: null,
  });
  const startPharmacyClock = useCallback((source?: PharmacyClockSource) => {
    clockScope.current = { pharmacyId: source?.pharmacy_id ?? null, installationId: source?.installation_id ?? null };
    setPharmacyTimeZone(typeof source?.pharmacy_timezone === "string" ? source.pharmacy_timezone : null);
  }, []);
  const refreshPharmacyClock = useCallback((source: PharmacyClockSource, scope: PharmacyClockScope) => {
    if (clockScope.current !== scope || !source.pharmacy_id
      || (scope.pharmacyId != null && source.pharmacy_id !== scope.pharmacyId)) return;
    scope.pharmacyId = source.pharmacy_id;
    if (source.pharmacy_timezone === null || typeof source.pharmacy_timezone === "string") {
      setPharmacyTimeZone(source.pharmacy_timezone);
    }
  }, []);
  const refreshNativePharmacyClock = useCallback((scope: PharmacyClockScope) => {
    void getDesktopKioskStatus().then(status => {
      if (status.paired && status.installation_id === scope.installationId) refreshPharmacyClock(status, scope);
    }).catch(() => undefined);
  }, [refreshPharmacyClock]);

  // Activation modal state
  const [activationPharmacyId, setActivationPharmacyId] = useState("");
  const [activationDeviceName, setActivationDeviceName] = useState("Front Counter Tablet");
  const [dashboardPin, setDashboardPin] = useState("");
  const [dashboardPinConfirm, setDashboardPinConfirm] = useState("");
  const [activationError, setActivationError] = useState<string | null>(null);
  const [isActivating, setIsActivating] = useState(false);
  const [showDeactivateDialog, setShowDeactivateDialog] = useState(false);
  const [showSettingsUnlock, setShowSettingsUnlock] = useState(false);
  const [settingsPin, setSettingsPin] = useState("");
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsMessage, setSettingsMessage] = useState<SyncFeedback | null>(null);
  const settingsHaveMultipleOutcomes = (settingsMessage?.lines.length ?? 0) > 1;
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [pendingDisconnectCount, setPendingDisconnectCount] = useState<number | null>(null);
  const settingsPrimaryInFlight = useRef(false);
  const settingsUnlockInFlight = useRef(false);

  // 6-digit Mobile Pairing Code state
  const [pairingCode, setPairingCode] = useState("");
  const [pairingMode, setPairingMode] = useState<"CODE" | "LEGACY">("CODE");
  const [requestNotificationFeedback, setRequestNotificationFeedback] = useState<{ severity: "info" | "warning"; text: string } | null>(null);
  const [isRequestingCode, setIsRequestingCode] = useState(false);
  const [showRequestCodeBox, setShowRequestCodeBox] = useState(false);

  // QR state
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const [qrLoading, setQrLoading] = useState<boolean>(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrRevoked, setQrRevoked] = useState(false);

  // PIN mode state
  const [, setPinMode] = useState<boolean>(false);
  const [identifier, setIdentifier] = useState<string>("");
  const [pin, setPin] = useState<string>("");
  const [pinSubmitting, setPinSubmitting] = useState<boolean>(false);
  const pinInFlight = useRef(false);
  const pinRetry = useRef<{ requestId: string; identifier: string; pin: string; deviceToken: string | null } | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinLocked, setPinLocked] = useState<boolean>(false);
  const counterPinFeedback = useRef<HTMLDivElement>(null);
  const pinResultUnconfirmed = pinError === unconfirmedAttendance;
  const offerUnconfirmedExit = desktopRuntime && pinResultUnconfirmed;
  const [requestedPinAction, setRequestedPinAction] = useState<
    "CLOCK_IN" | "CLOCK_OUT" | "BREAK_START" | "BREAK_END"
  >("CLOCK_IN");
  const [requestedBreakKind, setRequestedBreakKind] = useState<'PAID' | 'UNPAID' | null>(null);
  // shortcut: lost on kiosk restart, upgrade by asking the native store
  const desktopRecentActions = useRef<Map<string, { action: string; timestamp: number }>>(new Map());
  // Same canonical form as the native credential store (identifier.trim().to_lowercase()).
  const recentActionKey = (ident: string) => ident.trim().toLowerCase();
  const [doubleClockDialog, setDoubleClockDialog] = useState<{
    message: string;
    isDesktop: boolean;
    setup?: boolean;
    requestId?: string;
    // Echoed on confirm so the server refuses a prompt that no longer matches the worker's state.
    expectedAction?: string;
    observedSessionId?: number | null;
    identifier: string;
    pin: string;
    desktopAction?: "CLOCK_IN" | "CLOCK_OUT" | "BREAK_START" | "BREAK_END";
  } | null>(null);
  const [confirmInFlight, setConfirmInFlight] = useState(false);

  // First-time PIN setup state
  const [setupStep, setSetupStep] = useState<"IDLE" | "SETUP_REQUIRED">("IDLE");
  // On a compact counter the keypad can scroll. Keep the response in view
  // without moving keyboard focus or interrupting the existing live alert.
  useEffect(() => {
    if (pinError && setupStep === "IDLE")
      counterPinFeedback.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }, [pinError, setupStep]);
  const [setupWorkerName, setSetupWorkerName] = useState<string>("");
  const [setupMaskedEmail, setSetupMaskedEmail] = useState<string>("");
  const [setupOtp, setSetupOtp] = useState<string>("");
  const [setupNewPin, setSetupNewPin] = useState<string>("");
  const [setupConfirmPin, setSetupConfirmPin] = useState<string>("");
  const [activeSetupField, setActiveSetupField] = useState<"OTP" | "PIN" | "CONFIRM">("OTP");
  const setupOtpInput = useRef<HTMLInputElement | null>(null);
  const setupNewPinInput = useRef<HTMLInputElement | null>(null);
  const setupConfirmPinInput = useRef<HTMLInputElement | null>(null);
  const returnToStaffIdentifier = useRef(false);
  const [setupLoading, setSetupLoading] = useState<boolean>(false);

  // Break Station State
  const [breakDialogOpen, setBreakDialogOpen] = useState<boolean>(false);
  const [breakActionType, setBreakActionType] = useState<"LUNCH_30" | "TEA_10" | "END">("LUNCH_30");
  const [activeStaffList, setActiveStaffList] = useState<Array<{
    worker_id: number;
    worker_name: string;
    email: string;
    role: string;
    session_id: number;
    started_at: string;
    is_on_break: boolean;
    break_started_at: string | null;
    break_elapsed_seconds: number;
    has_pin: boolean;
  }>>([]);
  const [staffLookup, setStaffLookup] = useState<KioskStaffLookup>("loading");
  const activeStaffRequest = useRef<object | null>(null);
  const [selectedStaffForBreak, setSelectedStaffForBreak] = useState<{
    worker_id: number;
    worker_name: string;
    is_on_break: boolean;
    has_pin: boolean;
  } | null>(null);
  const [breakConfirmPin, setBreakConfirmPin] = useState<string>("");
  const [breakSubmitting, setBreakSubmitting] = useState<boolean>(false);
  const [breakError, setBreakError] = useState<string | null>(null);

  const [actionReceipt, setActionReceipt] = useState<AttendanceReceipt | null>(null);
  const receiptRegion = useRef<HTMLElement | null>(null);
  const staffIdentifierInput = useRef<HTMLInputElement | null>(null);
  const settingsPinInput = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (showSettingsUnlock && settingsError && !settingsBusy) settingsPinInput.current?.focus();
  }, [showSettingsUnlock, settingsError, settingsBusy]);
  useEffect(() => {
    if (setupStep === "SETUP_REQUIRED") {
      setupOtpInput.current?.focus();
    } else if (returnToStaffIdentifier.current) {
      returnToStaffIdentifier.current = false;
      staffIdentifierInput.current?.focus();
    }
  }, [setupStep]);
  const publishReceipt = (receipt: AttendanceReceipt) => {
    if (clockScope.current === receipt.clockScope) setActionReceipt(receipt);
  };
  const returnFromReceipt = useRef(false);
  const dismissReceipt = useCallback(() => {
    returnFromReceipt.current = !!receiptRegion.current?.contains(document.activeElement);
    setActionReceipt(null);
  }, []);
  const visibleReceipt = actionReceipt?.clockScope === clockScope.current ? actionReceipt : null;
  useEffect(() => {
    if (!visibleReceipt && returnFromReceipt.current) {
      returnFromReceipt.current = false;
      staffIdentifierInput.current?.focus();
    }
  }, [visibleReceipt]);

  // Format the terminal's clock for the pharmacy without changing any attendance timestamps.
  const [clockInstant, setClockInstant] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setClockInstant(new Date().toISOString()), 1000);
    return () => clearInterval(timer);
  }, []);
  const currentTime = formatPharmacyShiftInstant(clockInstant, pharmacyTimeZone);
  const recordedTime = typeof visibleReceipt?.instant === "string"
    ? formatPharmacyShiftInstant(visibleReceipt.instant, pharmacyTimeZone) : null;

  const fetchingQrScope = useRef<PharmacyClockScope | null>(null);

  const checkDesktopStatus = useCallback(async () => {
    if (!desktopRuntime || desktopStatusRequest.current) return;
    const request = {};
    const scope = clockScope.current;
    desktopStatusRequest.current = request;
    const current = () => desktopStatusRequest.current === request && clockScope.current === scope;
    setDesktopStartup('checking');
    try {
      const status = await getDesktopKioskStatus();
      if (!current()) return;
      if (status?.paired === false) {
        setDesktopStartup('unpaired');
      } else if (status?.paired === true) {
        startPharmacyClock(status);
        setDeviceToken("tauri-secure-device");
        setPharmacyName(status.pharmacy_name || "Pharmacy Counter");
        setDesktopStartup('paired');
      } else {
        setDesktopStartup('unavailable');
      }
    } catch {
      if (current()) setDesktopStartup('unavailable');
    } finally {
      if (desktopStatusRequest.current === request) desktopStatusRequest.current = null;
    }
  }, [desktopRuntime, startPharmacyClock]);

  useEffect(() => {
    void checkDesktopStatus();
    return () => { desktopStatusRequest.current = null; };
  }, [checkDesktopStatus]);

  // Fetch rotating QR from server (30s TTL)
  const fetchQR = useCallback(async () => {
    const scope = clockScope.current;
    if (!deviceToken || fetchingQrScope.current === scope) return;
    try {
      fetchingQrScope.current = scope;
      setQrLoading(true);

      const data = desktopRuntime
        ? await getDesktopOnlineQr()
        : (await kioskClient.post(
            "/attendance/kiosk/qr/",
            {},
            { headers: { "X-Device-Token": deviceToken } }
          )).data;

      if (clockScope.current !== scope) return;
      if (desktopRuntime) refreshNativePharmacyClock(scope);
      else refreshPharmacyClock(data, scope);
      setQrToken(data.qr_token);
      setQrError(null);
      setQrRevoked(false);
      setExpiresAt(data.expires_at);
      if (data.pharmacy_name) {
        setPharmacyName(data.pharmacy_name);
        if (!desktopRuntime) {
          localStorage.setItem(KIOSK_PHARMACY_NAME_KEY, data.pharmacy_name);
        }
      }
      const expiry = new Date(data.expires_at).getTime();
      const refreshWindow = Math.max(1, Number(data.refresh_interval_seconds) || 30);
      const remaining = Math.max(0, Math.min(refreshWindow, Math.round((expiry - Date.now()) / 1000)));
      setCountdownSeconds(remaining);
    } catch (err: any) {
      if (clockScope.current !== scope) return;
      setQrToken(null);
      setExpiresAt(null);
      setCountdownSeconds(0);
      const rawDesktopError = desktopRuntime ? String(err) : "";
      const revoked = rawDesktopError.includes("KIOSK_REVOKED");
      setQrRevoked(revoked || (!desktopRuntime && err.response?.status === 401));
      const msg = desktopRuntime
        ? rawDesktopError.replace(/^KIOSK_REVOKED:\s*/, "")
        : err.response?.data?.error || "Device inactive or network error.";
      setQrError(
        desktopRuntime
          ? revoked
            ? `${msg} Manager re-pairing is required before this terminal can record attendance.`
            : `${msg} Use your attendance PIN while QR is unavailable.`
          : msg
      );
      if (!desktopRuntime && err.response?.status === 401) {
        // Browser kiosk device revoked.
        startPharmacyClock();
        setDeviceToken(null);
        localStorage.removeItem(KIOSK_TOKEN_KEY);
      }
    } finally {
      if (fetchingQrScope.current === scope) fetchingQrScope.current = null;
      if (clockScope.current === scope) setQrLoading(false);
    }
  }, [desktopRuntime, deviceToken, refreshNativePharmacyClock, refreshPharmacyClock, startPharmacyClock]);

  // Initial fetch and rotation loop
  useEffect(() => {
    if (!deviceToken) return;
    fetchQR();
  }, [deviceToken, fetchQR]);

  // Countdown timer for rotating QR (every 30 seconds)
  useEffect(() => {
    if (!expiresAt || !deviceToken) return;
    const interval = setInterval(() => {
      const expiry = new Date(expiresAt).getTime();
      const diff = Math.max(0, Math.round((expiry - Date.now()) / 1000));
      setCountdownSeconds(diff);
      if (diff <= 1) {
        fetchQR();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAt, deviceToken, fetchQR]);

  // A failed QR fetch has no expiry to drive the rotation timer. Retry after
  // transient outages, while leaving revoked devices for manager re-pairing.
  useEffect(() => {
    if (!deviceToken || !qrError || qrRevoked) return;
    const interval = setInterval(fetchQR, 10000);
    return () => clearInterval(interval);
  }, [deviceToken, qrError, qrRevoked, fetchQR]);

  // Keep the existing brief privacy window on the shared counter. Focus makes
  // the in-flow result reachable even when a PIN was entered in a scrolled view.
  useEffect(() => {
    if (!visibleReceipt) return;
    receiptRegion.current?.focus();
    const timer = setTimeout(dismissReceipt, 6000);
    return () => clearTimeout(timer);
  }, [visibleReceipt, dismissReceipt]);

  // Handle Kiosk Activation
  const handleActivate = async () => {
    if (!activationPharmacyId) {
      setActivationError("Please enter your Pharmacy ID.");
      return;
    }
    setIsActivating(true);
    setActivationError(null);
    try {
      const res = await kioskClient.post("/attendance/kiosk/activate/", {
        pharmacy_id: parseInt(activationPharmacyId),
        device_name: activationDeviceName,
      });
      const token = res.data.device_token;
      const name = res.data.pharmacy_name;
      startPharmacyClock(res.data);
      setDeviceToken(token);
      setPharmacyName(name);
      localStorage.setItem(KIOSK_TOKEN_KEY, token);
      localStorage.setItem(KIOSK_PHARMACY_NAME_KEY, name);
      localStorage.setItem(KIOSK_PHARMACY_ID_KEY, activationPharmacyId);

      // Security rule: Clear activating manager's browser credentials immediately
      clearTokens();
      try {
        await kioskClient.post("/users/logout/", {});
      } catch {
        // Ignore logout errors if session was already stateless
      }
    } catch (err: any) {
      setActivationError(
        err.response?.data?.error || "Failed to activate kiosk. Ensure you are an authorized owner/manager."
      );
    } finally {
      setIsActivating(false);
    }
  };

  // Handle 6-Digit Mobile Pairing Code Redemption
  const handlePairWithCode = async () => {
    const cleanedCode = pairingCode.replace(/[\s-]/g, "");
    if (!cleanedCode || cleanedCode.length !== 6) {
      setActivationError("Please enter your 6-digit pairing code.");
      return;
    }
    setIsActivating(true);
    setActivationError(null);
    try {
      if (desktopRuntime) {
        if (dashboardPin.length < 6 || dashboardPin !== dashboardPinConfirm) {
          setActivationError("Create and confirm a matching 6-digit Dashboard Access PIN.");
          return;
        }
        const status = await pairDesktopKiosk({
          pairingCode: cleanedCode,
          deviceName: activationDeviceName,
          apiBaseUrl: API_BASE_URL,
          appVersion: "0.1.0",
          dashboardPin,
        });
        startPharmacyClock(status);
        setDeviceToken("tauri-secure-device");
        setPharmacyName(status.pharmacy_name || "Pharmacy Counter");
        return;
      }
      const res = await kioskClient.post("/attendance/kiosk/pairing/pair/", {
        pairing_code: cleanedCode,
        device_name: activationDeviceName,
      });
      const token = res.data.device_token;
      const name = res.data.pharmacy_name;
      const pid = String(res.data.pharmacy_id);
      startPharmacyClock(res.data);
      setDeviceToken(token);
      setPharmacyName(name);
      localStorage.setItem(KIOSK_TOKEN_KEY, token);
      localStorage.setItem(KIOSK_PHARMACY_NAME_KEY, name);
      localStorage.setItem(KIOSK_PHARMACY_ID_KEY, pid);
    } catch (err: any) {
      setActivationError(
        err.response?.data?.error || "Invalid or expired pairing code. Please request a new code from the mobile app."
      );
    } finally {
      setIsActivating(false);
    }
  };

  // Code issuance and email delivery have separate outcomes.
  const handleRequestPairingNotification = async () => {
    if (!activationPharmacyId) {
      setActivationError("Enter your Pharmacy ID to request a pairing code.");
      return;
    }
    setIsRequestingCode(true);
    setActivationError(null);
    setRequestNotificationFeedback(null);
    try {
      const res = await kioskClient.post("/attendance/kiosk/pairing/request/", {
        pharmacy_id: parseInt(activationPharmacyId),
        device_name: activationDeviceName,
        client_kind: desktopRuntime ? "NATIVE_OFFLINE" : "WEB_ONLINE",
      });
      const issuedCode = res.data.pairing_code;
      if (issuedCode) setPairingCode(issuedCode);
      if (res.data.email_delivery === "FAILED") {
        setRequestNotificationFeedback({ severity: "warning", text: issuedCode
          ? "We couldn't send the email. You can still use the pairing code shown here."
          : "We couldn't send the email. Request a new pairing code." });
      } else if (res.data.email_delivery === "ACCEPTED") {
        setRequestNotificationFeedback({ severity: "info", text: issuedCode
          ? "Check your registered email for the pairing code, or use the code shown here."
          : "Check your registered email for the pairing code." });
      } else {
        setRequestNotificationFeedback({ severity: "info", text: issuedCode
          ? "Your pairing code is ready. Use the code shown here."
          : "Check the signed-in dashboard or mobile app for the pairing code." });
      }
    } catch (err: any) {
      setActivationError(
        err.response?.data?.error || "Could not request code. Ensure you are an authorized owner/manager."
      );
    } finally {
      setIsRequestingCode(false);
    }
  };

  const clearBrowserKiosk = () => {
    localStorage.removeItem(KIOSK_TOKEN_KEY);
    localStorage.removeItem(KIOSK_PHARMACY_NAME_KEY);
    localStorage.removeItem(KIOSK_PHARMACY_ID_KEY);
    startPharmacyClock();
    setDeviceToken(null);
    setQrToken(null);
    setExpiresAt(null);
    setShowDeactivateDialog(false);
  };

  const openKioskSettings = async () => {
    setSettingsError(null);
    setSettingsMessage(null);
    if (!desktopRuntime) {
      setShowDeactivateDialog(true);
      return;
    }
    setSettingsPin("");
    setShowSettingsUnlock(true);
  };

  const readWaitingAttendance = async () => {
    try {
      const count = await getDesktopPendingCount();
      return Number.isSafeInteger(count) && count >= 0 ? count : null;
    } catch {
      return null;
    }
  };

  const unlockKioskSettings = async () => {
    if (settingsUnlockInFlight.current) return;
    if (!/^\d{6}$/.test(settingsPin)) {
      setSettingsError("Enter the six-digit dashboard PIN.");
      return;
    }
    settingsUnlockInFlight.current = true;
    setSettingsBusy(true);
    setSettingsError(null);
    try {
      const valid = await verifyDesktopDashboardPin(settingsPin);
      if (!valid) {
        setSettingsError("Dashboard PIN is incorrect.");
        return;
      }
      setPendingDisconnectCount(await readWaitingAttendance());
      setShowSettingsUnlock(false);
      setShowDeactivateDialog(true);
    } catch (error) {
      // Native lockout after five wrong PINs (lib.rs verify_dashboard_pin_from); retrying now cannot work.
      if (String(error) === "Dashboard access is temporarily locked") {
        setSettingsPin("");
        setSettingsError("Too many incorrect PINs. Manager access is locked for up to 15 minutes.");
        return;
      }
      setSettingsError("Kiosk settings couldn’t be checked. Try unlocking again.");
    } finally {
      settingsUnlockInFlight.current = false;
      setSettingsBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!desktopRuntime) return;
    setSettingsBusy(true);
    setSettingsError(null);
    setSettingsMessage(null);
    try {
      const scope = clockScope.current;
      const receipt = await syncDesktopNow();
      refreshNativePharmacyClock(scope);
      const remaining = await readWaitingAttendance();
      // A failed local count cannot invalidate evidence already returned by
      // this upload. Preserve the receipt and recheck the queue without uploading.
      setPendingDisconnectCount(remaining);
      setSettingsMessage(syncFeedback(receipt, remaining));
    } catch {
      setSettingsError("Attendance upload couldn’t be confirmed. Check the connection, then try Sync Now again.");
    } finally {
      setSettingsBusy(false);
    }
  };

  const handleCheckWaitingRecords = async () => {
    setSettingsBusy(true);
    setSettingsError(null);
    try {
      setPendingDisconnectCount(await readWaitingAttendance());
    } finally {
      setSettingsBusy(false);
    }
  };

  const handleDeactivate = async () => {
    if (!desktopRuntime) {
      clearBrowserKiosk();
      return;
    }
    if (pendingDisconnectCount !== 0) return;
    setSettingsBusy(true);
    setSettingsError(null);
    try {
      const status = await disconnectDesktopKiosk(settingsPin);
      setDesktopStartup(status?.paired === false ? 'unpaired' : 'unavailable');
      startPharmacyClock();
      setDeviceToken(null);
      setQrToken(null);
      setExpiresAt(null);
      setPharmacyName(status.pharmacy_name || "Pharmacy Counter");
      setShowDeactivateDialog(false);
      setSettingsPin("");
      setPendingDisconnectCount(0);
    } catch (error) {
      if (String(error).includes("KIOSK_REVOKED")) {
        setQrToken(null);
        setExpiresAt(null);
        setCountdownSeconds(0);
        setQrRevoked(true);
        setQrError("This kiosk is disconnected. Ask your manager to finish uploading its attendance records.");
        setPendingDisconnectCount(await readWaitingAttendance());
        setSettingsError("This kiosk has been revoked. Its waiting attendance records are safe. Use Sync Now, then finish disconnecting.");
      } else {
        setPendingDisconnectCount(await readWaitingAttendance());
        setSettingsError("We couldn’t confirm disconnection. Check the waiting records and try again.");
      }
    } finally {
      setSettingsBusy(false);
    }
  };

  // PIN Pad helpers
  const handlePinDigit = (digit: string) => {
    if (setupStep === "SETUP_REQUIRED") {
      if (activeSetupField === "OTP" && setupOtp.length < 6) {
        setSetupOtp((prev) => prev + digit);
      } else if (activeSetupField === "PIN" && setupNewPin.length < 6) {
        setSetupNewPin((prev) => prev + digit);
      } else if (activeSetupField === "CONFIRM" && setupConfirmPin.length < 6) {
        setSetupConfirmPin((prev) => prev + digit);
      }
    } else {
      if (pin.length < 6) {
        setPin((prev) => prev + digit);
      }
    }
  };

  const handlePinBackspace = () => {
    if (setupStep === "SETUP_REQUIRED") {
      if (activeSetupField === "OTP") {
        setSetupOtp((prev) => prev.slice(0, -1));
      } else if (activeSetupField === "PIN") {
        setSetupNewPin((prev) => prev.slice(0, -1));
      } else if (activeSetupField === "CONFIRM") {
        setSetupConfirmPin((prev) => prev.slice(0, -1));
      }
    } else {
      setPin((prev) => prev.slice(0, -1));
    }
  };

  const handlePinClear = () => {
    if (setupStep === "SETUP_REQUIRED") {
      if (activeSetupField === "OTP") setSetupOtp("");
      else if (activeSetupField === "PIN") setSetupNewPin("");
      else if (activeSetupField === "CONFIRM") setSetupConfirmPin("");
    } else {
      setPin("");
    }
    setPinError(null);
  };

  const [codeAlreadySent, setCodeAlreadySent] = useState<boolean>(false);

  // Check if worker needs PIN setup or dispatch OTP to email
  const handleCheckOrTriggerSetup = async (forceReset: boolean = false, forceResend: boolean = false) => {
    if (!identifier.trim()) {
      setPinError("Enter your staff email or ID.");
      return;
    }

    if (desktopRuntime) {
      setPinError("Set up or reset your attendance PIN in the ChemistTasker mobile app, then return to this kiosk.");
      return;
    }

    setSetupLoading(true);
    setPinError(null);
    try {
      const res = await kioskClient.post(
        "/attendance/kiosk/worker-pin/status/",
        {
          identifier: identifier.trim(),
          reset: forceReset,
          resend: forceResend,
        },
        { headers: { "X-Device-Token": deviceToken } }
      );

      if (res.data.status === "NEEDS_SETUP") {
        setSetupStep("SETUP_REQUIRED");
        setSetupWorkerName(res.data.worker_name || "Staff Member");
        setSetupMaskedEmail(res.data.masked_email || "your registered email");
        setCodeAlreadySent(Boolean(res.data.code_already_sent));
        if (forceResend) {
          setSetupOtp("");
        }
        setActiveSetupField("OTP");
      } else {
        // Worker already has a PIN
        setPinError("You already have an active PIN. Enter it on the keypad or type with your keyboard, or tap 'Reset PIN' to receive a code via email.");
      }
    } catch (err: any) {
      setPinError(err.response?.data?.error || "Staff member not found. Please verify your email or ID with management.");
    } finally {
      setSetupLoading(false);
    }
  };

  // Submit OTP + New PIN to set PIN and immediately clock in
  const handleCompletePinSetup = async (confirmOpposite = false) => {
    if (desktopRuntime) {
      setPinError("PIN setup is unavailable inside the desktop kiosk. Use the ChemistTasker mobile app.");
      return;
    }
    if (!setupOtp.trim() || setupOtp.trim().length !== 6) {
      setPinError("Please enter the 6-digit verification code sent to your email.");
      return;
    }
    if (setupNewPin.length < 4 || setupNewPin.length > 6) {
      setPinError("PIN must be between 4 and 6 numeric digits.");
      return;
    }
    if (setupNewPin !== setupConfirmPin) {
      setPinError("PINs do not match. Please re-enter.");
      return;
    }

    setActionReceipt(null);
    setSetupLoading(true);
    setPinError(null);
    try {
      const scope = clockScope.current;
      const res = await kioskClient.post(
        "/attendance/kiosk/worker-pin/setup/",
        {
          identifier: identifier.trim(),
          verification_code: setupOtp.trim(),
          new_pin: setupNewPin.trim(),
          ...(confirmOpposite ? { confirm_opposite: true, expected_action: doubleClockDialog?.expectedAction, observed_session_id: doubleClockDialog?.observedSessionId } : {}),
        },
        { headers: { "X-Device-Token": deviceToken } }
      );

      setDoubleClockDialog(null);
      publishReceipt({
        action: "CLOCKED_IN",
        workerName: res.data.worker_name || setupWorkerName,
        instant: res.data.started_at,
        clockScope: scope,
        isProvisional: res.data.is_provisional || false,
      });

      // Reset setup state
      setSetupStep("IDLE");
      setSetupOtp("");
      setSetupNewPin("");
      setSetupConfirmPin("");
      setIdentifier("");
      setPin("");
    } catch (err: any) {
      if (err.response?.status === 409 && err.response?.data?.code === "CONFIRM_OPPOSITE_ACTION") {
        // OTP and new PIN stay in the form; confirming resubmits them to the setup endpoint.
        setDoubleClockDialog({
          message: err.response.data.message,
          isDesktop: false,
          setup: true,
          expectedAction: err.response.data.pending_action,
          observedSessionId: err.response.data.observed_session_id,
          identifier: identifier.trim(),
          pin: "",
        });
        return;
      }
      setDoubleClockDialog(null);
      setPinError(err.response?.status < 500
        ? err.response?.data?.error || "Check your verification code."
        : "PIN setup and clock-in couldn’t be confirmed. Ask your manager to check attendance before entering it again.");
    } finally {
      setSetupLoading(false);
    }
  };

  const handleCancelSetup = () => {
    returnToStaffIdentifier.current = true;
    setSetupStep("IDLE");
    setSetupOtp("");
    setSetupNewPin("");
    setSetupConfirmPin("");
    setPinError(null);
  };

  const performDesktopCapture = async (
    ident: string,
    pinVal: string,
    action: "CLOCK_IN" | "CLOCK_OUT" | "BREAK_START" | "BREAK_END"
  ) => {
    if (action === "BREAK_START" && !requestedBreakKind) throw new Error("Choose a paid or unpaid break first.");
    const scope = clockScope.current;
    const requestId = await prepareDesktopCaptureRequest(
      ident,
      action,
    );
    const local = await captureDesktopPinAttendance(
      ident,
      pinVal,
      action,
      requestId,
      action === "BREAK_START" ? requestedBreakKind! : undefined,
    );
    // Only clock actions feed the 60 s prompt: a break must not erase the last clock action.
    if (action === "CLOCK_IN" || action === "CLOCK_OUT") {
      desktopRecentActions.current.set(recentActionKey(ident), {
        action: action,
        timestamp: Date.now(),
      });
    }
    publishReceipt({
      action: local.action,
      workerName: local.worker_name,
      instant: local.event.captured_at,
      clockScope: scope,
      source: "local",
      queued: local.event.queued,
      recovered: local.recovered,
    });
    // Confirmation is delivery bookkeeping. Attendance is already committed
    // and must not be shown as failed if this response is interrupted.
    void confirmDesktopCaptureReceipt(requestId, local.event.event_id).catch(() => undefined);
    setPin("");
    setIdentifier("");
    setPinMode(false);
  };

  const clearUnconfirmedStaffDetails = () => {
    // Clear only the shared screen. The kiosk's prepared request and any
    // local attendance record are left to the desktop bridge to reconcile.
    setIdentifier("");
    setPin("");
    setPinError(null);
    setRequestedPinAction("CLOCK_IN");
    setRequestedBreakKind(null);
    staffIdentifierInput.current?.focus();
  };

  const handlePinSubmit = async () => {
    if (pinInFlight.current) return;
    if (!identifier.trim()) {
      setPinError("Please enter your email or staff ID.");
      return;
    }
    if (!pin) {
      // If user typed identifier and pressed Enter without PIN, check if they need setup
      await handleCheckOrTriggerSetup();
      return;
    }
    if (pin.length < 4) {
      setPinError("Please enter your full 4-6 digit PIN.");
      return;
    }

    setActionReceipt(null);
    pinInFlight.current = true;
    setPinSubmitting(true);
    setPinError(null);

    try {
      if (desktopRuntime) {
        const ident = identifier.trim();
        const prev = desktopRecentActions.current.get(recentActionKey(ident));
        const isOpposite =
          (prev?.action === "CLOCK_IN" && requestedPinAction === "CLOCK_OUT") ||
          (prev?.action === "CLOCK_OUT" && requestedPinAction === "CLOCK_IN");
        // E13a: decide from the kiosk's own memory only; never await the server before signed capture.
        if (isOpposite && prev && Date.now() - prev.timestamp <= 60000) {
          const msg =
            prev.action === "CLOCK_IN"
              ? "You just clocked in. Clock out now?"
              : "You just clocked out. Clock in now?";
          setDoubleClockDialog({
            message: msg,
            isDesktop: true,
            identifier: ident,
            pin: pin,
            desktopAction: requestedPinAction,
          });
          return;
        }

        await performDesktopCapture(ident, pin, requestedPinAction);
        return;
      }

      const previous = pinRetry.current;
      const requestId = previous?.identifier === identifier.trim()
        && previous.pin === pin && previous.deviceToken === deviceToken
        ? previous.requestId : crypto.randomUUID();
      pinRetry.current = { requestId, identifier: identifier.trim(), pin, deviceToken };
      const scope = clockScope.current;
      const res = await kioskClient.post(
        "/attendance/kiosk/pin-clock/",
        {
          identifier: identifier.trim(),
          pin: pin,
          request_id: requestId,
        },
        { headers: { "X-Device-Token": deviceToken } }
      );
      pinRetry.current = null;

      publishReceipt({
        action: res.data.action,
        workerName: res.data.worker_name,
        instant: res.data.action === "CLOCKED_OUT" ? res.data.ended_at : res.data.started_at,
        clockScope: scope,
        isProvisional: res.data.is_provisional,
      });

      // Clear input
      setPin("");
      setIdentifier("");
      setPinMode(false);
    } catch (err: any) {
      if (err.response?.status === 409 && err.response?.data?.code === "CONFIRM_OPPOSITE_ACTION") {
        setDoubleClockDialog({
          message: err.response.data.message || (err.response.data.last_action === "CLOCK_IN" ? "You just clocked in. Clock out now?" : "You just clocked out. Clock in now?"),
          isDesktop: false,
          requestId: pinRetry.current?.requestId,
          expectedAction: err.response.data.pending_action,
          observedSessionId: err.response.data.observed_session_id ?? null,
          identifier: identifier.trim(),
          pin: pin,
        });
        return;
      }
      if (err.response) pinRetry.current = null;
      const isLock = err.response?.data?.locked || false;
      const msg = desktopRuntime
        ? desktopAttendanceError(err)
        : err.response?.status < 500
          ? err.response?.data?.error || "Check your staff email or ID and PIN."
          : unconfirmedAttendance;
      setPinError(msg);
      setPinLocked(isLock);
    } finally {
      pinInFlight.current = false;
      setPinSubmitting(false);
    }
  };

  const handleConfirmDoubleClock = async () => {
    if (!doubleClockDialog || confirmInFlight) return;
    const pending = doubleClockDialog;
    setConfirmInFlight(true);
    try {
      if (pending.setup) {
        await handleCompletePinSetup(true);
      } else if (pending.isDesktop && pending.desktopAction) {
        await performDesktopCapture(pending.identifier, pending.pin, pending.desktopAction);
        setDoubleClockDialog(null);
      } else {
        const scope = clockScope.current;
        const res = await kioskClient.post(
          "/attendance/kiosk/pin-clock/",
          {
            identifier: pending.identifier,
            pin: pending.pin,
            request_id: pending.requestId,
            confirm_opposite: true,
            expected_action: pending.expectedAction,
            observed_session_id: pending.observedSessionId,
          },
          { headers: { "X-Device-Token": deviceToken } }
        );
        pinRetry.current = null;
        setDoubleClockDialog(null);
        publishReceipt({
          action: res.data.action,
          workerName: res.data.worker_name,
          instant: res.data.action === "CLOCKED_OUT" ? res.data.ended_at : res.data.started_at,
          clockScope: scope,
          isProvisional: res.data.is_provisional,
        });
        setPin("");
        setIdentifier("");
        setPinMode(false);
      }
    } catch (err: any) {
      setPinError(pending.isDesktop
        ? desktopAttendanceError(err)
        : err.response?.status < 500
          ? err.response?.data?.error || "The clock action was declined. Ask your manager to check attendance."
          : unconfirmedAttendance);
      setDoubleClockDialog(null);
    } finally {
      setConfirmInFlight(false);
    }
  };

  const handleCancelDoubleClock = () => {
    setDoubleClockDialog(null);
  };

  // Look up current staff without retaining a previous list after an uncertain read.
  const fetchActiveStaff = useCallback(async () => {
    if (!deviceToken) return;
    const request = {};
    const scope = clockScope.current;
    activeStaffRequest.current = request;
    const current = () => activeStaffRequest.current === request && clockScope.current === scope;
    setStaffLookup("loading");
    setActiveStaffList([]);
    setSelectedStaffForBreak(null);
    setBreakConfirmPin("");
    setBreakError(null);
    try {
      const res = await kioskClient.post(
        "/attendance/kiosk/active-staff/",
        {},
        { headers: { "X-Device-Token": deviceToken } }
      );
      if (!current()) return;
      if (!Array.isArray(res.data?.staff)) {
        setStaffLookup("unavailable");
        return;
      }
      setActiveStaffList(res.data.staff);
      setStaffLookup("ready");
    } catch (err: any) {
      if (!current()) return;
      const status = err.response?.status;
      setStaffLookup(status === 401 || status === 403 ? "denied" : "unavailable");
    }
  }, [deviceToken]);

  const closeBreakDialog = () => {
    activeStaffRequest.current = null;
    setBreakDialogOpen(false);
    setActiveStaffList([]);
    setSelectedStaffForBreak(null);
    setBreakConfirmPin("");
    setBreakError(null);
  };

  // Open break modal with selected break type
  const handleOpenBreakDialog = (type: "LUNCH_30" | "TEA_10" | "END") => {
    setBreakActionType(type);
    setSelectedStaffForBreak(null);
    setBreakConfirmPin("");
    setBreakError(null);
    setBreakDialogOpen(true);
    fetchActiveStaff();
  };

  // Staff selected from list
  const handleSelectStaffForBreak = (staff: {
    worker_id: number;
    worker_name: string;
    is_on_break: boolean;
    has_pin: boolean;
  }) => {
    setSelectedStaffForBreak(staff);
    setBreakConfirmPin("");
    setBreakError(null);
  };

  // Submit break action (START or END)
  const handleConfirmBreakAction = async () => {
    if (staffLookup !== "ready" || !selectedStaffForBreak) return;
    if (selectedStaffForBreak.has_pin && !breakConfirmPin) {
      setBreakError("Please enter your PIN to confirm.");
      return;
    }

    setActionReceipt(null);
    setBreakSubmitting(true);
    setBreakError(null);
    try {
      const action = breakActionType === "END" ? "END" : "START";
      const scope = clockScope.current;
      const res = await kioskClient.post(
        "/attendance/kiosk/break/",
        {
          worker_id: selectedStaffForBreak.worker_id,
          action: action,
          break_type: breakActionType,
          pin: breakConfirmPin,
        },
        { headers: { "X-Device-Token": deviceToken } }
      );

      publishReceipt({
        action: action === "START" ? "BREAK_START" : "BREAK_END",
        workerName: res.data.worker_name,
        instant: res.data.occurred_at,
        clockScope: scope,
        customMessage: res.data.message,
      });

      closeBreakDialog();
    } catch (err: any) {
      setBreakError(err.response?.status < 500
        ? err.response?.data?.error || "The break action was declined. Ask your manager to check attendance."
        : unconfirmedAttendance);
    } finally {
      setBreakSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // View 1: Device Activation Form (Pairing via Mobile Code or Direct)
  // ---------------------------------------------------------------------------
  if (desktopRuntime && (desktopStartup === 'checking' || desktopStartup === 'unavailable')) {
    const checking = desktopStartup === 'checking';
    return (
      <Box sx={{ minHeight: '100dvh', bgcolor: counter.backdrop, color: counter.ink, fontFamily: "'Inter', sans-serif" }}>
        <Box component="header" sx={{ bgcolor: '#102740', color: '#fff', px: { xs: 2, sm: 3 }, py: 2 }}>
          <Typography sx={{ maxWidth: 1160, mx: 'auto', fontWeight: 650 }}>
            ChemistTasker <Box component="span" sx={{ color: '#c7d9e9', fontWeight: 400 }}>· Attendance terminal</Box>
          </Typography>
        </Box>
        <Box component="main" tabIndex={-1} ref={desktopStartupRegion} sx={{ px: 2, py: { xs: 3, md: 8 }, outline: 'none' }}>
          <Stack spacing={2.5} sx={{
            maxWidth: 560, mx: 'auto', bgcolor: '#fff', border: '1px solid', borderColor: counter.line,
            borderRadius: 3, p: { xs: 3, md: 4 }, alignItems: 'flex-start',
          }}>
            <Stack spacing={1.25} role={checking ? 'status' : 'alert'}>
              <Typography component="h1" sx={{ fontSize: { xs: 25, md: 30 }, fontWeight: 700, lineHeight: 1.22 }}>
                {checking ? 'Checking this terminal' : 'Terminal status unavailable'}
              </Typography>
              <Typography sx={{ color: counter.muted, lineHeight: 1.55 }}>
                {checking
                  ? 'Checking whether this terminal is connected.'
                  : 'Try checking again. If the terminal still won’t open, tell your manager.'}
              </Typography>
            </Stack>
            {checking ? <CircularProgress size={24} aria-label="Checking terminal status" sx={{ color: counter.accent }} />
              : <Button variant="outlined" disableFocusRipple sx={counterAction} onClick={() => {
                desktopStartupRegion.current?.focus({ preventScroll: true });
                void checkDesktopStatus();
              }}>Check terminal status</Button>}
          </Stack>
        </Box>
      </Box>
    );
  }

  if (desktopRuntime && desktopStartup === 'unpaired') {
    return <KioskSetup initialError={null} onPaired={status => {
      startPharmacyClock(status);
      setDeviceToken('tauri-secure-device');
      setPharmacyName(status.pharmacy_name || 'Pharmacy Counter');
      setDesktopStartup('paired');
    }} />;
  }

  const offlineNotice = !online && (
    <Alert severity="warning" role="alert" sx={{ position: "relative", zIndex: 1 }}>
      {desktopRuntime
        ? "No internet connection. Enrolled workers can use their PIN while offline authorization remains valid."
        : "No internet connection. Reconnect to use this kiosk."}
    </Alert>
  );

  if (!deviceToken) {
    return (
      <>
      {offlineNotice}
      <KioskActivationView
        pairingMode={pairingMode}
        setPairingMode={setPairingMode}
        activationError={activationError}
        setActivationError={setActivationError}
        requestNotificationFeedback={requestNotificationFeedback}
        pairingCode={pairingCode}
        setPairingCode={setPairingCode}
        activationDeviceName={activationDeviceName}
        setActivationDeviceName={setActivationDeviceName}
        desktopRuntime={desktopRuntime}
        dashboardPin={dashboardPin}
        setDashboardPin={setDashboardPin}
        dashboardPinConfirm={dashboardPinConfirm}
        setDashboardPinConfirm={setDashboardPinConfirm}
        isActivating={isActivating}
        handlePairWithCode={handlePairWithCode}
        showRequestCodeBox={showRequestCodeBox}
        setShowRequestCodeBox={setShowRequestCodeBox}
        activationPharmacyId={activationPharmacyId}
        setActivationPharmacyId={setActivationPharmacyId}
        isRequestingCode={isRequestingCode}
        handleRequestPairingNotification={handleRequestPairingNotification}
        handleActivate={handleActivate}
      />
      </>
    );
  }

  // ---------------------------------------------------------------------------
  // View 2: Active Kiosk Terminal View
  // ---------------------------------------------------------------------------
  const readyQrToken = online && !qrRevoked && countdownSeconds > 0 ? qrToken : null;
  const browserCannotRecord = !desktopRuntime && !online;
  const showStaffPin = !qrRevoked && !browserCannotRecord;
  const managerNeeded = qrRevoked || browserCannotRecord;
  const desktopOffline = desktopRuntime && !online && !qrRevoked;
  const canJumpToStaffPin = showStaffPin && setupStep === "IDLE" && (desktopOffline || !!qrError);
  const scanMessage = qrRevoked ? "Kiosk needs a manager"
    : !online ? "This kiosk is offline"
    : qrLoading || !qrError ? "Preparing your code"
    : "Code unavailable";

  return (
    <Box
      sx={{
        minHeight: "100dvh",
        bgcolor: counter.backdrop,
        color: counter.ink,
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <Box component="header" sx={{ bgcolor: "#021F4C", color: "#fff" }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{
            maxWidth: 1160, mx: "auto", px: { xs: 2, sm: 3 }, py: { xs: 1.25, md: 1.5 }, gap: 2,
            "@media (max-width: 400px)": {
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr) 56px",
              gridTemplateAreas: "'site settings' 'time offline'",
              alignItems: "start",
              columnGap: 1,
              rowGap: 0.75,
              "& .counter-site": { gridArea: "site" },
              "& .counter-meta": { display: "contents" },
              "& .counter-time": { gridArea: "time", maxWidth: "none", textAlign: "left" },
              "& .counter-settings": { gridArea: "settings" },
              "& .counter-offline": { gridArea: "offline", fontSize: 14, px: 0.5, textAlign: "center" },
            },
          }}
        >
          <Box className="counter-site" sx={{ minWidth: 0 }}>
            <Typography sx={{ color: "#c3d3e4", fontSize: 12, fontWeight: 600 }}>
              Attendance
            </Typography>
            <Typography component="h1" sx={{
              overflowWrap: "anywhere",
              fontFamily: "'Outfit', sans-serif",
              fontSize: { xs: "20px", md: "1.375rem" }, fontWeight: 600, lineHeight: 1.25,
            }}>
              {pharmacyName}
            </Typography>
          </Box>
          <Stack className="counter-meta" direction="row" alignItems="center" spacing={{ xs: 1, md: 2 }} sx={{
            flexShrink: 0, maxWidth: { xs: "60%", md: "none" },
          }}>
            <Typography className="counter-time" sx={{
              color: "#e2ebf4", textAlign: "right", fontWeight: 700, lineHeight: 1.25,
              minWidth: 0, overflowWrap: "anywhere",
              maxWidth: { xs: "12ch", sm: "28ch", md: "none" },
              fontSize: currentTime ? { xs: "16px", sm: "1.625rem" } : "0.75rem",
              fontVariantNumeric: "tabular-nums",
            }}>
              {currentTime ?? "Pharmacy time unavailable"}
            </Typography>
            {!online && <Box className="counter-offline" sx={{ flexShrink: 0, bgcolor: "#ffda9a", color: "#613a12", px: 1.25, py: .5, borderRadius: 4, fontWeight: 700 }}>Offline</Box>}
            <IconButton
              className="counter-settings"
              aria-label="Kiosk settings"
              onClick={() => void openKioskSettings()}
              sx={{
                color: "#d2dfed", borderRadius: 2, width: 48, height: 56, flexShrink: 0,
                "&:hover": { bgcolor: "#28415c", color: "#fff" },
                "&.Mui-focusVisible": { outline: "2px solid #fff", outlineOffset: 2 },
              }}
            >
              <SettingsIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>
      </Box>

      <Box component="main" sx={{ maxWidth: 1160, mx: "auto", px: { xs: 2, sm: 3 }, py: { xs: 1, md: 1 } }}>
        {visibleReceipt && (() => {
          const label = actionLabel[visibleReceipt.action];
          const local = visibleReceipt.source === "local";
          const confirmed = !local && !visibleReceipt.isProvisional;
          const heading = local
            ? visibleReceipt.recovered ? `Earlier ${label.toLowerCase()} found` : `${label} saved on this kiosk`
            : visibleReceipt.isProvisional ? `${label} recorded for review` : `${label} confirmed`;
          const detail = local
            ? visibleReceipt.queued
              ? "Waiting to send to ChemistTasker. Don’t enter it again."
              : "This confirms the kiosk’s copy only."
            : visibleReceipt.isProvisional
              ? "Your manager must approve this cover before it counts toward pay."
              : visibleReceipt.customMessage;
          const surface = local && visibleReceipt.queued ? "#fff5e4" : confirmed ? "#e8f5ee" : "#e7eff7";
          const edge = local && visibleReceipt.queued ? "#aa783c" : confirmed ? "#5b8d77" : "#7595b4";
          const ink = local && visibleReceipt.queued ? "#654111" : confirmed ? "#154936" : counter.ink;
          return (
            <Paper
              component="section"
              ref={receiptRegion}
              tabIndex={-1}
              aria-labelledby="attendance-receipt-heading"
              elevation={0}
              sx={{
                mb: 2, p: { xs: 3, sm: 4 }, minWidth: 0, minHeight: 220, display: "grid", alignItems: "center",
                border: `1px solid ${edge}`, borderRadius: 2, bgcolor: surface, color: ink,
                "&:focus-visible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
              }}
            >
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}
                justifyContent="space-between" alignItems={{ xs: "stretch", sm: "center" }}>
                <Stack direction="row" role="status" spacing={1.2} sx={{ minWidth: 0 }}>
                  {confirmed
                    ? <CheckCircleOutlineIcon aria-hidden="true" sx={{ fontSize: 24, mt: 0.2, flexShrink: 0 }} />
                    : <AccessTimeIcon aria-hidden="true" sx={{ fontSize: 24, mt: 0.2, flexShrink: 0 }} />}
                  <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    <Typography id="attendance-receipt-heading" component="h2" sx={{
                      fontFamily: "'Outfit', sans-serif", fontWeight: 700, fontSize: "2rem", lineHeight: 1.25,
                    }}>
                      {heading}
                    </Typography>
                    {detail && <Typography sx={{ mt: 0.4, fontSize: "1rem", lineHeight: 1.45 }}>{detail}</Typography>}
                    <Typography sx={{ fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.5, mt: 0.55 }}>
                      <strong>{visibleReceipt.workerName.split(/\s+/)[0]}</strong> · {recordedTime ? `Recorded time: ${recordedTime}` : "Recorded time unavailable"}
                    </Typography>
                  </Box>
                </Stack>
                <Button variant="outlined" aria-label="Dismiss attendance receipt" sx={{ ...counterAction, minWidth: 120, minHeight: 56, fontSize: 18 }}
                  onClick={dismissReceipt}>
                  Done
                </Button>
              </Stack>
            </Paper>
          );
        })()}

        <Grid container sx={{
          display: visibleReceipt ? "none" : undefined,
          maxWidth: managerNeeded ? 608 : undefined, mx: "auto", width: "100%", bgcolor: "#fff",
          border: `1px solid ${counter.line}`, borderRadius: 3,
        }}>
          <Grid size={{ xs: 12, md: showStaffPin ? 6 : 12 }}>
            <Box component="section" aria-labelledby="counter-scan-title" sx={{
              p: { xs: 2, sm: 2, md: 2 },
              textAlign: "center", minWidth: 0,
              borderBottom: showStaffPin ? { xs: `1px solid ${counter.line}`, md: 0 } : 0,
            }}>
              <Stack spacing={1} alignItems="center">
                {desktopOffline
                  ? <WarningAmberIcon aria-hidden="true" sx={{ color: "#8f5318", fontSize: 30 }} />
                  : <QrCode2Icon aria-hidden="true" sx={{ color: counter.accent, fontSize: 30 }} />}
                <Typography id="counter-scan-title" component="h2" sx={{
                  fontFamily: "'Outfit', sans-serif", fontWeight: 600,
                  fontSize: { xs: "20px", md: "1.9rem" }, lineHeight: 1.16,
                }}>
                  {managerNeeded || desktopOffline ? scanMessage : "Scan in the ChemistTasker app"}
                </Typography>
                {readyQrToken ? (
                  <Typography sx={{ color: counter.muted, fontSize: 15 }}>
                    Scan this code to clock in or out.
                  </Typography>
                ) : null}
              </Stack>

              {readyQrToken ? (
                <Box sx={{
                  boxSizing: "border-box", width: "100%", maxWidth: { xs: 220, md: 268 },
                  my: { xs: 2, md: 3 }, mx: "auto", p: 1.5,
                  bgcolor: "#fff", border: `1px solid ${counter.line}`, borderRadius: 2,
                  "& svg": { display: "block", width: "100%", height: "auto" },
                }}>
                  <QRCodeSVG value={readyQrToken} size={238} marginSize={4} level="H" title="Attendance QR code" />
                </Box>
              ) : (
                <Stack spacing={1.5} alignItems="center" sx={{ mt: 2, mb: 1.5 }}>
                  <Box role="status" sx={{
                    maxWidth: "38ch",
                    ...(desktopOffline ? { bgcolor: "#fff7ea", border: "1px solid #dbb17d", borderRadius: 2, px: 2, py: 1.5 } : {}),
                  }}>
                    {!managerNeeded && !desktopOffline && (
                      <Typography component="h3" sx={{ color: counter.ink, fontWeight: 650 }}>
                        {scanMessage}
                      </Typography>
                    )}
                    <Typography sx={{
                      color: desktopOffline ? "#613a12" : counter.muted,
                      fontSize: 15,
                      mt: managerNeeded || desktopOffline ? 0 : 0.5,
                    }}>
                      {qrRevoked
                        ? "You can’t clock in or out here. Tell your manager."
                        : browserCannotRecord
                          ? "You can’t clock in or out until this kiosk reconnects. Tell your manager."
                          : !online
                            ? "No internet connection. If you have a staff PIN for this kiosk, use it here. Otherwise, tell your manager."
                            : qrError && !qrLoading
                              ? "Use your staff PIN below, or try a new code."
                              : "The code will appear here."}
                    </Typography>
                    {desktopOffline && <Typography sx={{ mt: 1, fontSize: 15 }}>Clock-ins are saved on this kiosk and sent when it reconnects.</Typography>}
                  </Box>
                  {canJumpToStaffPin && (
                    <Button variant="outlined" onClick={() => staffIdentifierInput.current?.focus()} sx={counterAction}>
                      Go to staff PIN
                    </Button>
                  )}
                  {qrRevoked && desktopRuntime && (
                    <Button variant="outlined" onClick={() => void openKioskSettings()} sx={counterAction}>
                      Open manager settings
                    </Button>
                  )}
                  {online && !qrRevoked && qrError && (
                    <Button
                      variant="outlined"
                      onClick={() => void fetchQR()}
                      aria-disabled={qrLoading}
                      sx={{ ...counterAction, "&[aria-disabled=true]": { opacity: 0.7, cursor: "wait" } }}
                    >
                      Retry QR code
                    </Button>
                  )}
                </Stack>
              )}

              {!managerNeeded && (
                <Box component="details" sx={{
                  textAlign: "left", color: counter.muted, borderTop: `1px solid ${counter.line}`, mt: 1.25,
                  "& summary": {
                    cursor: "pointer", minHeight: 44, alignContent: "center",
                    color: counter.accent, fontSize: "0.875rem", fontWeight: 650,
                    "&:focus-visible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2, borderRadius: 1 },
                  },
                  "& p": { lineHeight: 1.5 },
                }}>
                  <summary>Help for locums and new staff</summary>
                  <Stack component="ul" spacing={0.5} sx={{ pl: 2.5, m: 0, "& p": { fontSize: 15 } }}>
                    <Typography component="li" variant="body2">
                      <strong>Booked locums:</strong> A booking alone gives no kiosk PIN. {desktopOffline
                        ? "If you don’t have a staff membership here, tell your manager while the code is unavailable."
                        : readyQrToken
                          ? "If you don’t have a staff membership here, scan the QR code in the mobile app."
                          : "If you don’t have a staff membership here, try the QR code when it returns or tell your manager."}
                    </Typography>
                    <Typography component="li" variant="body2">
                      <strong>New staff:</strong> Accept your staff invitation in the app before setting up a PIN.
                    </Typography>
                    <Typography component="li" variant="body2">
                      <strong>Unbooked cover:</strong> If you’re a verified pharmacist with no booking here, {desktopOffline
                        ? "wait until this pharmacy’s QR code returns, or tell your manager."
                        : readyQrToken
                          ? "scan this pharmacy’s QR code in the ChemistTasker app."
                          : "try the QR code when it returns or tell your manager."} Your manager must approve your work before you’re paid.
                    </Typography>
                    {desktopRuntime && (
                      <Typography component="li" variant="body2">
                        <strong>Offline:</strong> The app can’t scan while this kiosk is offline. Staff with a PIN can use it if offline access is still valid.
                      </Typography>
                    )}
                  </Stack>
                </Box>
              )}
            </Box>
          </Grid>

          {/* A known unavailable terminal does not invite users to enter credentials. */}
          {showStaffPin && <Grid size={{ xs: 12, md: 6 }} sx={{ borderLeft: { md: `1px solid ${counter.line}` } }}>
            <Box component="section" aria-label="Staff PIN" sx={{
              p: { xs: 2, sm: 3, md: 3 },
              bgcolor: setupStep === "SETUP_REQUIRED" ? "#132641" : "#fff",
              borderRadius: { xs: "0 0 11px 11px", md: "0 11px 11px 0" },
            }}>
              {setupStep === "SETUP_REQUIRED" ? (
                /* First-time PIN setup mode */
                <Stack spacing={2}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <VpnKeyIcon sx={{ color: "#38bdf8" }} />
                    <Typography variant="h6" fontWeight={700} sx={{ color: "white" }}>
                      Set Your Counter PIN
                    </Typography>
                  </Stack>

                  <Alert
                    severity="info"
                    icon={<EmailIcon sx={{ color: "#38bdf8", fontSize: 22 }} />}
                    sx={{
                      bgcolor: "rgba(14, 165, 233, 0.15)",
                      color: "#ffffff",
                      border: "1.5px solid rgba(56, 189, 248, 0.45)",
                      borderRadius: 2.5,
                      fontSize: 13.5,
                      py: 1,
                      "& .MuiAlert-message": { width: "100%" },
                    }}
                  >
                    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                      <Box>
                        Welcome, <strong>{setupWorkerName}</strong>!<br />
                        {codeAlreadySent ? (
                          <span style={{ color: "#e0f2fe" }}>
                            A verification code was sent to <strong>{setupMaskedEmail}</strong> in the last 10 minutes.
                          </span>
                        ) : (
                          <span style={{ color: "#e0f2fe" }}>
                            We sent a 6-digit verification code to <strong>{setupMaskedEmail}</strong>.
                          </span>
                        )}
                      </Box>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => handleCheckOrTriggerSetup(false, true)}
                        disabled={setupLoading}
                        sx={{
                          color: "#38bdf8",
                          borderColor: "#38bdf8",
                          fontSize: 12,
                          fontWeight: 700,
                          textTransform: "none",
                          py: 0.4,
                          px: 1.2,
                          bgcolor: "rgba(56, 189, 248, 0.1)",
                          "&:hover": { bgcolor: "rgba(56, 189, 248, 0.25)", borderColor: "#7dd3fc" },
                        }}
                      >
                        {setupLoading ? <CircularProgress size={14} sx={{ color: "#38bdf8" }} /> : "Resend Code"}
                      </Button>
                    </Box>
                  </Alert>

                  {pinError && (
                    <Alert
                      severity="error"
                      icon={<WarningAmberIcon />}
                      sx={{
                        borderRadius: 2,
                        bgcolor: "rgba(239, 68, 68, 0.2)",
                        color: "#fee2e2",
                        border: "1px solid rgba(239, 68, 68, 0.5)",
                      }}
                    >
                      {pinError}
                    </Alert>
                  )}

                  <TextField
                    label="6-Digit Verification Code"
                    placeholder="6-digit email code"
                    value={setupOtp}
                    inputRef={setupOtpInput}
                    onClick={() => setActiveSetupField("OTP")}
                    onFocus={() => setActiveSetupField("OTP")}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
                      setSetupOtp(val);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setupNewPinInput.current?.focus();
                      }
                    }}
                    fullWidth
                    size="small"
                    focused={activeSetupField === "OTP"}
                    InputLabelProps={{
                      shrink: true,
                      sx: {
                        color: activeSetupField === "OTP" ? "#38bdf8 !important" : "#e2e8f0 !important",
                        fontWeight: 700,
                        fontSize: 14,
                      },
                    }}
                    inputProps={{
                      style: {
                        textAlign: "center",
                        letterSpacing: 8,
                        fontSize: 24,
                        fontWeight: 800,
                        color: "#38bdf8",
                        padding: "10px 14px",
                      },
                      maxLength: 6,
                      inputMode: "numeric",
                    }}
                    sx={{
                      bgcolor: activeSetupField === "OTP" ? "rgba(56, 189, 248, 0.18)" : "rgba(255,255,255,0.08)",
                      borderRadius: 2,
                      "& .MuiOutlinedInput-notchedOutline": {
                        borderColor: activeSetupField === "OTP" ? "#38bdf8" : "rgba(255,255,255,0.35)",
                        borderWidth: activeSetupField === "OTP" ? "2px" : "1.5px",
                      },
                      "&:hover .MuiOutlinedInput-notchedOutline": {
                        borderColor: "#38bdf8",
                      },
                      "& input::placeholder": {
                        color: "#94a3b8 !important",
                        opacity: "1 !important",
                        WebkitTextFillColor: "#94a3b8 !important",
                        letterSpacing: 2,
                        fontSize: 14,
                        fontWeight: 600,
                      },
                    }}
                  />

                  <Grid container spacing={1.5}>
                    <Grid size={{ xs: 6 }}>
                      <TextField
                        label="New PIN (4-6 digits)"
                        helperText="Do not use your birth year."
                        placeholder="New PIN"
                        type="password"
                        value={setupNewPin}
                        inputRef={setupNewPinInput}
                        onClick={() => setActiveSetupField("PIN")}
                        onFocus={() => setActiveSetupField("PIN")}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
                          setSetupNewPin(val);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            setupConfirmPinInput.current?.focus();
                          }
                        }}
                        fullWidth
                        size="small"
                        focused={activeSetupField === "PIN"}
                        InputLabelProps={{
                          shrink: true,
                          sx: {
                            color: activeSetupField === "PIN" ? "#c084fc !important" : "#e2e8f0 !important",
                            fontWeight: 700,
                            fontSize: 13.5,
                          },
                        }}
                        inputProps={{
                          style: {
                            textAlign: "center",
                            letterSpacing: 8,
                            fontSize: 22,
                            fontWeight: 800,
                            color: "#ffffff",
                            padding: "10px 12px",
                          },
                          maxLength: 6,
                          inputMode: "numeric",
                        }}
                        sx={{
                          bgcolor: activeSetupField === "PIN" ? "rgba(192, 132, 252, 0.20)" : "rgba(255,255,255,0.08)",
                          borderRadius: 2,
                          "& .MuiOutlinedInput-notchedOutline": {
                            borderColor: activeSetupField === "PIN" ? "#c084fc" : "rgba(255,255,255,0.35)",
                            borderWidth: activeSetupField === "PIN" ? "2px" : "1.5px",
                          },
                          "&:hover .MuiOutlinedInput-notchedOutline": {
                            borderColor: "#c084fc",
                          },
                          "& input::placeholder": {
                            color: "#cbd5e1 !important",
                            opacity: "1 !important",
                            WebkitTextFillColor: "#cbd5e1 !important",
                            letterSpacing: 2,
                            fontSize: 14,
                            fontWeight: 600,
                          },
                        }}
                      />
                    </Grid>
                    <Grid size={{ xs: 6 }}>
                      <TextField
                        label="Confirm PIN"
                        placeholder="Again"
                        type="password"
                        value={setupConfirmPin}
                        inputRef={setupConfirmPinInput}
                        onClick={() => setActiveSetupField("CONFIRM")}
                        onFocus={() => setActiveSetupField("CONFIRM")}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
                          setSetupConfirmPin(val);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleCompletePinSetup();
                          }
                        }}
                        fullWidth
                        size="small"
                        focused={activeSetupField === "CONFIRM"}
                        InputLabelProps={{
                          shrink: true,
                          sx: {
                            color: activeSetupField === "CONFIRM" ? "#c084fc !important" : "#e2e8f0 !important",
                            fontWeight: 700,
                            fontSize: 13.5,
                          },
                        }}
                        inputProps={{
                          style: {
                            textAlign: "center",
                            letterSpacing: 8,
                            fontSize: 22,
                            fontWeight: 800,
                            color: "#ffffff",
                            padding: "10px 12px",
                          },
                          maxLength: 6,
                          inputMode: "numeric",
                        }}
                        sx={{
                          bgcolor: activeSetupField === "CONFIRM" ? "rgba(192, 132, 252, 0.20)" : "rgba(255,255,255,0.08)",
                          borderRadius: 2,
                          "& .MuiOutlinedInput-notchedOutline": {
                            borderColor: activeSetupField === "CONFIRM" ? "#c084fc" : "rgba(255,255,255,0.35)",
                            borderWidth: activeSetupField === "CONFIRM" ? "2px" : "1.5px",
                          },
                          "&:hover .MuiOutlinedInput-notchedOutline": {
                            borderColor: "#c084fc",
                          },
                          "& input::placeholder": {
                            color: "#cbd5e1 !important",
                            opacity: "1 !important",
                            WebkitTextFillColor: "#cbd5e1 !important",
                            letterSpacing: 2,
                            fontSize: 14,
                            fontWeight: 600,
                          },
                        }}
                      />
                    </Grid>
                  </Grid>

                  <Typography variant="caption" sx={{ color: "#cbd5e1", textAlign: "center", fontSize: 12.5, fontWeight: 500 }}>
                    Active Field:{" "}
                    <strong style={{ color: activeSetupField === "OTP" ? "#38bdf8" : "#c084fc", fontWeight: 700 }}>
                      {activeSetupField === "OTP"
                        ? "Verification Code"
                        : activeSetupField === "PIN"
                        ? "New PIN"
                        : "Confirm PIN"}
                    </strong>{" "}
                    (type with keyboard or tap pad below)
                  </Typography>

                  {/* High-Contrast Tactile Keypad */}
                  <Grid container spacing={1.2} sx={{ mt: 0.5 }}>
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                      <Grid size={{ xs: 4 }} key={digit}>
                        <Button
                          fullWidth
                          variant="outlined"
                          onClick={() => handlePinDigit(digit)}
                          disabled={setupLoading}
                          sx={{
                            height: 50,
                            fontSize: 20,
                            fontWeight: 800,
                            color: "#ffffff",
                            bgcolor: "rgba(255, 255, 255, 0.10)",
                            borderColor: "rgba(255, 255, 255, 0.30)",
                            borderRadius: 2,
                            fontFamily: "'Outfit', sans-serif",
                            boxShadow: "0 2px 6px rgba(0,0,0,0.25)",
                            "&:hover": {
                              bgcolor: "rgba(56, 189, 248, 0.30)",
                              borderColor: "#38bdf8",
                              color: "#ffffff",
                            },
                          }}
                        >
                          {digit}
                        </Button>
                      </Grid>
                    ))}
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        onClick={handlePinClear}
                        disabled={setupLoading}
                        sx={{
                          height: 50,
                          fontWeight: 800,
                          fontSize: 14,
                          color: "#fef08a",
                          borderColor: "#f59e0b",
                          bgcolor: "rgba(245, 158, 11, 0.22)",
                          borderRadius: 2,
                          fontFamily: "'Outfit', sans-serif",
                          "&:hover": {
                            bgcolor: "rgba(245, 158, 11, 0.35)",
                            borderColor: "#fbbf24",
                            color: "#ffffff",
                          },
                        }}
                      >
                        CLEAR
                      </Button>
                    </Grid>
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        onClick={() => handlePinDigit("0")}
                        disabled={setupLoading}
                        sx={{
                          height: 50,
                          fontSize: 20,
                          fontWeight: 800,
                          color: "#ffffff",
                          bgcolor: "rgba(255, 255, 255, 0.10)",
                          borderColor: "rgba(255, 255, 255, 0.30)",
                          borderRadius: 2,
                          fontFamily: "'Outfit', sans-serif",
                          boxShadow: "0 2px 6px rgba(0,0,0,0.25)",
                          "&:hover": {
                            bgcolor: "rgba(56, 189, 248, 0.30)",
                            borderColor: "#38bdf8",
                            color: "#ffffff",
                          },
                        }}
                      >
                        0
                      </Button>
                    </Grid>
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        aria-label="Delete last digit"
                        onClick={handlePinBackspace}
                        disabled={setupLoading}
                        sx={{
                          height: 50,
                          color: "#fca5a5",
                          borderColor: "rgba(239, 68, 68, 0.55)",
                          bgcolor: "rgba(239, 68, 68, 0.20)",
                          borderRadius: 2,
                          "&:hover": {
                            bgcolor: "rgba(239, 68, 68, 0.35)",
                            borderColor: "#f87171",
                            color: "#ffffff",
                          },
                        }}
                      >
                        <BackspaceIcon fontSize="small" />
                      </Button>
                    </Grid>
                  </Grid>

                  <Stack direction="row" spacing={1.5} sx={{ mt: 1 }}>
                    <Button
                      variant="outlined"
                      onClick={handleCancelSetup}
                      disabled={setupLoading}
                      startIcon={<ArrowBackIcon />}
                      sx={{
                        color: "#e2e8f0",
                        borderColor: "rgba(255,255,255,0.3)",
                        bgcolor: "rgba(255,255,255,0.06)",
                        textTransform: "none",
                        fontWeight: 600,
                        "&:hover": { bgcolor: "rgba(255,255,255,0.15)", borderColor: "#ffffff" },
                      }}
                    >
                      Back
                    </Button>
                    <Button
                      fullWidth
                      variant="contained"
                      onClick={() => void handleCompletePinSetup()}
                      disabled={
                        setupLoading ||
                        setupOtp.length !== 6 ||
                        setupNewPin.length < 4 ||
                        setupNewPin !== setupConfirmPin
                      }
                      sx={{
                        height: 50,
                        fontWeight: 800,
                        bgcolor: "#10b981",
                        "&:hover": { bgcolor: "#059669" },
                        textTransform: "none",
                        fontSize: 15,
                        boxShadow: "0 4px 14px rgba(16, 185, 129, 0.4)",
                      }}
                    >
                      {setupLoading ? <CircularProgress size={24} color="inherit" /> : "Save PIN & clock in"}
                    </Button>
                  </Stack>
                </Stack>
              ) : (
                /* Standard PIN entry mode */
                <Stack spacing={1.15}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <DialpadIcon aria-hidden="true" sx={{ color: counter.accent, fontSize: 27 }} />
                    <Typography component="h2" sx={{
                      fontFamily: "'Outfit', sans-serif", fontWeight: 600,
                      fontSize: { xs: "20px", md: "1.9rem" }, lineHeight: 1.16,
                    }}>
                      Use your staff PIN
                    </Typography>
                  </Stack>
                  <TextField
                    label="Staff email or ID"
                    inputRef={staffIdentifierInput}
                    placeholder="Staff email or ID"
                    error={pinError === "Enter your staff email or ID."}
                    helperText={pinError === "Enter your staff email or ID." ? pinError : " "}
                    FormHelperTextProps={{ sx: { minHeight: 18, my: 0 } }}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    fullWidth
                    size="small"
                    disabled={pinLocked || pinSubmitting}
                    sx={{
                      bgcolor: "#fff",
                      borderRadius: "12px",
                      "& .MuiInputLabel-root": { color: counter.muted },
                      "& .MuiInputLabel-root.Mui-focused": { color: counter.accent },
                      "& .MuiOutlinedInput-notchedOutline": { borderColor: "#8fa6bd" },
                      "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: counter.accent },
                      "& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: counter.accent },
                      input: {
                        color: counter.ink,
                        fontSize: 16,
                        fontWeight: 500,
                        py: 1.4,
                        "&::placeholder": {
                          color: counter.muted,
                          opacity: 1,
                        },
                      },
                    }}
                  />

                  {desktopRuntime && (
                    <Grid container spacing={1}>
                      <Grid size={{ xs: 6 }}>
                      <Button
                        fullWidth
                        aria-pressed={requestedPinAction === "CLOCK_IN"}
                        startIcon={requestedPinAction === "CLOCK_IN" ? <CheckCircleOutlineIcon /> : undefined}
                        variant={requestedPinAction === "CLOCK_IN" ? "contained" : "outlined"}
                        onClick={() => setRequestedPinAction("CLOCK_IN")}
                        disabled={pinSubmitting}
                        sx={{
                          ...counterAction, minHeight: 60,
                          color: requestedPinAction === "CLOCK_IN" ? "#fff" : counter.accent,
                          bgcolor: requestedPinAction === "CLOCK_IN" ? "#028DE0" : "#fff",
                          border: `1px solid ${requestedPinAction === "CLOCK_IN" ? counter.accent : "#8fa6bd"}`,
                          boxShadow: "none",
                        }}
                      >
                        Clock in
                      </Button>
                      </Grid>
                      <Grid size={{ xs: 6 }}>
                      <Button
                        fullWidth
                        aria-pressed={requestedPinAction === "CLOCK_OUT"}
                        startIcon={requestedPinAction === "CLOCK_OUT" ? <CheckCircleOutlineIcon /> : undefined}
                        variant={requestedPinAction === "CLOCK_OUT" ? "contained" : "outlined"}
                        onClick={() => setRequestedPinAction("CLOCK_OUT")}
                        disabled={pinSubmitting}
                        sx={{
                          ...counterAction, minHeight: 60,
                          color: requestedPinAction === "CLOCK_OUT" ? "#fff" : counter.accent,
                          bgcolor: requestedPinAction === "CLOCK_OUT" ? "#028DE0" : "#fff",
                          border: `1px solid ${requestedPinAction === "CLOCK_OUT" ? counter.accent : "#8fa6bd"}`,
                          boxShadow: "none",
                        }}
                      >
                        Clock out
                      </Button>
                      </Grid>
                      <Grid size={{ xs: 12 }}>
                        <Box role="group" aria-label="Staff breaks" sx={{
                          display: "grid",
                          gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" },
                          gap: 1.25,
                          "& button": {
                            ...counterAction, minHeight: 56, px: 0.5, fontSize: 14, lineHeight: 1.25, boxShadow: "none",
                            "&[aria-pressed=true]": { bgcolor: "#028DE0", color: "#fff", border: `1px solid ${counter.accent}` },
                          },
                        }}>
                          <Button fullWidth disabled={pinSubmitting}
                            aria-pressed={requestedPinAction === "BREAK_START" && requestedBreakKind === 'PAID'}
                            variant={requestedPinAction === "BREAK_START" && requestedBreakKind === 'PAID' ? "contained" : "outlined"}
                            startIcon={requestedPinAction === "BREAK_START" && requestedBreakKind === "PAID" ? <CheckCircleOutlineIcon /> : undefined}
                            onClick={() => { setRequestedBreakKind('PAID'); setRequestedPinAction("BREAK_START"); }}>
                            Paid break (10 min)
                          </Button>
                          <Button fullWidth disabled={pinSubmitting}
                            aria-pressed={requestedPinAction === "BREAK_START" && requestedBreakKind === 'UNPAID'}
                            variant={requestedPinAction === "BREAK_START" && requestedBreakKind === 'UNPAID' ? "contained" : "outlined"}
                            startIcon={requestedPinAction === "BREAK_START" && requestedBreakKind === "UNPAID" ? <CheckCircleOutlineIcon /> : undefined}
                            onClick={() => { setRequestedBreakKind('UNPAID'); setRequestedPinAction("BREAK_START"); }}>
                            Unpaid break (30 min)
                          </Button>
                          <Button fullWidth disabled={pinSubmitting}
                            aria-pressed={requestedPinAction === "BREAK_END"}
                            variant={requestedPinAction === "BREAK_END" ? "contained" : "outlined"}
                            startIcon={requestedPinAction === "BREAK_END" ? <CheckCircleOutlineIcon /> : undefined}
                            onClick={() => setRequestedPinAction("BREAK_END")}>
                            End break
                          </Button>
                        </Box>
                      </Grid>
                    </Grid>
                  )}

                  <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap spacing={1.5} aria-label={`Staff PIN, ${pin.length} digits entered`}>
                    <Typography sx={{ fontWeight: 700, fontSize: 15, flexShrink: 0 }}>Staff PIN <Box component="span" sx={{ fontWeight: 400, color: counter.muted }}>· 4 to 6 digits</Box></Typography>
                    <Stack direction="row" spacing={1}>
                      {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <Box key={i} aria-hidden="true" sx={{ width: 36, height: 32, border: `1px solid ${counter.line}`, borderRadius: 1, display: "grid", placeItems: "center", bgcolor: "#fff", fontSize: 24, color: counter.ink }}>{i < pin.length ? "•" : ""}</Box>)}
                    </Stack>
                  </Stack>

                  {/* Touch Keypad */}
                  <Grid container spacing={1} sx={{ mt: 0.25 }}>
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                      <Grid size={{ xs: 4 }} key={digit}>
                        <Button
                          fullWidth
                          variant="outlined"
                          onClick={() => handlePinDigit(digit)}
                          disabled={pinLocked || pinSubmitting}
                          sx={{
                            height: 56,
                            fontSize: 21,
                            fontWeight: 700,
                            color: counter.ink,
                            bgcolor: counter.key,
                            borderColor: counter.line,
                            borderRadius: "12px",
                            fontFamily: "'Outfit', sans-serif",
                            "&:hover": { bgcolor: "#e7eff6", borderColor: counter.accent },
                            "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
                          }}
                        >
                          {digit}
                        </Button>
                      </Grid>
                    ))}
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        onClick={handlePinClear}
                        disabled={pinLocked || pinSubmitting}
                        sx={{
                          height: 56,
                          fontWeight: 700,
                          fontSize: 15,
                          color: counter.accent,
                          borderColor: counter.line,
                          bgcolor: "#fff",
                          borderRadius: "12px",
                          fontFamily: "'Outfit', sans-serif",
                          "&:hover": { bgcolor: "#e7eff6", borderColor: counter.accent },
                          "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
                        }}
                      >
                        Clear
                      </Button>
                    </Grid>
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        onClick={() => handlePinDigit("0")}
                        disabled={pinLocked || pinSubmitting}
                        sx={{
                          height: 56,
                          fontSize: 21,
                          fontWeight: 700,
                          color: counter.ink,
                          bgcolor: counter.key,
                          borderColor: counter.line,
                          borderRadius: "12px",
                          fontFamily: "'Outfit', sans-serif",
                          "&:hover": { bgcolor: "#e7eff6", borderColor: counter.accent },
                            "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
                        }}
                      >
                        0
                      </Button>
                    </Grid>
                    <Grid size={{ xs: 4 }}>
                      <Button
                        fullWidth
                        variant="outlined"
                        aria-label="Delete last digit"
                        onClick={handlePinBackspace}
                        disabled={pinLocked || pinSubmitting}
                        sx={{
                          height: 56,
                          color: counter.ink,
                          bgcolor: counter.key,
                          borderColor: counter.line,
                          borderRadius: "12px",
                          "&:hover": { bgcolor: "#e7eff6", borderColor: counter.accent },
                            "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
                        }}
                      >
                        <BackspaceIcon fontSize="small" sx={{ color: counter.accent }} />
                      </Button>
                    </Grid>
                  </Grid>

                  <Stack spacing={1.15} ref={counterPinFeedback} sx={{ scrollMarginBlock: 8 }}>
                    {pinError && pinError !== "Enter your staff email or ID." && (
                      <Alert
                        id="counter-pin-feedback"
                        severity={pinResultUnconfirmed ? "warning" : "error"}
                        icon={pinLocked ? <LockOutlinedIcon /> : <WarningAmberIcon />}
                        sx={{
                          border: "1px solid",
                          borderColor: pinResultUnconfirmed ? "#dbb17d" : "#dcaaac",
                          bgcolor: pinResultUnconfirmed ? "#fff7ea" : "#fff1f1",
                          color: pinResultUnconfirmed ? "#613a12" : "#762e31",
                          borderRadius: "14px",
                          alignItems: "flex-start",
                          "& .MuiAlert-icon": {
                            color: pinResultUnconfirmed ? "#8f5318" : "#8b3739",
                            opacity: 1,
                          },
                          "& .MuiAlert-message": { minWidth: 0, overflowWrap: "anywhere" },
                        }}
                      >
                        {pinResultUnconfirmed ? (
                          <>
                            <Typography component="p" variant="inherit" sx={{ fontWeight: 700 }}>
                              Attendance not confirmed
                            </Typography>
                            {unconfirmedAttendanceGuidance}
                          </>
                        ) : pinError}
                      </Alert>
                    )}
                    <Stack direction={offerUnconfirmedExit ? "row" : "column"} spacing={1.25} sx={{ "& > *": { flex: 1 } }}>
                    <Button
                      variant={offerUnconfirmedExit ? "outlined" : "contained"}
                      size="large"
                      onClick={handlePinSubmit}
                      aria-describedby={pinError ? "counter-pin-feedback" : undefined}
                      disabled={pinLocked || pinSubmitting || !identifier.trim() || pin.length < 4}
                      sx={{
                        minHeight: 56,
                        fontWeight: 650,
                        fontSize: 16,
                        bgcolor: offerUnconfirmedExit ? "#fff" : "#028DE0",
                        color: offerUnconfirmedExit ? counter.accent : "#fff",
                        borderColor: offerUnconfirmedExit ? counter.accent : undefined,
                        textTransform: "none",
                        borderRadius: 2,
                        boxShadow: "none",
                        "&:hover": { bgcolor: offerUnconfirmedExit ? "#e7eff6" : "#255581", boxShadow: "none" },
                        "&.Mui-focusVisible": { outline: `2px solid ${counter.focus}`, outlineOffset: 2 },
                        "&.Mui-disabled": {
                          bgcolor: "#e3ebf4",
                          color: counter.muted,
                          border: `1px solid ${counter.line}`,
                        },
                      }}
                    >
                      {pinSubmitting
                        ? <CircularProgress size={24} sx={{ color: "#ffffff" }} />
                        : desktopRuntime
                          ? `Confirm ${requestedPinAction === "CLOCK_IN"
                            ? "clock in"
                            : requestedPinAction === "CLOCK_OUT"
                              ? "clock out"
                              : requestedPinAction === "BREAK_START"
                                ? "start break"
                                : "end break"}`
                          : "Confirm clock in / out"}
                    </Button>
                    {offerUnconfirmedExit && (
                      <Button
                        type="button"
                        variant="contained"
                        aria-describedby="counter-pin-feedback"
                        onClick={clearUnconfirmedStaffDetails}
                        sx={{
                          ...counterAction, minHeight: 56, whiteSpace: "normal",
                          bgcolor: "#183e65", color: "#fff", boxShadow: "none",
                          "&:hover": { bgcolor: "#255581", boxShadow: "none" },
                        }}
                      >
                        Clear my details
                      </Button>
                    )}
                    </Stack>
                  </Stack>

                  <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap columnGap={0.5}>
                    <Typography component="span" sx={{ color: counter.muted, fontSize: 13, mr: 0.5 }}>
                      Need help with your PIN?
                    </Typography>
                    {/* Both PIN actions wrap as one row on narrow screens. */}
                    <Stack direction="row" spacing={0.5}>
                      <Button onClick={() => handleCheckOrTriggerSetup(false)} disabled={setupLoading}
                        aria-describedby={pinError ? "counter-pin-feedback" : undefined}
                        sx={{ ...counterAction, px: 1, minHeight: 44 }}>
                        {setupLoading ? <CircularProgress size={14} /> : "Set up PIN"}
                      </Button>
                      <Button onClick={() => handleCheckOrTriggerSetup(true)} disabled={setupLoading}
                        aria-describedby={pinError ? "counter-pin-feedback" : undefined}
                        sx={{ ...counterAction, px: 1, minHeight: 44 }}>
                        Reset PIN
                      </Button>
                    </Stack>
                  </Stack>
                </Stack>
              )}
            </Box>
          </Grid>}
        </Grid>

        {/* The optional browser break tools never interrupt the main clock-in actions. */}
        {!visibleReceipt && !desktopRuntime && online && !qrRevoked && (
          <Stack component="section" aria-labelledby="kiosk-break-tools" direction={{ xs: "column", md: "row" }}
            alignItems={{ xs: "stretch", md: "center" }} justifyContent="space-between" sx={{
              gap: 1, mt: 1.5, px: { xs: 0.5, md: 1 }, py: 1, color: counter.muted,
            }}>
            <Stack direction="row" spacing={0.75} alignItems="center">
              <AccessTimeIcon aria-hidden="true" sx={{ fontSize: 19 }} />
              <Typography id="kiosk-break-tools" component="h2" variant="subtitle1" sx={{ fontWeight: 600 }}>
                Staff breaks
              </Typography>
            </Stack>
            <Box sx={{
              display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" },
              gap: 1, "& button": counterAction,
            }}>
              <Button variant="outlined" startIcon={<RestaurantIcon />} onClick={() => handleOpenBreakDialog("LUNCH_30")}>
                Lunch (30 min)
              </Button>
              <Button variant="outlined" startIcon={<CoffeeIcon />} onClick={() => handleOpenBreakDialog("TEA_10")}>
                Tea (10 min)
              </Button>
              <Button variant="outlined" startIcon={<PlayCircleOutlineIcon />} onClick={() => handleOpenBreakDialog("END")}>
                End break
              </Button>
            </Box>
          </Stack>
        )}
      </Box>

      <KioskBreakDialog
        breakDialogOpen={breakDialogOpen}
        closeBreakDialog={closeBreakDialog}
        breakActionType={breakActionType}
        setBreakActionType={setBreakActionType}
        setBreakError={setBreakError}
        breakError={breakError}
        staffLookup={staffLookup}
        retryActiveStaff={fetchActiveStaff}
        activeStaffList={activeStaffList}
        pharmacyTimeZone={pharmacyTimeZone}
        selectedStaffForBreak={selectedStaffForBreak}
        setSelectedStaffForBreak={setSelectedStaffForBreak}
        handleSelectStaffForBreak={handleSelectStaffForBreak}
        breakConfirmPin={breakConfirmPin}
        setBreakConfirmPin={setBreakConfirmPin}
        breakSubmitting={breakSubmitting}
        handleConfirmBreakAction={handleConfirmBreakAction}
      />

      <Dialog
        open={showSettingsUnlock}
        onClose={() => !settingsBusy && setShowSettingsUnlock(false)}
        aria-labelledby="kiosk-manager-access-title"
        slotProps={{
          paper: {
            sx: {
              width: 452,
              maxWidth: "calc(100% - 24px)",
              maxHeight: "calc(100% - 24px)",
              m: 1.5,
              bgcolor: managerSettings.surface,
              backgroundImage: "none",
              color: managerSettings.ink,
              border: `1px solid ${managerSettings.edge}`,
              borderRadius: 3,
            },
          },
        }}
      >
        <DialogTitle
          id="kiosk-manager-access-title"
          sx={{
            px: { xs: 1.75, sm: 2.5 }, pt: { xs: 1.75, sm: 2.5 }, pb: 1,
            display: "flex", alignItems: "center", gap: 1,
            fontFamily: "'Outfit', sans-serif", fontWeight: 650, fontSize: "1.2rem", lineHeight: 1.18,
          }}
        >
          <LockOutlinedIcon aria-hidden="true" sx={{ flexShrink: 0, color: managerSettings.accent, fontSize: 22 }} />
          Manager access
        </DialogTitle>
        <DialogContent sx={{ px: { xs: 1.75, sm: 2.5 }, pb: { xs: 1.5, sm: 2.25 } }}>
          <Stack spacing={1}>
            <Typography id="kiosk-manager-pin-help" variant="body2" sx={{ color: managerSettings.muted, lineHeight: 1.4 }}>
              Enter the six-digit dashboard PIN to open kiosk settings.
            </Typography>
            <TextField
              autoFocus
              inputRef={settingsPinInput}
              fullWidth
              label="Dashboard PIN"
              type="password"
              value={settingsPin}
              onChange={(event) => setSettingsPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputProps={{
                inputMode: "numeric", maxLength: 6,
                "aria-describedby": settingsError ? "kiosk-manager-pin-help kiosk-manager-pin-error" : "kiosk-manager-pin-help",
              }}
              error={settingsError === "Dashboard PIN is incorrect." || settingsError === "Enter the six-digit dashboard PIN."}
              disabled={settingsBusy}
              onKeyDown={(event) => {
                if (event.key === "Enter" && /^\d{6}$/.test(settingsPin)) void unlockKioskSettings();
              }}
              sx={{
                "& .MuiOutlinedInput-root": { bgcolor: managerSettings.raised, borderRadius: 2, color: managerSettings.ink },
                "& .MuiOutlinedInput-notchedOutline": { borderColor: "#68819a" },
                "& .MuiInputLabel-root": { color: managerSettings.muted },
                "& .MuiInputLabel-root.Mui-focused": { color: managerSettings.accent },
                "& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: managerSettings.accent },
                "& .MuiInputLabel-root.Mui-error": { color: managerSettings.danger },
                "& .MuiOutlinedInput-root.Mui-error .MuiOutlinedInput-notchedOutline": { borderColor: managerSettings.danger },
              }}
            />
            {settingsError && (
              <Alert
                id="kiosk-manager-pin-error"
                severity="error"
                variant="outlined"
                sx={{
                  borderRadius: 2, color: managerSettings.statusInk.error, borderColor: managerSettings.statusEdge.error,
                  bgcolor: "#292334", alignItems: "flex-start", py: 0.5, px: 1,
                  "& .MuiAlert-icon": { color: managerSettings.danger },
                  "& .MuiAlert-message": { minWidth: 0, overflowWrap: "anywhere", py: 0.5 },
                }}
              >
                {settingsError}
              </Alert>
            )}
            <Box role="group" aria-label="Dashboard PIN keypad" sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1.25 }}>
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Backspace"].map(key => (
                <Button key={key} variant="outlined" disabled={settingsBusy} aria-label={key === "Backspace" ? "Delete last digit" : key === "Clear" ? "Clear PIN" : key}
                  onClick={() => setSettingsPin(value => key === "Clear" ? "" : key === "Backspace" ? value.slice(0, -1) : (value + key).slice(0, 6))}
                  sx={{ minHeight: 56, color: "#fff", borderColor: "#68819a", fontSize: 18, textTransform: "none" }}>
                  {key === "Backspace" ? <BackspaceIcon /> : key}
                </Button>
              ))}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{
          display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.7fr)", gap: 1, alignItems: "stretch",
          px: { xs: 1.75, sm: 2.5 }, py: { xs: 1.5, sm: 2 }, borderTop: `1px solid ${managerSettings.edge}`,
          "& > :not(style) ~ :not(style)": { ml: 0 },
        }}>
          <Button
            variant="outlined"
            sx={{ ...managerAction, color: managerSettings.ink, borderColor: "#68819a", "&.Mui-disabled": { color: managerSettings.muted, borderColor: managerSettings.edge } }}
            disabled={settingsBusy}
            onClick={() => setShowSettingsUnlock(false)}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            disableElevation
            sx={{
              ...managerAction, bgcolor: "#028DE0", color: "#fff",
              "&:hover": { bgcolor: "#006fb4" },
              "&.Mui-disabled": { bgcolor: "#2e485c", color: managerSettings.muted },
            }}
            disabled={settingsBusy || !/^\d{6}$/.test(settingsPin)}
            onClick={() => void unlockKioskSettings()}
          >
            {settingsBusy ? <CircularProgress size={20} color="inherit" aria-label="Checking dashboard PIN" /> : "Unlock settings"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Protected kiosk settings / disconnect — presentation only; the existing handlers own authority. */}
      <Dialog
        open={showDeactivateDialog}
        aria-labelledby="kiosk-terminal-settings-title"
        onClose={() => {
          if (!settingsBusy) {
            setShowDeactivateDialog(false);
            setSettingsError(null);
            if (desktopRuntime) setSettingsPin("");
          }
        }}
        slotProps={{
          paper: {
            sx: {
              width: 608,
              maxWidth: { xs: "calc(100% - 24px)", sm: "calc(100% - 48px)" },
              maxHeight: "calc(100% - 24px)",
              m: { xs: 1.5, sm: 3 },
              bgcolor: managerSettings.surface,
              backgroundImage: "none",
              color: managerSettings.ink,
              border: `1px solid ${managerSettings.edge}`,
              borderRadius: 3,
              overflow: "hidden",
            },
          },
        }}
      >
        <DialogTitle component="div" id="kiosk-terminal-settings-header" sx={{
          display: "flex", alignItems: "center", gap: 1.5,
          px: { xs: 1.75, sm: 3 }, py: { xs: 1.7, sm: 2.25 },
          borderBottom: `1px solid ${managerSettings.edge}`,
          background: "linear-gradient(115deg, #203b52, #16283b 78%)",
        }}>
          <Box aria-hidden="true" sx={{
            width: 42, height: 42, borderRadius: 2, flexShrink: 0, display: "grid", placeItems: "center",
            color: managerSettings.accent, bgcolor: "#203e52", border: "1px solid #497282",
          }}><SettingsIcon sx={{ fontSize: 22 }} /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="div" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: ".08em", color: managerSettings.accent, textTransform: "uppercase" }}>
              ChemistTasker · Manager tools
            </Typography>
            <Typography component="h2" id="kiosk-terminal-settings-title" sx={{
              fontSize: { xs: 21, sm: 26 }, lineHeight: 1.2, mt: .45, fontWeight: 780, letterSpacing: "-.025em",
            }}>Kiosk terminal settings</Typography>
          </Box>
        </DialogTitle>
        <DialogContent
          tabIndex={settingsHaveMultipleOutcomes ? 0 : undefined}
          role={settingsHaveMultipleOutcomes ? "region" : undefined}
          aria-label={settingsHaveMultipleOutcomes ? "Kiosk settings details" : undefined}
          sx={{
            px: { xs: 1.75, sm: 3 }, py: { xs: 1.75, sm: 2.5 },
            "&.MuiDialogContent-root": { pt: { xs: 1.75, sm: 2.5 } },
            "&:focus-visible": { outline: `2px solid ${managerSettings.accent}`, outlineOffset: "-2px" },
          }}
        >
          <Stack spacing={{ xs: 1.5, sm: 2 }}>
            {desktopRuntime && (
              <Box component="section" aria-labelledby="kiosk-attendance-sync-heading" sx={{
                p: { xs: 1.5, sm: 2 }, borderRadius: 2.5, border: `1px solid ${managerSettings.edge}`,
                borderLeft: `3px solid ${pendingDisconnectCount !== 0 ? managerSettings.caution : managerSettings.accent}`,
                bgcolor: managerSettings.raised,
              }}>
                <Typography component="h3" id="kiosk-attendance-sync-heading" sx={{ fontSize: 13, fontWeight: 800, color: managerSettings.muted, letterSpacing: ".06em", textTransform: "uppercase" }}>
                  Attendance sync
                </Typography>
                <Typography role="status" sx={{
                  mt: .55, fontSize: { xs: "1rem", sm: "1.13rem" }, lineHeight: 1.35, fontWeight: 760,
                  color: pendingDisconnectCount !== 0 ? managerSettings.caution : managerSettings.ink,
                }}>
                  {pendingDisconnectCount === null ? "Waiting attendance records couldn’t be checked."
                    : pendingDisconnectCount === 0 ? "No attendance events waiting to upload."
                    : `${pendingDisconnectCount} attendance event${pendingDisconnectCount === 1 ? "" : "s"} waiting to sync.`}
                </Typography>
                {pendingDisconnectCount !== 0 && (
                  <Typography id="kiosk-disconnect-block" variant="body2" sx={{ mt: .55, color: managerSettings.muted, lineHeight: 1.48 }}>
                    {pendingDisconnectCount === null
                      ? "Check this kiosk’s waiting records before disconnecting."
                      : "Use Sync Now. Disconnect stays unavailable until ChemistTasker receives these records."}
                  </Typography>
                )}
              </Box>
            )}
            {[settingsError ? { severity: "error" as const, lines: [settingsError] } : null, settingsMessage].map((notice) => notice && (
              <Alert key={notice.severity} severity={notice.severity} variant="outlined" sx={{
                borderRadius: 2, bgcolor: managerSettings.surface, alignItems: "flex-start",
                borderColor: managerSettings.statusEdge[notice.severity], color: managerSettings.statusInk[notice.severity],
                "& .MuiAlert-icon": { color: "inherit", opacity: 1 },
                "& .MuiAlert-message": { overflowWrap: "anywhere", py: .45 },
              }}>
                {notice.lines.length === 1
                  ? notice.lines[0]
                  : <Box component="ul" sx={{ m: 0, listStyle: "disc", paddingInlineStart: "1.2em", "& > li + li": { mt: .6 } }}>
                      {notice.lines.map((line) => <li key={line}>{line}</li>)}
                    </Box>}
              </Alert>
            ))}
            <Box component="section" aria-labelledby="kiosk-device-connection-heading" sx={{ px: .15 }}>
              <Typography component="h3" id="kiosk-device-connection-heading" sx={{ fontSize: 13, fontWeight: 800, color: managerSettings.muted, letterSpacing: ".06em", textTransform: "uppercase" }}>
                Device connection
              </Typography>
              <Typography sx={{ mt: .55, fontWeight: 750, lineHeight: 1.35, overflowWrap: "anywhere" }}>
                {pharmacyName}
              </Typography>
              {desktopRuntime && qrRevoked && (
                <Stack direction="row" spacing={.7} sx={{ mt: .8, color: managerSettings.caution, alignItems: "flex-start" }}>
                  <WarningAmberIcon aria-hidden="true" sx={{ fontSize: 17, mt: .17, flexShrink: 0 }} />
                  <Typography variant="body2" fontWeight={700}>This kiosk needs to be paired again.</Typography>
                </Stack>
              )}
              <Typography variant="body2" sx={{ mt: .8, color: managerSettings.muted, lineHeight: 1.48 }}>
                {desktopRuntime
                  ? "Disconnecting revokes the device in ChemistTasker first, then removes its saved credentials. Pair it again before recording attendance."
                  : "Removing this browser kiosk only clears this browser. Its registration stays active until an authorized manager revokes it in Workforce settings."}
              </Typography>
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{
          p: { xs: 1.75, sm: 2.5 }, borderTop: `1px solid ${managerSettings.edge}`,
          display: { xs: "grid", sm: "flex" }, gridTemplateColumns: desktopRuntime ? "1fr 1fr" : "1fr",
          gap: 1, "& > :not(style) ~ :not(style)": { ml: 0 },
        }}>
          <Button
            sx={{ ...managerAction, color: managerSettings.muted, "&.Mui-disabled": { color: "#a0b1c1" } }}
            disabled={settingsBusy}
            onClick={() => {
              setShowDeactivateDialog(false);
              setSettingsError(null);
              if (desktopRuntime) setSettingsPin("");
            }}
          >
            Cancel
          </Button>
          {desktopRuntime && (
            <Button
              startIcon={<RefreshIcon />}
              variant="contained"
              disableElevation
              sx={{
                ...managerAction, bgcolor: managerSettings.accent, color: "#102437",
                "&:hover": { bgcolor: "#a4f1f6" },
                '&[aria-disabled="true"], &[aria-disabled="true"]:hover': { bgcolor: "#2e485c", color: "#c3d2e1", cursor: "default" },
              }}
              aria-disabled={settingsBusy}
              onClick={async () => {
                if (settingsBusy || settingsPrimaryInFlight.current) return;
                settingsPrimaryInFlight.current = true;
                try {
                  if (pendingDisconnectCount === null) await handleCheckWaitingRecords();
                  else await handleSyncNow();
                } finally {
                  settingsPrimaryInFlight.current = false;
                }
              }}
            >
              {pendingDisconnectCount === null ? "Check waiting records" : "Sync Now"}
            </Button>
          )}
          <Button
            color="error"
            variant="outlined"
            aria-label={desktopRuntime ? "Disconnect Device" : "Remove Browser Kiosk"}
            sx={{
              ...managerAction, gridColumn: "1 / -1", color: managerSettings.danger, borderColor: "#aa6770",
              "&:hover": { bgcolor: "#372b39", borderColor: managerSettings.danger },
              "&.Mui-disabled": { bgcolor: "#1c2c3e", color: "#a9bacb", borderColor: managerSettings.edge },
            }}
            aria-describedby={desktopRuntime && pendingDisconnectCount !== 0 ? "kiosk-disconnect-block" : undefined}
            disabled={settingsBusy || (desktopRuntime && pendingDisconnectCount !== 0)}
            onClick={() => void handleDeactivate()}
          >
            {settingsBusy ? <CircularProgress size={20} color="inherit" aria-hidden="true" /> : desktopRuntime ? "Disconnect Device" : "Remove Browser Kiosk"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(doubleClockDialog)}
        onClose={handleCancelDoubleClock}
      >
        <DialogTitle>Confirm clock action</DialogTitle>
        <DialogContent>
          <Typography>{doubleClockDialog?.message}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCancelDoubleClock} disabled={confirmInFlight}>
            Cancel
          </Button>
          <Button
            onClick={handleConfirmDoubleClock}
            variant="contained"
            color="primary"
            disabled={confirmInFlight}
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
