import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import OwnerPharmacyDetailPage from "../sidebar/owner/OwnerPharmacyDetailPage";
import type {
  MembershipDTO,
  PharmacyAdminDTO,
  PharmacyDTO,
} from "../sidebar/owner/types";
import { useAuth } from "../../../contexts/AuthContext";
import { getSessionGeneration, watchSession } from "../../../../landing_next/shared/browser-session";
import { useAdminScope } from "../../../contexts/AdminScopeContext";
import {
  ApiError,
  fetchPharmacyAdminsService,
  getPharmacyById,
} from "@chemisttasker/shared-core";
import { fetchMembershipsForPharmacy } from "../sidebar/owner/membershipApi";

type PharmacyResponse = {
  id: number | string;
  name: string;
  street_address: string;
  suburb: string;
  state: string;
  postcode: string;
};

function toPharmacyDto(payload: PharmacyResponse): PharmacyDTO {
  return {
    id: String(payload.id),
    name: payload.name ?? "",
    street_address: payload.street_address ?? "",
    suburb: payload.suburb ?? "",
    state: payload.state ?? "",
    postcode: payload.postcode ?? "",
  };
}

function partitionMemberships(items: MembershipDTO[]) {
  const staff: MembershipDTO[] = [];
  const locums: MembershipDTO[] = [];
  items.forEach((member) => {
    const status = String((member as any).status || "").toUpperCase();
    if (["REJECTED", "LEFT"].includes(status)) return;
    const role = (member.role || "").toUpperCase();
    const employment = (member.employment_type || "").toUpperCase();
    const isAdmin = role.includes("ADMIN") || Boolean((member as any).is_pharmacy_admin);
    const isLocum = employment.includes("LOCUM") || employment.includes("SHIFT");
    if (!isAdmin && isLocum) {
      locums.push(member);
    } else if (!isAdmin) {
      staff.push(member);
    }
  });
  return { staff, locums };
}

type ProfileRead =
  | { status: "loading" | "retryable" | "unavailable" }
  | { status: "ready"; pharmacy: PharmacyDTO; profile: Record<string, unknown> };

const focusStyle = { outline: "2px solid var(--ct-accent-strong)", outlineOffset: 2 };

export default function AdminManagePharmaciesPage() {
  const { assignment, pharmacyId } = useAdminScope();
  const { user } = useAuth();
  const session = getSessionGeneration();

  if (!user || !pharmacyId) {
    return <Alert severity="warning">No admin pharmacy assignment is currently selected.</Alert>;
  }

  return <ScopedAdminPharmacy key={JSON.stringify([user.id, assignment, pharmacyId, session])}
    pharmacyId={pharmacyId} session={session} />;
}

