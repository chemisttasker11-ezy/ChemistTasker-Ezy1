import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Typography,
  Button,
  ToggleButton,
  ToggleButtonGroup,
  Skeleton,
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  CircularProgress,
  SelectChangeEvent,
  ListItemText,
  Tabs,
  Tab,
  Checkbox,
  OutlinedInput,
  Snackbar,
  Alert
} from '@mui/material';
// Calendar Imports
import { Calendar, momentLocalizer } from 'react-big-calendar';
import moment from 'moment';
import { useNavigate } from 'react-router-dom';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { calendarViews, calendarMessages, getDateRangeForView, CalendarViewKey } from './calendarViews';
import { useAuth } from '../../../contexts/AuthContext'; // Using the corrected path
import { ROSTER_COLORS } from '../../../constants/rosterColors';
import { rosterEventForeground } from '../../../utils/rosterEventAppearance';
import {
  fetchRosterWorkerPharmaciesService,
  fetchRosterWorkerAssignments,
  fetchCommunityShifts,
  fetchWorkerShiftRequestsService,
  claimShiftService,
  createLeaveRequestService,
  updateLeaveRequestService,
  deleteLeaveRequestService,
  createWorkerShiftRequestService,
  updateWorkerShiftRequestService,
  deleteWorkerShiftRequestService,
  workerRequestTimingState,
} from '@chemisttasker/shared-core';
import {
  type Pharmacy,
  type WorkerSwapRequest,
  type Assignment,
  type OpenShift,
  mapPharmacySummaryToView,
  mapAssignmentToView,
  mapOpenShiftToView,
  mapWorkerRequestToView,
  ROLES,
  ALL_STAFF,
  rosterCalendarWallRange,
} from './RosterWorkerPage.model';
import RosterWorkerDialogs from './RosterWorkerDialogs';
import RosterWorkerAgenda, { RosterSummary } from '../../../components/roster/RosterWorkerAgenda';
import RosterWorkerAcknowledgements from '../../../components/roster/RosterWorkerAcknowledgements';
import PharmacyUnavailability from '../../../features/workforce/PharmacyUnavailability';
import TeamCover from '../../../features/workforce/TeamCover';
import PageHeader from '../../../components/ui/PageHeader';
import DashboardContentState from '../../../components/dashboard/DashboardContentState';
import { CalendarDays } from 'lucide-react';
import { getSessionGeneration } from '../../../../landing_next/shared/browser-session';
const localizer = momentLocalizer(moment);

// --- Skeleton Component for Unified Loading ---
const RosterPageSkeleton = () => (
    <Box role="status" aria-busy="true" aria-label="Loading your roster" sx={{ width: '100%' }}>
        <Skeleton variant="rounded" height={48} sx={{ mb: 3 }} />
        <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 2}}>
            <Skeleton width={200} height={32} />
            <Skeleton variant="rounded" width={300} height={56} sx={{ maxWidth: '50%' }} />
        </Box>
        <Skeleton width="80%" />
        <Skeleton variant="rounded" height={600} sx={{ mt: 2 }} />
    </Box>
);
// --- Main Component ---
export default function RosterWorkerPage() {
  const { user } = useAuth();
  // A different confirmed account cannot inherit the previous worker's pharmacy,
  // roster, or open request form while its locations are loading.
  return <ScopedWorkerRoster key={user?.id ?? 'signed-out'} />;
}

