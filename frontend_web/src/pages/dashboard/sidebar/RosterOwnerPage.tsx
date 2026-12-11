import type { PlannedRosterBreak } from '@chemisttasker/shared-core';
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import type { SyntheticEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Container,
  Typography,
  Alert,
  Tabs,
  Tab,
  Stack,
  Skeleton,
  Button,
  ButtonGroup,
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  SelectChangeEvent,
  ListItemText,
  CircularProgress,
  Checkbox,
  OutlinedInput,
  Snackbar,
  IconButton,
} from '@mui/material';

import { Close as CloseIcon, AddRounded as AddRoundedIcon, AccessTimeRounded as AccessTimeRoundedIcon, SettingsOutlined as SettingsOutlinedIcon, FactCheckOutlined as FactCheckOutlinedIcon } from '@mui/icons-material';
import RosterOwnerDialogs from './RosterOwnerDialogs';

// Calendar Imports
import { Calendar, momentLocalizer } from 'react-big-calendar';
import moment from 'moment';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { calendarViews, calendarMessages, getDateRangeForView, CalendarViewKey } from './calendarViews';

import { useAuth } from '../../../contexts/AuthContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { addDashboardScopeParams } from '../../../layouts/dashboardRouteScope';
import { workforcePageScope } from '../../../features/workforce/workforcePageScope';
import { ROSTER_COLORS } from '../../../constants/rosterColors';
import { rosterEventForeground } from '../../../utils/rosterEventAppearance';
import RosterPlanningToolbar from '../../../components/roster/RosterPlanningToolbar';
import { useCalendarDragScroll } from '../../../components/roster/useCalendarDragScroll';
import RosterCoveragePanel from '../../../features/workforce/RosterCoveragePanel';
import TeamCover from '../../../features/workforce/TeamCover';
import RosterManagerOverview from '../../../components/roster/RosterManagerOverview';
import HorizontalCalendarGrid from '../../../components/roster/HorizontalCalendarGrid';
import {
  ApiError,
  PharmacySummary,
  WorkerShiftRequest,
  OpenShift,
  RosterPharmacyMember,
  RosterShiftDetail,
  rosterV2,
  rosterRepublishWarnings,
  formatAttendanceMinutes,
  fetchPharmaciesService,
  fetchRosterOwnerAssignments,
  fetchWorkerShiftRequestsService,
  fetchOwnerOpenShifts,
  fetchRosterOwnerMembersService,
  createShiftAndAssignService,
  deleteRosterAssignmentService,
  deleteRosterShiftService,
  updateRosterShiftService,
  escalateRosterShiftService,
  rejectLeaveRequestService,
  approveWorkerShiftRequestService,
  rejectWorkerShiftRequestService,
} from '@chemisttasker/shared-core';
import {
  DEFAULT_ESCALATION_LEVELS,
  getVisibilityLabel,
  type OpenShiftViewModel,
  type AssignmentViewModel,
  type ShiftForEdit,
  ROLES,
  ALL_STAFF,
} from './RosterOwnerPage.model';
import PageHeader from "../../../components/ui/PageHeader";
import type { RepublishRecovery } from '../../../components/roster/RosterRepublishReview';
import { getSessionGeneration } from '../../../../landing_next/shared/browser-session';

const localizer = momentLocalizer(moment);

// --- Skeleton Component for Unified Loading ---
const RosterPageSkeleton = () => (
    <Container maxWidth={false} disableGutters sx={{ width: '100%', py: { xs: 1, md: 2 } }}>
        <Typography variant="h4" gutterBottom><Skeleton width="40%" /></Typography>
        <Skeleton variant="rectangular" height={48} sx={{ mb: 3 }} />
        <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2}}>
            <Typography variant="h5"><Skeleton width="200px" /></Typography>
            <Skeleton variant="rectangular" width={300} height={56} />
        </Box>
        <Typography variant="body2"><Skeleton width="80%" /></Typography>
        <Skeleton variant="rectangular" height={600} sx={{ mt: 2 }} />
    </Container>
);


export default function RosterOwnerPage() {
  const { user, activePersona, activeAdminPharmacyId } = useAuth();
  const { selectedPharmacyId: workspacePharmacyId } = useWorkspace();
  const location = useLocation();
  const isDelegated = activePersona === 'admin';
  const scope = workforcePageScope(location.search, isDelegated, activeAdminPharmacyId, workspacePharmacyId);
  const [calendarView, setCalendarView] = useState<CalendarViewKey>('week');
  const [calendarDate, setCalendarDate] = useState<Date>(new Date());
  const [calendarSubView, setCalendarSubView] = useState<'TIMELINE' | 'CLASSIC'>('TIMELINE');
  const [rosterViewMode, setRosterViewMode] = useState<'CALENDAR' | 'STAFF' | 'STACKED'>('STAFF');
  return <RosterOwnerContent key={JSON.stringify([user?.id, activePersona, scope.pharmacyId, scope.invalid])}
    scope={scope} isDelegated={isDelegated} calendarView={calendarView} setCalendarView={setCalendarView}
    calendarDate={calendarDate} setCalendarDate={setCalendarDate} calendarSubView={calendarSubView}
    setCalendarSubView={setCalendarSubView} rosterViewMode={rosterViewMode} setRosterViewMode={setRosterViewMode} />;
}

type RosterViewMode = 'CALENDAR' | 'STAFF' | 'STACKED';
type CalendarSubView = 'TIMELINE' | 'CLASSIC';