function ScopedAdminPharmacy({ pharmacyId, session }: { pharmacyId: number; session: number }) {
  const [read, setRead] = useState<ProfileRead>({ status: "loading" });
  const [invalidatedSession, setInvalidatedSession] = useState(false);
  const [memberships, setMemberships] = useState<MembershipDTO[]>([]);
  const [admins, setAdmins] = useState<PharmacyAdminDTO[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(false);
  const [membershipsError, setMembershipsError] = useState("");

  const active = useRef(false);
  const verifiedProfile = useRef(false);
  const inFlightProfile = useRef<AbortController | null>(null);
  const teamGeneration = useRef(0);
  const surface = useRef<HTMLDivElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const isCurrentScope = useCallback(() => active.current && getSessionGeneration() === session, [session]);

  useLayoutEffect(() => {
    active.current = true;
    const invalidate = () => {
      if (getSessionGeneration() === session) return;
      verifiedProfile.current = false;
      inFlightProfile.current?.abort();
      setInvalidatedSession(true);
    };
    const unsubscribe = watchSession(invalidate);
    invalidate();
    return () => {
      active.current = false;
      verifiedProfile.current = false;
      inFlightProfile.current?.abort();
      inFlightProfile.current = null;
      teamGeneration.current++;
      unsubscribe();
    };
  }, [session]);

  const loadMemberships = useCallback(async () => {
    if (!isCurrentScope() || !verifiedProfile.current) return;
    const request = ++teamGeneration.current;
    const current = () => isCurrentScope() && request === teamGeneration.current && verifiedProfile.current;
    setMembershipsLoading(true);
    try {
      const [mappedMembers, adminPayload] = await Promise.all([
        fetchMembershipsForPharmacy(pharmacyId),
        fetchPharmacyAdminsService({ pharmacy: pharmacyId }),
      ]);
      if (!current()) return;
      setMemberships(mappedMembers);
      setAdmins(Array.isArray(adminPayload) ? adminPayload : []);
      setMembershipsError("");
    } catch {
      if (current()) setMembershipsError("Team lists didn't load.");
    } finally {
      if (current()) setMembershipsLoading(false);
    }
  }, [isCurrentScope, pharmacyId]);

  const loadProfile = useCallback(async () => {
    if (!isCurrentScope() || inFlightProfile.current) return;
    const request = new AbortController();
    const current = () => isCurrentScope() && inFlightProfile.current === request && !request.signal.aborted;
    inFlightProfile.current = request;
    verifiedProfile.current = false;
    setRead({ status: "loading" });
    try {
      const payload = await getPharmacyById(pharmacyId, request.signal);
      if (!current()) return;
      if (!payload || Number(payload.id) !== pharmacyId || typeof payload.name !== "string" || !payload.name.trim()) {
        setRead({ status: "unavailable" });
        return;
      }
      verifiedProfile.current = true;
      await loadMemberships();
      if (current()) {
        setRead({ status: "ready", pharmacy: toPharmacyDto(payload as PharmacyResponse), profile: payload as Record<string, unknown> });
      }
    } catch (error) {
      if (!current()) return;
      const status = error instanceof ApiError ? error.status : undefined;
      const terminal = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
      setRead({ status: terminal ? "unavailable" : "retryable" });
    } finally {
      if (inFlightProfile.current === request) inFlightProfile.current = null;
    }
  }, [isCurrentScope, loadMemberships, pharmacyId]);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

  useEffect(() => {
    if (document.activeElement !== surface.current) return;
    if (read.status === "retryable" && !invalidatedSession) retry.current?.focus();
    if (read.status === "ready" && !invalidatedSession) {
      const heading = surface.current?.querySelector<HTMLElement>("h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
  }, [invalidatedSession, read.status]);

  const { staff, locums } = useMemo(
    () => partitionMemberships(memberships),
    [memberships],
  );
  const pendingAdminMemberships = useMemo(
    () =>
      memberships.filter(
        (member) =>
          Boolean((member as any).is_pharmacy_admin) &&
          (String((member as any).status || "").toUpperCase() === "PENDING" ||
            ((member as any).is_active ?? (member as any).isActive) === false)
      ),
    [memberships],
  );

  const status = invalidatedSession ? "unavailable" : read.status;

  return (
    <Box
      ref={surface}
      tabIndex={-1}
      role={status === "loading" ? "region" : undefined}
      aria-label={status === "loading" ? "Pharmacy details" : undefined}
      sx={{
        ...(status === "ready" && { pb: 4 }),
        "&:focus": focusStyle,
        "& h1[tabindex='-1']:focus": focusStyle,
      }}
    >
      {status === "loading" && (
        <Stack role="status" spacing={2} sx={{ py: 6, alignItems: "center", justifyContent: "center" }}>
          <CircularProgress aria-hidden="true" />
          <Typography variant="body2" color="text.secondary">Loading pharmacy details…</Typography>
        </Stack>
      )}
      {status === "retryable" && (
        <Alert severity="warning" sx={{
          "& .MuiAlert-message": { minWidth: 0, overflow: "visible" },
          "& .MuiAlert-icon": { color: "var(--ct-status-amber-fg)", alignSelf: "start" },
        }}>
          <Typography variant="body2" fontWeight={600}>Couldn’t load this pharmacy’s details.</Typography>
          <Button ref={retry} type="button" color="inherit" disableFocusRipple
            sx={{ mt: 0.5, ml: -1, minHeight: 44, "&.Mui-focusVisible, &:focus-visible": focusStyle }}
            onClick={() => {
              surface.current?.focus();
              void loadProfile();
            }}
          >
            Retry pharmacy details
          </Button>
        </Alert>
      )}
      {status === "unavailable" && (
        <Alert severity="info">
          <Typography variant="body2" fontWeight={600}>This pharmacy is unavailable.</Typography>
          <Typography variant="body2">It may have been removed, or you may no longer have access. If you think this is a mistake, contact the pharmacy’s owner or admin.</Typography>
          <Button component={RouterLink} to={`/dashboard/admin/${pharmacyId}/overview?${new URLSearchParams({ workspace: "internal", pharmacy_id: String(pharmacyId) })}`}
            color="inherit" sx={{ mt: 0.5, ml: -1, minHeight: 44 }}>
            Back to overview
          </Button>
        </Alert>
      )}
      {status === "ready" && read.status === "ready" && (
        <OwnerPharmacyDetailPage
          pharmacy={read.pharmacy}
          staffMemberships={staff}
          locumMemberships={locums}
          adminAssignments={admins}
          pendingAdminMemberships={pendingAdminMemberships}
          onMembershipsChanged={loadMemberships}
          membershipsLoading={membershipsLoading}
          membershipsError={membershipsError}
          profile={read.profile}
        />
      )}
    </Box>
  );
}
