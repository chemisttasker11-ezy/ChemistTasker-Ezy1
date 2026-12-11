import PlannedBreakEditor from '../../features/workforce/PlannedBreakEditor';
import PlannedBreakSummary from '../../features/workforce/PlannedBreakSummary';
import type { PlannedRosterBreak, PlannedRosterBreakApi } from '@chemisttasker/shared-core';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Select,
  Snackbar,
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
} from '@mui/material';
import PersonIcon from '@mui/icons-material/Person';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import moment from 'moment';
import { rosterV2 } from '@chemisttasker/shared-core';
import { type RosterGridViewsProps, getRoleStyle, groupRosterStaff } from './RosterGridViews.model';
import RosterStackedDayView from './RosterStackedDayView';
export type { StaffShiftItem, StaffMemberSummary, StackedShiftItem, DayStackedBucket, RosterGridViewsProps } from './RosterGridViews.model';

export default function RosterGridViews({
  viewMode,
  staffViewData,
  stackedViewData,
  weekStart,
  periodId,
  pharmacyId,
  vacantSlots = [],
  onRosterUpdated,
  isPublished = false,
}: RosterGridViewsProps) {
  // Search and Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [openShiftsOnly, setOpenShiftsOnly] = useState(false);
  const [groupByRole, setGroupByRole] = useState(false);
  const teamSearchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setOpenShiftsOnly(false); setGroupByRole(false); }, [pharmacyId, weekStart]);

  // Drag and Drop State
  const [draggedShift, setDraggedShift] = useState<{
    slotId: number;
    assignmentId?: number;
    sourceDate: string;
    sourceWorkerId?: number | null;
    role: string;
  } | null>(null);

  const [dragOverCell, setDragOverCell] = useState<{
    workerId: number | null; // null = open shifts row
    date: string;
  } | null>(null);

  // Dropdown Action Menu State
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  const [activeShift, setActiveShift] = useState<{
    slotId: number;
    assignmentId?: number;
    date: string;
    workerId?: number | null;
    workerName?: string;
    role: string;
    startTime: string;
    endTime: string;
  } | null>(null);

  // Modals for Single-Pointer Move & Reassign Operations (WCAG 2.2 AA)
  const [reassignModalOpen, setReassignModalOpen] = useState(false);
  const [targetWorkerId, setTargetWorkerId] = useState<number | ''>('');

  const [moveDayModalOpen, setMoveDayModalOpen] = useState(false);
  const [targetDayDate, setTargetDayDate] = useState<string>('');

  const [quickAddBreaks, setQuickAddBreaks] = useState<PlannedRosterBreak[]>([]);
  const [breakEditorOpen, setBreakEditorOpen] = useState(false);
  const [breakEditPlan, setBreakEditPlan] = useState<PlannedRosterBreak[]>([]);
  const [breakEditLegacy, setBreakEditLegacy] = useState(0);
  const [breakEditDirty, setBreakEditDirty] = useState(false);
  const [quickAddModalOpen, setQuickAddModalOpen] = useState(false);
  const [quickAddWorkerId, setQuickAddWorkerId] = useState<number | ''>('');
  const [quickAddDate, setQuickAddDate] = useState<string>('');
  const [quickAddRole, setQuickAddRole] = useState<string>('PHARMACIST');
  const [quickAddStartTime, setQuickAddStartTime] = useState('09:00');
  const [quickAddEndTime, setQuickAddEndTime] = useState('17:00');

  // Loading & Feedback State
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 1. Generate the 7 Days of the Week (Mon - Sun)
  const weekDays = useMemo(() => {
    const days: Array<{
      dateStr: string;
      dayShort: string;
      dayMonth: string;
      dayNumber: string;
      isToday: boolean;
      momentObj: moment.Moment;
    }> = [];

    const start = moment(weekStart);
    for (let i = 0; i < 7; i++) {
      const d = moment(start).add(i, 'days');
      days.push({
        dateStr: d.format('YYYY-MM-DD'),
        dayShort: d.format('ddd').toUpperCase(),
        dayMonth: d.format('MMM D'),
        dayNumber: d.format('D'),
        isToday: d.isSame(moment(), 'day'),
        momentObj: d,
      });
    }
    return days;
  }, [weekStart]);

  // 2. Filter Staff Members
  const filteredStaff = useMemo(() => {
    return staffViewData.filter((staff) => {
      const matchesSearch = staff.worker_name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesRole = roleFilter === 'ALL' || (staff.role || '').toUpperCase() === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [staffViewData, searchTerm, roleFilter]);
  const noFilterMatches = staffViewData.length > 0 && filteredStaff.length === 0;
  const desktopStaff = useMemo(() => groupByRole
    ? groupRosterStaff(filteredStaff).flatMap(({ label, members }) =>
      members.map((staff, index) => ({ staff, heading: index === 0 ? label : null, count: members.length })))
    : filteredStaff.map(staff => ({ staff, heading: null, count: 0 })), [filteredStaff, groupByRole]);


  // 3. Unassigned / Vacant Shifts Grouped by Date
  const vacantShiftsByDate = useMemo(() => {
    const map: Record<string, any[]> = {};
    weekDays.forEach((d) => {
      map[d.dateStr] = [];
    });

    vacantSlots.forEach((slot) => {
      const d = String(slot.date);
      if (map[d] && (!openShiftsOnly || roleFilter === 'ALL' || slot.role_needed === roleFilter)) {
        map[d].push(slot);
      }
    });
    return map;
  }, [vacantSlots, weekDays, openShiftsOnly, roleFilter]);
  const visibleOpenCount = Object.values(vacantShiftsByDate).reduce((count, rows) => count + rows.length, 0);

  // 4. Calculate Daily Total Hours across all staff
  const dailyTotalHours = useMemo(() => {
    const map: Record<string, number> = {};
    weekDays.forEach((d) => {
      map[d.dateStr] = 0;
    });

    staffViewData.forEach((staff) => {
      staff.shifts.forEach((shift) => {
        if (map[shift.date] !== undefined) {
          map[shift.date] += Number(shift.hours || 0);
        }
      });
    });
    return map;
  }, [staffViewData, weekDays]);

  // 5. Total scheduled hours for entire week
  const grandTotalWeeklyHours = useMemo(() => {
    return Object.values(dailyTotalHours).reduce((acc, curr) => acc + curr, 0);
  }, [dailyTotalHours]);

  // Total assignments count
  const totalAssignedCount = useMemo(() => {
    return staffViewData.reduce((acc, s) => acc + s.total_shifts, 0);
  }, [staffViewData]);

  // =========================================================================
  // Core Mutation: Execute Atomic Shift Move or Reassignment
  // =========================================================================
  const canEditSlot = (slotId: number) => {
    const item = staffViewData.flatMap((staff) => staff.shifts).find((shift) => shift.slot_id === slotId)
      ?? vacantSlots.find((slot) => slot.slot_id === slotId);
    return !isPublished && item?.editable === true;
  };

  const ensureDraftPeriod = async () => {
    if (isPublished) throw new Error('This roster is read-only.');
    if (periodId) return periodId;
    if (!pharmacyId) throw new Error('Select a pharmacy first.');
    const response = await rosterV2.initializePeriod(pharmacyId, weekStart);
    return response.period_id as number;
  };

  const executeMoveShift = async (
    slotId: number,
    targetDate: string,
    targetUserId: number | null | undefined
  ) => {
    if (!canEditSlot(slotId)) return;

    setIsActionLoading(true);
    try {
      await rosterV2.bulkEdit(await ensureDraftPeriod(), [
          {
            action: 'move_shift',
            slot_id: slotId,
            target_date: targetDate,
            target_user_id: targetUserId === undefined ? undefined : (targetUserId ?? 0),
          },
        ]);
      setFeedback({ type: 'success', text: 'Shift successfully moved and updated!' });
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to move shift. Please verify roster status.',
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Delete a slot
  const executeDeleteSlot = async (slotId: number) => {
    if (!canEditSlot(slotId)) return;
    setIsActionLoading(true);
    try {
      await rosterV2.bulkEdit(await ensureDraftPeriod(), [{ action: 'delete_slot', slot_id: slotId }]);
      setFeedback({ type: 'success', text: 'Shift slot deleted.' });
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to delete shift slot.',
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Quick Add Shift
  const executeQuickAddShift = async () => {
    if (!quickAddDate || !quickAddStartTime || !quickAddEndTime) {
      setFeedback({ type: 'error', text: 'Please provide complete shift details.' });
      return;
    }

    setIsActionLoading(true);
    try {
      await rosterV2.bulkEdit(await ensureDraftPeriod(), [
          {
            action: 'create_shift',
            date: quickAddDate,
            start_time: quickAddStartTime,
            end_time: quickAddEndTime,
            planned_breaks: quickAddBreaks.map(({kind,minutes,startTime}) => ({kind,minutes,start_time:startTime})),
            role: quickAddRole,
            user_id: quickAddWorkerId || undefined,
          },
        ]);
      setFeedback({ type: 'success', text: 'Shift created successfully.' });
      setQuickAddModalOpen(false);
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to create shift.',
      });
    } finally {
      setIsActionLoading(false);
    }
  };

  // =========================================================================
  // Drag & Drop Handlers
  // =========================================================================
  const handleDragStart = (e: React.DragEvent, shiftData: any) => {
    if (!canEditSlot(shiftData.slotId)) { e.preventDefault(); return; }
    setDraggedShift(shiftData);
    e.dataTransfer.setData('text/plain', JSON.stringify(shiftData));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, workerId: number | null, date: string) => {
    if (isPublished) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCell?.workerId !== workerId || dragOverCell?.date !== date) {
      setDragOverCell({ workerId, date });
    }
  };

  const handleDragLeave = () => {
    setDragOverCell(null);
  };

  const handleDrop = async (e: React.DragEvent, targetWorkerId: number | null, targetDate: string) => {
    if (isPublished) return;
    e.preventDefault();
    setDragOverCell(null);

    if (!draggedShift) return;

    // Same cell drop
    if (draggedShift.sourceDate === targetDate && draggedShift.sourceWorkerId === targetWorkerId) {
      setDraggedShift(null);
      return;
    }

    await executeMoveShift(draggedShift.slotId, targetDate, targetWorkerId);
    setDraggedShift(null);
  };

  // =========================================================================
  // Dropdown Menu Handlers
  // =========================================================================
  const handleOpenMenu = (e: React.MouseEvent<HTMLElement>, shiftData: any) => {
    e.stopPropagation();
    if (!canEditSlot(shiftData.slotId)) return;
    setMenuAnchorEl(e.currentTarget);
    setActiveShift(shiftData);
  };

  const handleCloseMenu = () => {
    setMenuAnchorEl(null);
  };

  const openReassignDialog = () => {
    if (activeShift) {
      setTargetWorkerId(activeShift.workerId || '');
      setReassignModalOpen(true);
    }
    handleCloseMenu();
  };

  const openMoveDayDialog = () => {
    if (activeShift) {
      setTargetDayDate(activeShift.date);
      setMoveDayModalOpen(true);
    }
    handleCloseMenu();
  };

  const openBreakEditor = () => {
    if (!activeShift || !canEditSlot(activeShift.slotId)) return;
    const item = staffViewData.flatMap(staff => staff.shifts).find(shift => shift.slot_id === activeShift.slotId)
      ?? vacantSlots.find(slot => slot.slot_id === activeShift.slotId);
    setBreakEditPlan((item?.planned_breaks ?? []).map((row: PlannedRosterBreakApi) => ({kind:row.kind,minutes:row.minutes,startTime:row.start_time})));
    setBreakEditLegacy(item?.planned_break_minutes ?? 0);
    setBreakEditDirty(false);
    setBreakEditorOpen(true);
    handleCloseMenu();
  };
  const saveBreakPlan = async () => {
    if (!activeShift || !canEditSlot(activeShift.slotId) || isActionLoading || !breakEditDirty) return;
    setIsActionLoading(true);
    try {
      await rosterV2.bulkEdit(await ensureDraftPeriod(), [{action:'update_slot_times',slot_id:activeShift.slotId,
        start_time:activeShift.startTime,end_time:activeShift.endTime,
        planned_breaks:breakEditPlan.map(({kind,minutes,startTime})=>({kind,minutes,start_time:startTime})),
        planned_break_minutes:breakEditPlan.filter(row=>row.kind==='UNPAID').reduce((sum,row)=>sum+row.minutes,0)}]);
      setBreakEditorOpen(false); setFeedback({type:'success',text:'Planned breaks saved. Publish the roster to share this plan.'}); onRosterUpdated?.();
    } catch (error: any) { setFeedback({type:'error',text:error?.message || 'Unable to save planned breaks.'}); }
    finally { setIsActionLoading(false); }
  };

  const handleConfirmReassign = async () => {
    if (!activeShift) return;
    await executeMoveShift(
      activeShift.slotId,
      activeShift.date,
      targetWorkerId === '' ? null : Number(targetWorkerId)
    );
    setReassignModalOpen(false);
  };

  const handleConfirmMoveDay = async () => {
    if (!activeShift || !targetDayDate) return;
    await executeMoveShift(activeShift.slotId, targetDayDate, activeShift.workerId);
    setMoveDayModalOpen(false);
  };

  const handleDeleteActiveShift = async () => {
    if (!activeShift) return;
    handleCloseMenu();
    await executeDeleteSlot(activeShift.slotId);
  };

  const openQuickAdd = (date: string, workerId?: number, defaultRole?: string) => {
    setQuickAddBreaks([]);
    setQuickAddDate(date);
    setQuickAddWorkerId(workerId || '');
    setQuickAddRole(defaultRole || 'PHARMACIST');
    setQuickAddStartTime('09:00');
    setQuickAddEndTime('17:00');
    setQuickAddModalOpen(true);
  };

  const weeklyMetrics = (
    <>
      <Chip
        icon={<PersonIcon sx={{ fontSize: 15 }} />}
        label={`${staffViewData.length} Staff`}
        size="small"
        sx={{ bgcolor: 'var(--ct-tone-violet-bg)', color: 'var(--ct-accent-strong)', fontWeight: 700 }}
      />
      <Chip
        icon={<AccessTimeIcon sx={{ fontSize: 15 }} />}
        label={`${grandTotalWeeklyHours.toFixed(1)}h Total`}
        size="small"
        sx={{ bgcolor: 'var(--ct-tone-blue-bg)', color: 'var(--ct-tone-blue-fg)', fontWeight: 700 }}
      />
      <Chip
        label={`${totalAssignedCount} Assigned`}
        size="small"
        sx={{ bgcolor: 'var(--ct-tone-cyan-bg)', color: 'var(--ct-tone-cyan-fg)', fontWeight: 700 }}
      />
      {vacantSlots.length > 0 && (
        <Chip
          label={`${vacantSlots.length} Open`}
          size="small"
          sx={{ bgcolor: 'var(--ct-status-amber-bg)', color: 'var(--ct-status-amber-fg)', fontWeight: 700 }}
        />
      )}
    </>
  );

  return (
    <Box data-ct-tokens="" sx={{ mt: 2, width: '100%' }}>
      {/* Staff filters only affect the weekly staff presentation. */}
      {viewMode === 'STAFF' && (
        <Card
          elevation={0}
          sx={{
            p: 2,
            mb: 2,
            bgcolor: 'var(--ct-surface-bg)',
            border: '1px solid var(--ct-border-color)',
            borderRadius: '12px',
            boxShadow: 'none',
          }}
        >
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            justifyContent="space-between"
            alignItems={{ xs: 'stretch', md: 'center' }}
            gap={2}
          >
            {/* Left: Summary Metrics */}
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <Box>
                <Typography
                  variant="h6"
                  sx={{
                    fontFamily: 'var(--ct-font-display)',
                    fontWeight: 700,
                    color: 'var(--ct-text-primary)',
                    fontSize: 18,
                    letterSpacing: '-0.01em',
                  }}
                >
                  Weekly staff schedule
                </Typography>
                <Typography variant="body2" sx={{ color: 'var(--ct-text-secondary)', fontSize: 13 }}>
                  {isPublished
                    ? 'Individual shifts are view only while the week is published.'
                    : 'Use shift actions to move or reassign editable shifts.'}
                </Typography>
              </Box>

              {weeklyMetrics}
            </Stack>

            {/* Right: Search & Role Filters */}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', sm: 'center' }}>
              <TextField
                size="small"
                label="Search team members"
                inputRef={teamSearchRef}
                placeholder="Name"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon sx={{ color: 'var(--ct-text-secondary)', fontSize: 18 }} />
                    </InputAdornment>
                  ),
                }}
                sx={{
                  width: { xs: '100%', sm: 220 },
                  bgcolor: 'var(--ct-elevated-bg)',
                  borderRadius: '8px',
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--ct-border-color)' },
                }}
              />

              <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 150 }, width: { xs: '100%', sm: 'auto' } }}>
                <Select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  displayEmpty
                  sx={{
                    bgcolor: 'var(--ct-elevated-bg)',
                    borderRadius: '8px',
                    fontSize: 13,
                    fontWeight: 600,
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--ct-border-color)' },
                  }}
                >
                  <MenuItem value="ALL">All Roles</MenuItem>
                  <MenuItem value="PHARMACIST">Pharmacists</MenuItem>
                  <MenuItem value="INTERN">Interns</MenuItem>
                  <MenuItem value="TECHNICIAN">Technicians</MenuItem>
                  <MenuItem value="ASSISTANT">Assistants</MenuItem>
                </Select>
              </FormControl>
            </Stack>
          </Stack>
          <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.5 }}>
            <Button size="small" variant={openShiftsOnly ? 'contained' : 'outlined'} aria-pressed={openShiftsOnly}
              onClick={() => setOpenShiftsOnly(value => !value)} sx={{ minHeight: 40 }}>
              Open shifts only
            </Button>
            <Button size="small" variant={groupByRole ? 'contained' : 'outlined'} aria-pressed={groupByRole}
              onClick={() => setGroupByRole(value => !value)} disabled={openShiftsOnly}
              sx={{ minHeight: 40, display: { xs: 'none', lg: 'inline-flex' } }}>
              Group by role
            </Button>
          </Stack>
          {openShiftsOnly && <Typography role="status" sx={{ mt: 1, color: 'var(--ct-text-secondary)', fontSize: 13 }}>
            {visibleOpenCount ? `${visibleOpenCount} open ${visibleOpenCount === 1 ? 'shift' : 'shifts'}. Assigned shifts are hidden.` : 'No open shifts match this view.'}
          </Typography>}
        </Card>
      )}

      {viewMode === 'STAFF' && noFilterMatches && !openShiftsOnly && (
        <Alert severity="info" role="status" sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap', '& .MuiAlert-action': { alignSelf: 'center', pt: 0 } }}
          action={<Button type="button" color="inherit" onClick={() => {
            setSearchTerm('');
            setRoleFilter('ALL');
            teamSearchRef.current?.focus();
          }} sx={{ minHeight: 44 }}>Clear filters</Button>}>
          No team members match your filters.
        </Alert>
      )}

      {/* A day-by-day manager planner replaces the wide weekly matrix on small screens.
          Mutations continue through the same validated draft-only handlers as desktop. */}
      <Box component="section" aria-label="Mobile weekly roster" sx={{ display: viewMode === 'STAFF' ? { xs: 'block', lg: 'none' } : 'none', mt: 1.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1.5} sx={{ mb: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h3" sx={{ color: 'var(--ct-text-primary)', fontSize: 18, fontWeight: 800 }}>Daily schedule</Typography>
            <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13, mt: 0.4 }}>Select a day to see shifts and staffing gaps.</Typography>
          </Box>
          <Chip size="small" label={isPublished ? 'Published' : 'Draft'} sx={{ bgcolor: isPublished ? 'var(--ct-status-green-bg)' : 'var(--ct-status-amber-bg)', color: isPublished ? 'var(--ct-status-green-fg)' : 'var(--ct-status-amber-fg)', fontWeight: 800, flexShrink: 0 }} />
        </Stack>
        <Stack spacing={1.5}>
          {weekDays.map((day) => {
            const dayVacancies = (vacantShiftsByDate[day.dateStr] || []).filter((slot) => roleFilter === 'ALL' || slot.role_needed === roleFilter);
            const dayAssignments = (openShiftsOnly ? [] : filteredStaff).flatMap((staff) => staff.shifts
              .filter((shift) => shift.date === day.dateStr)
              .map((shift) => ({ staff, shift })))
              .sort((a, b) => a.shift.start_time.localeCompare(b.shift.start_time));
            return (
              <Paper key={day.dateStr} component="article" variant="outlined" sx={{ borderColor: day.isToday ? 'var(--ct-accent-strong)' : 'var(--ct-border-color)', borderRadius: '12px', boxShadow: 'none', overflow: 'hidden' }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ p: 1.75, bgcolor: day.isToday ? 'var(--ct-tone-violet-bg)' : 'var(--ct-subtle-bg)' }}>
                  <Box>
                    <Typography component="h4" sx={{ color: 'var(--ct-text-primary)', fontSize: 15, fontWeight: 800 }}>{day.momentObj.format('dddd D MMM')}</Typography>
                    <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12.5 }}>{!openShiftsOnly && `${dayAssignments.length} assigned · `}{dayVacancies.length} open</Typography>
                  </Box>
                  <Button
                    variant="outlined" size="small" startIcon={<AddIcon />}
                    disabled={isPublished || !pharmacyId}
                    onClick={() => openQuickAdd(day.dateStr)}
                    sx={{ minHeight: 44, px: 1.5, borderColor: 'var(--ct-border-color)', color: 'var(--ct-accent-strong)', textTransform: 'none', fontWeight: 800 }}
                    aria-label={'Add draft shift on ' + day.momentObj.format('dddd D MMM')}
                  >
                    Add
                  </Button>
                </Stack>
                {dayVacancies.length === 0 && dayAssignments.length === 0 ? (
                  <Typography sx={{ p: 2, color: 'var(--ct-text-secondary)', fontSize: 14 }}>{openShiftsOnly ? 'No open shifts for this day.' : 'No scheduled shifts for this day.'}</Typography>
                ) : (
                  <Stack spacing={0} sx={{ px: 1.75, pb: 1 }}>
                    {dayVacancies.map((slot) => (
                      <Stack key={'vacant-' + slot.slot_id} direction="row" alignItems="center" justifyContent="space-between" spacing={1.5} sx={{ py: 1.5, borderBottom: '1px solid var(--ct-border-color)' }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ color: 'var(--ct-status-amber-fg)', fontWeight: 800, fontSize: 13.5 }}>{(slot.role_needed || 'Team member').replaceAll('_', ' ')} · Unassigned</Typography>
                          <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13 }}>{String(slot.start_time || '').slice(0, 5)} – {String(slot.end_time || '').slice(0, 5)}</Typography>
                          <PlannedBreakSummary value={slot.planned_breaks} legacyUnpaidMinutes={slot.planned_break_minutes} />
                        </Box>
                        <Button size="small" disabled={!canEditSlot(slot.slot_id)}
                          onClick={(event) => handleOpenMenu(event, {
                            slotId: slot.slot_id, date: day.dateStr, workerId: null,
                            role: slot.role_needed, startTime: slot.start_time, endTime: slot.end_time,
                          })}
                          sx={{ color: 'var(--ct-accent-strong)', minHeight: 44, flexShrink: 0, textTransform: 'none', fontWeight: 800 }}>
                          Assign
                        </Button>
                      </Stack>
                    ))}
                    {dayAssignments.map(({ staff, shift }) => (
                      <Stack key={staff.worker_id + '-' + shift.assignment_id} direction="row" alignItems="center" justifyContent="space-between" spacing={1.5} sx={{ py: 1.5, borderBottom: '1px solid var(--ct-border-color)' }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ color: 'var(--ct-text-primary)', fontWeight: 800, fontSize: 14, overflowWrap: 'anywhere' }}>{staff.worker_name}</Typography>
                          <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12.5 }}>
                            {(shift.role || 'Staff').replaceAll('_', ' ')} · {shift.start_time.slice(0, 5)} – {shift.end_time.slice(0, 5)} · {shift.hours.toFixed(1)}h
                          </Typography>
                          <PlannedBreakSummary value={shift.planned_breaks} legacyUnpaidMinutes={shift.planned_break_minutes} />
                        </Box>
                        {canEditSlot(shift.slot_id) ? (
                          <Button size="small" onClick={(event) => handleOpenMenu(event, {
                            slotId: shift.slot_id, assignmentId: shift.assignment_id, date: shift.date,
                            workerId: staff.worker_id, workerName: staff.worker_name,
                            role: shift.role, startTime: shift.start_time, endTime: shift.end_time,
                          })}
                            sx={{ color: 'var(--ct-accent-strong)', minHeight: 44, flexShrink: 0, textTransform: 'none', fontWeight: 800 }}>
                            Edit
                          </Button>
                        ) : (
                          <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12, fontWeight: 750, flexShrink: 0 }}>View only</Typography>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                )}
              </Paper>
            );
          })}
        </Stack>
      </Box>

      {viewMode === 'STACKED' && (
        <RosterStackedDayView
          weekStart={weekStart}
          days={stackedViewData}
          weeklyMetrics={weeklyMetrics}
          isPublished={isPublished}
          pharmacyId={pharmacyId ?? null}
          canEditSlot={canEditSlot}
          onAdd={(date) => openQuickAdd(date)}
          onEdit={handleOpenMenu}
        />
      )}

      {/* 2. Horizontal 7-Day Matrix Table (Tanda / Roubler / RosterElf Standard) */}
      <TableContainer
        component={Paper}
        elevation={0}
        role="region"
        aria-label="Scrollable weekly staff schedule"
        tabIndex={0}
        sx={{
          borderRadius: '12px',
          border: '1px solid var(--ct-border-color)',
          boxShadow: 'none',
          '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 },
          maxWidth: '100%',
          overflowX: 'auto',
          display: viewMode === 'STAFF' ? { xs: 'none', lg: 'block' } : 'none',
          bgcolor: 'var(--ct-surface-bg)',
        }}
      >
        <Table aria-label="Weekly staff schedule" sx={{ minWidth: 1100, borderCollapse: 'separate' }}>
          {/* Table Header Row: Staff Pinned Left + 7 Days of Week */}
          <TableHead>
            <TableRow sx={{ bgcolor: 'var(--ct-elevated-bg)' }}>
              {/* Sticky Staff Column Header */}
              <TableCell
                sx={{
                  position: 'sticky',
                  left: 0,
                  zIndex: 3,
                  bgcolor: 'var(--ct-elevated-bg)',
                  width: 220,
                  minWidth: 220,
                  fontWeight: 700,
                  fontFamily: 'var(--ct-font-display)',
                  color: 'var(--ct-text-primary)',
                  borderRight: '2px solid var(--ct-border-color)',
                  py: 1.5,
                  px: 2,
                }}
              >
                Team Member
              </TableCell>

              {/* 7 Horizontal Day Columns (Mon - Sun) */}
              {weekDays.map((day) => (
                <TableCell
                  key={day.dateStr}
                  align="center"
                  sx={{
                    width: 'calc((100% - 220px) / 7)',
                    minWidth: 130,
                    py: 1.5,
                    px: 1,
                    borderRight: '1px solid var(--ct-border-color)',
                    bgcolor: day.isToday ? 'var(--ct-tone-violet-bg)' : 'var(--ct-elevated-bg)',
                  }}
                >
                  <Stack spacing={0.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 800,
                          fontSize: 12,
                          color: day.isToday ? 'var(--ct-accent-strong)' : 'var(--ct-text-primary)',
                          letterSpacing: 0.5,
                        }}
                      >
                        {day.dayShort}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 700,
                          fontSize: 12,
                          color: day.isToday ? 'var(--ct-accent-strong)' : 'var(--ct-text-secondary)',
                        }}
                      >
                        {day.dayMonth}
                      </Typography>
                    </Stack>

                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Chip
                        label={`${(dailyTotalHours[day.dateStr] || 0).toFixed(1)}h`}
                        size="small"
                        sx={{
                          height: 18,
                          fontSize: 10,
                          fontWeight: 700,
                          bgcolor: day.isToday ? 'primary.main' : 'var(--ct-surface-bg)',
                          color: day.isToday ? 'white' : 'var(--ct-text-secondary)',
                          border: '1px solid var(--ct-border-color)',
                        }}
                      />
                      {day.isToday && (
                        <Chip
                          label="TODAY"
                          size="small"
                          sx={{
                            height: 16,
                            fontSize: 9,
                            fontWeight: 800,
                            bgcolor: 'primary.main',
                            color: 'primary.contrastText',
                          }}
                        />
                      )}
                    </Stack>
                  </Stack>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>

          <TableBody>
            {/* ============================================================= */}
            {/* Row 1: Unassigned / Open Shifts Row (Pinned at Top) */}
            {/* ============================================================= */}
            <TableRow
              sx={{
                bgcolor: 'var(--ct-elevated-bg)',
                borderBottom: '2px solid var(--ct-border-color)',
              }}
            >
              {/* Left Pinned Cell */}
              <TableCell
                sx={{
                  position: 'sticky',
                  left: 0,
                  zIndex: 2,
                  bgcolor: 'var(--ct-elevated-bg)',
                  borderRight: '2px solid var(--ct-border-color)',
                  p: 1.5,
                }}
              >
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Avatar
                    sx={{
                      width: 32,
                      height: 32,
                      bgcolor: 'var(--ct-status-amber-bg)',
                      color: 'var(--ct-status-amber-fg)',
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    <EventBusyIcon sx={{ fontSize: 18 }} />
                  </Avatar>
                  <Box>
                    <Typography
                      variant="subtitle2"
                      sx={{ fontWeight: 700, color: 'var(--ct-status-amber-fg)', fontSize: 13 }}
                    >
                      Open / Vacant Shifts
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'var(--ct-status-amber-fg)', fontWeight: 600 }}>
                      {visibleOpenCount} Unassigned
                    </Typography>
                  </Box>
                </Stack>
              </TableCell>

              {/* 7 Days of Open Shifts */}
              {weekDays.map((day) => {
                const dayVacancies = vacantShiftsByDate[day.dateStr] || [];
                const isDragOver = dragOverCell?.workerId === null && dragOverCell?.date === day.dateStr;

                return (
                  <TableCell
                    key={day.dateStr}
                    onDragOver={(e) => handleDragOver(e, null, day.dateStr)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, null, day.dateStr)}
                    sx={{
                      p: 1,
                      verticalAlign: 'top',
                      borderRight: '1px solid var(--ct-border-color)',
                      bgcolor: isDragOver ? 'var(--ct-status-amber-bg)' : 'inherit',
                      outline: isDragOver ? '2px dashed var(--ct-status-amber-fg)' : 'none',
                      transition: 'background-color 0.15s, outline 0.15s',
                    }}
                  >
                    {dayVacancies.length === 0 ? (
                      <Box sx={{ minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Typography variant="caption" aria-label="No open shifts" sx={{ color: 'var(--ct-text-muted)', fontSize: 11 }}>
                          —
                        </Typography>
                      </Box>
                    ) : (
                      <Stack spacing={1}>
                        {dayVacancies.map((slot) => {
                          const roleStyle = getRoleStyle(slot.role_needed);
                          const timeStr = `${(slot.start_time || '').slice(0, 5)} - ${(slot.end_time || '').slice(0, 5)}`;

                          const editable = canEditSlot(slot.slot_id);
                          const actionContext = `${(slot.role_needed || 'Team member').replaceAll('_', ' ')}, ${day.momentObj.format('dddd D MMM')}, ${timeStr}`;

                          return (
                            <Paper
                              key={slot.slot_id}
                              draggable={editable}
                              onDragStart={(e) =>
                                handleDragStart(e, {
                                  slotId: slot.slot_id,
                                  sourceDate: day.dateStr,
                                  sourceWorkerId: null,
                                  role: slot.role_needed,
                                })
                              }
                              elevation={0}
                              sx={{
                                p: 1,
                                borderRadius: '8px',
                                border: '1.5px dashed var(--ct-status-amber-fg)',
                                bgcolor: 'var(--ct-status-amber-bg)',
                                cursor: editable ? 'grab' : 'default',
                                transition: 'all 0.15s',
                                ...(editable && {
                                  '&:hover': {
                                    boxShadow: '0 2px 8px rgba(217, 119, 6, 0.15)',
                                    borderColor: 'var(--ct-status-amber-fg)',
                                  },
                                }),
                              }}
                            >
                              <Stack direction="row" justifyContent="space-between" alignItems="center">
                                <Chip
                                  label={slot.role_needed}
                                  size="small"
                                  sx={{
                                    height: 18,
                                    fontSize: 9,
                                    fontWeight: 800,
                                    bgcolor: roleStyle.bg,
                                    color: roleStyle.text,
                                  }}
                                />
                                {editable && (
                                  <IconButton
                                    size="small"
                                    aria-label={`Vacant shift actions: ${actionContext}`}
                                    aria-haspopup="menu"
                                    onClick={(e) =>
                                      handleOpenMenu(e, {
                                        slotId: slot.slot_id,
                                        date: day.dateStr,
                                        workerId: null,
                                        role: slot.role_needed,
                                        startTime: slot.start_time,
                                        endTime: slot.end_time,
                                      })
                                    }
                                    sx={{ p: 0.5, color: 'var(--ct-status-amber-fg)' }}
                                  >
                                    <MoreVertIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                )}
                              </Stack>

                              <Typography
                                variant="caption"
                                sx={{
                                  display: 'block',
                                  fontWeight: 700,
                                  color: 'var(--ct-status-amber-fg)',
                                  fontSize: 11,
                                  mt: 0.5,
                                }}
                              >
                                {timeStr}
                              </Typography>
                              <PlannedBreakSummary value={slot.planned_breaks} legacyUnpaidMinutes={slot.planned_break_minutes} />

                              {editable ? (
                                <Button
                                  size="small"
                                  variant="text"
                                  aria-label={`Assign to... ${actionContext}`}
                                  aria-haspopup="menu"
                                  startIcon={<PersonAddIcon sx={{ fontSize: 13 }} />}
                                  onClick={(e) =>
                                    handleOpenMenu(e, {
                                      slotId: slot.slot_id,
                                      date: day.dateStr,
                                      workerId: null,
                                      role: slot.role_needed,
                                      startTime: slot.start_time,
                                      endTime: slot.end_time,
                                    })
                                  }
                                  sx={{
                                    mt: 0.5,
                                    p: 0,
                                    fontSize: 11,
                                    color: 'var(--ct-status-amber-fg)',
                                    fontWeight: 700,
                                    textTransform: 'none',
                                    minWidth: 24,
                                    minHeight: 24,
                                  }}
                                >
                                  Assign to...
                                </Button>
                              ) : (
                                <Typography variant="caption" sx={{ display: 'block', mt: 0.5, fontSize: 11, fontWeight: 700, color: 'var(--ct-status-amber-fg)' }}>
                                  View only
                                </Typography>
                              )}
                            </Paper>
                          );
                        })}
                      </Stack>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>

            {/* ============================================================= */}
            {/* Rows 2 to N: Team Member Rows */}
            {/* ============================================================= */}
            {openShiftsOnly ? null : desktopStaff.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 6 }}>
                  <Typography variant="body1" sx={{ color: 'var(--ct-text-secondary)', fontWeight: 500 }}>
                    {noFilterMatches ? 'No matching team members to display.' : 'No team members to show for this week.'}
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              desktopStaff.map(({ staff, heading, count }) => {
                const staffInitials = staff.worker_name
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .toUpperCase()
                  .slice(0, 2);

                const staffRoleStyle = getRoleStyle(staff.role);
                const isOvertime = staff.total_hours > 38.0;

                return (
                  <React.Fragment key={staff.worker_id}>
                  {heading && <TableRow>
                    <TableCell colSpan={8} sx={{ bgcolor: 'var(--ct-tone-violet-bg)', color: 'var(--ct-accent-strong)', fontWeight: 800 }}>
                      {heading} · {count}
                    </TableCell>
                  </TableRow>}
                  <TableRow
                    hover
                    sx={{
                      '&:hover td': { bgcolor: 'color-mix(in srgb, var(--ct-hover-bg), var(--ct-surface-bg))' },
                    }}
                  >
                    {/* Left Sticky Team Member Cell */}
                    <TableCell
                      sx={{
                        position: 'sticky',
                        left: 0,
                        zIndex: 2,
                        bgcolor: 'var(--ct-surface-bg)',
                        borderRight: '2px solid var(--ct-border-color)',
                        p: 1.5,
                      }}
                    >
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Avatar
                          sx={{
                            width: 34,
                            height: 34,
                            fontSize: 12,
                            fontWeight: 800,
                            bgcolor: staffRoleStyle.bg,
                            color: staffRoleStyle.text,
                            border: `1.5px solid ${staffRoleStyle.border}`,
                          }}
                        >
                          {staffInitials}
                        </Avatar>

                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography
                            variant="subtitle2"
                            noWrap
                            sx={{
                              fontWeight: 700,
                              color: 'var(--ct-text-primary)',
                              fontSize: 13,
                              fontFamily: 'var(--ct-font-body)',
                            }}
                          >
                            {staff.worker_name}
                          </Typography>

                          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.25 }}>
                            <Chip
                              label={staff.role || 'Staff'}
                              size="small"
                              sx={{
                                height: 18,
                                fontSize: 10,
                                fontWeight: 700,
                                bgcolor: staffRoleStyle.bg,
                                color: staffRoleStyle.text,
                              }}
                            />
                            <Typography
                              variant="caption"
                              sx={{
                                fontSize: 11,
                                fontWeight: 700,
                                color: isOvertime ? 'var(--ct-status-red-fg)' : 'var(--ct-text-secondary)',
                              }}
                            >
                              {staff.total_hours.toFixed(1)}h
                            </Typography>
                          </Stack>
                        </Box>
                      </Stack>
                    </TableCell>

                    {/* 7 Days of Shift Cells for this Team Member */}
                    {weekDays.map((day) => {
                      const dayShifts = staff.shifts.filter((s) => s.date === day.dateStr);
                      const isDragOver =
                        dragOverCell?.workerId === staff.worker_id && dragOverCell?.date === day.dateStr;

                      return (
                        <TableCell
                          key={day.dateStr}
                          onDragOver={(e) => handleDragOver(e, staff.worker_id, day.dateStr)}
                          onDragLeave={handleDragLeave}
                          onDrop={(e) => handleDrop(e, staff.worker_id, day.dateStr)}
                          sx={{
                            p: 1,
                            verticalAlign: 'top',
                            borderRight: '1px solid var(--ct-border-color)',
                            bgcolor: isDragOver ? 'var(--ct-tone-violet-bg)' : 'inherit',
                            outline: isDragOver ? '2px dashed var(--ct-accent-strong)' : 'none',
                            position: 'relative',
                            '&:hover .add-shift-btn, &:focus-within .add-shift-btn': { opacity: 1 },
                          }}
                        >
                          {dayShifts.length === 0 ? (
                            /* Empty Cell: Droppable & Hover-to-Add */
                            <Box
                              sx={{
                                minHeight: 48,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: '6px',
                                transition: 'background-color 0.15s',
                              }}
                            >
                              {!isPublished && (
                                <IconButton
                                  size="small"
                                  className="add-shift-btn"
                                  aria-label={`Add draft shift for ${staff.worker_name} on ${day.momentObj.format('dddd D MMM')}`}
                                  onClick={() => openQuickAdd(day.dateStr, staff.worker_id, staff.role)}
                                  sx={{
                                    opacity: 0,
                                    color: 'var(--ct-accent-strong)',
                                    bgcolor: 'var(--ct-tone-violet-bg)',
                                    transition: 'opacity 0.2s',
                                    '&:hover, &:focus-visible': { opacity: 1, bgcolor: 'primary.main', color: 'primary.contrastText' },
                                    width: 44,
                                    height: 44,
                                  }}
                                >
                                  <AddIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              )}
                            </Box>
                          ) : (
                            /* Assigned Shift Cards */
                            <Stack spacing={0.8}>
                              {dayShifts.map((shift) => {
                                const roleStyle = getRoleStyle(shift.role);
                                const timeStr = `${(shift.start_time || '').slice(0, 5)} - ${(shift.end_time || '').slice(0, 5)}`;

                                const editable = canEditSlot(shift.slot_id);
                                const actionContext = `${staff.worker_name}, ${day.momentObj.format('dddd D MMM')}, ${timeStr}`;

                                return (
                                  <Paper
                                    key={shift.assignment_id || shift.slot_id}
                                    draggable={editable}
                                    onDragStart={(e) =>
                                      handleDragStart(e, {
                                        slotId: shift.slot_id,
                                        assignmentId: shift.assignment_id,
                                        sourceDate: shift.date,
                                        sourceWorkerId: staff.worker_id,
                                        role: shift.role,
                                      })
                                    }
                                    elevation={0}
                                    sx={{
                                      p: 1,
                                      borderRadius: '8px',
                                      border: '1px solid var(--ct-border-color)',
                                      borderLeft: `4px solid ${roleStyle.border}`,
                                      bgcolor: 'var(--ct-surface-bg)',
                                      boxShadow: '0 2px 6px rgba(6, 33, 74, 0.04)',
                                      cursor: editable ? 'grab' : 'default',
                                      transition: 'all 0.15s ease',
                                      ...(editable && {
                                  '&:hover': {
                                          boxShadow: '0 4px 12px rgba(6, 33, 74, 0.08)',
                                          borderColor: 'var(--ct-accent-strong)',
                                        },
                                      }),
                                    }}
                                  >
                                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                                      <Chip
                                        label={shift.role}
                                        size="small"
                                        sx={{
                                          height: 16,
                                          fontSize: 9,
                                          fontWeight: 800,
                                          bgcolor: roleStyle.bg,
                                          color: roleStyle.text,
                                        }}
                                      />

                                      {editable && (
                                        <IconButton
                                          size="small"
                                          aria-label={`Shift actions: ${actionContext}`}
                                          aria-haspopup="menu"
                                          onClick={(e) =>
                                            handleOpenMenu(e, {
                                              slotId: shift.slot_id,
                                              assignmentId: shift.assignment_id,
                                              date: shift.date,
                                              workerId: staff.worker_id,
                                              workerName: staff.worker_name,
                                              role: shift.role,
                                              startTime: shift.start_time,
                                              endTime: shift.end_time,
                                            })
                                          }
                                          sx={{ p: 0.5, color: 'var(--ct-text-secondary)' }}
                                        >
                                          <MoreVertIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                      )}
                                    </Stack>

                                    <Typography
                                      variant="caption"
                                      sx={{
                                        display: 'block',
                                        fontWeight: 700,
                                        color: 'var(--ct-text-primary)',
                                        fontSize: 11,
                                        mt: 0.5,
                                      }}
                                    >
                                      {timeStr}
                                    </Typography>
                                    <PlannedBreakSummary value={shift.planned_breaks} legacyUnpaidMinutes={shift.planned_break_minutes} />

                                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0.25 }}>
                                      <Typography variant="caption" sx={{ fontSize: 11, color: 'var(--ct-text-secondary)', fontWeight: 600 }}>
                                        {shift.hours.toFixed(1)} hrs
                                      </Typography>

                                      {editable ? (
                                        <Tooltip title="Drag to move or reassign">
                                          <DragIndicatorIcon sx={{ fontSize: 14, color: 'var(--ct-text-muted)' }} />
                                        </Tooltip>
                                      ) : !isPublished && (
                                        <Typography variant="caption" sx={{ fontSize: 11, fontWeight: 700, color: 'var(--ct-text-secondary)', textAlign: 'right' }}>
                                          View only
                                        </Typography>
                                      )}
                                    </Stack>
                                  </Paper>
                                );
                              })}
                            </Stack>
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                  </React.Fragment>
                );
              })
            )}

            {/* ============================================================= */}
            {/* Row N+1: Summary Footer Row (Daily Totals) */}
            {/* ============================================================= */}
            <TableRow sx={{ bgcolor: 'var(--ct-elevated-bg)', borderTop: '2px solid var(--ct-border-color)' }}>
              <TableCell
                sx={{
                  position: 'sticky',
                  left: 0,
                  zIndex: 2,
                  bgcolor: 'var(--ct-elevated-bg)',
                  fontWeight: 800,
                  fontFamily: 'var(--ct-font-display)',
                  color: 'var(--ct-text-primary)',
                  borderRight: '2px solid var(--ct-border-color)',
                  py: 1.5,
                  px: 2,
                  fontSize: 13,
                }}
              >
                Daily Scheduled Hours
              </TableCell>

              {weekDays.map((day) => (
                <TableCell key={day.dateStr} align="center" sx={{ py: 1.5, borderRight: '1px solid var(--ct-border-color)' }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'var(--ct-text-primary)', fontSize: 12 }}>
                    {(dailyTotalHours[day.dateStr] || 0).toFixed(1)} hrs
                  </Typography>
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>

      {/* =================================================================== */}
      {/* DROPDOWN MENU: Reassign / Move / Delete Options */}
      {/* =================================================================== */}
      <Menu anchorEl={menuAnchorEl} open={Boolean(menuAnchorEl)} onClose={handleCloseMenu} elevation={4}>
        <MenuItem onClick={openBreakEditor}><ListItemText primary="Edit planned breaks..." secondary="Paid 10 min or unpaid 30 min with a scheduled start" /></MenuItem>
        <MenuItem onClick={openReassignDialog}>
          <ListItemIcon>
            <SwapHorizIcon fontSize="small" sx={{ color: 'var(--ct-accent-strong)' }} />
          </ListItemIcon>
          <ListItemText primary="Reassign Team Member..." secondary="Change worker or unassign" />
        </MenuItem>

        <MenuItem onClick={openMoveDayDialog}>
          <ListItemIcon>
            <CalendarMonthIcon fontSize="small" sx={{ color: 'var(--ct-tone-blue-fg)' }} />
          </ListItemIcon>
          <ListItemText primary="Move to Another Day..." secondary="Change scheduled weekday" />
        </MenuItem>

        <Divider />

        <MenuItem onClick={handleDeleteActiveShift} sx={{ color: 'var(--ct-status-red-fg)' }}>
          <ListItemIcon>
            <DeleteOutlineIcon fontSize="small" sx={{ color: 'var(--ct-status-red-fg)' }} />
          </ListItemIcon>
          <ListItemText primary="Delete Shift" />
        </MenuItem>
      </Menu>

      {/* =================================================================== */}
      {/* MODAL 1: Select / Drop Option to Staff (WCAG 2.2 AA Alternative) */}
      {/* =================================================================== */}
      <Dialog data-ct-tokens="" open={reassignModalOpen} onClose={() => setReassignModalOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700, fontFamily: 'var(--ct-font-display)', color: 'var(--ct-text-primary)' }}>
          Reassign Shift
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: 'var(--ct-text-secondary)', mb: 2 }}>
            Select the team member who will work this shift, or move it to open shifts.
          </Typography>

          <FormControl fullWidth size="small">
            <InputLabel>Assigned Team Member</InputLabel>
            <Select
              value={targetWorkerId}
              label="Assigned Team Member"
              onChange={(e) => setTargetWorkerId(e.target.value as any)}
            >
              <MenuItem value="">
                <em>Unassigned (Move to Open Shifts)</em>
              </MenuItem>
              {staffViewData.map((staff) => (
                <MenuItem key={staff.worker_id} value={staff.worker_id}>
                  {staff.worker_name} ({staff.role || 'Staff'}) — {staff.total_hours.toFixed(1)}h
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setReassignModalOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleConfirmReassign}
            disabled={isActionLoading}
            sx={{ bgcolor: 'primary.main', '&:hover': { bgcolor: 'primary.dark' } }}
          >
            {isActionLoading ? <CircularProgress size={20} color="inherit" /> : 'Confirm Reassignment'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* =================================================================== */}
      {/* MODAL 2: Move Shift to Another Day */}
      {/* =================================================================== */}
      <Dialog data-ct-tokens="" open={moveDayModalOpen} onClose={() => setMoveDayModalOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700, fontFamily: 'var(--ct-font-display)', color: 'var(--ct-text-primary)' }}>
          Move Shift to Day
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: 'var(--ct-text-secondary)', mb: 2 }}>
            Choose which day of the week to reschedule this shift to:
          </Typography>

          <FormControl fullWidth size="small">
            <InputLabel>Target Day</InputLabel>
            <Select
              value={targetDayDate}
              label="Target Day"
              onChange={(e) => setTargetDayDate(e.target.value)}
            >
              {weekDays.map((day) => (
                <MenuItem key={day.dateStr} value={day.dateStr}>
                  {day.dayShort} • {day.dayMonth} {day.isToday ? '(Today)' : ''}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setMoveDayModalOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleConfirmMoveDay}
            disabled={isActionLoading || !targetDayDate}
            sx={{ bgcolor: 'primary.main', '&:hover': { bgcolor: 'primary.dark' } }}
          >
            {isActionLoading ? <CircularProgress size={20} color="inherit" /> : 'Move Shift'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* =================================================================== */}
      {/* MODAL 3: Quick Add Shift (Click on Empty Cell) */}
      {/* =================================================================== */}
      <Dialog data-ct-tokens="" open={quickAddModalOpen} onClose={() => setQuickAddModalOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700, fontFamily: 'var(--ct-font-display)', color: 'var(--ct-text-primary)' }}>
          Quick Add Shift
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Date"
              type="date"
              size="small"
              value={quickAddDate}
              onChange={(e) => setQuickAddDate(e.target.value)}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />

            <FormControl fullWidth size="small">
              <InputLabel>Team Member</InputLabel>
              <Select
                value={quickAddWorkerId}
                label="Team Member"
                onChange={(e) => setQuickAddWorkerId(e.target.value as any)}
              >
                <MenuItem value="">
                  <em>Leave Unassigned (Open Shift)</em>
                </MenuItem>
                {staffViewData.map((staff) => (
                  <MenuItem key={staff.worker_id} value={staff.worker_id}>
                    {staff.worker_name} ({staff.role})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl fullWidth size="small">
              <InputLabel>Role Needed</InputLabel>
              <Select
                value={quickAddRole}
                label="Role Needed"
                onChange={(e) => setQuickAddRole(e.target.value)}
              >
                <MenuItem value="PHARMACIST">Pharmacist</MenuItem>
                <MenuItem value="INTERN">Intern</MenuItem>
                <MenuItem value="TECHNICIAN">Technician</MenuItem>
                <MenuItem value="ASSISTANT">Assistant</MenuItem>
              </Select>
            </FormControl>

            <Stack direction="row" spacing={2}>
              <TextField
                label="Start Time"
                type="time"
                size="small"
                value={quickAddStartTime}
                onChange={(e) => setQuickAddStartTime(e.target.value)}
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
              <TextField
                label="End Time"
                type="time"
                size="small"
                value={quickAddEndTime}
                onChange={(e) => setQuickAddEndTime(e.target.value)}
                InputLabelProps={{ shrink: true }}
                fullWidth
              />
            </Stack>
            <PlannedBreakEditor value={quickAddBreaks} onChange={setQuickAddBreaks} disabled={isActionLoading} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setQuickAddModalOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={executeQuickAddShift}
            disabled={isActionLoading}
            sx={{ bgcolor: 'primary.main', '&:hover': { bgcolor: 'primary.dark' } }}
          >
            {isActionLoading ? <CircularProgress size={20} color="inherit" /> : 'Create Shift'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog data-ct-tokens="" open={breakEditorOpen} onClose={() => !isActionLoading && setBreakEditorOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Planned breaks</DialogTitle><DialogContent>
          <PlannedBreakEditor value={breakEditPlan} onChange={value => { setBreakEditPlan(value); setBreakEditDirty(true); }} legacyUnpaidMinutes={breakEditLegacy} disabled={isActionLoading} />
        </DialogContent><DialogActions><Button disabled={isActionLoading} onClick={()=>setBreakEditorOpen(false)}>Cancel</Button>
          <Button disabled={isActionLoading || !breakEditDirty || breakEditPlan.some(row=>!row.startTime)} onClick={()=>void saveBreakPlan()}>Save planned breaks</Button></DialogActions>
      </Dialog>
      {/* Snackbar Feedback */}
      {feedback && (
        <Snackbar
          open={Boolean(feedback)}
          autoHideDuration={4000}
          onClose={() => setFeedback(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert severity={feedback.type} onClose={() => setFeedback(null)} sx={{ borderRadius: '8px' }}>
            {feedback.text}
          </Alert>
        </Snackbar>
      )}
    </Box>
  );
}