function RosterOwnerContent({
  scope, isDelegated, calendarView, setCalendarView, calendarDate, setCalendarDate, calendarSubView, setCalendarSubView,
  rosterViewMode, setRosterViewMode,
}: {
  scope: ReturnType<typeof workforcePageScope>;
  isDelegated: boolean;
  calendarView: CalendarViewKey;
  setCalendarView: (value: CalendarViewKey) => void;
  calendarDate: Date;
  setCalendarDate: (value: Date) => void;
  calendarSubView: CalendarSubView;
  setCalendarSubView: (value: CalendarSubView) => void;
  rosterViewMode: RosterViewMode;
  setRosterViewMode: (value: RosterViewMode) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const isOrganizationRoster = location.pathname.replace(/\/$/, '') === '/dashboard/organization/manage-pharmacies/roster';
  const startCalendarDragScroll = useCalendarDragScroll();
  const scopedPharmacyId = isDelegated ? scope.pharmacyId : null;
  const requestedPharmacyId = scope.pharmacyId;

  // --- Component State ---
  const [pharmacies, setPharmacies] = useState<PharmacySummary[]>([]);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<number | null>(null);
  const [assignments, setAssignments] = useState<AssignmentViewModel[]>([]);
  const [openShifts, setOpenShifts] = useState<OpenShiftViewModel[]>([]); // NEW: State for open shifts
  const rosterReadGeneration = useRef(0);
  const rosterViewKey = JSON.stringify([calendarView, calendarDate]);
  const currentRosterView = useRef(rosterViewKey);
  currentRosterView.current = rosterViewKey;
  const [workerRequests, setWorkerRequests] = useState<WorkerShiftRequest[]>([]); // NEW: State for cover requests
  const [pharmacyMembers, setPharmacyMembers] = useState<RosterPharmacyMember[]>([]);

  // --- Loading States ---
  const [isPageLoading, setIsPageLoading] = useState(true);
  const [isAssignmentsLoading, setIsAssignmentsLoading] = useState(false);
  const [isDialogDataLoading, setIsDialogDataLoading] = useState(false);
  const [isCreatingShift, setIsCreatingShift] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false); // General purpose for dialog actions
  const [pageError, setPageError] = useState<'denied' | 'unavailable' | null>(null);
  const organizationLoadedSite = useRef<number | null>(null);
  const rosterRoot = useRef<HTMLDivElement>(null);
  const focusAfterRetry = useRef(false);
  const [rosterLoadError, setRosterLoadError] = useState<string | null>(null);
  const [pageRetryToken, setPageRetryToken] = useState(0);
  const [coverageRefreshKey, setCoverageRefreshKey] = useState(0);

  // --- Dialogs and Forms State (Updated) ---
  const [isAddAssignmentDialogOpen, setIsAddAssignmentDialogOpen] = useState(false);
  const [dialogShiftStartTime, setDialogShiftStartTime] = useState<string | null>(null);
  const [dialogShiftEndTime, setDialogShiftEndTime] = useState<string | null>(null);
  const [plannedBreaks, setPlannedBreaks] = useState<PlannedRosterBreak[]>([]);
  const [dialogShiftDate, setDialogShiftDate] = useState<string | null>(null);
  const [newShiftRoleNeeded, setNewShiftRoleNeeded] = useState<string>('');
  const [editIsOpenShift, setEditIsOpenShift] = useState(false);
  const [editOpenShiftVisibility, setEditOpenShiftVisibility] = useState<string>('LOCUM_CASUAL');

  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentViewModel | null>(null);
  const [selectedUserForAssignment, setSelectedUserForAssignment] = useState<number | null>(null);
  const [isOptionsDialogOpen, setIsOptionsDialogOpen] = useState(false);
  const republishWrites = useRef(new Set<string>());
  const previousRepublishNotify = useRef<Record<string, 'worker' | 'team' | 'none'>>({});
  const [republishRecoveries, setRepublishRecoveries] = useState<Record<string, RepublishRecovery>>({});
  const latestRepublishRecoveries = useRef<Record<string, RepublishRecovery>>({});
  const setRepublishRecovery = (key: string, recovery?: RepublishRecovery) => {
    const values = { ...latestRepublishRecoveries.current };
    if (recovery) values[key] = recovery;
    else delete values[key];
    latestRepublishRecoveries.current = values;
    setRepublishRecoveries(values);
  };
  const activeRepublishScope = useRef<string | null>(null);
  const publicationSession = getSessionGeneration();
  const republishScope = useMemo(() => {
    const slotId = selectedAssignment?.slotDetail?.id ?? selectedAssignment?.slot;
    const shiftId = selectedAssignment?.shift;
    const date = selectedAssignment?.slotDate;
    const pharmacyId = selectedPharmacyId;
    if (!slotId || !shiftId || !date || !pharmacyId) return null;
    const key = [publicationSession, pharmacyId, shiftId, slotId, date].join(':');
    return { session: publicationSession, slotId, shiftId, date, pharmacyId, key, isOpenShift: selectedAssignment.isOpenShift };
  }, [publicationSession, selectedAssignment, selectedPharmacyId]);
  useLayoutEffect(() => {
    activeRepublishScope.current = isOptionsDialogOpen ? republishScope?.key ?? null : null;
    return () => { activeRepublishScope.current = null; };
  }, [isOptionsDialogOpen, republishScope]);
  const canUpdatePublicationFor = (scope: NonNullable<typeof republishScope>) =>
    activeRepublishScope.current === scope.key && getSessionGeneration() === scope.session;
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isEscalateDialogOpen, setIsEscalateDialogOpen] = useState(false);
  const [isPostShiftModalOpen, setIsPostShiftModalOpen] = useState(false);
  const [previousSearch, setPreviousSearch] = useState<string>(location.search);
  const [shiftToEdit, setShiftToEdit] = useState<ShiftForEdit | null>(null);

  // --- Duplicate Shift State ---
  const [isDuplicateDialogOpen, setIsDuplicateDialogOpen] = useState(false);
  const [duplicateTargetDates, setDuplicateTargetDates] = useState<string[]>([]);
  const [duplicateCustomDate, setDuplicateCustomDate] = useState<string>('');
  const [duplicateKeepUser, setDuplicateKeepUser] = useState<boolean>(true);
  const [duplicateShiftData, setDuplicateShiftData] = useState<{
    id?: string | number;
    roleNeeded: string;
    startTime: string;
    endTime: string;
    userId: number | null;
    userName: string;
    isOpenShift: boolean;
    plannedBreaks?: PlannedRosterBreak[];
    plannedBreakMinutes?: number;
  } | null>(null);
  const [filteredMembers, setFilteredMembers] = useState<RosterPharmacyMember[]>([]);
  const [escalationLevel, setEscalationLevel] = useState<string>('');
  const [outsideCoverRate, setOutsideCoverRate] = useState('');
  const coverPending = useRef(false);
  const handleTabChange = useCallback((_: SyntheticEvent, val: number | boolean) => {
    if (isDelegated || typeof val !== 'number' || !pharmacies.some(pharmacy => pharmacy.id === val)) return;
    const search = new URLSearchParams(location.search);
    search.delete('admin_pharmacy_id');
    navigate(addDashboardScopeParams(`${location.pathname}?${search}`, val) + location.hash, { replace: true });
  }, [isDelegated, location.hash, location.pathname, location.search, navigate, pharmacies]);
  const [isLeaveManageDialogOpen, setIsLeaveManageDialogOpen] = useState(false); // New dialog state
  const currentShiftDetail: RosterShiftDetail | undefined = selectedAssignment?.shiftDetail;
  const selectableEscalationLevels = useMemo(() => {
    if (!currentShiftDetail) return [];
    const allowed = currentShiftDetail.allowedEscalationLevels || [];
    if (!allowed.length) return [];

    const canonicalOrder = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'ORG_CHAIN', 'PLATFORM'];
    const allowedSet = new Set(allowed);
    const ordered = canonicalOrder.filter(level => allowedSet.has(level));
    const extras = allowed.filter(level => !canonicalOrder.includes(level));
    const sequence = [...ordered, ...extras];

    const currentIndex = sequence.indexOf(currentShiftDetail.visibility ?? '');
    if (currentIndex === -1) {
      return sequence;
    }
    return sequence.slice(currentIndex + 1);
  }, [currentShiftDetail]);
  useEffect(() => {
    if (!isEscalateDialogOpen) {
      return;
    }
    if (!selectableEscalationLevels.length) {
      setEscalationLevel('');
      return;
    }
    setEscalationLevel(prev =>
      prev && selectableEscalationLevels.includes(prev) ? prev : selectableEscalationLevels[0]
    );
  }, [isEscalateDialogOpen, selectableEscalationLevels]);

  const [isCoverRequestDialogOpen, setIsCoverRequestDialogOpen] = useState(false); // NEW: Dialog for cover requests
  const [postAsOpenShift, setPostAsOpenShift] = useState(false);
  const [openShiftVisibility, setOpenShiftVisibility] = useState<string>('LOCUM_CASUAL');
  const [selectedCoverRequest, setSelectedCoverRequest] = useState<WorkerShiftRequest | null>(null); // NEW
  useEffect(() => { setOutsideCoverRate(''); }, [isEscalateDialogOpen, isCoverRequestDialogOpen]);
  const [roleFilters, setRoleFilters] = useState<string[]>([ALL_STAFF]);
  // --- Snackbar ---
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [snackbarMsg, setSnackbarMsg] = useState('');
  const showSnackbar = (msg: string) => {
    setSnackbarMsg(msg);
    setSnackbarOpen(true);
  };
  const closeSnackbar = () => setSnackbarOpen(false);

  useEffect(() => () => { rosterReadGeneration.current++; }, []);

  // --- DATA LOADING ---
  useEffect(() => {
    let current = true;
    const loadInitialData = async () => {
      setIsPageLoading(true);
      setPageError(null);
      try {
        if (scope.invalid) { setPageError('denied'); return; }
        const loadedPharmacies = await fetchPharmaciesService({});
        if (!current) return;
        // Normalize ids to numbers to mirror old behavior and keep tab selection stable
        const normalizedPharmacies = loadedPharmacies.map((ph: PharmacySummary) => ({
          ...ph,
          id: Number(ph.id),
        }));
        const filteredByScope =
          scopedPharmacyId != null
            ? normalizedPharmacies.filter((ph: PharmacySummary) => Number(ph.id) === scopedPharmacyId)
            : [];
        // An Admin persona must never fall back to another pharmacy when its own scope is absent.
        const availablePharmacies = scopedPharmacyId != null ? filteredByScope : normalizedPharmacies;

        setPharmacies(availablePharmacies);

        // A linked location must not silently widen or fall back when unavailable.
        if (requestedPharmacyId != null &&
            !availablePharmacies.some((ph: PharmacySummary) => ph.id === requestedPharmacyId)) {
          setSelectedPharmacyId(null);
          setPageError('denied');
          return;
        }
        const defaultPharmacyId = requestedPharmacyId ?? availablePharmacies[0]?.id ?? null;

        // For the organization entry do not mount editable planner sections,
        // or launch the selection refresh, before the initial read is confirmed.
        if (!isOrganizationRoster || defaultPharmacyId == null) setSelectedPharmacyId(defaultPharmacyId);
        if (defaultPharmacyId == null) {
          setAssignments([]);
          setWorkerRequests([]);
          setOpenShifts([]);
        }
        if (defaultPharmacyId != null) {
          const { start, end } = getDateRangeForView(calendarDate, calendarView);
          const startDate = start.format('YYYY-MM-DD');
          const endDate = end.format('YYYY-MM-DD');
          const assignmentsData = await fetchRosterOwnerAssignments({ pharmacyId: defaultPharmacyId, startDate, endDate });
          if (!current) return;
          const requestsData = await fetchWorkerShiftRequestsService({ pharmacyId: defaultPharmacyId, startDate, endDate });
          if (!current) return;
          const openShiftData = await fetchOwnerOpenShifts({ pharmacyId: defaultPharmacyId, startDate, endDate });
          if (!current) return;
          setAssignments(assignmentsData);
          setWorkerRequests(requestsData);
          setOpenShifts(openShiftData);
          setRosterLoadError(null);
          if (isOrganizationRoster) {
            organizationLoadedSite.current = defaultPharmacyId;
            setSelectedPharmacyId(defaultPharmacyId);
          }
        }
      } catch (err) {
        if (!current) return;
        console.error("Failed to load initial page data", err);
        setPageError(isOrganizationRoster && err instanceof ApiError && err.status === 403 ? 'denied' : 'unavailable');
      } finally {
        if (current) setIsPageLoading(false);
      }
    };
    loadInitialData();
    return () => { current = false; };
  }, [scopedPharmacyId, requestedPharmacyId, scope.invalid, pageRetryToken, isOrganizationRoster]);

  useEffect(() => {
    if (isOrganizationRoster && selectedPharmacyId != null && organizationLoadedSite.current === selectedPharmacyId) {
      organizationLoadedSite.current = null;
      return;
    }
    if (!isPageLoading && selectedPharmacyId) {
      reloadAssignments();
    }
  }, [selectedPharmacyId, calendarDate, calendarView]);

  useEffect(() => {
    if (!isPageLoading && focusAfterRetry.current) {
      focusAfterRetry.current = false;
      if (document.activeElement === document.body) rosterRoot.current?.focus();
    }
  }, [isPageLoading]);

  useEffect(() => {
    if ((isAddAssignmentDialogOpen || isEditDialogOpen) && selectedPharmacyId) {
      loadMembersForRoster(selectedPharmacyId);
    }
  }, [isAddAssignmentDialogOpen, isEditDialogOpen, selectedPharmacyId]);

  useEffect(() => {
    const role = isEditDialogOpen ? shiftToEdit?.roleNeeded : newShiftRoleNeeded;
    if (role) {
      setFilteredMembers(pharmacyMembers.filter(member => member.role === role));
    } else {
      setFilteredMembers(pharmacyMembers);
    }
    setSelectedUserForAssignment(null);
  }, [newShiftRoleNeeded, shiftToEdit, pharmacyMembers, isEditDialogOpen]);

  // --- API CALLS (Updated) ---
  const reloadAssignments = () => {
      if (!selectedPharmacyId) return;
      const { start, end } = getDateRangeForView(calendarDate, calendarView);
      loadAssignments(selectedPharmacyId, start.format('YYYY-MM-DD'), end.format('YYYY-MM-DD'));
  }

  // Reset open-shift visibility when switching out of open-shift mode
  useEffect(() => {
    if (!postAsOpenShift) {
      setOpenShiftVisibility('LOCUM_CASUAL');
    }
  }, [postAsOpenShift]);

  const loadAssignments = async (pharmacyId: number, startDate?: string, endDate?: string) => {
    const request = ++rosterReadGeneration.current;
    const requestedView = currentRosterView.current;
    const session = getSessionGeneration();
    const isCurrent = () => request === rosterReadGeneration.current && currentRosterView.current === requestedView
      && session === getSessionGeneration();
    setIsAssignmentsLoading(true);
    setRosterLoadError(null);
    try {
      // Fetch both assignments and staff requests in parallel
      const [assignmentsData, requestsData, openShiftData] = await Promise.all([
        fetchRosterOwnerAssignments({ pharmacyId, startDate, endDate }),
        fetchWorkerShiftRequestsService({ pharmacyId, startDate, endDate }),
        fetchOwnerOpenShifts({ pharmacyId, startDate, endDate }),
      ]);
      if (!isCurrent()) return;
      // Extra safety: filter by active pharmacy in case backend returns broader set
      const activePharmacyName = pharmacies.find(p => Number(p.id) === Number(pharmacyId))?.name;
      const filteredAssignments = activePharmacyName
        ? assignmentsData.filter((a: AssignmentViewModel) => (a.shiftDetail?.pharmacyName ?? '') === activePharmacyName)
        : assignmentsData;
      const filteredRequests = requestsData.filter((req: WorkerShiftRequest) =>
        req.pharmacy == null ? true : Number(req.pharmacy) === Number(pharmacyId)
      );
      const filteredOpen = openShiftData.filter((shift: OpenShift) =>
        shift.pharmacy == null ? true : Number(shift.pharmacy) === Number(pharmacyId)
      );

      setAssignments(filteredAssignments);
      setWorkerRequests(filteredRequests);
      setOpenShifts(filteredOpen);
      setCoverageRefreshKey((value) => value + 1);
    } catch (err) {
      if (!isCurrent()) return;
      console.error("Failed to load roster assignments", err);
      setAssignments([]);
      setWorkerRequests([]);
      setOpenShifts([]);
      setRosterLoadError('Unable to refresh the roster. Try again to see this week.');
    }
    finally { if (isCurrent()) setIsAssignmentsLoading(false); }
  };

  const loadMembersForRoster = async (pharmacyId: number) => {
    setIsDialogDataLoading(true);
    try {
      const res = await fetchRosterOwnerMembersService(pharmacyId);
      setPharmacyMembers(res);
    } catch (err) { console.error("Failed to load pharmacy members", err); }
    finally { setIsDialogDataLoading(false); }
  };

  const handleCreateShiftAndAssign = async () => {
    if (!selectedPharmacyId || !newShiftRoleNeeded || !dialogShiftDate || !dialogShiftStartTime || !dialogShiftEndTime || !selectedUserForAssignment) {
      showSnackbar("Please ensure all fields are selected."); return;
    }
    setIsCreatingShift(true);
    try {
      await createShiftAndAssignService({
        pharmacy_id: selectedPharmacyId,
        role_needed: newShiftRoleNeeded,
        slot_date: dialogShiftDate,
        start_time: dialogShiftStartTime,
        end_time: dialogShiftEndTime,
        user_id: selectedUserForAssignment,
        planned_breaks: plannedBreaks.map(({ kind, minutes, startTime }) => ({ kind, minutes, start_time: startTime })),
      });
      showSnackbar("Shift created and assigned successfully!");
      setIsAddAssignmentDialogOpen(false);
      reloadAssignments();
    } catch (err: any) {
        showSnackbar(`Failed to create shift: ${err.response?.data?.detail || err.message}`);
    } finally {
        setIsCreatingShift(false);
    }
  };

  const handleDeleteAssignment = async () => {
    if (!selectedAssignment) return;
    if (!window.confirm("Are you sure you want to remove this assignment?")) return;
    setIsActionLoading(true);
    try {
      if (selectedAssignment.isOpenShift) {
        const shiftId = selectedAssignment.shift ?? selectedAssignment.originalShift?.id;
        if (!shiftId) {
          throw new Error("Open shift id is missing.");
        }
        await deleteRosterShiftService(shiftId);
        showSnackbar("Open shift deleted successfully.");
        setIsOptionsDialogOpen(false);
        reloadAssignments();
      } else {
        await deleteRosterAssignmentService(selectedAssignment.id);
        setAssignments(prev => prev.filter(a => a.id !== selectedAssignment.id));
        showSnackbar("Assignment removed successfully.");
        setIsOptionsDialogOpen(false);
      }
    } catch (err: any) { showSnackbar(`Error: ${err.response?.data?.detail || err.message}`); }
    finally { setIsActionLoading(false); }
  };

  const handleUnpublishRosterShift = async () => {
    const slotId = selectedAssignment?.slotDetail?.id ?? selectedAssignment?.slot;
    if (!slotId) {
      showSnackbar("This roster shift is missing its slot id.");
      return;
    }
    setIsActionLoading(true);
    try {
      await rosterV2.unpublishShift(Number(slotId));
      if (republishScope && canUpdatePublicationFor(republishScope)) {
        setRepublishRecovery(republishScope.key);
        delete previousRepublishNotify.current[republishScope.key];
      }
      setSelectedAssignment((current) => current ? {
        ...current,
        isUnpublished: true,
        isPublishedRoster: true,
      } : current);
      showSnackbar("Shift unpublished for editing. It is hidden from workers until you republish it.");
      reloadAssignments();
    } catch (err: any) {
      showSnackbar(`Unable to unpublish shift: ${err?.message || 'Failed'}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRepublishRosterShift = async (notify: 'worker' | 'team' | 'none', keys?: readonly string[]) => {
    const scope = republishScope;
    if (!scope) {
      showSnackbar("This roster shift is missing its slot id.");
      return;
    }
    if (!canUpdatePublicationFor(scope) || latestRepublishRecoveries.current[scope.key]
      || republishWrites.current.has(scope.key)) return;
    if (!navigator.onLine) {
      showSnackbar('Reconnect before republishing. Your notification choice is kept.');
      return;
    }
    republishWrites.current.add(scope.key);
    previousRepublishNotify.current[scope.key] = notify;
    setIsActionLoading(true);
    try {
      const result = await rosterV2.republishShift(Number(scope.slotId), notify, keys) as
        { slot_id?: unknown; is_unpublished?: unknown } | null;
      if (result?.slot_id !== scope.slotId || result.is_unpublished !== false) {
        setRepublishRecovery(scope.key, 'unconfirmed');
        return;
      }
      setRepublishRecovery(scope.key, 'published');
      if (!canUpdatePublicationFor(scope)) return;
      showSnackbar("Shift republished successfully.");
      setIsOptionsDialogOpen(false);
      reloadAssignments();
    } catch (err: unknown) {
      const warnings = rosterRepublishWarnings(err);
      if (warnings) return canUpdatePublicationFor(scope) ? warnings : undefined;
      const status = err instanceof ApiError ? err.status : undefined;
      setRepublishRecovery(scope.key, status === 401 || status === 403 ? 'unavailable' : 'unconfirmed');
    } finally {
      republishWrites.current.delete(scope.key);
      setIsActionLoading(false);
    }
  };

  const handleCheckShiftPublication = async () => {
    const scope = republishScope;
    const recovery = scope && latestRepublishRecoveries.current[scope.key];
    if (!scope || !canUpdatePublicationFor(scope) || (recovery !== 'unconfirmed' && recovery !== 'retry')) return;
    setRepublishRecovery(scope.key, 'checking');
    try {
      // Read the original pharmacy and occurrence, never resend the command
      // or treat absence, missing fields or another slot as confirmation.
      const filter = { pharmacyId: scope.pharmacyId, startDate: scope.date, endDate: scope.date };
      let visibility: (boolean | undefined)[];
      if (scope.isOpenShift) {
        const weekStart = moment(scope.date, 'YYYY-MM-DD', true).startOf('isoWeek').format('YYYY-MM-DD');
        const period = await rosterV2.getPeriod(scope.pharmacyId, weekStart);
        visibility = period.pharmacy_id === scope.pharmacyId && period.week_start === weekStart && period.status === 'PUBLISHED'
          ? [...(period.assignments ?? []), ...(period.vacant_slots ?? [])]
            .filter(row => row.shift_id === scope.shiftId && row.slot_id === scope.slotId && row.date === scope.date)
            .map(row => row.is_unpublished)
          : [];
      } else {
        const rows = await fetchRosterOwnerAssignments(filter);
        visibility = rows.filter(row => row.shift === scope.shiftId && row.slot === scope.slotId && row.slotDate === scope.date)
          .map(row => row.isPublishedRoster === true ? row.isUnpublished : undefined);
      }
      if (!canUpdatePublicationFor(scope)) return;
      const published = visibility.length > 0 && visibility.every(row => row === false);
      const unpublished = visibility.length > 0 && visibility.every(row => row === true);
      if (published) {
        setRepublishRecovery(scope.key, 'published');
        showSnackbar('The roster confirms this shift is published.');
        setIsOptionsDialogOpen(false);
        reloadAssignments();
      } else if (unpublished) {
        setRepublishRecovery(scope.key);
        showSnackbar('This shift is still unpublished. Review your notification choice before republishing.');
      } else {
        setRepublishRecovery(scope.key, 'retry');
      }
    } catch (err: unknown) {
      if (!canUpdatePublicationFor(scope)) return;
      const status = err instanceof ApiError ? err.status : undefined;
      setRepublishRecovery(scope.key, status === 401 || status === 403 ? 'unavailable' : 'retry');
    } finally {
      if (latestRepublishRecoveries.current[scope.key] === 'checking') setRepublishRecovery(scope.key, 'unconfirmed');
    }
  };

  const handleSaveChanges = async () => {
    if (!shiftToEdit) return;
    // Existing work opens cover on its own shift/slot; never create-and-delete a replacement post.
    if (editIsOpenShift) {
      setIsEditDialogOpen(false);
      setEscalationLevel('');
      setIsEscalateDialogOpen(true);
      return;
    }

    setIsActionLoading(true);
    const payload: Record<string, unknown> = {
      role_needed: shiftToEdit.roleNeeded,
      slots: shiftToEdit.slots.map(({ id, date, startTime, endTime, plannedBreaks, plannedBreaksEdited }) => ({
        id,
        date,
        start_time: startTime,
        end_time: endTime,
        ...(plannedBreaksEdited ? {
          planned_breaks: (plannedBreaks ?? []).map(({ kind, minutes, startTime }) => ({ kind, minutes, start_time: startTime })),
          planned_break_minutes: (plannedBreaks ?? []).filter(row => row.kind === 'UNPAID').reduce((sum, row) => sum + row.minutes, 0),
        } : {}),
      })),
    };
    if (selectedUserForAssignment) {
      payload.user_id = selectedUserForAssignment;
    }
    try {
      await updateRosterShiftService(shiftToEdit.id, payload);
      showSnackbar("Shift updated successfully!");
      setIsEditDialogOpen(false);
      reloadAssignments();
    } catch (err: any) { showSnackbar(`Error updating shift: ${err.response?.data?.detail || err.message}`); }
    finally { setIsActionLoading(false); }
  };

  const handleConfirmEscalation = async () => {
    if (coverPending.current) return;
    if (!selectedAssignment || !escalationLevel) {
      showSnackbar("Please select an escalation level.");
      return;
    }
    if (!selectedAssignment.shift) {
      showSnackbar("Shift identifier missing.");
      return;
    }
    const needsRate = !selectedAssignment.isOpenShift && selectedAssignment.shiftDetail?.roleNeeded === 'PHARMACIST';
    if (needsRate && (!outsideCoverRate || Number(outsideCoverRate) <= 0)) { showSnackbar('Enter the hourly rate for outside cover.'); return; }
    if (!navigator.onLine) { showSnackbar('Reconnect before opening cover. Your choices are kept.'); return; }
    coverPending.current = true;
    setIsActionLoading(true);
    try {
      await escalateRosterShiftService(selectedAssignment.shift, { target_visibility: escalationLevel, ...(needsRate ? { fixed_rate: outsideCoverRate } : {}) });
      showSnackbar(selectedAssignment.isOpenShift ? 'Shift visibility updated.' : 'Cover prepared on the same shift. Republish the roster change.');
      setIsEscalateDialogOpen(false);
      setEscalationLevel('');
      reloadAssignments();
    } catch (err: any) {
      showSnackbar(`Error escalating shift: ${err?.response?.data?.detail || err?.message || 'Unknown error'}`);
    } finally {
      coverPending.current = false;
      setIsActionLoading(false);
    }
  };

  // --- NEW: Leave Request Handlers ---
  const handleApproveLeave = () => {
    if (!selectedAssignment?.leaveRequest) return;
    setIsLeaveManageDialogOpen(false);
    navigate(`/dashboard/workforce/leave?pharmacy_id=${selectedPharmacyId ?? ''}`);
  };

  const handleRejectLeave = async () => {
      if (!selectedAssignment?.leaveRequest) return;
      setIsActionLoading(true);
      try {
          await rejectLeaveRequestService(selectedAssignment.leaveRequest.id);
          showSnackbar("Leave request has been rejected.");
          setIsLeaveManageDialogOpen(false);
          reloadAssignments();
      } catch (err: any) {
          showSnackbar(`Failed to reject leave: ${err.response?.data?.detail || err.message}`);
      } finally {
          setIsActionLoading(false);
      }
  };

  // NEW: Handle posting an open shift
  const handleCreateOpenShift = () => {
    if (!selectedPharmacyId || !newShiftRoleNeeded || !dialogShiftDate || !dialogShiftStartTime || !dialogShiftEndTime) {
      showSnackbar("Please ensure role, date, and times are selected."); return;
    }

    setPreviousSearch(location.search);

    const params = new URLSearchParams();
    params.set('pharmacy', String(selectedPharmacyId));
    params.set('role', newShiftRoleNeeded);
    params.set('date', dialogShiftDate);
    params.set('start_time', dialogShiftStartTime);
    params.set('end_time', dialogShiftEndTime);
    if (openShiftVisibility) {
      params.set('visibility', openShiftVisibility);
    }
    params.set('from_roster', '1');

    setIsAddAssignmentDialogOpen(false);
    // Stay on the same route; update search to feed PostShiftPage prefill while showing it in a modal
    navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true });
    setIsPostShiftModalOpen(true);
  };

  const handleClosePostShiftModal = useCallback(() => {
    navigate({ pathname: location.pathname, search: previousSearch || '' }, { replace: true });
    setIsPostShiftModalOpen(false);
  }, [navigate, location.pathname, previousSearch]);

  const handlePostShiftCompleted = useCallback(() => {
    handleClosePostShiftModal();
    reloadAssignments();
  }, [handleClosePostShiftModal, reloadAssignments]);

  // NEW: Cover Request Handlers
  const handleApproveCoverRequest = async () => {
    if (!selectedCoverRequest || coverPending.current) return;
    const needsRate = selectedCoverRequest.role === 'PHARMACIST';
    if (needsRate && (!outsideCoverRate || Number(outsideCoverRate) <= 0)) { showSnackbar('Enter the hourly rate for outside cover.'); return; }
    if (!navigator.onLine) { showSnackbar('Reconnect before approving cover. Your choices are kept.'); return; }
    coverPending.current = true;
    setIsActionLoading(true);
    try {
      await approveWorkerShiftRequestService(selectedCoverRequest.id, needsRate ? { fixed_rate: outsideCoverRate } : undefined);
      showSnackbar("Cover request approved. Republish the roster change to share the vacancy.");
      setIsCoverRequestDialogOpen(false);
      reloadAssignments();
    } catch (err: any) {
      showSnackbar(`Failed to approve request: ${err.response?.data?.detail || err.message}`);
    } finally {
      coverPending.current = false;
      setIsActionLoading(false);
    }
  };

  const handleRejectCoverRequest = async () => {
    if (!selectedCoverRequest) return;
    setIsActionLoading(true);
    try {
      await rejectWorkerShiftRequestService(selectedCoverRequest.id);
      showSnackbar("Cover request has been rejected.");
      setIsCoverRequestDialogOpen(false);
      reloadAssignments();
    } catch (err: any) {
      showSnackbar(`Failed to reject request: ${err.response?.data?.detail || err.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // --- DUPLICATION HANDLERS ---
  const handleOpenDuplicateDialog = (eventOrAssignment: any) => {
    const res = eventOrAssignment?.resource || eventOrAssignment;
    if (!res) return;
    const role = res.shiftDetail?.roleNeeded || res.roleNeeded || res.role || '';
    const startTime = res.slotDetail?.startTime || (eventOrAssignment?.start ? moment(eventOrAssignment.start).format('HH:mm') : '09:00');
    const endTime = res.slotDetail?.endTime || (eventOrAssignment?.end ? moment(eventOrAssignment.end).format('HH:mm') : '17:00');
    const userId = res.user ?? res.userDetail?.id ?? null;
    const userName = res.userDetail?.firstName
      ? `${res.userDetail.firstName} ${res.userDetail.lastName || ''}`.trim()
      : res.isOpenShift ? 'Open Shift' : 'Team Member';

    setDuplicateShiftData({
      id: res.id,
      roleNeeded: role,
      startTime: String(startTime).substring(0, 5),
      endTime: String(endTime).substring(0, 5),
      userId: userId,
      userName: userName,
      isOpenShift: Boolean(res.isOpenShift),
      plannedBreaks: res.slotDetail?.plannedBreaks,
      plannedBreakMinutes: res.slotDetail?.plannedBreakMinutes,
    });
    setDuplicateTargetDates([]);
    setDuplicateCustomDate('');
    setDuplicateKeepUser(true);
    setIsDuplicateDialogOpen(true);
  };

  const handleExecuteDuplicateShift = async () => {
    if (!duplicateShiftData || !selectedPharmacyId) return;

    const datesToDuplicate = [...duplicateTargetDates];
    if (duplicateCustomDate && !datesToDuplicate.includes(duplicateCustomDate)) {
      datesToDuplicate.push(duplicateCustomDate);
    }

    if (datesToDuplicate.length === 0) {
      showSnackbar("Please select at least one target date to duplicate this shift.");
      return;
    }

    setIsActionLoading(true);
    try {
      let count = 0;
      for (const targetDate of datesToDuplicate) {
        await createShiftAndAssignService({
          pharmacy_id: selectedPharmacyId,
          role_needed: duplicateShiftData.roleNeeded,
          slot_date: targetDate,
          start_time: duplicateShiftData.startTime,
          end_time: duplicateShiftData.endTime,
          user_id: duplicateKeepUser ? duplicateShiftData.userId : null,
          planned_breaks: (duplicateShiftData.plannedBreaks ?? []).map(({ kind, minutes, startTime }) => ({ kind, minutes, start_time: startTime })),
          planned_break_minutes: duplicateShiftData.plannedBreakMinutes ?? 0,
        });
        count += 1;
      }

      showSnackbar(`Successfully duplicated shift to ${count} date${count > 1 ? 's' : ''}!`);
      setIsDuplicateDialogOpen(false);
      setIsOptionsDialogOpen(false);
      reloadAssignments();
    } catch (err: any) {
      showSnackbar(`Error duplicating shift: ${err?.response?.data?.detail || err?.message || 'Failed'}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  // --- UI HANDLERS (Updated) ---
  const handleSelectSlot = (slotInfo: { start: Date, end: Date }) => {
    setPlannedBreaks([]);
    setIsAddAssignmentDialogOpen(true);
    setDialogShiftDate(moment(slotInfo.start).format('YYYY-MM-DD'));
    setDialogShiftStartTime(moment(slotInfo.start).format('HH:mm'));
    setDialogShiftEndTime(moment(slotInfo.end).format('HH:mm'));
    setNewShiftRoleNeeded('');
    setPostAsOpenShift(false); // Reset checkbox
    setSelectedUserForAssignment(null);
  };

  const handleSelectEvent = (event: { resource: any }) => {
    const item = event.resource;

    // NEW: Check if it's an open shift
    if (item.isOpenShift) {
      // For now, just show options dialog for open shifts (e.g., to delete it)
      // We create a temporary "Assignment-like" object for the dialog
      const firstSlot = item.originalShift.slots[0];
      const visibility =
        item.shiftDetail?.visibility ??
        item.originalShift?.visibility ??
        DEFAULT_ESCALATION_LEVELS[0];
      const allowedEscalationLevels =
        item.shiftDetail?.allowedEscalationLevels ??
        item.originalShift?.allowedEscalationLevels ??
        DEFAULT_ESCALATION_LEVELS;
      const tempAssignment: AssignmentViewModel = {
        id: item.originalShift.id,
        shift: item.originalShift.id,
        slot: firstSlot?.id ?? null,
        slotDate: firstSlot?.date ?? '',
        user: null,
        isOpenShift: true,
        origin: item.origin ?? { label: getVisibilityLabel(visibility) },
        originalShift: item.originalShift,
        userDetail: {
          id: 0,
          firstName: 'Open',
          lastName: 'Shift',
          email: '',
        },
        slotDetail: firstSlot
          ? {
              id: firstSlot.id,
              date: firstSlot.date,
              startTime: firstSlot.startTime,
              endTime: firstSlot.endTime,
            }
          : { id: 0, date: '', startTime: '', endTime: '' },
        shiftDetail: {
          id: item.originalShift.id,
          pharmacyName: item.shiftDetail?.pharmacyName ?? item.originalShift?.pharmacyName ?? '',
          roleNeeded: item.shiftDetail?.roleNeeded || item.originalShift.roleNeeded || '',
          visibility,
          allowedEscalationLevels,
        },
        leaveRequest: null,
        isUnpublished: Boolean(firstSlot?.isUnpublished),
        isPublishedRoster: Boolean(firstSlot?.isPublishedRoster),
      };
      setSelectedAssignment(tempAssignment);
      setIsOptionsDialogOpen(true);
      setIsLeaveManageDialogOpen(false);
      setIsCoverRequestDialogOpen(false);
      return;
    }

    // NEW: Check if it's a cover request
    if (item.isCoverRequest) {
      setSelectedCoverRequest(item.originalRequest);
      setIsCoverRequestDialogOpen(true);
      setIsOptionsDialogOpen(false);
      setIsLeaveManageDialogOpen(false);
      return;
    }

    // Existing logic for assignments and leave requests
    setSelectedAssignment(item);
    if (item.leaveRequest && item.leaveRequest.status === 'PENDING') {
        setIsLeaveManageDialogOpen(true);
        setIsOptionsDialogOpen(false); // Ensure other dialog is closed
        setIsCoverRequestDialogOpen(false);
    } else {
        setIsOptionsDialogOpen(true);
        setIsLeaveManageDialogOpen(false); // Ensure other dialog is closed
        setIsCoverRequestDialogOpen(false);
    }
  };

  const handleNewShiftRoleChange = (event: SelectChangeEvent<string>) => {
    setNewShiftRoleNeeded(event.target.value);
  };

  const handleRoleFilterChange = (event: SelectChangeEvent<string[]>) => {
    const value = event.target.value as string[];
    if (value[value.length - 1] === ALL_STAFF || value.length === 0) {
        setRoleFilters([ALL_STAFF]);
    } else {
        setRoleFilters(value.filter(v => v !== ALL_STAFF));
    }
  };

  // --- Memos and Styles (Updated) ---
  const calendarEvents = useMemo(() => {
    const activePharmacyName = pharmacies.find(p => Number(p.id) === Number(selectedPharmacyId))?.name;

    // Map regular assignments
    const assignmentEvents = assignments
      .filter(a => {
        if (!activePharmacyName) return true;
        return (a.shiftDetail?.pharmacyName ?? '') === activePharmacyName;
      })
      .filter(a => {
        if (roleFilters.includes(ALL_STAFF)) {
            return true;
        }
        return roleFilters.includes(a.shiftDetail?.roleNeeded ?? '');
      })
      .map(a => {
        const roleName = a.shiftDetail?.roleNeeded ?? '';
        const userFirstName = a.userDetail.firstName || '';
        const originLabel = a.origin?.label;
        let title = `${userFirstName} (${roleName.substring(0,3)})`;
        if (originLabel) {
            title = `${title} • ${originLabel}`;
        }
        // Add leave status to title
        if (a.leaveRequest) {
            title = `${title} (Leave: ${a.leaveRequest.status})`;
        }
        return ({
            id: a.id,
            title: title,
            start: moment(`${a.slotDate} ${a.slotDetail?.startTime ?? '00:00'}`).toDate(),
            end: moment(`${a.slotDate} ${a.slotDetail?.endTime ?? '00:00'}`).toDate(),
            allDay: false,
            resource: a
        });
    });

    // NEW: Map staff cover requests
    const requestEvents = workerRequests
      .filter(req => Number(req.pharmacy) === Number(selectedPharmacyId))
      .filter(req => req.status === 'PENDING') // Only show pending requests
      .map(req => ({
        id: `cover-${req.id}`,
        title: `${req.requesterName ?? 'Unknown'} (Cover Request)`,
        start: moment(`${req.slotDate} ${req.startTime}`).toDate(),
        end: moment(`${req.slotDate} ${req.endTime}`).toDate(),
        allDay: false,
        resource: {
          isCoverRequest: true,
          originalRequest: req,
          shiftDetail: { roleNeeded: req.role } // For filtering
        }
      }));

    // NEW: Map owner-created open shifts
    const openShiftEvents = openShifts
      .filter(shift => Number(shift.pharmacy) === Number(selectedPharmacyId))
      .filter(shift => {
        if (roleFilters.includes(ALL_STAFF)) return true;
        return roleFilters.includes(shift.roleNeeded);
      })
      .flatMap(shift => {
        const visibility = shift.visibility ?? DEFAULT_ESCALATION_LEVELS[0];
        const allowedEscalationLevels =
          shift.allowedEscalationLevels && shift.allowedEscalationLevels.length
            ? shift.allowedEscalationLevels
            : DEFAULT_ESCALATION_LEVELS;
        return shift.slots.map(slot => ({
            id: `open-${shift.id}-${slot.id}`,
            title: `OPEN: ${shift.roleNeeded}`,
            start: moment(`${slot.date} ${slot.startTime}`).toDate(),
            end: moment(`${slot.date} ${slot.endTime}`).toDate(),
            allDay: false,
            resource: {
              isOpenShift: true,
              shift: shift.id,
              originalShift: shift, // Keep original data for context
              shiftDetail: {
                roleNeeded: shift.roleNeeded,
                visibility,
                allowedEscalationLevels,
              },
              origin: { label: getVisibilityLabel(visibility) },
            }
          }));
      });

    return [...assignmentEvents, ...requestEvents, ...openShiftEvents];
  }, [assignments, workerRequests, openShifts, roleFilters]);

  const eventStyleGetter = (event: any) => {
    const assignment = event.resource;
    const role = assignment?.shiftDetail?.roleNeeded;

    // NEW: Style for open shifts
    if (assignment.isOpenShift) {
      return { // Ensure this style is applied
        style: { backgroundColor: ROSTER_COLORS.OPEN_SHIFT, borderRadius: '5px', opacity: 1, color: rosterEventForeground(ROSTER_COLORS.OPEN_SHIFT), border: '1px dashed #637A66', display: 'block' }
      };
    }
    // NEW: Style for cover requests
    if (assignment.isCoverRequest) {
      return {
        style: { backgroundColor: ROSTER_COLORS.SWAP_PENDING, borderRadius: '5px', opacity: 1, color: rosterEventForeground(ROSTER_COLORS.SWAP_PENDING), border: '0px', display: 'block' }
      };
    }

    let backgroundColor = ROSTER_COLORS[role as keyof typeof ROSTER_COLORS] || ROSTER_COLORS.DEFAULT;

    // Override color for leave requests
    if (assignment?.leaveRequest) {
        if (assignment.leaveRequest.status === 'PENDING') {
            backgroundColor = ROSTER_COLORS.LEAVE_PENDING;
        } else if (assignment.leaveRequest.status === 'APPROVED') {
            backgroundColor = ROSTER_COLORS.LEAVE_APPROVED;
        }
    }

    const style = {
        backgroundColor,
        borderRadius: '5px',
        opacity: 1,
        color: rosterEventForeground(backgroundColor),
        border: '0px',
        display: 'block'
    };
    return { style };
  };

  if (isPageLoading) {
    return <RosterPageSkeleton />;
  }

  if (isOrganizationRoster && (pageError || selectedPharmacyId == null)) {
    return (
      <Box ref={rosterRoot} role="region" aria-label="Workforce roster content" tabIndex={-1} sx={{ width: '100%', minWidth: 0 }}>
        <PageHeader title="Workforce roster" />
        <Alert severity={pageError ? 'warning' : 'info'} sx={{ mb: 2, '& .MuiAlert-message': { minWidth: 0 } }}>
          <Typography fontWeight={700}>
            {pageError === 'denied' ? 'This roster isn’t available to you' : pageError ? 'We couldn’t open this roster' : 'No pharmacy roster is available'}
          </Typography>
          <Typography sx={{ mt: .5 }}>
            {pageError === 'unavailable' ? 'Retry to check this same roster.' : 'Open My Pharmacies to find a location you can access.'}
          </Typography>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} sx={{ mt: 1 }}>
            {pageError === 'unavailable' && (
              <Button variant="outlined" color="inherit" sx={{ minHeight: 44 }} onClick={(event) => {
                focusAfterRetry.current = event.currentTarget.matches(':focus-visible');
                setPageRetryToken((value) => value + 1);
              }}>Reload roster</Button>
            )}
            <Button variant="text" color="inherit" sx={{ minHeight: 44 }}
              onClick={() => navigate('/dashboard/organization/manage-pharmacies/my-pharmacies')}>
              Open My Pharmacies
            </Button>
          </Stack>
        </Alert>
      </Box>
    );
  }

  // --- Render Method ---
  return (
    <Box ref={isOrganizationRoster ? rosterRoot : undefined} role={isOrganizationRoster ? 'region' : undefined}
      aria-label={isOrganizationRoster ? 'Workforce roster content' : undefined}
      tabIndex={isOrganizationRoster ? -1 : undefined} sx={{ width: '100%', minWidth: 0 }}>
      <PageHeader
        title="Workforce roster"
        subtitle="Plan the week, resolve staffing requests and publish shifts when ready."
        actions={
          <Button variant="contained" startIcon={<AddRoundedIcon />} disabled={!selectedPharmacyId}
            onClick={() => handleSelectSlot({ start: moment(calendarDate).hour(9).minute(0).second(0).toDate(), end: moment(calendarDate).hour(17).minute(0).second(0).toDate() })}
            sx={{ minHeight: 44, px: 2.5 }}>
            Add shift
          </Button>
        }
      />

      <Tabs
        aria-label="Pharmacy roster locations"
        value={selectedPharmacyId ?? false}
        onChange={handleTabChange}
        sx={{
          mb: { xs: 2, md: 2.5 },
          borderBottom: '1px solid var(--ct-border-color)',
          maxWidth: '100%',
          '& .MuiTabs-scroller': { overflowX: 'auto !important' },
          '& .MuiTab-root': {
            minHeight: 48,
            minWidth: { xs: 154, md: 195 },
            maxWidth: { xs: 220, md: 320 },
            px: { xs: 1.5, md: 2 },
            fontFamily: 'var(--ct-font-body)',
            fontWeight: 600,
            color: 'var(--ct-text-secondary)',
            '&.Mui-selected': {
              color: 'var(--ct-accent-strong)',
            },
          },
          '& .MuiTabs-indicator': {
            backgroundColor: 'var(--ct-accent-strong)',
            height: 3,
            borderRadius: '3px 3px 0 0',
          },
        }}
        textColor="primary"
        indicatorColor="primary"
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
      >
        {pharmacies.map(p => (
          <Tab key={p.id} label={p.name} value={Number(p.id)} />
        ))}
      </Tabs>

      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center" sx={{ mb: 2.5 }}>
        <Button
          variant="outlined"
          startIcon={<AccessTimeRoundedIcon />}
          sx={{ minHeight: 44, borderColor: 'var(--ct-border-color)', color: 'var(--ct-text-primary)', textTransform: 'none', fontWeight: 750 }}
          disabled={!selectedPharmacyId}
          onClick={() => navigate(`/dashboard/workforce/timesheets?pharmacy_id=${selectedPharmacyId ?? ''}`)}
        >
          Timesheets
        </Button>
        <Button
          variant="outlined"
          disabled={!selectedPharmacyId}
          startIcon={<SettingsOutlinedIcon />}
          sx={{ minHeight: 44, borderColor: 'var(--ct-border-color)', color: 'var(--ct-text-primary)', textTransform: 'none', fontWeight: 750 }}
          onClick={() => navigate(`/dashboard/workforce/settings?pharmacy_id=${selectedPharmacyId ?? ''}`)}
        >
          Workforce settings
        </Button>
        <Button
          variant="text"
          disabled={!selectedPharmacyId}
          startIcon={<FactCheckOutlinedIcon />}
          sx={{ minHeight: 44, color: 'var(--ct-accent-strong)', textTransform: 'none', fontWeight: 750 }}
          onClick={() => navigate(`/dashboard/attendance/reviews?pharmacy_id=${selectedPharmacyId ?? ''}`)}
        >
          Attendance review
        </Button>
      </Stack>

      {pageError && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => setPageRetryToken((value) => value + 1)} sx={{ minHeight: 44, fontWeight: 800 }}>Reload roster</Button>}>Your roster could not be loaded. Please try again.</Alert>}
      {rosterLoadError && <Alert severity="warning" sx={{ mb: 2 }} action={<Button color="inherit" onClick={reloadAssignments} sx={{ minHeight: 44, fontWeight: 800 }}>Refresh roster</Button>}>{rosterLoadError}</Alert>}
      {!selectedPharmacyId && !pageError && <Alert severity="info" sx={{ mb: 2 }}>No pharmacy roster is available in your current workspace. Select an accessible pharmacy to continue.</Alert>}
      {selectedPharmacyId && !pageError && !rosterLoadError && <RosterManagerOverview
        calendarDate={calendarDate}
        assignments={assignments}
        openShifts={openShifts}
        workerRequests={workerRequests}
        loading={isAssignmentsLoading}
        onReviewLeave={(assignment) => handleSelectEvent({ resource: assignment })}
        onReviewCover={(request) => handleSelectEvent({ resource: { isCoverRequest: true, originalRequest: request } })}
      />}

      {/* Roster V2 Weekly Planning, Draft/Publish, Validation & Templates Toolbar */}
      <RosterPlanningToolbar
        pharmacyId={selectedPharmacyId}
        calendarDate={calendarDate}
        onRosterUpdated={reloadAssignments}
        onNavigateWeek={(targetDate) => setCalendarDate(targetDate)}
        activeViewMode={rosterViewMode}
        onViewModeChange={setRosterViewMode}
      />

      <RosterCoveragePanel
        pharmacyId={selectedPharmacyId}
        calendarDate={calendarDate}
        refreshKey={coverageRefreshKey}
      />
      {selectedPharmacyId && <TeamCover pharmacyId={selectedPharmacyId} onChanged={reloadAssignments} />}

      {rosterViewMode === 'CALENDAR' && (
        <>
          <Box sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: { xs: 'stretch', md: 'center' },
            flexDirection: { xs: 'column', md: 'row' },
            gap: { xs: 1.5, md: 2 },
            mb: 2,
          }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'flex-start', sm: 'center' }}>
                <Typography component="h2" variant="h5" sx={{ color: 'var(--ct-text-primary)' }}>
                  Roster calendar
                </Typography>
                <ButtonGroup aria-label="Calendar layout" size="small" variant="text" sx={{
                  width: { xs: '100%', sm: 'auto' },
                  flexWrap: 'wrap',
                  gap: 0.5,
                  p: 0.5,
                  bgcolor: 'var(--ct-subtle-bg)',
                  border: '1px solid var(--ct-border-color)',
                  borderRadius: '12px',
                  '& .MuiButton-root': {
                    minHeight: 44,
                    flexGrow: { xs: 1, sm: 0 },
                    border: 0,
                    borderRadius: '9px',
                    color: 'var(--ct-text-primary)',
                    '&:hover': { bgcolor: 'var(--ct-hover-bg)' },
                    '&[aria-pressed="true"]': { color: 'var(--ct-tone-violet-fg)', bgcolor: 'var(--ct-tone-violet-bg)' },
                  },
                }}>
                  <Button aria-pressed={calendarSubView === 'TIMELINE'} onClick={() => setCalendarSubView('TIMELINE')}>
                    Horizontal grid
                  </Button>
                  <Button aria-pressed={calendarSubView === 'CLASSIC'} onClick={() => setCalendarSubView('CLASSIC')}>
                    Classic view
                  </Button>
                </ButtonGroup>
              </Stack>
              <FormControl sx={{ width: { xs: '100%', sm: 300 }, alignSelf: { xs: 'stretch', md: 'center' } }}>
                  <InputLabel id="roster-calendar-role-label">Filter by Role</InputLabel>
                  <Select
                      multiple
                      labelId="roster-calendar-role-label"
                      value={roleFilters}
                      onChange={handleRoleFilterChange}
                      input={<OutlinedInput label="Filter by Role" />}
                      renderValue={(selected) => (selected.includes(ALL_STAFF) ? 'All Staff' : selected.map(s => s.charAt(0) + s.slice(1).toLowerCase()).join(', '))}
                  >
                      <MenuItem value={ALL_STAFF}>
                          <Checkbox checked={roleFilters.includes(ALL_STAFF)} />
                          <ListItemText primary="All Staff" />
                      </MenuItem>
                      {ROLES.map((role) => (
                          <MenuItem key={role} value={role}>
                              <Checkbox checked={roleFilters.includes(role)} />
                              <ListItemText primary={role.charAt(0) + role.slice(1).toLowerCase()} />
                          </MenuItem>
                      ))}
                  </Select>
              </FormControl>
          </Box>

          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Click an empty time slot to create a new shift, or click an existing assignment to manage it. Assignments with pending leave requests are highlighted in grey.
          </Typography>

          {calendarSubView === 'TIMELINE' ? (
            <HorizontalCalendarGrid
              events={calendarEvents}
              currentDate={calendarDate}
              onNavigate={setCalendarDate}
              onSelectSlot={handleSelectSlot}
              onSelectEvent={handleSelectEvent}
              onDuplicateShift={handleOpenDuplicateDialog}
              eventStyleGetter={eventStyleGetter}
              roleFilters={roleFilters}
              isLoading={isAssignmentsLoading}
              pharmacy={pharmacies.find((p) => Number(p.id) === Number(selectedPharmacyId))}
            />
          ) : (
            <Box sx={{
              position: 'relative',
              width: '100%',
              minWidth: 0,
              overflowX: { xs: 'auto', md: 'visible' },
              overflowY: 'visible',
              pb: 1,
              '.rbc-calendar': {
                minWidth: { xs: 900, md: 0 },
                height: { xs: 1500, md: 1600 },
                minHeight: { xs: 1500, md: 1600 },
              },
              '.rbc-toolbar': {
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
                marginBottom: 1.5,
              },
              '.rbc-toolbar-label': {
                flex: { xs: '1 0 100%', sm: '1 1 auto' },
                order: { xs: -1, sm: 0 },
                textAlign: { xs: 'left', sm: 'center' },
                fontWeight: 700,
                py: { xs: 0.5, sm: 0 },
              },
              '.rbc-btn-group': {
                display: 'inline-flex',
                whiteSpace: 'nowrap',
              },
              '.rbc-time-view': {
                minHeight: 0,
                overflow: 'visible',
              },
              '.rbc-time-content': {
                minHeight: 0,
                overflowY: 'visible !important',
                overflowX: 'visible',
              },
              '.rbc-month-view': {
                minHeight: 0,
                overflow: 'visible',
              },
              '.rbc-event': { minWidth: 0 },
              '.rbc-event-content': {
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            }}
              onMouseDownCapture={(event) => startCalendarDragScroll(event.target, event.clientX, event.clientY)}
            >
              {isAssignmentsLoading && (
                  <Box sx={{
                      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: 'rgba(255, 255, 255, 0.7)',
                      display: 'flex', justifyContent: 'center', alignItems: 'center',
                      zIndex: 10
                  }}>
                      <CircularProgress />
                  </Box>
              )}
              <Calendar
                localizer={localizer}
                events={calendarEvents}
                defaultView={calendarView as any}
                view={calendarView as any}
                date={calendarDate}
                onNavigate={setCalendarDate}
                onView={(nextView: CalendarViewKey | string) => setCalendarView(nextView as CalendarViewKey)}
                selectable
                onSelectSlot={handleSelectSlot}
                onSelectEvent={handleSelectEvent}
                eventPropGetter={eventStyleGetter}
                components={{
                  event: ({ event }: any) => {
                    const workforce = event.resource?.workforceStatus;
                    const settlement =
                      workforce?.settlementChannel === 'PAYROLL'
                        ? 'Payroll'
                        : workforce?.settlementChannel === 'TIMESHEET_ONLY'
                          ? 'Timesheet only'
                          : workforce?.settlementChannel === 'INVOICE'
                            ? 'Invoice'
                            : '';
                    return (
                      <Box sx={{ minWidth: 0, overflow: 'hidden' }}>
                        <Typography component="div" variant="caption" noWrap sx={{ color: 'inherit', fontWeight: 800, lineHeight: 1.15 }}>
                          {event.title}
                        </Typography>
                        {settlement && (
                          <Typography component="div" variant="caption" noWrap sx={{ color: 'inherit', opacity: .95, fontSize: 12, lineHeight: 1.2 }}>
                            {settlement}{workforce?.agreedRate ? ` · ${workforce.agreedRate}/hr` : ''}
                          </Typography>
                        )}
                        {workforce?.timesheet && (
                          <Typography component="div" variant="caption" noWrap sx={{ color: 'inherit', opacity: .9, fontSize: 12, lineHeight: 1.2 }}>
                            {workforce.timesheet.status.replaceAll('_', ' ')} · reviewed {formatAttendanceMinutes(workforce.timesheet.reviewedMinutes)}
                          </Typography>
                        )}
                      </Box>
                    );
                  },
                }}
                views={calendarViews}
                messages={calendarMessages}
              />
            </Box>
          )}
        </>
      )}

      <RosterOwnerDialogs
        addAssignment={{
          plannedBreaks, setPlannedBreaks,
          open: isAddAssignmentDialogOpen,
          setOpen: setIsAddAssignmentDialogOpen,
          isDialogDataLoading,
          dialogShiftDate,
          setDialogShiftDate,
          dialogShiftStartTime,
          setDialogShiftStartTime,
          dialogShiftEndTime,
          setDialogShiftEndTime,
          newShiftRoleNeeded,
          handleNewShiftRoleChange,
          postAsOpenShift,
          setPostAsOpenShift,
          openShiftVisibility,
          setOpenShiftVisibility,
          selectedUserForAssignment,
          setSelectedUserForAssignment,
          filteredMembers,
          isCreatingShift,
          handleCreateOpenShift,
          handleCreateShiftAndAssign,
        }}
        assignmentOptions={{
          open: isOptionsDialogOpen,
          setOpen: setIsOptionsDialogOpen,
          selectedAssignment,
          isActionLoading,
          setIsEditDialogOpen,
          setShiftToEdit,
          setEditIsOpenShift,
          setEditOpenShiftVisibility,
          openShiftVisibility,
          setSelectedUserForAssignment,
          handleOpenDuplicateDialog,
          selectableEscalationLevels,
          showSnackbar,
          setEscalationLevel,
          setIsEscalateDialogOpen,
          handleDeleteAssignment,
          handleUnpublishRosterShift,
          republishRecovery: republishScope ? republishRecoveries[republishScope.key] : undefined,
          previousRepublishNotify: republishScope ? previousRepublishNotify.current[republishScope.key] : undefined,
          handleCheckShiftPublication,
          handleRepublishRosterShift,
          onOpenTimesheets: () => navigate(`/dashboard/workforce/timesheets?pharmacy_id=${selectedPharmacyId ?? ''}`),
          onOpenWorkforce: () => navigate(`/dashboard/workforce/settings?pharmacy_id=${selectedPharmacyId ?? ''}`),
        }}
        duplicate={{
          open: isDuplicateDialogOpen,
          setOpen: setIsDuplicateDialogOpen,
          isActionLoading,
          duplicateShiftData,
          calendarDate,
          duplicateTargetDates,
          setDuplicateTargetDates,
          duplicateCustomDate,
          setDuplicateCustomDate,
          duplicateKeepUser,
          setDuplicateKeepUser,
          handleExecuteDuplicateShift,
        }}
        leave={{
          open: isLeaveManageDialogOpen,
          setOpen: setIsLeaveManageDialogOpen,
          selectedAssignment,
          isActionLoading,
          handleRejectLeave,
          handleApproveLeave,
        }}
        cover={{
          open: isCoverRequestDialogOpen,
          setOpen: setIsCoverRequestDialogOpen,
          selectedCoverRequest,
          isActionLoading,
          handleRejectCoverRequest,
          handleApproveCoverRequest,
          outsideCoverRate, setOutsideCoverRate,
        }}
        edit={{
          open: isEditDialogOpen,
          setOpen: setIsEditDialogOpen,
          shiftToEdit,
          setShiftToEdit,
          editIsOpenShift,
          setEditIsOpenShift,
          editOpenShiftVisibility,
          setEditOpenShiftVisibility,
          selectedUserForAssignment,
          setSelectedUserForAssignment,
          filteredMembers,
          isActionLoading,
          handleSaveChanges,
        }}
        escalation={{
          open: isEscalateDialogOpen,
          setOpen: setIsEscalateDialogOpen,
          escalationLevel,
          setEscalationLevel,
          selectableEscalationLevels,
          isActionLoading,
          handleConfirmEscalation,
          outsideCoverRate, setOutsideCoverRate,
          needsRate: !selectedAssignment?.isOpenShift && selectedAssignment?.shiftDetail?.roleNeeded === 'PHARMACIST',
        }}
        postShift={{
          open: isPostShiftModalOpen,
          handleClosePostShiftModal,
          handlePostShiftCompleted,
        }}
      />

            <Snackbar
              open={snackbarOpen}
              onClose={closeSnackbar}
              message={snackbarMsg}
              autoHideDuration={4000}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
              action={
                <IconButton size="small" color="inherit" onClick={closeSnackbar}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              }
            />

    </Box>
  );
}
