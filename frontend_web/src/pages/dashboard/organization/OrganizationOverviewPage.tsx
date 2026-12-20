import DestinationSpot from "../../../components/ui/DestinationSpot";
import { fetchPillBalanceService } from '@chemisttasker/shared-core';
import { CalendarDays, MessageSquareText, Store, UserCheck, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Alert, Button, CircularProgress } from "@mui/material";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getOrganizationDashboard, getOrganizationMembership } from "@chemisttasker/shared-core";
import PharmacyRosterOutlook from "../../../components/dashboard/PharmacyRosterOutlook";
import DashboardOverviewTemplate, {
  type DashboardAction,
  type DashboardMetric,
} from "../../../components/dashboard/DashboardOverviewTemplate";
import { useAuth } from "../../../contexts/AuthContext";
import { dashboardGreetingName } from "../../../utils/displayName";
import { useWorkspace } from "../../../contexts/WorkspaceContext";
import OwnerBillingPage from "../sidebar/owner/OwnerBillingPage";
import { getSessionGeneration } from "../../../../landing_next/shared/browser-session";
import RegionalEscalationPolicy from '../../../features/pharmacies/RegionalEscalationPolicy';

export default function OrganizationOverviewPage() {
  const { user } = useAuth();
  const { selectedPharmacyId, workspace } = useWorkspace();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlPharmacyId = Number(searchParams.get("pharmacy_id") ?? searchParams.get("pharmacy") ?? searchParams.get("pharmacyId"));
  const effectivePharmacyId =
    workspace === "internal" && selectedPharmacyId
      ? selectedPharmacyId
      : Number.isInteger(urlPharmacyId) && urlPharmacyId > 0
        ? urlPharmacyId
        : null;
  const [dashboardRead, setDashboardRead] = useState<{ key: string; data?: any; failed?: true } | null>(null);
  const [dashboardRetry, setDashboardRetry] = useState(0);
  const [pillSummary, setPillSummary] = useState<{ balance: number; shift_post_cost: number } | null>(null);

  const orgMembership = getOrganizationMembership(user);
  const orgId = orgMembership?.organization_id ?? null;
  const orgCapabilities = new Set((orgMembership?.capabilities ?? []).map((capability) => String(capability)));
  const canManageRoster = orgCapabilities.has("manage_roster");
  const canInviteStaff = orgCapabilities.has("invite_staff");
  const canManagePharmacies =
    orgCapabilities.has("manage_staff") ||
    orgCapabilities.has("view_all_pharmacies") ||
    orgCapabilities.has("assign_pharmacies");
  const canManageCommunications = orgCapabilities.has("manage_communications");
  const canManageBilling = orgMembership?.role === "ORG_ADMIN";

  const session = getSessionGeneration();
  const readKey = JSON.stringify([user?.id, orgId, effectivePharmacyId, dashboardRetry, session]);
  const currentRead = dashboardRead?.key === readKey ? dashboardRead : null;
  const data = currentRead?.data ?? null;
  const error = currentRead?.failed ? "We couldn’t load the dashboard summary." : null;
  const retryDashboard = () => setDashboardRetry(value => value + 1);

  useEffect(() => {
    if (!orgId) return;
    let isActive = true;
    const current = () => isActive && session === getSessionGeneration();
    const dashboardParams = effectivePharmacyId
      ? { workspace: "internal", pharmacy_id: effectivePharmacyId }
      : { workspace: "internal" };
    getOrganizationDashboard(orgId, dashboardParams)
      .then((res) => {
        if (!current()) return;
        setDashboardRead({ key: readKey, data: res });
      })
      .catch((err) => {
        console.error(err);
        if (current()) setDashboardRead({ key: readKey, failed: true });
      });
    return () => {
      isActive = false;
    };
  }, [orgId, effectivePharmacyId, readKey, session]);

  useEffect(() => {
    let mounted = true;
    fetchPillBalanceService()
      .then((data) => {
        if (!mounted) return;
        setPillSummary({
          balance: Number(data?.balance ?? 0),
          shift_post_cost: Number(data?.shift_post_cost ?? 0),
        });
      })
      .catch(() => {
        if (mounted) setPillSummary({ balance: 0, shift_post_cost: 0 });
      });
    return () => {
      mounted = false;
    };
  }, []);

  const claims = useMemo(() => (Array.isArray(data?.pharmacy_claims) ? data.pharmacy_claims : []), [data]);
  const selectedPharmacy =
    effectivePharmacyId && Number(data?.selected_pharmacy?.id) === effectivePharmacyId
      ? data.selected_pharmacy
      : null;
  const scopeName = selectedPharmacy?.name ?? data?.organization?.name ?? orgMembership?.organization_name ?? "All pharmacies";

  const pendingClaims = claims.filter((claim: any) => claim.status === "PENDING").length;
  const acceptedClaims = claims.filter((claim: any) => claim.status === "ACCEPTED").length;
  const activeShifts =
    typeof data?.active_shifts === "number"
      ? data.active_shifts
      : Array.isArray(data?.shifts)
      ? data.shifts.length
      : 0;
  const upcoming = {
    today: Number(data?.upcoming_stats?.today ?? 0),
    week: Number(data?.upcoming_stats?.week ?? activeShifts),
    month: Number(data?.upcoming_stats?.month ?? activeShifts),
  };

  const actions: DashboardAction[] = [];
  if (canManageRoster) {
    actions.push(
      { title: "Post Shift", description: "Cover an open workforce need", icon: <DestinationSpot name="post-shift" size={21} />, onClick: () => navigate("/dashboard/organization/post-shift"), tone: "purple" },
      { title: "Shift Centre", description: "Review active and confirmed work", icon: <DestinationSpot name="shift-center" size={21} />, onClick: () => navigate("/dashboard/organization/shift-center"), tone: "purple" },
    );
  }
  if (canInviteStaff) {
    actions.push(
      { title: "Invite Staff", description: "Add people to the pharmacies you manage", icon: <UserPlus />, onClick: () => navigate("/dashboard/organization/invite"), tone: "blue" },
    );
  }
  if (canManagePharmacies) {
    actions.push(
      { title: "Manage Pharmacies", description: "Stores, claims and organisation coverage", icon: <DestinationSpot name="pharmacy" size={21} />, onClick: () => navigate("/dashboard/organization/manage-pharmacies"), tone: "blue" },
    );
  }
  if (canManageCommunications && actions.length < 4) {
    actions.push(
      { title: "Pharmacy Hub", description: "Open organisation news and updates", icon: <MessageSquareText />, onClick: () => navigate("/dashboard/pharmacy-hub"), tone: "blue" },
    );
  }

  const primaryAction = canManageRoster
    ? { label: "Post a shift", icon: <CalendarDays />, onClick: () => navigate("/dashboard/organization/post-shift") }
    : canManagePharmacies
      ? { label: "Manage pharmacies", icon: <Store />, onClick: () => navigate("/dashboard/organization/manage-pharmacies") }
      : canInviteStaff
        ? { label: "Invite staff", icon: <UserPlus />, onClick: () => navigate("/dashboard/organization/invite") }
        : { label: "Open Pharmacy Hub", icon: <MessageSquareText />, onClick: () => navigate("/dashboard/pharmacy-hub") };

  const secondaryAction = canManageRoster && canManagePharmacies
    ? { label: "Manage pharmacies", icon: <Store />, onClick: () => navigate("/dashboard/organization/manage-pharmacies") }
    : canManageRoster
      ? { label: "Shift Centre", icon: <DestinationSpot name="shift-center" inheritInk />, onClick: () => navigate("/dashboard/organization/shift-center") }
      : undefined;

  const metrics: DashboardMetric[] = [
    { label: "Pending Claims", value: pendingClaims, helper: "Awaiting approval", icon: <UserCheck />, tone: "purple" },
    { label: "Connected Pharmacies", value: acceptedClaims, helper: "Approved stores", icon: <Store />, tone: "blue" },
    { label: "Open Shifts", value: data?.shift_summary?.open_count ?? 0, helper: selectedPharmacy ? scopeName : "All organisation pharmacies", icon: <CalendarDays />, tone: "cyan" },
    { label: "Confirmed Shifts", value: data?.shift_summary?.confirmed_count ?? data?.confirmed_shifts_count ?? 0, helper: "Booked work", icon: <Users />, tone: "pink" },
  ];
  const activityItems = Array.isArray(data?.activity) ? data.activity : [];

  if (!orgId) {
    return <Alert severity="warning">We couldn’t find an organisation membership for this account. Ask your organisation admin to invite you.</Alert>;
  }

  if (searchParams.get('billing') === '1') {
    if (!canManageBilling) return <Alert severity="warning">Only an organisation admin can manage the subscription.</Alert>;
    if (!data && !error) return <CircularProgress size={24} />;
    if (error) return <Alert severity="error">{error}<Button onClick={retryDashboard}>Try again</Button></Alert>;
    if (Number(data?.organization?.id) !== Number(orgId)) return <CircularProgress size={24} />;
    const pharmacyId = selectedPharmacy?.id ?? data?.claimed_pharmacies?.[0]?.pharmacy_id;
    if (!pharmacyId) return <Alert severity="info">Connect an organisation pharmacy before managing its subscription.</Alert>;
    return <OwnerBillingPage key={pharmacyId} pharmacyId={Number(pharmacyId)}
      totalPharmacies={data?.claimed_pharmacies?.length || 1}
      onBack={() => navigate('/dashboard/organization/overview')} />;
  }

  return (
      <DashboardOverviewTemplate
        title="Organisation Dashboard"
        badge={selectedPharmacy ? "Internal pharmacy" : "Organisation workspace"}
        subtitle="See staffing, pharmacy coverage and exceptions across your organisation"
        heroTitle={`Welcome back, ${dashboardGreetingName(user)}!`}
        heroSubtitle={
          canManageRoster
            ? `Focus on staffing coverage, claims and shift activity across ${selectedPharmacy ? scopeName : "your organisation"}.`
            : `Focus on the organisation tools and pharmacy scope available to your role across ${selectedPharmacy ? scopeName : "your organisation"}.`
        }
        primaryAction={primaryAction}
        secondaryAction={secondaryAction}
        pillSummary={
          pillSummary
            ? { balance: pillSummary.balance, shiftPostCost: pillSummary.shift_post_cost }
            : { balance: 0, loading: true }
        }
        actions={actions}
        upcoming={upcoming}
        showUpcoming={canManageRoster}
        activity={activityItems}
        metrics={metrics}
        summaryFeedback={error ? (
          <Alert severity="error" action={<Button color="inherit" onClick={retryDashboard}>Try again</Button>}>
            {error}
          </Alert>
        ) : !data ? (
          <Alert severity="info" role="status">Loading dashboard summary…</Alert>
        ) : undefined}
        invoicePanel={
          canManageBilling
            ? {
                title: "Invoices",
                total: data?.invoice_summary?.total_billed ?? data?.bills_summary?.total_billed ?? "$0.00",
                totalLabel: selectedPharmacy ? `Invoice value for ${scopeName}` : "Invoice value across the organisation",
                unpaidCount: data?.invoice_summary?.unpaid_count ?? 0,
                unpaidTotal: data?.invoice_summary?.unpaid_total ?? "$0.00",
                buttonLabel: "Review invoices",
                onClick: () => navigate("/dashboard/organization/invoice"),
              }
            : undefined
        }
        onOpenShifts={canManageRoster ? () => navigate("/dashboard/organization/shift-center") : undefined}
        onOpenActivity={canManageRoster ? () => navigate("/dashboard/organization/shift-center") : undefined}
        mainExtra={<>
          {canManageRoster && selectedPharmacy && Number(data?.organization?.id) === Number(orgId) && user?.id != null && <PharmacyRosterOutlook
            pharmacyId={Number(selectedPharmacy.id)}
            pharmacyName={selectedPharmacy.name}
            scopeKey={`organisation:${user.id}:${orgId}`}
            onOpenRoster={() => navigate(`/dashboard/organization/manage-pharmacies/roster?workspace=internal&pharmacy_id=${selectedPharmacy.id}`)}
          />}
          {canManageBilling && <Button variant="outlined" sx={{ alignSelf: "flex-start", minHeight: 44 }} onClick={() => navigate('/dashboard/organization/overview?billing=1')}>
            Billing &amp; subscription
          </Button>}
          {['ORG_ADMIN', 'CHIEF_ADMIN'].includes(orgMembership?.role || '') && <RegionalEscalationPolicy key={`${user?.id}:${orgId}`} organizationId={Number(orgId)} />}
        </>}
      />
  );
}