function ScopedWorkerRoster() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const currentUserId = user?.id;
  const calendarDragScrollFrameRef = useRef<number | null>(null);
  const calendarDragPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const isCalendarDragScrollingRef = useRef(false);
  const initialPharmacyFromUrl = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const candidate = params.get('pharmacy') ?? params.get('admin_pharmacy_id');
    const num = candidate ? Number(candidate) : null;
    return Number.isFinite(num) ? num : null;
  }, []);
  // --- Component State ---
  const [allAssignments, setAllAssignments] = useState<Assignment[]>([]);
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<number | null>(null);
  
  // --- Loading States ---
  const [isPageLoading, setIsPageLoading] = useState(true);
  const [isAssignmentsLoading, setIsAssignmentsLoading] = useState(false);
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [locationFailure, setLocationFailure] = useState<'retry' | 'access' | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const rosterRequestSequence = useRef(0);
  const [rosterSnapshotKey, setRosterSnapshotKey] = useState<string | null>(null);
  // --- Calendar State ---
  const [calendarView, setCalendarView] = useState<CalendarViewKey>('week'); // Align with shared calendar configuration
  const [calendarDate, setCalendarDate] = useState<Date>(new Date());
  const [mobileRosterView, setMobileRosterView] = useState<'AGENDA' | 'CALENDAR'>('AGENDA');
  
  const rosterRange = getDateRangeForView(calendarDate, calendarView);
  const rosterKey = JSON.stringify([currentUserId, selectedPharmacyId,
    rosterRange.start.format("YYYY-MM-DD"), rosterRange.end.format("YYYY-MM-DD")]);
  const rosterSnapshotMatches = rosterSnapshotKey === rosterKey;
  const canActOnRoster = rosterSnapshotMatches && !isAssignmentsLoading && !rosterError;

  // --- Dialogs and Forms State ---
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false);
  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
  const [leaveType, setLeaveType] = useState('');
  const [leaveNote, setLeaveNote] = useState('');
  
  // Action & Swap/Cover dialog state
  const [isActionDialogOpen, setIsActionDialogOpen] = useState(false);
  const [isSwapDialogOpen, setIsSwapDialogOpen] = useState(false);
  const [isClaimShiftDialogOpen, setIsClaimShiftDialogOpen] = useState(false); // NEW: Dialog for claiming open shifts
  const [isEditingLeaveRequest, setIsEditingLeaveRequest] = useState(false);
  const [isEditingSwapRequest, setIsEditingSwapRequest] = useState(false);
  // Empty-slot (or generic) selection payload
  const [selectedSlotDate, setSelectedSlotDate] = useState<Date | null>(null);
  const [selectedStart, setSelectedStart] = useState<Date | null>(null);
  const [selectedEnd, setSelectedEnd] = useState<Date | null>(null);
  // Swap/Cover form fields
  const [swapNote, setSwapNote] = useState('');
  // --- Filter State ---
  const [roleFilters, setRoleFilters] = useState<string[]>([ALL_STAFF]);
  // Snackbar Notifications
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });
  const stopCalendarDragScroll = useCallback(() => {
    isCalendarDragScrollingRef.current = false;
    calendarDragPointerRef.current = null;
    if (calendarDragScrollFrameRef.current != null) {
      window.cancelAnimationFrame(calendarDragScrollFrameRef.current);
      calendarDragScrollFrameRef.current = null;
    }
  }, []);
  const runCalendarDragScroll = useCallback(() => {
    if (!isCalendarDragScrollingRef.current) {
      calendarDragScrollFrameRef.current = null;
      return;
    }

    const pointer = calendarDragPointerRef.current;
    if (pointer) {
      const edgeSize = 120;
      const maxStep = 28;
      const viewportHeight = window.innerHeight;
      let deltaY = 0;

      if (pointer.clientY < edgeSize) {
        deltaY = -Math.ceil(((edgeSize - pointer.clientY) / edgeSize) * maxStep);
      } else if (pointer.clientY > viewportHeight - edgeSize) {
        deltaY = Math.ceil(((pointer.clientY - (viewportHeight - edgeSize)) / edgeSize) * maxStep);
      }

      if (deltaY !== 0) {
        window.scrollBy({ top: deltaY, behavior: 'auto' });
        document.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          clientX: pointer.clientX,
          clientY: pointer.clientY,
          buttons: 1,
        }));
      }
    }

    calendarDragScrollFrameRef.current = window.requestAnimationFrame(runCalendarDragScroll);
  }, []);
  const startCalendarDragScroll = useCallback((target: EventTarget | null, clientX: number, clientY: number) => {
    if (!(target instanceof Element) || !target.closest('.rbc-time-content')) {
      return;
    }
    calendarDragPointerRef.current = { clientX, clientY };
    isCalendarDragScrollingRef.current = true;
    if (calendarDragScrollFrameRef.current == null) {
      calendarDragScrollFrameRef.current = window.requestAnimationFrame(runCalendarDragScroll);
    }
  }, [runCalendarDragScroll]);
  const updateCalendarDragPointer = useCallback((event: MouseEvent) => {
    if (!isCalendarDragScrollingRef.current) {
      return;
    }
    calendarDragPointerRef.current = { clientX: event.clientX, clientY: event.clientY };
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', updateCalendarDragPointer);
    window.addEventListener('mouseup', stopCalendarDragScroll);
    return () => {
      window.removeEventListener('mousemove', updateCalendarDragPointer);
      window.removeEventListener('mouseup', stopCalendarDragScroll);
      stopCalendarDragScroll();
    };
  }, [stopCalendarDragScroll, updateCalendarDragPointer]);
  // --- DATA LOADING ---
  useEffect(() => {
    if (!currentUserId) {
      setIsPageLoading(false);
      return;
    }
    let active = true;
    const generation = getSessionGeneration();
    const isCurrent = () => active && generation === getSessionGeneration();
    setIsPageLoading(true);
    setLocationFailure(null);
    fetchRosterWorkerPharmaciesService()
      .then((locations) => {
        if (!isCurrent()) return;
        const mapped = locations.map(mapPharmacySummaryToView);
        setPharmacies(mapped);
        const requested = mapped.find((pharmacy) => pharmacy.id === initialPharmacyFromUrl);
        setSelectedPharmacyId(requested?.id ?? mapped[0]?.id ?? null);
      })
      .catch((error: { status?: number; response?: { status?: number } } | null) => {
        if (!isCurrent()) return;
        const status = error?.status ?? error?.response?.status;
        setLocationFailure(status === 403 || status === 404 ? 'access' : 'retry');
      })
      .finally(() => { if (isCurrent()) setIsPageLoading(false); });
    return () => { active = false; };
  }, [currentUserId, initialPharmacyFromUrl, locationAttempt]);
  useEffect(() => {
    if (!isPageLoading && selectedPharmacyId) {
      void reloadAssignments();
    }
    return () => { rosterRequestSequence.current += 1; };
  }, [selectedPharmacyId, calendarDate, calendarView, isPageLoading]);
