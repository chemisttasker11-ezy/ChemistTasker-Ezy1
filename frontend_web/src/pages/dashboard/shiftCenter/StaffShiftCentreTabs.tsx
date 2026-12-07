// The worker's Shift Centre sections (pharmacist and Pharmacy team): one header and segmented tabs across the
// Public, Community, Confirmed and History pages, matching the owner Shift Centre. Each section keeps its own route.
import { useLocation, useNavigate } from "react-router-dom";
import SegmentTabs, { type SegmentTab } from "../../../components/ui/SegmentTabs";
import { useAuth } from "../../../contexts/AuthContext";
import { workerShiftWorkspaceHref } from "../../../layouts/dashboardShell/useDashboardWorkspaceScope";

export type StaffSection = "public" | "community" | "confirmed" | "history";

export const STAFF_SECTION_COPY: Record<StaffSection, string> = {
  public: "Find public shifts, save them or show interest.",
  community: "Find shifts shared by your pharmacies and teams.",
  confirmed: "Shifts you are booked for, with the pharmacy's details and your locked rate.",
  history: "Shifts you have worked. Raise an invoice and rate the pharmacy.",
};

// Labels only: four tabs must fit a phone without truncating.
const TABS: SegmentTab<StaffSection>[] = [
  { value: "public", label: "Public" },
  { value: "community", label: "Community" },
  { value: "confirmed", label: "Confirmed" },
  { value: "history", label: "History" },
];

/** Browse and its related lists share a lighter phone layout; other dashboard routes retain their layout. */
export const workerBrowseLayoutSx = {
  width: '100%', maxWidth: 1440, mx: 'auto',
  px: { xs: 0, md: 3.5 }, py: { xs: 1.25, md: 4 },
  display: 'flex', flexDirection: 'column', gap: { xs: 1.25, md: 3 },
  '& > header': {
    mb: { xs: 0, md: 3 },
    '& > :last-child': { mt: { xs: 1.125, md: 2.25 } },
  },
} as const;

export function StaffShiftCentreTabs({ value, compact = false }: { value: StaffSection; compact?: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const tabs = user?.role === 'EXPLORER' ? TABS.slice(0, 1) : TABS;
  const selected = tabs.some(tab => tab.value === value) ? value : 'public';
  // /dashboard/pharmacist/shifts/public -> /dashboard/pharmacist/shifts; keeps the workspace query (scope) as it is.
  const base = /^(\/dashboard\/[a-z-]+(?:\/\d+)?\/shifts)/.exec(pathname)?.[1] ?? pathname.replace(/\/[^/]*$/, "");
  return (
    <SegmentTabs label="Shift Centre sections" idPrefix="staff-shift-centre" tabs={tabs} value={selected} mobileWrap={compact}
      onChange={next => {
        if (!tabs.some(tab => tab.value === next)) return;
        if ((user?.role === "PHARMACIST" || user?.role === "OTHER_STAFF") && (next === "public" || next === "community")) {
          navigate(workerShiftWorkspaceHref(base, next, new URLSearchParams(search)));
          return;
        }
        navigate(`${base}/${next}${search}`);
      }} />
  );
}
