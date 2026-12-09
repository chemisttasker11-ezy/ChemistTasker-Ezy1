import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { Check, LogOut, ShieldCheck, Store, X } from "lucide-react";
import PageHeader from "../../../components/ui/PageHeader";
import IconTile from "../../../components/ui/IconTile";
import DashboardContentState from "../../../components/dashboard/DashboardContentState";
import { Pill } from "../../../components/ui/Pill";
import { type StatusTone } from "../../../components/ui/tone";
import {
  getMyMemberships,
  getCurrentUser,
  respondToMyMembership,
  getPendingPharmacyAdminInvitations,
  respondToPharmacyAdminInvitation,
  getMembershipErrorMessage,
} from "@chemisttasker/shared-core";
import { useAuth } from "../../../contexts/AuthContext";
import { useAhpra } from "../../../contexts/AhpraContext";
import { resolveDashboardPath } from "../../../utils/dashboardPath";

type AdminInvitation = {
  id: number;
  membership_id: number;
  pharmacy_name: string;
  admin_level: string;
  job_title?: string;
  membership_status: string;
};

type Membership = {
  id: number;
  role: string;
  employment_type: string;
  job_title?: string;
  staff_category?: string;
  is_pharmacy_owner?: boolean;
  is_pharmacy_admin?: boolean;
  admin_level_label?: string | null;
  admin_capabilities?: string[];
  capabilities?: string[];
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "LEFT";
  expired_invite_application_token?: string | null;
  explorer_upgrade?: { target_account_role: string; notice: string; token: string | null; requires_consent: boolean } | null;
  created_at: string;
  pharmacy_detail?: {
    id: number;
    name: string;
    email?: string | null;
    suburb?: string | null;
    state?: string | null;
    postcode?: string | null;
    organization?: { id: number; name: string } | null;
  };
  invited_by_details?: {
    first_name?: string;
    last_name?: string;
    email?: string;
  } | null;
};

function label(value?: string | null) {
  return value ? value.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "Not set";
}

function inviterName(membership: Membership) {
  const user = membership.invited_by_details;
  const fullName = `${user?.first_name || ""} ${user?.last_name || ""}`.trim();
  return fullName || user?.email || "Pharmacy admin";
}

function adminCapabilitiesText(membership: Membership) {
  const capabilities = membership.admin_capabilities || membership.capabilities || [];
  if (!capabilities.length) return "";
  return `Capabilities: ${capabilities.map((capability) => capability.replace(/_/g, " ").toLowerCase()).join(", ")}`;
}

const STATUS: Record<Membership["status"], { label: string; tone: StatusTone; hint: string; order: number }> = {
  PENDING: { label: "Waiting for you", tone: "amber", hint: "Accept to join this pharmacy's team.", order: 0 },
  ACCEPTED: { label: "Active", tone: "green", hint: "You're a member of this pharmacy.", order: 1 },
  REJECTED: { label: "Declined", tone: "neutral", hint: "You declined this invitation.", order: 2 },
  LEFT: { label: "Left", tone: "neutral", hint: "You left this pharmacy.", order: 3 },
};

type MembershipRead =
  | { account: number | string; kind: "loading" | "retry" | "denied" }
  | { account: number | string; kind: "ready"; memberships: Membership[]; adminInvitations: AdminInvitation[] };

function responseRows(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && "results" in value && Array.isArray(value.results)) {
    return value.results;
  }
  return null;
}

function isMembershipRow(value: unknown): value is Membership {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<Membership>;
  return Number.isSafeInteger(row.id) && typeof row.status === "string"
    && Object.prototype.hasOwnProperty.call(STATUS, row.status);
}

function isAdminInvitationRow(value: unknown): value is AdminInvitation {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<AdminInvitation>;
  return Number.isSafeInteger(row.id) && Number.isSafeInteger(row.membership_id)
    && typeof row.pharmacy_name === "string" && typeof row.admin_level === "string"
    && (row.membership_status === "PENDING" || row.membership_status === "ACCEPTED");
}

const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: "var(--ct-card-radius)", border: "1px solid var(--ct-border-color)", boxShadow: "none" };
const nameSx = { fontFamily: "var(--ct-font-display)", fontWeight: 500, fontSize: 19, lineHeight: 1.25, color: "var(--ct-text-primary)", overflowWrap: "anywhere" } as const;
const metaSx = { color: "text.secondary", fontSize: 13.5, mt: 0.5 } as const;
const busyIcon = (busy: boolean, icon: ReactNode) => (busy ? <CircularProgress size={16} color="inherit" /> : icon);