const reloadAssignments = async () => {
  if (!selectedPharmacyId) return;
  const requestNumber = ++rosterRequestSequence.current;
  setRosterError(null);
  const shouldShowSkeleton = isPageLoading;
  if (!shouldShowSkeleton) {
    setIsAssignmentsLoading(true);
  }
  const { start, end } = getDateRangeForView(calendarDate, calendarView);
  const startDate = start.format("YYYY-MM-DD");
  const endDate = end.format("YYYY-MM-DD");
  try {
    const [assignmentsRes, openShiftsRes, swapRes] = await Promise.all([
      fetchRosterWorkerAssignments({ pharmacyId: selectedPharmacyId, startDate, endDate }),
      fetchCommunityShifts({ pharmacyId: selectedPharmacyId, startDate, endDate, unassigned: true }),
      fetchWorkerShiftRequestsService({ pharmacyId: selectedPharmacyId, startDate, endDate }),
    ]);
    if (requestNumber !== rosterRequestSequence.current) return;
    const assignments = assignmentsRes.map(mapAssignmentToView);
    const openShiftResults = Array.isArray(openShiftsRes) ? openShiftsRes : openShiftsRes?.results ?? [];
    const openShifts = openShiftResults.map(mapOpenShiftToView);
    const swapRequests = swapRes.map(mapWorkerRequestToView);
    // -------------------------------
    // 3️⃣ Map owner-created open shifts into calendar events
    // -------------------------------
    const mappedOpenShifts = openShifts.flatMap((shift: OpenShift) => 
      (shift.slots ?? []).map(slot => ({
        id: `open-${shift.id}-${slot.id}`,
        pharmacy: shift.pharmacy ?? null,
        slot_date: slot.date,
        user: null, // No assigned user
        slot: slot.id,
        shift: shift.id,
        user_detail: { id: 0, first_name: 'Open', last_name: 'Shift', email: '' },
        slot_detail: {
          id: slot.id,
          date: slot.date,
          start_time: slot.start_time,
          end_time: slot.end_time,
        },
        shift_detail: {
          id: shift.id,
          pharmacy_name: pharmacies.find((p) => p.id === Number(shift.pharmacy ?? selectedPharmacyId))?.name || 'Unknown Pharmacy',
          role_needed: shift.role_needed,
          visibility: 'LOCUM_CASUAL',
        },
        leave_request: null,
        isSwapRequest: false,
        isOpenShift: true, // Custom marker
        originalShiftId: shift.id, // Store original ID for claiming
        swap_request: undefined,
        status: undefined,
      }))
    );
    // -------------------------------
    // 3️⃣ Merge both into one list
    // -------------------------------
    const mappedSwapRequests: Assignment[] = swapRequests.map((req: WorkerSwapRequest) => {
      const requesterName = (req as any)?.requester_name || `${(user as any)?.first_name || ''} ${(user as any)?.last_name || ''}`.trim();
      const [firstName, ...restName] = requesterName.split(' ');
      const derivedFirstName = firstName || (user as any)?.first_name || '';
      const derivedLastName = restName.join(' ') || (user as any)?.last_name || '';
      const pharmacyName =
        pharmacies.find((p) => p.id === req.pharmacy)?.name ||
        pharmacies.find((p) => p.id === selectedPharmacyId)?.name ||
        'Unknown Pharmacy';
      return {
        id: `swap-${req.id}`,
        slot_date: req.slot_date,
        user: currentUserId ?? null,
        slot: undefined,
        shift: undefined,
        user_detail: {
          id: currentUserId ?? 0,
          first_name: derivedFirstName,
          last_name: derivedLastName,
          email: user?.email || '',
        },
        slot_detail: {
          id: req.id,
          date: req.slot_date,
          start_time: req.start_time,
          end_time: req.end_time,
        },
        shift_detail: {
          id: req.id,
          pharmacy_name: pharmacyName,
          role_needed: req.role,
          visibility: 'PRIVATE',
        },
        leave_request: null,
        status: req.status,
        isSwapRequest: true, // custom marker for style
        isOpenShift: false,
        originalShiftId: undefined,
        swap_request: req,
        request_timing: req.request_timing,
      };
    });
    const normalizedAssignments: Assignment[] = assignments.map((a: Assignment) => ({
      ...a,
      isSwapRequest: false,
      isOpenShift: false,
      swap_request: undefined,
    }));
    // -------------------------------
    // 4️⃣ Update state
    // -------------------------------
    const activePharmacyName =
      pharmacies.find((p) => p.id === selectedPharmacyId)?.name || null;
    const filteredAssignments = [
      ...normalizedAssignments,
      ...mappedSwapRequests,
      ...mappedOpenShifts,
    ].filter(item => {
      // Prefer explicit pharmacy id when present (swap requests)
      if ((item as any).pharmacy) {
        return Number((item as any).pharmacy) === Number(selectedPharmacyId);
      }
      // Fallback to pharmacy name on shift_detail (assignments/open shifts)
      if (activePharmacyName) {
        return (item as any).shift_detail?.pharmacy_name === activePharmacyName;
      }
      return true;
    });

    setAllAssignments(filteredAssignments);
    setRosterSnapshotKey(rosterKey);
  } catch (err: any) {
    if (requestNumber === rosterRequestSequence.current) {
      console.error("Failed to load roster assignments or cover requests", err);
      const status = err?.status ?? err?.response?.status;
      if (status === 401 || status === 403 || status === 404) {
        setAllAssignments([]);
        setRosterSnapshotKey(null);
        setRosterError("This roster isn’t available to you. Choose another pharmacy or try again.");
      } else {
        setRosterError("We couldn’t refresh your roster. Any shifts shown are from your last successful refresh. Try again to manage them.");
      }
    }
  } finally {
    if (requestNumber === rosterRequestSequence.current) {
      if (!shouldShowSkeleton) setIsAssignmentsLoading(false);
      if (shouldShowSkeleton) setIsPageLoading(false);
    }
  }
};
  // NEW: Handle claiming an open shift
  const handleClaimShift = async () => {
    if (!canActOnRoster) return;
    if (!selectedAssignment || !selectedAssignment.isOpenShift || !selectedAssignment.originalShiftId) return;
    setIsSubmitting(true);
    try {
      await claimShiftService({
        shiftId: selectedAssignment.originalShiftId,
        slotId: selectedAssignment.slot_detail.id,
      });
      setSnackbar({ open: true, message: "Shift claimed successfully!", severity: "success" });
      setIsClaimShiftDialogOpen(false);
      reloadAssignments();
    } catch (err: any) {
      setSnackbar({ open: true, message: `Failed to claim shift: ${err.response?.data?.detail || err.message}`, severity: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };
  // --- UI HANDLERS ---
  const handleSelectEvent = (event: { resource: Assignment }) => {
    if (!canActOnRoster) return;
    const assignment = event.resource;
    if (assignment.cover_released_at) {
      setSnackbar({ open: true, message: 'This assignment is retained as leave or cover history. It is no longer current work.', severity: 'info' });
      return;
    }
    const isMyShift = assignment.user === currentUserId;
    // Store the clicked assignment
    setSelectedAssignment(assignment);
    // Capture date/time for either Leave or Swap/Cover flows
    const start = moment(`${assignment.slot_date} ${assignment.slot_detail.start_time}`).toDate();
    const end   = moment(`${assignment.slot_date} ${assignment.slot_detail.end_time}`).toDate();
    setSelectedSlotDate(moment(assignment.slot_date).toDate());
    setSelectedStart(start);
    setSelectedEnd(end);
    if (assignment.isOpenShift) {
      setIsClaimShiftDialogOpen(true); // Open dialog to claim open shift
      setIsEditingLeaveRequest(false);
      setIsEditingSwapRequest(false);
      return;
    }
    if (!isMyShift) {
      setSnackbar({ open: true, message: 'You can only manage your own assigned shifts.', severity: 'info' });
      return;
    }
    setIsActionDialogOpen(false);
    if (assignment.isSwapRequest && assignment.swap_request) {
      setIsEditingSwapRequest(true);
      setSwapNote(assignment.swap_request.note || '');
      setIsSwapDialogOpen(true);
      return;
    }
    if (assignment.leave_request) {
      setIsEditingLeaveRequest(true);
      setLeaveType(assignment.leave_request.leave_type || '');
      setLeaveNote(assignment.leave_request.note || '');
      setIsLeaveDialogOpen(true);
      return;
    }
    setIsEditingLeaveRequest(false);
    setIsEditingSwapRequest(false);
    setLeaveType('');
    setLeaveNote('');
    setSwapNote('');
    setIsActionDialogOpen(true);
  };
const handleSubmitLeaveRequest = async () => {
    if (!canActOnRoster) return;
  if (!selectedAssignment) {
    setSnackbar({ open: true, message: "Please select a shift.", severity: "warning" });
    return;
  }
  if (!leaveType) {
    setSnackbar({ open: true, message: "Please select a leave type.", severity: "warning" });
    return;
  }
  if (selectedAssignment.user !== currentUserId) {
    setSnackbar({ open: true, message: "You can only manage leave for your own assigned shifts.", severity: "warning" });
    return;
  }
  const existingLeave = selectedAssignment.leave_request;
  const isUpdate = isEditingLeaveRequest && !!existingLeave;
  if (isUpdate && existingLeave?.status !== 'PENDING') {
    setSnackbar({ open: true, message: "Only pending leave requests can be updated.", severity: "warning" });
    return;
  }
  setIsSubmitting(true);
  try {
    if (isUpdate && existingLeave?.id) {
      await updateLeaveRequestService(existingLeave.id, {
        leave_type: leaveType,
        note: leaveNote,
      });
      setSnackbar({ open: true, message: "Leave request updated successfully.", severity: "success" });
    } else {
      await createLeaveRequestService({
        slot_assignment: selectedAssignment.id,
        leave_type: leaveType,
        note: leaveNote,
      });
      setSnackbar({ open: true, message: "Leave request submitted successfully.", severity: "success" });
    }
    setIsLeaveDialogOpen(false);
    setIsEditingLeaveRequest(false);
    setSelectedAssignment(null);
    reloadAssignments();
  } catch (err: any) {
    const message = (err as any)?.response?.data?.detail || (err as Error).message;
    setSnackbar({ open: true, message: `Failed to save leave request: ${message}`, severity: "error" });
  } finally {
    setIsSubmitting(false);
  }
};
  const handleCancelLeaveRequest = async () => {
    if (!canActOnRoster) return;
    const existingLeave = selectedAssignment?.leave_request;
    if (!existingLeave?.id) {
      return;
    }
    if (existingLeave.status !== 'PENDING') {
      setSnackbar({ open: true, message: "Only pending leave requests can be cancelled.", severity: "warning" });
      return;
    }
    setIsSubmitting(true);
    try {
      await deleteLeaveRequestService(existingLeave.id);
      setSnackbar({ open: true, message: "Leave request cancelled.", severity: "success" });
      setIsLeaveDialogOpen(false);
      setIsEditingLeaveRequest(false);
      setSelectedAssignment(null);
      reloadAssignments();
    } catch (err: any) {
      const message = (err as any)?.response?.data?.detail || (err as Error).message;
      setSnackbar({ open: true, message: `Failed to cancel leave request: ${message}`, severity: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleSubmitSwapRequest = async () => {
    if (!canActOnRoster) return;
    const timing = workerRequestTimingState(selectedAssignment?.request_timing || selectedAssignment?.swap_request?.request_timing);
    if (!timing.canSubmit) {
      setSnackbar({ open: true, message: timing.message, severity: 'warning' });
      return;
    }
    if (!selectedPharmacyId || !selectedSlotDate || !selectedStart || !selectedEnd) {
      setSnackbar({ open: true, message: "Missing date or time information for this request.", severity: "warning" });
      return;
    }
    if (
      selectedAssignment?.user &&
      selectedAssignment.user !== currentUserId &&
      !selectedAssignment.isSwapRequest
    ) {
      setSnackbar({ open: true, message: "You can only request cover for your own assigned shifts.", severity: "warning" });
      return;
    }
    const existingSwap = selectedAssignment?.swap_request;
    const isUpdate = isEditingSwapRequest && !!existingSwap;
    if (isUpdate && existingSwap?.status !== 'PENDING') {
      setSnackbar({ open: true, message: "Only pending cover requests can be updated.", severity: "warning" });
      return;
    }
    const slotDate = moment(selectedSlotDate).format('YYYY-MM-DD');
    const startTime = moment(selectedStart).format('HH:mm:ss');
    const endTime = moment(selectedEnd).format('HH:mm:ss');
    const roleNeeded =
      selectedAssignment?.shift_detail?.role_needed ||
      existingSwap?.role ||
      (user as any)?.role ||
      'PHARMACIST';
    if (!roleNeeded) {
      setSnackbar({ open: true, message: "Unable to determine role for this cover request.", severity: "warning" });
      return;
    }
    const targetPharmacy = existingSwap?.pharmacy || selectedPharmacyId;
    setIsSubmitting(true);
    try {
      const payload = {
        // Link the worker's own assignment so approval releases it instead of posting a second shift.
        ...(typeof selectedAssignment?.id === 'number' ? { shift: selectedAssignment.id } : {}),
        pharmacy: targetPharmacy,
        role: roleNeeded,
        slot_date: slotDate,
        start_time: startTime,
        end_time: endTime,
        note: swapNote,
      };
      if (isUpdate && existingSwap?.id) {
        const result = await updateWorkerShiftRequestService(existingSwap.id, payload) as any;
        const latest = workerRequestTimingState(result?.requestTiming);
        setSnackbar({ open: true, message: latest.message || "Cover request updated successfully.", severity: latest.message ? 'warning' : "success" });
      } else {
        const result = await createWorkerShiftRequestService(payload);
        const latest = workerRequestTimingState(result?.requestTiming);
        setSnackbar({ open: true, message: latest.message || "Cover request submitted successfully.", severity: latest.message ? 'warning' : "success" });
      }
      setIsSwapDialogOpen(false);
      setIsEditingSwapRequest(false);
      setSwapNote('');
      setSelectedAssignment(null);
      reloadAssignments();
    } catch (err: any) {
      const message = (err as any)?.response?.data?.detail || (err as Error).message;
      setSnackbar({ open: true, message: `Failed to save cover request: ${message}`, severity: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleCancelSwapRequest = async () => {
    if (!canActOnRoster) return;
    const existingSwap = selectedAssignment?.swap_request;
    if (!existingSwap?.id) {
      return;
    }
    if (existingSwap.status !== 'PENDING') {
      setSnackbar({ open: true, message: "Only pending cover requests can be cancelled.", severity: "warning" });
      return;
    }
    setIsSubmitting(true);
    try {
      await deleteWorkerShiftRequestService(existingSwap.id);
      setSnackbar({ open: true, message: "Cover request cancelled.", severity: "success" });
      setIsSwapDialogOpen(false);
      setIsEditingSwapRequest(false);
      setSwapNote('');
      setSelectedAssignment(null);
      reloadAssignments();
    } catch (err: any) {
      const message = (err as any)?.response?.data?.detail || (err as Error).message;
      setSnackbar({ open: true, message: `Failed to cancel cover request: ${message}`, severity: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleRoleFilterChange = (event: SelectChangeEvent<string[]>) => {
    const value = event.target.value as string[];
    // FIX: Logic now exactly matches RosterOwnerPage
    if (value[value.length - 1] === ALL_STAFF || value.length === 0) {
        setRoleFilters([ALL_STAFF]);
    } else {
        setRoleFilters(value.filter(v => v !== ALL_STAFF));
    }
  };

  const handleSelectedDateChange = (dateValue: string) => {
    const nextDate = moment(dateValue, 'YYYY-MM-DD', true);
    if (!nextDate.isValid()) {
      return;
    }

    setSelectedSlotDate(nextDate.toDate());
    setSelectedStart(prev => (
      prev ? moment(`${dateValue} ${moment(prev).format('HH:mm')}`, 'YYYY-MM-DD HH:mm').toDate() : prev
    ));
    setSelectedEnd(prev => (
      prev ? moment(`${dateValue} ${moment(prev).format('HH:mm')}`, 'YYYY-MM-DD HH:mm').toDate() : prev
    ));
  };

  const handleSelectedTimeChange = (field: 'start' | 'end', timeValue: string) => {
    if (!selectedSlotDate || !timeValue) {
      return;
    }

    const dateValue = moment(selectedSlotDate).format('YYYY-MM-DD');
    const nextTime = moment(`${dateValue} ${timeValue}`, 'YYYY-MM-DD HH:mm', true);
    if (!nextTime.isValid()) {
      return;
    }

    if (field === 'start') {
      setSelectedStart(nextTime.toDate());
    } else {
      setSelectedEnd(nextTime.toDate());
    }
  };
  
  // --- MEMOIZED CALENDAR EVENTS ---
  const calendarEvents = useMemo(() => {
    const activePharmacyName = pharmacies.find(p => p.id === selectedPharmacyId)?.name ?? '';
    // Filter to active pharmacy first, then role filters
    if (!rosterSnapshotMatches) return [];
    return allAssignments
      .filter((a: Assignment) => {
        const hasPharmacyId = (a as any).pharmacy !== undefined && (a as any).pharmacy !== null;
        if (hasPharmacyId) {
          return Number((a as any).pharmacy) === Number(selectedPharmacyId);
        }
        if (activePharmacyName) {
          return a.shift_detail?.pharmacy_name === activePharmacyName;
        }
        return true;
      })
      .filter((a: Assignment) => {
        if (roleFilters.includes(ALL_STAFF)) {
            return true;
        }
        return roleFilters.includes(a.shift_detail.role_needed);
      })
      .flatMap((a: Assignment) => {
        const timing = rosterCalendarWallRange(a);
        if (!timing) return [];
        let title: string;
        if (a.isOpenShift) {
          title = `Open Shift: ${a.shift_detail.role_needed}`;
        } else if (a.isSwapRequest) {
          const statusLabel = a.status ? ` (${a.status})` : '';
          title = `Cover Request${statusLabel}`;
        } else {
          title = `${a.user_detail.first_name} ${a.user_detail.last_name}`;
          if (a.leave_request) {
            title = `${title} (Leave: ${a.leave_request.status})`;
          }
          if (a.cover_released_at) title = 'Released for cover · ' + title;
          if (a.origin?.label) {
            title = `${title} • ${a.origin.label}`;
          }
        }
        return {
            id: a.id,
            title,
            start: moment(timing.start).toDate(),
            end: moment(timing.end).toDate(),
            allDay: false,
            resource: a
        };
    });
  }, [allAssignments, roleFilters, pharmacies, selectedPharmacyId, rosterSnapshotMatches]);
  // --- DYNAMIC EVENT STYLING ---
  const eventStyleGetter = (event: { resource: Assignment }) => {
    const assignment = event.resource;
    const isMyShift = assignment.user === currentUserId;
    let backgroundColor = ROSTER_COLORS[assignment.shift_detail.role_needed as keyof typeof ROSTER_COLORS] || ROSTER_COLORS.DEFAULT;
    let borderStyle = '0px';
    if (assignment.isOpenShift) {
      backgroundColor = ROSTER_COLORS.OPEN_SHIFT;
      borderStyle = '1px dashed #fff';
    } else if (assignment.isSwapRequest) {
      if (assignment.status === 'PENDING') {
        backgroundColor = ROSTER_COLORS.SWAP_PENDING;
      } else if (assignment.status === 'APPROVED' || assignment.status === 'AUTO_PUBLISHED') {
        backgroundColor = ROSTER_COLORS.SWAP_APPROVED;
        borderStyle = '1px dashed #fff';
      }
    }
    if (assignment.leave_request) {
        if(assignment.leave_request.status === 'PENDING') {
            backgroundColor = ROSTER_COLORS.LEAVE_PENDING;
        } else if (assignment.leave_request.status === 'APPROVED') {
            backgroundColor = ROSTER_COLORS.LEAVE_APPROVED;
        }
    }
    
    const style = {
        backgroundColor,
        borderRadius: '5px',
        opacity: 1,
        color: rosterEventForeground(backgroundColor),
        border: borderStyle,
        display: 'block',
        cursor: (isMyShift || assignment.isOpenShift) ? 'pointer' : 'not-allowed', // Allow clicking open shifts
    };
    return { style };
  };
  const leaveRequestStatus = selectedAssignment?.leave_request?.status;
  const canModifyLeaveRequest = leaveRequestStatus === 'PENDING';
  const swapRequestStatus = selectedAssignment?.swap_request?.status;
  const canModifySwapRequest = swapRequestStatus === 'PENDING';
  // --- RENDER LOGIC ---
  if (isPageLoading) {
    return (
      <Box sx={{ width: '100%', minWidth: 0 }}>
        <PageHeader title="My roster" />
        <RosterPageSkeleton />
      </Box>
    );
  }
  const header = <PageHeader title="My roster" />;
  const openMemberships = () => navigate(user?.role === 'OTHER_STAFF'
    ? '/dashboard/otherstaff/memberships'
    : '/dashboard/pharmacist/memberships');
  if (locationFailure || !selectedPharmacyId) {
    const needsRetry = locationFailure === 'retry';
    return (
      <Box sx={{ width: '100%', minWidth: 0 }}>
        {header}
        <DashboardContentState
          kind={locationFailure ? 'error' : 'empty'}
          icon={<CalendarDays size={26} />}
          title={needsRetry ? "Couldn't load your pharmacy roster"
            : locationFailure === 'access' ? 'Your pharmacy roster is unavailable' : 'No pharmacy roster yet'}
          description={needsRetry ? 'Try again to load the pharmacies you work with.'
            : locationFailure === 'access' ? 'Check your pharmacy access and invitations in Memberships.'
              : 'Your shifts appear here once a pharmacy adds you to its team. Check Memberships for invitations.'}
          actionLabel={needsRetry ? 'Try again' : 'Open Memberships'}
          stableActionFocus
          onAction={needsRetry ? () => {
            setIsPageLoading(true);
            setLocationAttempt((prior) => prior + 1);
          } : openMemberships}
        />
      </Box>
    );
  }
  return (
    <Box sx={{ width: '100%', minWidth: 0 }}>
      {header}
      {rosterError && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={() => void reloadAssignments()} sx={{ minHeight: 44, fontWeight: 600, whiteSpace: 'nowrap' }}>Try again</Button>}>{rosterError}</Alert>}
      <Tabs
        aria-label="My roster pharmacy locations"
        value={selectedPharmacyId ?? false}
        onChange={(_, val) => {
          setAllAssignments([]);
          setSelectedPharmacyId(val as number);
        }}
        sx={{
          mb: { xs: 2, md: 2.5 },
          maxWidth: '100%',
          borderBottom: '1px solid var(--ct-border-color)',
          '& .MuiTabs-scroller': { overflowX: 'auto !important' },
          '& .MuiTab-root': {
            minHeight: 48,
            minWidth: { xs: 150, md: 200 },
            maxWidth: { xs: 220, md: 320 },
            px: { xs: 1.5, md: 2 },
          },
        }}
        textColor="primary"
        indicatorColor="primary"
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
      >
        {pharmacies.map(p => <Tab key={p.id} label={p.name} value={p.id} />)}
      </Tabs>
      <RosterWorkerAcknowledgements pharmacyId={selectedPharmacyId} calendarDate={calendarDate} />
      <PharmacyUnavailability key={`${currentUserId}:${selectedPharmacyId}`} pharmacyId={selectedPharmacyId} />
      <Box sx={{ display: { xs: 'block', md: 'none' }, mb: 2.5 }}>
        <ToggleButtonGroup fullWidth exclusive size="small" value={mobileRosterView} onChange={(_, next: 'AGENDA' | 'CALENDAR' | null) => { if (next) setMobileRosterView(next); }} aria-label="Choose roster view" sx={{ bgcolor: 'var(--ct-subtle-bg)', borderRadius: '10px', p: 0.5, '& .MuiToggleButton-root': { flex: 1, minHeight: 44, border: 0, borderRadius: '8px !important', fontWeight: 600, textTransform: 'none', color: 'var(--ct-text-secondary)', '&.Mui-selected': { bgcolor: 'var(--ct-surface-bg)', color: 'var(--ct-accent-strong)', boxShadow: '0 2px 8px rgba(6,18,58,.08)' } } }}>
          <ToggleButton value="AGENDA">My agenda</ToggleButton>
          <ToggleButton value="CALENDAR">Calendar</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Box sx={{ display: { xs: mobileRosterView === 'AGENDA' ? 'block' : 'none', md: 'none' }, mb: 2.5 }}>
        <RosterWorkerAgenda
          assignments={rosterSnapshotMatches ? allAssignments : []}
          userId={currentUserId}
          calendarDate={calendarDate}
          onNavigate={setCalendarDate}
          onSelect={(assignment) => handleSelectEvent({ resource: assignment })}
          loading={isAssignmentsLoading || (!rosterSnapshotMatches && !rosterError)}
          failed={Boolean(rosterError)}
        />
      </Box>
      <TeamCover pharmacyId={selectedPharmacyId} embedded />
      <Box sx={{
        display: { xs: mobileRosterView === 'CALENDAR' ? 'flex' : 'none', md: 'flex' },
        justifyContent: 'space-between',
        alignItems: { xs: 'stretch', md: 'center' },
        flexDirection: { xs: 'column', md: 'row' },
        gap: { xs: 1.5, md: 2 },
        mb: 2,
      }}>
          <Typography component="h2" sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 22, lineHeight: 1.2, color: 'var(--ct-text-primary)' }}>Pharmacy calendar</Typography>
          <FormControl sx={{ width: { xs: '100%', sm: 300 }, alignSelf: { xs: 'stretch', md: 'center' } }}>
              <InputLabel>Show roles</InputLabel>
              <Select
                  multiple
                  value={roleFilters}
                  onChange={handleRoleFilterChange}
                  input={<OutlinedInput label="Show roles" />}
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
      {canActOnRoster && calendarView === 'week' && (
        <Box sx={{ display: { xs: mobileRosterView === 'CALENDAR' ? 'block' : 'none', md: 'block' } }}>
          <RosterSummary assignments={calendarEvents.map(event => event.resource)} userId={currentUserId} />
        </Box>
      )}
      {canActOnRoster && calendarEvents.some(event => !event.resource.cover_released_at) && (
        <Typography variant="body2" sx={{ mb: 2, display: { xs: 'none', md: 'block' }, color: 'var(--ct-text-secondary)' }}>
          Select a shift to ask for leave or cover, or to claim an open one.
        </Typography>
      )}
      {canActOnRoster && calendarEvents.length === 0 && (
        <Typography role="status" variant="body2" sx={{ mb: 2, display: { xs: mobileRosterView === 'CALENDAR' ? 'block' : 'none', md: 'block' }, color: 'var(--ct-text-secondary)' }}>
          {roleFilters.includes(ALL_STAFF) ? 'No shifts on this calendar.' : 'No shifts match these roles.'}
        </Typography>
      )}
      <Box sx={{
        display: { xs: mobileRosterView === 'CALENDAR' ? 'block' : 'none', md: 'block' },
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
            <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255, 255, 255, 0.7)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10 }}>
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
          onView={(nextView: string) => setCalendarView(nextView as CalendarViewKey)}
          showMultiDayTimes
          selectable={canActOnRoster}
          onSelectEvent={handleSelectEvent}
          onSelectSlot={({ start, end }: { start: Date; end: Date }) => {
            if (!canActOnRoster) return;
            setSelectedAssignment(null);
            setSelectedSlotDate(start);
            setSelectedStart(start);
            setSelectedEnd(end);
            setIsEditingLeaveRequest(false);
            setIsEditingSwapRequest(false);
            setLeaveType('');
            setLeaveNote('');
            setSwapNote('');
            setIsActionDialogOpen(true);
          }}
          eventPropGetter={eventStyleGetter}
          views={calendarViews}
          messages={calendarMessages}
          components={{
            event: ({ event }: any) => {
              const assignment = event.resource as Assignment;
              let statusLabel = "";
              if (assignment.isOpenShift) statusLabel = canActOnRoster ? "Click to Claim" : "Last known open shift";
              else if (assignment.isSwapRequest && assignment.status === "PENDING") statusLabel = "Pending Cover Request";
              else if (assignment.isSwapRequest && (assignment.status === "APPROVED" || assignment.status === "AUTO_PUBLISHED")) statusLabel = "Cover Approved";
              else if (assignment.isSwapRequest && assignment.status === "REJECTED") statusLabel = "Cover Rejected";
              const originLabel = assignment.origin?.label;
              return (
                <Box sx={{ px: 0.5, py: 0.3 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 750, color: 'inherit', lineHeight: 1.2 }}
                  >
                    {event.title}
                  </Typography>
                  {statusLabel && (
                    <Typography
                      variant="caption"
                      sx={{
                        display: "block",
                        color: 'inherit',
                        fontWeight: 650,
                        fontSize: "0.7rem",
                        mt: 0.3,
                      }}
                    >
                      {statusLabel}
                    </Typography>
                  )}
                  {originLabel && !assignment.isOpenShift && !assignment.isSwapRequest && (
                    <Typography
                      variant="caption"
                      sx={{
                        display: "block",
                        color: 'inherit',
                        fontWeight: 650,
                        fontSize: "0.7rem",
                        mt: 0.3,
                      }}
                    >
                      {originLabel}
                    </Typography>
                  )}
                </Box>
              );
            },
          }}
        />
      </Box>
      <RosterWorkerDialogs
        isActionDialogOpen={isActionDialogOpen}
        setIsActionDialogOpen={setIsActionDialogOpen}
        pharmacies={pharmacies}
        selectedPharmacyId={selectedPharmacyId}
        selectedSlotDate={selectedSlotDate}
        selectedStart={selectedStart}
        selectedEnd={selectedEnd}
        handleSelectedDateChange={handleSelectedDateChange}
        handleSelectedTimeChange={handleSelectedTimeChange}
        selectedAssignment={selectedAssignment}
        currentUserId={currentUserId}
        setSnackbar={setSnackbar}
        isEditingLeaveRequest={isEditingLeaveRequest}
        setIsEditingLeaveRequest={setIsEditingLeaveRequest}
        leaveType={leaveType}
        setLeaveType={setLeaveType}
        leaveNote={leaveNote}
        setLeaveNote={setLeaveNote}
        isLeaveDialogOpen={isLeaveDialogOpen}
        setIsLeaveDialogOpen={setIsLeaveDialogOpen}
        canModifyLeaveRequest={canModifyLeaveRequest}
        handleCancelLeaveRequest={handleCancelLeaveRequest}
        handleSubmitLeaveRequest={handleSubmitLeaveRequest}
        isEditingSwapRequest={isEditingSwapRequest}
        setIsEditingSwapRequest={setIsEditingSwapRequest}
        swapNote={swapNote}
        setSwapNote={setSwapNote}
        isSwapDialogOpen={isSwapDialogOpen}
        setIsSwapDialogOpen={setIsSwapDialogOpen}
        canModifySwapRequest={canModifySwapRequest}
        handleCancelSwapRequest={handleCancelSwapRequest}
        handleSubmitSwapRequest={handleSubmitSwapRequest}
        isClaimShiftDialogOpen={isClaimShiftDialogOpen}
        setIsClaimShiftDialogOpen={setIsClaimShiftDialogOpen}
        isSubmitting={isSubmitting || !canActOnRoster}
        handleClaimShift={handleClaimShift}
      />

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        <Alert
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          severity={snackbar.severity as "success" | "error" | "info" | "warning"}
          variant="filled"
          sx={{ width: "100%" }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
