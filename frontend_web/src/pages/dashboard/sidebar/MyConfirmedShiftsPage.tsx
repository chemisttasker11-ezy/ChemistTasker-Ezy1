// The worker's Shift Centre: Confirmed. Shifts the worker is booked for, with the pharmacy's address and documents.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Box, Button } from "@mui/material";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { fetchMyConfirmedShifts, type Shift } from "@chemisttasker/shared-core";
import DashboardContentState from "../../../components/dashboard/DashboardContentState";
import PageHeader from "../../../components/ui/PageHeader";
import { STAFF_SECTION_COPY, StaffShiftCentreTabs } from "../shiftCenter/StaffShiftCentreTabs";
import { ACTION_ICONS, PharmacyDetailsDialog, WorkerBookedShiftBoard } from "../shiftCenter/WorkerBookedShifts";
import { RowAction } from "../shiftCenter/ShiftCentreParts";
import { useAuth } from '../../../contexts/AuthContext';
import { useWorkspace } from "../../../contexts/WorkspaceContext";
import CancellationLink from '../../../features/cancellations/CancellationLink';
import { getSessionGeneration, watchSession } from "../../../../landing_next/shared/browser-session";

type Read = { kind: "loading" | "retry" | "unavailable" } | { kind: "ready"; shifts: Shift[] };
const empty: Shift[] = [];

function ConfirmedShifts({ workerId, session, home, documentId, clearDocument }: {
  workerId: number; session: number; home: string; documentId: string | null;
  clearDocument: () => void;
}) {
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [unavailableDocuments, setUnavailableDocuments] = useState(false);
  const [pharmacy, setPharmacy] = useState<Shift["pharmacyDetail"] | null>(null);
  const section = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    const current = () => active && session === getSessionGeneration();
    if (current()) void fetchMyConfirmedShifts()
      .then(shifts => { if (current()) setRead({ kind: "ready", shifts }); })
      .catch((error: unknown) => {
        if (!current()) return;
        const status = (error as { status?: number } | null)?.status;
        setRead({ kind: status === 401 || status === 403 || status === 404 ? "unavailable" : "retry" });
      });
    return () => { active = false; };
  }, [session, attempt]);

  useEffect(() => {
    if (!documentId || session !== getSessionGeneration()) return;
    if (read.kind === "unavailable") {
      clearDocument();
    } else if (read.kind === "ready") {
      const match = read.shifts.find(shift => String(shift.id) === documentId);
      setPharmacy(match?.pharmacyDetail ?? null);
      setUnavailableDocuments(!match?.pharmacyDetail);
      clearDocument();
    }
  }, [read, documentId, session, clearDocument]);

  const retry = () => {
    if (read.kind !== "retry" || session !== getSessionGeneration()) return;
    section.current?.focus({ preventScroll: true });
    setRead({ kind: "loading" });
    setAttempt(attempt + 1);
  };

  return <>
    <Box sx={{ mb: 2 }}><CancellationLink workerId={workerId} /></Box>
    <Box component="section" aria-label="Confirmed shifts" tabIndex={-1} ref={section}
      sx={{ "&:focus": { outline: "none" } }}>
      {read.kind === "retry" ? <DashboardContentState kind="error" title="Couldn’t load your confirmed shifts"
        description={documentId
          ? "Try again to check your booking and open its pharmacy details."
          : "Try again to check your current bookings."}
        actionLabel="Retry confirmed shifts" onAction={retry} stableActionFocus />
        : read.kind === "unavailable" ? <Alert severity="info" action={
          <Button component={Link} to={home} color="inherit" sx={{ minHeight: 44 }}>Go to dashboard</Button>
        }>Confirmed shifts aren’t available to this account right now.</Alert>
        : <>
          {unavailableDocuments ? <Alert severity="info" onClose={() => setUnavailableDocuments(false)} sx={{ mb: 2 }}>
            This link doesn’t match pharmacy details in your confirmed bookings. Ask the pharmacy for an updated link.
          </Alert> : null}
          <WorkerBookedShiftBoard mode="confirmed" shifts={read.kind === "ready" ? read.shifts : empty}
            loading={read.kind === "loading"}
            actions={shift => (
              <RowAction kind="primary" startIcon={ACTION_ICONS.details} disabled={!shift.pharmacyDetail}
                onClick={() => setPharmacy(shift.pharmacyDetail)}>Pharmacy details</RowAction>
            )} />
        </>}
    </Box>
    <PharmacyDetailsDialog pharmacy={pharmacy ?? null} onClose={() => setPharmacy(null)} />
  </>;
}

export default function MyConfirmedShiftsPage() {
  const { user, activePersona } = useAuth();
  const { workspace, selectedPharmacyId } = useWorkspace();
  const session = useSyncExternalStore(watchSession, getSessionGeneration);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const values = params.getAll("documents");
  const scope = JSON.stringify([user?.id, user?.role, session, activePersona, workspace, selectedPharmacyId,
    location.pathname, params.getAll("workspace"), params.getAll("pharmacy"), params.getAll("pharmacy_id"), params.getAll("pharmacyId")]);
  const lastScope = useRef({ scope, ignoredLocation: null as string | null });
  const clearDocument = useCallback(() => {
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("documents");
      return next;
    }, { replace: true });
  }, [setParams]);

  // The same mounted route may survive a workspace, site or account change.
  // Never adopt the previous scope's automatic document intent along with it.
  const scopeChanged = lastScope.current.scope !== scope;
  useLayoutEffect(() => {
    if (lastScope.current.scope === scope) return;
    lastScope.current = { scope, ignoredLocation: params.has("documents") ? location.key : null };
    if (params.has("documents")) clearDocument();
  }, [scope, params, location.key, clearDocument]);

  const useLink = !scopeChanged && lastScope.current.ignoredLocation !== location.key;
  const documentId = useLink && values.length === 1 && values[0] ? values[0] : null;
  const workerId = Number(user?.id);
  const home = user?.role === "OTHER_STAFF" ? "/dashboard/otherstaff" : "/dashboard/pharmacist";

  return (
    <Box>
      <PageHeader title="Shift Centre" subtitle={STAFF_SECTION_COPY.confirmed}>
        <StaffShiftCentreTabs value="confirmed" />
      </PageHeader>
      {Number.isSafeInteger(workerId) && workerId > 0
        ? <ConfirmedShifts key={scope} workerId={workerId} session={session} home={home}
          documentId={documentId} clearDocument={clearDocument} />
        : null}
    </Box>
  );
}
