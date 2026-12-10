import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  Card,
  Chip,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import TodayIcon from '@mui/icons-material/Today';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AddIcon from '@mui/icons-material/Add';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import StorefrontIcon from '@mui/icons-material/Storefront';
import moment from 'moment';
import { formatAttendanceMinutes } from '@chemisttasker/shared-core';
import { BRAND_COLORS, BRAND_FONTS } from '../../constants/brandTheme';
import { type CalendarEventItem, type DayOperatingHours, type HorizontalCalendarGridProps, formatMinutesToTime, getPharmacyDayHours, getRoleTheme } from './HorizontalCalendarGrid.model';
export type { CalendarEventItem, HorizontalCalendarGridProps, DayOperatingHours } from './HorizontalCalendarGrid.model';
export { parseTimeToMinutes, formatMinutesToTime, getPharmacyDayHours } from './HorizontalCalendarGrid.model';

export default function HorizontalCalendarGrid({
  events,
  currentDate,
  onNavigate,
  onSelectSlot,
  onSelectEvent,
  onDuplicateShift,
  roleFilters = [],
  pharmacy,
}: HorizontalCalendarGridProps) {
  // Compute operating hours for all 7 days and week restricted range
  const weekOperatingHours = useMemo(() => {
    const dayHoursMap: Record<string, DayOperatingHours> = {};
    const openMinsList: number[] = [];
    const closeMinsList: number[] = [];

    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((dayShort) => {
      const hours = getPharmacyDayHours(pharmacy, dayShort);
      dayHoursMap[dayShort] = hours;
      if (!hours.isClosed) {
        if (hours.openMinutes != null) openMinsList.push(hours.openMinutes);
        if (hours.closeMinutes != null) closeMinsList.push(hours.closeMinutes);
      }
    });

    // Default if no configured hours: 08:00 (480m) to 19:00 (1140m)
    const earliestOpenMin = openMinsList.length > 0 ? Math.min(...openMinsList) : 8 * 60;
    const latestCloseMin = closeMinsList.length > 0 ? Math.max(...closeMinsList) : 19 * 60;

    // Restricted hours rule: 1 hour before opening, +1 hour after closing
    let calculatedMinHour = Math.max(0, Math.floor((earliestOpenMin - 60) / 60));
    let calculatedMaxHour = Math.min(24, Math.ceil((latestCloseMin + 60) / 60));

    // Dynamic safety check: Ensure all scheduled shifts in this week are within visible bounds
    events.forEach((ev) => {
      const evStart = moment(ev.start);
      const evEnd = moment(ev.end);
      const startH = evStart.hours();
      let endH = evEnd.hours() + (evEnd.minutes() > 0 ? 1 : 0);
      if (endH <= startH) endH = 24;

      calculatedMinHour = Math.min(calculatedMinHour, Math.max(0, startH));
      calculatedMaxHour = Math.max(calculatedMaxHour, Math.min(24, endH));
    });

    // Guarantee a comfortable grid width (at least 8 hours range)
    if (calculatedMaxHour - calculatedMinHour < 8) {
      calculatedMaxHour = Math.min(24, calculatedMinHour + 8);
    }

    return {
      dayHoursMap,
      earliestOpenMin,
      latestCloseMin,
      restrictedMinHour: calculatedMinHour,
      restrictedMaxHour: calculatedMaxHour,
    };
  }, [pharmacy, events]);

  // View options: 'STORE_HOURS' (Restricted to Open -1h to Close +1h) or 'FULL' (24 hours)
  const [timeRangeMode, setTimeRangeMode] = useState<'STORE_HOURS' | 'FULL'>('STORE_HOURS');

  const minHour = timeRangeMode === 'STORE_HOURS' ? weekOperatingHours.restrictedMinHour : 0;
  const maxHour = timeRangeMode === 'STORE_HOURS' ? weekOperatingHours.restrictedMaxHour : 24;
  const totalHours = maxHour - minHour;
  const minMinutes = minHour * 60;
  const maxMinutes = maxHour * 60;
  const totalMinutes = totalHours * 60;

  // Drag-to-select shift time range state
  const [dragSelection, setDragSelection] = useState<{
    dayStr: string;
    startMin: number;
    currentMin: number;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    dayStr: string;
    startMin: number;
    currentMin: number;
    trackElem: HTMLDivElement | null;
  }>({
    active: false,
    dayStr: '',
    startMin: 0,
    currentMin: 0,
    trackElem: null,
  });

  // Global mouse move and up listeners for fluid drag-selection
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragRef.current.active || !dragRef.current.trackElem) return;
      const rect = dragRef.current.trackElem.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const ratio = Math.max(0, Math.min(1, clickX / rect.width));
      const rawMin = minMinutes + ratio * totalMinutes;
      // Snap to 15 minute increments
      const snappedMin = Math.max(minMinutes, Math.min(maxMinutes, Math.round(rawMin / 15) * 15));

      dragRef.current.currentMin = snappedMin;
      setDragSelection((prev) => (prev ? { ...prev, currentMin: snappedMin } : null));
    };

    const handleMouseUp = () => {
      if (!dragRef.current.active) return;
      const { dayStr, startMin, currentMin } = dragRef.current;
      dragRef.current.active = false;
      dragRef.current.trackElem = null;
      setDragSelection(null);

      const fromMin = Math.min(startMin, currentMin);
      let toMin = Math.max(startMin, currentMin);

      // If user clicked without dragging (or dragged < 30 mins), default to 8-hour shift or up to maxMinutes
      if (toMin - fromMin < 30) {
        toMin = Math.min(maxMinutes, fromMin + 8 * 60);
      }

      const startDate = moment(dayStr)
        .startOf('day')
        .add(fromMin, 'minutes')
        .toDate();
      const endDate = moment(dayStr)
        .startOf('day')
        .add(toMin, 'minutes')
        .toDate();

      onSelectSlot({ start: startDate, end: endDate });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [minMinutes, maxMinutes, totalMinutes, onSelectSlot]);

  // Monday of the current week
  const weekStart = useMemo(() => moment(currentDate).startOf('isoWeek'), [currentDate]);
  const weekEnd = useMemo(() => moment(currentDate).endOf('isoWeek'), [currentDate]);

  // Array of 7 days: Monday .. Sunday
  const days = useMemo(() => {
    const list = [];
    for (let i = 0; i < 7; i++) {
      const d = moment(weekStart).add(i, 'days');
      list.push({
        date: d.toDate(),
        dateStr: d.format('YYYY-MM-DD'),
        dayName: d.format('dddd'),
        dayShort: d.format('ddd'),
        dateFormatted: d.format('D MMM'),
        isToday: d.isSame(moment(), 'day'),
      });
    }
    return list;
  }, [weekStart]);

  // Generate hour tick labels
  const hourTicks = useMemo(() => {
    const ticks = [];
    for (let h = minHour; h < maxHour; h++) {
      ticks.push({
        hour: h,
        label: `${String(h).padStart(2, '0')}:00`,
        percent: ((h - minHour) / totalHours) * 100,
      });
    }
    return ticks;
  }, [minHour, maxHour, totalHours]);

  // Group events by day and compute non-overlapping lanes
  const dayLanesMap = useMemo(() => {
    const map: Record<
      string,
      Array<{
        event: CalendarEventItem;
        lane: number;
        leftPct: number;
        widthPct: number;
        startTimeStr: string;
        endTimeStr: string;
        durationHours: number;
        role: string;
        isLeave: boolean;
        isCover: boolean;
        isOpen: boolean;
        workerName: string;
      }>
    > = {};

    days.forEach((d) => {
      map[d.dateStr] = [];
    });

    // Filter events belonging to this week
    events.forEach((ev) => {
      const evStart = moment(ev.start);
      const evEnd = moment(ev.end);
      const dateKey = evStart.format('YYYY-MM-DD');

      if (!map[dateKey]) return;

      const res = ev.resource || {};
      const role = (res.shiftDetail?.roleNeeded || res.role || '').toUpperCase();

      // Check role filters
      if (
        roleFilters.length > 0 &&
        !roleFilters.includes('ALL') &&
        !roleFilters.includes(role)
      ) {
        return;
      }

      const startMin = evStart.hours() * 60 + evStart.minutes();
      let endMin = evEnd.hours() * 60 + evEnd.minutes();
      if (endMin <= startMin) {
        endMin = 24 * 60; // clamps to midnight
      }

      // Clip to grid view range
      const clampedStart = Math.max(minMinutes, Math.min(maxMinutes, startMin));
      const clampedEnd = Math.max(minMinutes, Math.min(maxMinutes, endMin));

      if (clampedEnd <= clampedStart) return;

      const leftPct = ((clampedStart - minMinutes) / totalMinutes) * 100;
      const widthPct = Math.max(2, ((clampedEnd - clampedStart) / totalMinutes) * 100);

      const durationHours = Math.round(((endMin - startMin) / 60) * 10) / 10;
      const isLeave = Boolean(res.leaveRequest);
      const isCover = Boolean(res.isCoverRequest);
      const isOpen = Boolean(res.isOpenShift);
      const workerName = res.userDetail?.firstName
        ? `${res.userDetail.firstName} ${res.userDetail.lastName || ''}`.trim()
        : res.originalRequest?.requesterName || res.requesterName || (isOpen ? 'Open Shift' : (ev.title || 'Unassigned'));

      map[dateKey].push({
        event: ev,
        lane: 0, // computed below
        leftPct,
        widthPct,
        startTimeStr: evStart.format('HH:mm'),
        endTimeStr: evEnd.format('HH:mm'),
        durationHours,
        role,
        isLeave,
        isCover,
        isOpen,
        workerName,
      });
    });

    // For each day, assign lane index using greedy interval scheduling
    Object.keys(map).forEach((dateKey) => {
      const items = map[dateKey];
      // Sort by start time then duration
      items.sort((a, b) => a.leftPct - b.leftPct || b.widthPct - a.widthPct);

      const laneEnds: number[] = []; // tracks right edge % of each lane
      items.forEach((item) => {
        let assignedLane = -1;
        for (let l = 0; l < laneEnds.length; l++) {
          if (item.leftPct >= laneEnds[l] - 0.2) {
            assignedLane = l;
            laneEnds[l] = item.leftPct + item.widthPct;
            break;
          }
        }
        if (assignedLane === -1) {
          assignedLane = laneEnds.length;
          laneEnds.push(item.leftPct + item.widthPct);
        }
        item.lane = assignedLane;
      });
    });

    return map;
  }, [events, days, roleFilters, minMinutes, maxMinutes, totalMinutes]);

  // Summary statistics
  const weeklyStats = useMemo(() => {
    let totalShifts = 0;
    let totalHours = 0;
    let openShifts = 0;

    Object.values(dayLanesMap).forEach((list) => {
      list.forEach((item) => {
        totalShifts += 1;
        totalHours += item.durationHours;
        if (item.isOpen) openShifts += 1;
      });
    });

    return {
      totalShifts,
      totalHours: Math.round(totalHours * 10) / 10,
      openShifts,
    };
  }, [dayLanesMap]);

  // Timeline track mouse down handler for drag-to-select
  const handleTrackMouseDown = (
    e: React.MouseEvent<HTMLDivElement>,
    dayDateStr: string
  ) => {
    if (e.button !== 0) return; // Only primary mouse button

    // If click was on a shift card or its children, ignore track click
    if ((e.target as HTMLElement).closest('.roster-shift-card')) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const rawMinutes = minMinutes + ratio * totalMinutes;
    // Snap to 15-minute intervals
    const snappedMinutes = Math.round(rawMinutes / 15) * 15;

    dragRef.current = {
      active: true,
      dayStr: dayDateStr,
      startMin: snappedMinutes,
      currentMin: snappedMinutes,
      trackElem: e.currentTarget,
    };

    setDragSelection({
      dayStr: dayDateStr,
      startMin: snappedMinutes,
      currentMin: snappedMinutes,
    });
  };

  // Week navigation
  const handlePrevWeek = () => {
    onNavigate(moment(currentDate).subtract(1, 'week').toDate());
  };

  const handleNextWeek = () => {
    onNavigate(moment(currentDate).add(1, 'week').toDate());
  };

  const handleToday = () => {
    onNavigate(new Date());
  };

  return (
    <Card
      component="section"
      aria-label="Horizontal roster calendar"
      data-ct-tokens=""
      elevation={0}
      sx={{
        borderRadius: '16px',
        border: `1px solid var(--ct-border-color)`,
        boxShadow: 'none',
        overflow: 'hidden',
        bgcolor: 'var(--ct-surface-bg)',
        mb: 3,
      }}
    >
      {/* =================================================================== */}
      {/* 1. TOP TOOLBAR: Navigation & Summary Indicators                     */}
      {/* =================================================================== */}
      <Box
        sx={{
          p: 2,
          borderBottom: `1px solid var(--ct-border-color)`,
          bgcolor: 'var(--ct-elevated-bg)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        {/* Left: Navigation Controls & Date Range */}
        <Stack direction="row" gap={1.25} alignItems="center" flexWrap="wrap">
          <ButtonGroup aria-label="Calendar week navigation" size="small" variant="outlined" sx={{
            bgcolor: 'var(--ct-surface-bg)', borderRadius: '10px',
            '& .MuiButtonBase-root': { minHeight: 44 },
          }}>
            <Tooltip title="Previous Week">
              <IconButton size="small" aria-label="Previous calendar week" onClick={handlePrevWeek} sx={{ width: 44, color: 'var(--ct-text-primary)' }}>
                <ChevronLeftIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Button
              onClick={handleToday}
              startIcon={<TodayIcon fontSize="small" />}
              sx={{
                fontWeight: 600,
                fontSize: 12,
                color: 'var(--ct-text-primary)',
                borderColor: 'var(--ct-border-color)',
                textTransform: 'none',
                px: 1.5,
              }}
            >
              Today
            </Button>
            <Tooltip title="Next Week">
              <IconButton size="small" aria-label="Next calendar week" onClick={handleNextWeek} sx={{ width: 44, color: 'var(--ct-text-primary)' }}>
                <ChevronRightIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </ButtonGroup>

          {/* Date Range Badge */}
          <Typography
            variant="h6"
            sx={{
              fontFamily: BRAND_FONTS.heading,
              fontWeight: 700,
              fontSize: { xs: 15, sm: 17 },
              color: 'var(--ct-text-primary)',
              letterSpacing: '-0.01em',
            }}
          >
            {weekStart.format('D MMM')} – {weekEnd.format('D MMM YYYY')}
          </Typography>
        </Stack>

        {/* Center: Weekly KPI Pills */}
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <Chip
            size="small"
            icon={<AccessTimeIcon sx={{ fontSize: 14 }} />}
            label={`${weeklyStats.totalHours} Total Hours`}
            sx={{
              bgcolor: 'var(--ct-tone-violet-bg)',
              color: 'var(--ct-accent-strong)',
              fontWeight: 700,
              fontSize: 12,
              borderRadius: '8px',
            }}
          />
          <Chip
            size="small"
            label={`${weeklyStats.totalShifts} Shifts`}
            sx={{
              bgcolor: 'var(--ct-surface-bg)',
              border: `1px solid var(--ct-border-color)`,
              color: 'var(--ct-text-primary)',
              fontWeight: 600,
              fontSize: 12,
              borderRadius: '8px',
            }}
          />
          {weeklyStats.openShifts > 0 && (
            <Chip
              size="small"
              icon={<WarningAmberIcon sx={{ fontSize: 14, color: 'var(--ct-status-amber-fg)' }} />}
              label={`${weeklyStats.openShifts} Open`}
              sx={{
                bgcolor: 'var(--ct-status-amber-bg)',
                color: 'var(--ct-status-amber-fg)',
                fontWeight: 700,
                fontSize: 12,
                borderRadius: '8px',
              }}
            />
          )}
        </Stack>

        {/* Right: Time Range Mode Switcher */}
        <ButtonGroup
          aria-label="Calendar time range"
          size="small"
          variant="text"
          sx={{
            bgcolor: 'var(--ct-subtle-bg)',
            border: '1px solid var(--ct-border-color)',
            borderRadius: '12px',
            p: 0.5,
            gap: 0.5,
            maxWidth: '100%',
            flexWrap: 'wrap',
            '& .MuiButton-root': {
              fontSize: 12,
              fontWeight: 650,
              px: 1.25,
              minHeight: 44,
              flex: '1 1 auto',
              border: 0,
              borderRadius: '9px',
              color: 'var(--ct-text-primary)',
              '&:hover': { bgcolor: 'var(--ct-hover-bg)' },
              '&[aria-pressed="true"]': { color: 'var(--ct-tone-violet-fg)', bgcolor: 'var(--ct-tone-violet-bg)' },
            },
          }}
        >
          <Button
            aria-pressed={timeRangeMode === 'STORE_HOURS'}
            onClick={() => setTimeRangeMode('STORE_HOURS')}
            startIcon={<StorefrontIcon sx={{ fontSize: 14 }} />}
          >
            Around store hours ({String(weekOperatingHours.restrictedMinHour).padStart(2, '0')}:00 – {String(weekOperatingHours.restrictedMaxHour).padStart(2, '0')}:00)
          </Button>
          <Button aria-pressed={timeRangeMode === 'FULL'} onClick={() => setTimeRangeMode('FULL')}
          >
            Full 24 hours
          </Button>
        </ButtonGroup>
      </Box>

      {/* =================================================================== */}
      {/* 2. HORIZONTAL TIMELINE GRID TABLE                                  */}
      {/* =================================================================== */}
      <Box
        role="region"
        aria-label="Scrollable roster timeline"
        tabIndex={0}
        sx={{
          width: '100%',
          '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 },
          overflowX: 'auto',
          minWidth: 0,
          position: 'relative',
        }}
      >
        <Box sx={{ minWidth: 1050, width: '100%' }}>
          {/* HEADER ROW: Day Column (left) + Hour Ruler (right) */}
          <Box
            sx={{
              display: 'flex',
              borderBottom: `2px solid var(--ct-border-color)`,
              bgcolor: 'var(--ct-elevated-bg)',
              position: 'sticky',
              top: 0,
              zIndex: 5,
            }}
          >
            {/* Sticky Day Column Header */}
            <Box
              sx={{
                width: { xs: 138, sm: 190 },
                minWidth: { xs: 138, sm: 190 },
                p: 1.5,
                borderRight: `2px solid var(--ct-border-color)`,
                fontWeight: 700,
                fontSize: 12,
                fontFamily: BRAND_FONTS.heading,
                color: 'var(--ct-text-primary)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                bgcolor: 'var(--ct-elevated-bg)',
                position: 'sticky',
                left: 0,
                zIndex: 6,
              }}
            >
              Day / Date
            </Box>

            {/* Timeline Hour Ticks */}
            <Box
              sx={{
                flex: 1,
                position: 'relative',
                height: 42,
                display: 'flex',
              }}
            >
              {hourTicks.map((tick, idx) => (
                <Box
                  key={tick.hour}
                  sx={{
                    flex: 1,
                    position: 'relative',
                    borderRight:
                      idx === hourTicks.length - 1
                        ? 'none'
                        : '1px solid var(--ct-border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    pl: 0.75,
                  }}
                >
                  <Typography
                    variant="caption"
                    sx={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: 'var(--ct-text-secondary)',
                      fontFamily: BRAND_FONTS.body,
                    }}
                  >
                    {tick.label}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>

          {/* =============================================================== */}
          {/* 3. 7 DAY ROWS (VERTICAL)                                        */}
          {/* =============================================================== */}
          {days.map((day) => {
            const laneItems = dayLanesMap[day.dateStr] || [];
            // Maximum lanes required for this day
            const maxLanes =
              laneItems.length > 0 ? Math.max(...laneItems.map((i) => i.lane)) + 1 : 0;
            const rowHeight = Math.max(76, maxLanes * 60 + 16);

            // Daily sum of hours
            const dayTotalHours = laneItems.reduce(
              (acc, curr) => acc + curr.durationHours,
              0
            );

            return (
              <Box
                key={day.dateStr}
                sx={{
                  display: 'flex',
                  borderBottom: `1px solid var(--ct-border-color)`,
                  bgcolor: day.isToday ? 'var(--ct-subtle-bg)' : 'var(--ct-surface-bg)',
                  transition: 'background-color 0.15s ease',
                  '&:hover': {
                    bgcolor: day.isToday
                      ? 'var(--ct-tone-violet-bg)'
                      : 'var(--ct-hover-bg)',
                  },
                }}
              >
                {/* 3.1 Pinned Day Header Column */}
                <Box
                  sx={{
                    width: { xs: 138, sm: 190 },
                    minWidth: { xs: 138, sm: 190 },
                    p: 1.5,
                    borderRight: `2px solid var(--ct-border-color)`,
                    bgcolor: day.isToday ? 'color-mix(in srgb, var(--ct-tone-violet-fg) 10%, var(--ct-surface-bg))' : 'var(--ct-surface-bg)',
                    position: 'sticky',
                    left: 0,
                    zIndex: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    boxShadow: '2px 0 8px rgba(6, 33, 74, 0.03)',
                  }}
                >
                  <Stack direction="row" gap={{ xs: 0.5, sm: 1 }} flexWrap="wrap" alignItems="center" sx={{ mb: 0.5 }}>
                    <Typography
                      variant="subtitle2"
                      sx={{
                        fontWeight: 700,
                        fontSize: 14,
                        fontFamily: BRAND_FONTS.heading,
                        color: day.isToday ? 'var(--ct-accent-strong)' : 'var(--ct-text-primary)',
                      }}
                    >
                      {day.dayShort}
                    </Typography>

                    <Typography
                      variant="body2"
                      sx={{
                        fontWeight: 600,
                        fontSize: 12,
                        color: 'var(--ct-text-secondary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {day.dateFormatted}
                    </Typography>

                    {day.isToday && (
                      <Chip
                        label="Today"
                        size="small"
                        sx={{
                          height: 18,
                          fontSize: 10,
                          fontWeight: 700,
                          bgcolor: 'primary.main',
                          color: 'primary.contrastText',
                          borderRadius: '4px',
                        }}
                      />
                    )}
                  </Stack>

                  <Stack direction="row" spacing={0.75} alignItems="center">
                    <Typography
                      variant="caption"
                      sx={{
                        fontSize: 11,
                        color: 'var(--ct-text-secondary)',
                        fontWeight: 500,
                      }}
                    >
                      {laneItems.length} {laneItems.length === 1 ? 'shift' : 'shifts'}
                    </Typography>
                    {dayTotalHours > 0 && (
                      <>
                        <Typography variant="caption" sx={{ color: 'var(--ct-text-muted)' }}>
                          •
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: 'var(--ct-text-primary)',
                          }}
                        >
                          {Math.round(dayTotalHours * 10) / 10}h
                        </Typography>
                      </>
                    )}
                  </Stack>

                  {/* Day Operating Hours Badge */}
                  {(() => {
                    const dayHours = weekOperatingHours.dayHoursMap[day.dayShort];
                    if (!dayHours) return null;
                    return (
                      <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.5 }}>
                        <AccessTimeIcon sx={{ fontSize: 11, color: dayHours.isClosed ? 'var(--ct-status-red-fg)' : 'var(--ct-accent-strong)' }} />
                        <Typography
                          variant="caption"
                          sx={{
                            fontSize: 10,
                            fontWeight: 600,
                            color: dayHours.isClosed ? 'var(--ct-status-red-fg)' : 'var(--ct-text-secondary)',
                          }}
                        >
                          {dayHours.isClosed ? 'Closed' : `Open ${dayHours.openLabel} – ${dayHours.closeLabel}`}
                        </Typography>
                      </Stack>
                    );
                  })()}
                </Box>

                {/* 3.2 Horizontal Timeline Day Track */}
                <Box
                  onMouseDown={(e) => handleTrackMouseDown(e, day.dateStr)}
                  sx={{
                    flex: 1,
                    position: 'relative',
                    height: rowHeight,
                    cursor: 'crosshair',
                    overflow: 'hidden',
                    userSelect: 'none',
                  }}
                >
                  {/* Vertical Hour Grid Guidelines */}
                  <Box
                    sx={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      display: 'flex',
                      pointerEvents: 'none',
                    }}
                  >
                    {hourTicks.map((tick, idx) => (
                      <Box
                        key={tick.hour}
                        sx={{
                          flex: 1,
                          borderRight:
                            idx === hourTicks.length - 1
                              ? 'none'
                              : '1px solid var(--ct-border-color)',
                        }}
                      />
                    ))}
                  </Box>

                  {/* Pre-opening (-1h margin) shaded zone */}
                  {(() => {
                    const dayHours = weekOperatingHours.dayHoursMap[day.dayShort];
                    if (!dayHours || dayHours.isClosed || dayHours.openMinutes == null) return null;
                    if (dayHours.openMinutes <= minMinutes) return null;
                    const widthPct = Math.min(100, ((dayHours.openMinutes - minMinutes) / totalMinutes) * 100);
                    return (
                      <Box
                        sx={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: `${widthPct}%`,
                          bottom: 0,
                          bgcolor: 'var(--ct-hover-bg)',
                          borderRight: '1.5px dashed rgba(82, 34, 184, 0.35)',
                          pointerEvents: 'none',
                          zIndex: 1,
                          display: 'flex',
                          alignItems: 'flex-start',
                          p: 0.5,
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            fontSize: 9,
                            fontWeight: 600,
                            color: 'var(--ct-text-secondary)',
                            lineHeight: 1,
                          }}
                        >
                          Pre-open
                        </Typography>
                      </Box>
                    );
                  })()}

                  {/* Post-closing (+1h margin) shaded zone */}
                  {(() => {
                    const dayHours = weekOperatingHours.dayHoursMap[day.dayShort];
                    if (!dayHours || dayHours.isClosed || dayHours.closeMinutes == null) return null;
                    if (dayHours.closeMinutes >= maxMinutes) return null;
                    const leftPct = ((dayHours.closeMinutes - minMinutes) / totalMinutes) * 100;
                    const widthPct = Math.max(0, 100 - leftPct);
                    return (
                      <Box
                        sx={{
                          position: 'absolute',
                          top: 0,
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          bottom: 0,
                          bgcolor: 'var(--ct-hover-bg)',
                          borderLeft: '1.5px dashed rgba(82, 34, 184, 0.35)',
                          pointerEvents: 'none',
                          zIndex: 1,
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'flex-end',
                          p: 0.5,
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            fontSize: 9,
                            fontWeight: 600,
                            color: 'var(--ct-text-secondary)',
                            lineHeight: 1,
                          }}
                        >
                          Post-close
                        </Typography>
                      </Box>
                    );
                  })()}

                  {/* Drag Selection Marquee */}
                  {dragSelection && dragSelection.dayStr === day.dateStr && (
                    <Box
                      sx={{
                        position: 'absolute',
                        left: `${((Math.min(dragSelection.startMin, dragSelection.currentMin) - minMinutes) / totalMinutes) * 100}%`,
                        width: `${Math.max(1.5, (Math.abs(dragSelection.currentMin - dragSelection.startMin) / totalMinutes) * 100)}%`,
                        top: 4,
                        bottom: 4,
                        background: 'linear-gradient(135deg, rgba(82, 34, 184, 0.22) 0%, rgba(99, 102, 241, 0.22) 100%)',
                        border: `2px dashed ${BRAND_COLORS.purple}`,
                        borderRadius: '8px',
                        boxShadow: '0 4px 14px rgba(82, 34, 184, 0.25)',
                        pointerEvents: 'none',
                        zIndex: 25,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        px: 1,
                      }}
                    >
                      <Box
                        sx={{
                          bgcolor: 'primary.main',
                          color: 'primary.contrastText',
                          px: 1,
                          py: 0.25,
                          borderRadius: '4px',
                          fontSize: 11,
                          fontWeight: 700,
                          boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                          whiteSpace: 'nowrap',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.5,
                        }}
                      >
                        <AddIcon sx={{ fontSize: 13 }} />
                        {formatMinutesToTime(Math.min(dragSelection.startMin, dragSelection.currentMin))} –{' '}
                        {formatMinutesToTime(Math.max(dragSelection.startMin, dragSelection.currentMin))} (
                        {Math.round((Math.max(15, Math.abs(dragSelection.currentMin - dragSelection.startMin)) / 60) * 10) / 10}h)
                      </Box>
                    </Box>
                  )}

                  {/* Empty timeline guidance */}
                  {laneItems.length === 0 && !dragSelection && (
                    <Box
                      sx={{
                        position: 'absolute',
                        top: '50%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        pointerEvents: 'none',
                        // Sits above the shaded pre-open/post-close zones so their dashed edges never cut the text.
                        zIndex: 2,
                        px: 1,
                        borderRadius: 1,
                        bgcolor: day.isToday ? 'var(--ct-subtle-bg)' : 'var(--ct-surface-bg)',
                      }}
                    >
                      <AddIcon fontSize="small" sx={{ color: 'var(--ct-accent-strong)' }} />
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 600, color: 'var(--ct-text-secondary)' }}
                      >
                        Drag or click to schedule shift (e.g. 9:30 - 17:30)
                      </Typography>
                    </Box>
                  )}

                  {/* 3.3 Shift Blocks positioned along the horizontal timeline */}
                  {laneItems.map((item) => {
                    const styleTheme = getRoleTheme(item.role);

                    // Determine background & borders
                    let cardBg = styleTheme.bg;
                    let cardBorder = `1px solid ${styleTheme.border}`;
                    let cardTextColor = styleTheme.text;
                    let barColor = styleTheme.bar;

                    if (item.isOpen) {
                      cardBg = '#FFFBEB';
                      cardBorder = '1px dashed #F59E0B';
                      cardTextColor = '#92400E';
                      barColor = '#F59E0B';
                    } else if (item.isLeave) {
                      cardBg = '#F1F5F9';
                      cardBorder = '1px solid #CBD5E1';
                      cardTextColor = '#475569';
                      barColor = '#94A3B8';
                    } else if (item.isCover) {
                      cardBg = '#FDF2F8';
                      cardBorder = '1px solid #F472B6';
                      cardTextColor = '#BE185D';
                      barColor = '#D600C8';
                    }

                    const topPosition = item.lane * 58 + 8;
                    const workforce = item.event.resource?.workforceStatus;
                    const settlementLabel =
                      workforce?.settlementChannel === 'PAYROLL'
                        ? 'Payroll'
                        : workforce?.settlementChannel === 'TIMESHEET_ONLY'
                          ? 'Timesheet only'
                          : workforce?.settlementChannel === 'INVOICE'
                            ? 'Invoice'
                            : '';
                    const payLabel = [workforce?.payBasis, workforce?.awardClassification]
                      .filter(Boolean)
                      .map((value: string) => value.replaceAll('_', ' '))
                      .join(' · ');

                    return (
                      <Tooltip
                        key={item.event.id}
                        arrow
                        placement="top"
                        title={
                          <Box sx={{ p: 0.5 }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                              {item.workerName}
                            </Typography>
                            <Typography variant="caption" sx={{ display: 'block' }}>
                              Role: {item.role || 'Unspecified'}
                            </Typography>
                            <Typography variant="caption" sx={{ display: 'block' }}>
                              Time: {item.startTimeStr} – {item.endTimeStr} ({item.durationHours}h)
                            </Typography>
                            {settlementLabel && (
                              <Typography variant="caption" sx={{ display: 'block' }}>
                                Settlement: {settlementLabel}{workforce?.agreedRate ? ` · ${workforce.agreedRate}/hr` : ''}
                              </Typography>
                            )}
                            {payLabel && (
                              <Typography variant="caption" sx={{ display: 'block' }}>
                                Terms: {payLabel}
                              </Typography>
                            )}
                            {workforce?.timesheet && (
                              <Typography variant="caption" sx={{ display: 'block' }}>
                                Timesheet: {workforce.timesheet.status.replaceAll('_', ' ')} · worked {formatAttendanceMinutes(workforce.timesheet.workedMinutes)} · reviewed {formatAttendanceMinutes(workforce.timesheet.reviewedMinutes)}
                              </Typography>
                            )}
                            {workforce?.payrollActivationRequired && !workforce?.payrollReady && (
                              <Typography variant="caption" sx={{ color: '#FDE68A', display: 'block' }}>
                                Payroll setup still required
                              </Typography>
                            )}
                            {item.isLeave && (
                              <Typography variant="caption" sx={{ color: '#E2E8F0', display: 'block' }}>
                                Leave Request Attached
                              </Typography>
                            )}
                            {item.isCover && (
                              <Typography variant="caption" sx={{ color: '#FBCFE8', display: 'block' }}>
                                Cover Request Pending
                              </Typography>
                            )}
                            <Typography variant="caption" sx={{ color: 'var(--ct-text-muted)', display: 'block', mt: 0.5 }}>
                              Click to manage shift
                            </Typography>
                          </Box>
                        }
                      >
                        <Box
                          className="roster-shift-card"
                          role="button"
                          tabIndex={0}
                          aria-label={`${item.workerName}, ${item.role || 'shift'}, ${item.startTimeStr} to ${item.endTimeStr}. Manage shift`}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              event.stopPropagation();
                              onSelectEvent(item.event);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEvent(item.event);
                          }}
                          sx={{
                            position: 'absolute',
                            left: `${item.leftPct}%`,
                            width: `${item.widthPct}%`,
                            top: topPosition,
                            height: 50,
                            bgcolor: cardBg,
                            border: cardBorder,
                            borderRadius: '8px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            boxShadow: '0 2px 6px rgba(6, 33, 74, 0.06)',
                            overflow: 'hidden',
                            transition: 'all 0.15s ease-in-out',
                            zIndex: 2,
                            '&:hover': {
                              transform: 'translateY(-2px)',
                              boxShadow: '0 6px 16px rgba(6, 33, 74, 0.12)',
                              zIndex: 10,
                            },
                            '&:focus-visible': {
                              outline: '3px solid #008DDB',
                              outlineOffset: 2,
                              zIndex: 20,
                            },
                            '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover': { transform: 'none' } },
                          }}
                        >
                          {/* Left role accent bar */}
                          <Box
                            sx={{
                              width: 4,
                              alignSelf: 'stretch',
                              bgcolor: barColor,
                              flexShrink: 0,
                            }}
                          />

                          {/* Content Container */}
                          <Box
                            sx={{
                              p: 0.75,
                              flex: 1,
                              minWidth: 0,
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'center',
                            }}
                          >
                            <Stack
                              direction="row"
                              spacing={0.5}
                              alignItems="center"
                              sx={{ minWidth: 0, justifyContent: 'space-between' }}
                            >
                              <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
                                <Typography
                                  variant="caption"
                                  noWrap
                                  sx={{
                                    fontWeight: 700,
                                    fontSize: 12,
                                    color: BRAND_COLORS.navy,
                                    fontFamily: BRAND_FONTS.body,
                                    minWidth: 0,
                                  }}
                                >
                                  {item.workerName}
                                </Typography>

                                {item.role && (
                                  <Chip
                                    label={item.role.substring(0, 3)}
                                    size="small"
                                    sx={{
                                      height: 21,
                                      fontSize: 11,
                                      fontWeight: 700,
                                      bgcolor: 'white',
                                      color: cardTextColor,
                                      border: `1px solid ${styleTheme.border}`,
                                      borderRadius: '3px',
                                      px: 0.25,
                                    }}
                                  />
                                )}
                              </Stack>

                              {onDuplicateShift && (
                                <Tooltip title="Duplicate shift slot to another date">
                                  <IconButton
                                    size="small"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDuplicateShift(item.event);
                                    }}
                                    aria-label={'Duplicate shift for ' + item.workerName + ', ' + item.startTimeStr}
                                    sx={{
                                      p: 0.5,
                                      minWidth: 28,
                                      minHeight: 28,
                                      ml: 0.5,
                                      color: BRAND_COLORS.purple,
                                      bgcolor: 'white',
                                      border: `1px solid ${styleTheme.border}`,
                                      borderRadius: '4px',
                                      flexShrink: 0,
                                      '&:hover': {
                                        bgcolor: BRAND_COLORS.purpleLight,
                                      },
                                    }}
                                  >
                                    <ContentCopyIcon sx={{ fontSize: 11 }} />
                                  </IconButton>
                                </Tooltip>
                              )}
                            </Stack>

                            <Stack
                              direction="row"
                              spacing={0.5}
                              alignItems="center"
                              sx={{ mt: 0.25 }}
                            >
                              <Typography
                                variant="caption"
                                noWrap
                                sx={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: cardTextColor,
                                }}
                              >
                                {item.startTimeStr} - {item.endTimeStr}
                              </Typography>
                              <Typography
                                variant="caption"
                                sx={{
                                  fontSize: 10,
                                  color: BRAND_COLORS.body,
                                  fontWeight: 500,
                                }}
                              >
                                ({item.durationHours}h)
                              </Typography>
                              {settlementLabel && (
                                <Typography
                                  variant="caption"
                                  noWrap
                                  sx={{
                                    fontSize: 9,
                                    color: cardTextColor,
                                    fontWeight: 700,
                                    ml: 'auto',
                                  }}
                                >
                                  {settlementLabel}
                                </Typography>
                              )}
                            </Stack>
                          </Box>
                        </Box>
                      </Tooltip>
                    );
                  })}
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* =================================================================== */}
      {/* 4. FOOTER: Legend & Instructions                                   */}
      {/* =================================================================== */}
      <Box
        sx={{
          p: 1.5,
          borderTop: `1px solid var(--ct-border-color)`,
          bgcolor: 'var(--ct-elevated-bg)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: BRAND_COLORS.purple,
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Pharmacist
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: BRAND_COLORS.cyan,
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Intern
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: BRAND_COLORS.blue,
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Technician
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: '#F59E0B',
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Assistant
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: '#FFFBEB',
                border: '1px dashed #F59E0B',
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Open Shift
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '3px',
                bgcolor: '#F1F5F9',
                border: '1px solid #CBD5E1',
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>
              Leave
            </Typography>
          </Stack>
        </Stack>

        <Typography variant="caption" sx={{ color: 'var(--ct-text-secondary)' }}>
          Tip: Click any empty timeline cell to create a shift. Click an existing shift to edit or delete.
        </Typography>
      </Box>
    </Card>
  );
}