export default function ManageMembershipsPage() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const currentAccountRef = useRef(user?.id ?? null);
  currentAccountRef.current = user?.id ?? null;
  const generation = useRef(0);
  const busyRef = useRef(false);
  const { refresh: refreshAhpra } = useAhpra();
  const [read, setRead] = useState<MembershipRead | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<number | null>(null);
  const [quitTarget, setQuitTarget] = useState<Membership | null>(null);
  const [upgradeTarget, setUpgradeTarget] = useState<Membership | null>(null);

  const loadMemberships = useCallback(async () => {
    const account = currentAccountRef.current;
    if (account == null) return;
    const ticket = ++generation.current;
    const current = () => ticket === generation.current && account === currentAccountRef.current;
    setRead({ account, kind: "loading" });
    try {
      const [data, invitations] = await Promise.all([getMyMemberships(), getPendingPharmacyAdminInvitations()]);
      if (!current()) return;
      const memberships = responseRows(data);
      const adminInvitations = responseRows(invitations);
      // Both reads matter: a pending admin invitation can own a membership's decision.
      if (!memberships?.every(isMembershipRow) || !adminInvitations?.every(isAdminInvitationRow)) {
        setRead({ account, kind: "retry" });
        return;
      }
      setRead({ account, kind: "ready", memberships, adminInvitations });
      setActionError(null);
    } catch (error: any) {
      if (current()) {
        const status = error?.status ?? error?.response?.status;
        setRead({ account, kind: status === 403 ? "denied" : "retry" });
      }
    }
  }, []);

  useEffect(() => {
    currentAccountRef.current = user?.id ?? null;
    setRead(null); setQuitTarget(null); setUpgradeTarget(null);
    setActingId(null); setActionError(null); busyRef.current = false;
    void loadMemberships();
    return () => { generation.current += 1; currentAccountRef.current = null; };
  }, [loadMemberships, user?.id]);

  const refreshUser = async (account: number | string) => {
    const data = await getCurrentUser();
    if (currentAccountRef.current === account) setUser(data as any);
  };

  const respondToAdmin = async (invitation: AdminInvitation, accept: boolean) => {
    if (busyRef.current || currentAccountRef.current == null) return;
    const account = currentAccountRef.current;
    busyRef.current = true; setActingId(invitation.id);
    try {
      await respondToPharmacyAdminInvitation(invitation.id, accept);
      if (currentAccountRef.current !== account) return;
      await Promise.all([loadMemberships(), refreshUser(account), refreshAhpra()]);
    } catch (error: any) {
      if (currentAccountRef.current === account) setActionError(getMembershipErrorMessage(error, 'Unable to respond to this admin invitation.'));
    } finally {
      if (currentAccountRef.current === account) { busyRef.current = false; setActingId(null); }
    }
  };

  const runAction = async (membership: Membership, action: "accept" | "reject" | "quit", consent = false) => {
    if (busyRef.current || currentAccountRef.current == null) return;
    const upgrade = membership.explorer_upgrade;
    if (action === "accept" && upgrade?.requires_consent && !consent) { setUpgradeTarget(membership); return; }
    const account = currentAccountRef.current;
    busyRef.current = true; setActingId(membership.id); setActionError(null);
    try {
      await respondToMyMembership(membership.id, action, consent && upgrade?.token
        ? { acceptUpgrade: true, consentToken: upgrade.token } : undefined);
      if (currentAccountRef.current !== account) return;
      if (consent && action === "accept") {
        const fresh = await getCurrentUser();
        if (currentAccountRef.current !== account) return;
        setUser(fresh as any);
        navigate(`/dashboard/${upgrade?.target_account_role === 'PHARMACIST' ? 'pharmacist' : 'otherstaff'}/onboarding`, { replace: true });
        return;
      }
      await Promise.all([loadMemberships(), refreshUser(account), refreshAhpra()]);
      if (currentAccountRef.current !== account) return;
      setQuitTarget(null); setUpgradeTarget(null);
    } catch (error: any) {
      if (currentAccountRef.current === account) setActionError(getMembershipErrorMessage(error, `Unable to ${action} membership.`));
    } finally {
      if (currentAccountRef.current === account) { busyRef.current = false; setActingId(null); }
    }
  };

  const scopedRead = read?.account === user?.id ? read : null;
  const ready = scopedRead?.kind === "ready" ? scopedRead : null;
  const memberships = ready?.memberships ?? [];
  const adminInvitations = ready?.adminInvitations ?? [];
  const loading = !scopedRead || scopedRead.kind === "loading";
  const readDenied = scopedRead?.kind === "denied";
  const readFailed = readDenied || scopedRead?.kind === "retry";
  const dashboard = resolveDashboardPath(user?.role);
  const backToDashboard = dashboard === "/dashboard/admin-invitations" ? "/" : dashboard;
  const sorted = [...memberships].sort((a, b) => STATUS[a.status].order - STATUS[b.status].order);
  const waitingCount = memberships.filter((m) => m.status === "PENDING").length + adminInvitations.filter((i) => !memberships.some((m) => m.id === i.membership_id && m.status === "PENDING")).length;

  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      <PageHeader title="Memberships" subtitle="Answer pharmacy invitations and manage the pharmacies you belong to.">
        {ready && waitingCount > 0 && (
          <Pill tone="amber" label={`${waitingCount} waiting for your answer`} />
        )}
      </PageHeader>

      {actionError && !readFailed && (
        <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>
      )}

      {adminInvitations.map((invitation) => {
        const busy = actingId === invitation.id;
        return (
          <Paper key={`admin-${invitation.id}`} sx={{ ...cardSx, borderColor: "var(--ct-status-amber-fg)" }}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }} justifyContent="space-between">
              <Stack direction="row" spacing={1.5} sx={{ minWidth: 0 }}>
                <IconTile icon={<ShieldCheck size={22} />} />
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography component="h2" sx={nameSx}>{invitation.pharmacy_name}</Typography>
                    <Pill tone="amber" label="Admin invitation" title="Accepting gives you admin access to this pharmacy." />
                  </Stack>
                  <Typography sx={{ ...metaSx, color: "text.primary" }}>
                    {label(invitation.admin_level)} admin{invitation.job_title ? ` · ${invitation.job_title}` : ""}
                  </Typography>
                  <Typography sx={metaSx}>
                    {invitation.membership_status === "ACCEPTED" ? "Your current membership stays active while you decide." : "Accepting gives you both membership and admin access."}
                  </Typography>
                </Box>
              </Stack>
              <Stack direction="row" spacing={1} flexShrink={0}>
                <Button variant="contained" disabled={busy} startIcon={busyIcon(busy, <Check size={18} />)} onClick={() => respondToAdmin(invitation, true)} sx={{ minHeight: 44 }}>
                  Accept admin access
                </Button>
                <Button variant="outlined" color="error" disabled={busy} startIcon={<X size={18} />} onClick={() => respondToAdmin(invitation, false)} sx={{ minHeight: 44 }}>
                  Decline
                </Button>
              </Stack>
            </Stack>
          </Paper>
        );
      })}

      {loading ? (
        <DashboardContentState kind="loading" title="Loading your memberships…" />
      ) : readFailed ? (
        <DashboardContentState
          kind="error"
          title={readDenied ? "Your memberships aren't available" : "We couldn't load your memberships"}
          description={readDenied ? "This account can't open the membership list right now." : "Try again to check your pharmacy invitations."}
          actionLabel={readDenied ? (backToDashboard === "/" ? "Back to home" : "Back to dashboard") : "Try again"}
          onAction={readDenied ? () => navigate(backToDashboard) : () => void loadMemberships()}
          stableActionFocus
        />
      ) : memberships.length === 0 && adminInvitations.length === 0 ? (
        <DashboardContentState
          kind="empty"
          icon={<Store size={26} />}
          title="No memberships yet"
          description="When a pharmacy owner or admin invites you, the invitation appears here for you to accept."
        />
      ) : memberships.length > 0 ? (
        <Stack spacing={1.5}>
          {sorted.map((membership) => {
            const pharmacy = membership.pharmacy_detail;
            const applicationToken = membership.expired_invite_application_token;
            const status = STATUS[membership.status] ?? STATUS.LEFT;
            const isPending = membership.status === "PENDING";
            const isAccepted = membership.status === "ACCEPTED";
            const busy = actingId === membership.id;
            const hasAdminInvitation = adminInvitations.some((invitation) => invitation.membership_id === membership.id);
            const capabilitiesText = adminCapabilitiesText(membership);
            return (
              <Paper key={membership.id} sx={{ ...cardSx, ...(isPending ? { borderColor: "var(--ct-status-amber-fg)" } : {}) }}>
                <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between" alignItems={{ md: "center" }}>
                  <Stack direction="row" spacing={1.5} sx={{ minWidth: 0 }}>
                    <IconTile icon={<Store size={22} />} />
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography component="h2" sx={nameSx}>{pharmacy?.name || "Pharmacy"}</Typography>
                        <Pill tone={status.tone} label={applicationToken ? "Expired" : status.label} title={applicationToken ? undefined : status.hint} />
                      </Stack>
                      <Typography sx={{ ...metaSx, color: "text.primary" }}>
                        {membership.is_pharmacy_admin
                          ? `Admin · ${membership.admin_level_label || "Admin"}`
                          : `${label(membership.role)} · ${label(membership.employment_type)}`}
                        {membership.job_title ? ` · ${membership.job_title}` : ""}
                      </Typography>
                      {membership.is_pharmacy_admin && capabilitiesText ? <Typography sx={metaSx}>{capabilitiesText}</Typography> : null}
                      <Typography sx={metaSx}>
                        {[pharmacy?.suburb, pharmacy?.state, pharmacy?.postcode].filter(Boolean).join(", ") || "Address not provided"}
                        {" · "}Invited by {inviterName(membership)}
                      </Typography>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap flexShrink={0}>
                    {applicationToken && (
                      <Button variant="contained" href={`/membership/apply/${encodeURIComponent(applicationToken)}`} sx={{ minHeight: 44 }}>
                        Apply to join
                      </Button>
                    )}
                    {isPending && !applicationToken && !hasAdminInvitation && (
                      <>
                        <Button variant="contained" startIcon={busyIcon(busy, <Check size={18} />)} disabled={busy} onClick={() => runAction(membership, "accept")} sx={{ minHeight: 44 }}>
                          Accept
                        </Button>
                        <Button variant="outlined" color="error" startIcon={<X size={18} />} disabled={busy} onClick={() => runAction(membership, "reject")} sx={{ minHeight: 44 }}>
                          Decline
                        </Button>
                      </>
                    )}
                    {isPending && hasAdminInvitation && <Typography variant="body2" color="text.secondary">Answer the admin invitation above.</Typography>}
                    {isAccepted && !membership.is_pharmacy_owner && membership.role !== "OWNER" && (
                      <Button variant="outlined" color="error" startIcon={<LogOut size={18} />} disabled={busy} onClick={() => setQuitTarget(membership)} sx={{ minHeight: 44 }}>
                        Leave pharmacy
                      </Button>
                    )}
                  </Stack>
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      ) : null}

      <Dialog open={Boolean(upgradeTarget)} onClose={actingId ? undefined : () => setUpgradeTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Upgrade and join {upgradeTarget?.pharmacy_detail?.name || "this pharmacy"}?</DialogTitle>
        <DialogContent>
          <Typography>{upgradeTarget?.explorer_upgrade?.notice}</Typography>
          {actionError ? <Alert severity="error" sx={{ mt: 2 }}>{actionError}</Alert> : null}
        </DialogContent>
        <DialogActions>
          <Button disabled={Boolean(actingId)} onClick={() => setUpgradeTarget(null)}>Keep my current account</Button>
          <Button variant="contained" disabled={Boolean(actingId) || !upgradeTarget?.explorer_upgrade?.token}
            onClick={() => upgradeTarget && runAction(upgradeTarget, "accept", true)}>Agree, upgrade and join</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={Boolean(quitTarget)} onClose={quitTarget && actingId === quitTarget.id ? undefined : () => setQuitTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Leave {quitTarget?.pharmacy_detail?.name || "this pharmacy"}?</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary">
            You can't undo this. To join again, the owner or an admin will need to invite you again.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setQuitTarget(null)} disabled={Boolean(quitTarget && actingId === quitTarget.id)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={!quitTarget || actingId === quitTarget.id}
            startIcon={quitTarget && actingId === quitTarget.id ? <CircularProgress size={16} color="inherit" /> : undefined}
            onClick={() => quitTarget && runAction(quitTarget, "quit")}
          >
            Leave pharmacy
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
