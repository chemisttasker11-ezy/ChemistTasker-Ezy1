import { useState, useMemo, useCallback, useEffect, type SetStateAction } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { expandShiftDraftSlots, formatPharmacyWallMinute, isValidShiftPostingTimeRange, pharmacyPostingDate, shiftPostingDateWindow, splitPostableDates } from '@chemisttasker/shared-core';
import { type PharmacyOption, type SlotEntry, type SlotTime, type CalendarEvent, type CalendarViewOption,
  isValidDate, formatSlotTime, pharmacyHoursForDate } from './helpers';

dayjs.extend(utc);

const slotEntryKey = (slot: SlotEntry) => `${slot.date}-${slot.startTime}-${slot.endTime}-${slot.isRecurring}-${slot.recurringDays.join(',')}`;

interface TimetableOptions {
  selectedPharmacy: PharmacyOption | undefined;
  editingShiftId: string | null;
  protectPrivateDateEdits?: boolean;
  showSnackbar: (message: string, severity?: 'success' | 'error') => void;
}
/** Calendar presentation state and edit interactions; recurrence policy belongs to shared-core. */
export function useShiftTimetable({ selectedPharmacy, editingShiftId, protectPrivateDateEdits, showSnackbar }: TimetableOptions) {
  // --- Timetable State ---
  const [slots, setSlots] = useState<SlotEntry[]>([]);
  const [privateDateEdit, setPrivateDateEdit] = useState<{ original: SlotEntry; index: number } | null>(null);
  const [slotDate, setSlotDate] = useState<string>('');
  const [slotStartTime, setSlotStartTime] = useState<string>('09:00');
  const [slotEndTime, setSlotEndTime] = useState<string>('17:00');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringDays, setRecurringDays] = useState<number[]>([]);
  const [recurringEndDate, setRecurringEndDate] = useState('');
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [selectedDateTimes, setSelectedDateTimes] = useState<Record<string, { startTime: string; endTime: string }>>({});
  const [calendarView, setCalendarView] = useState<CalendarViewOption>('month');

  const [timetableError, setTimetableError] = useState('');
  // --- Calendar Control State ---
  const pharmacyZone = selectedPharmacy?.resolvedTimezone ?? selectedPharmacy?.timezone;
  const todayIso = pharmacyPostingDate(pharmacyZone, new Date(), selectedPharmacy?.state, selectedPharmacy?.postcode);
  const todayStart = useMemo(() => dayjs.utc(todayIso).startOf('day'), [todayIso]);
  const calendarNow = useCallback(() => {
    const now = new Date();
    const wall = pharmacyZone ? formatPharmacyWallMinute(now.toISOString(), pharmacyZone) : null;
    return wall ? dayjs.utc(wall).toDate() : todayStart.toDate();
  }, [pharmacyZone, todayStart]);
  const postingWindow = shiftPostingDateWindow(todayIso);
  // Until someone navigates or a draft slot anchors the grid, use the pharmacy
  // day from the current render, not the fallback day before the site loaded.
  const [calendarAnchor, setCalendarAnchor] = useState<Date | null>(null);
  const minCalendarDate = useMemo(() => todayStart.toDate(), [todayStart]);
  const maxCalendarDate = useMemo(() => dayjs.utc(postingWindow.maxIso).endOf('day').toDate(), [postingWindow.maxIso]);
  const safeCalendarDate = useMemo(
    () => (calendarAnchor && isValidDate(calendarAnchor) ? calendarAnchor : minCalendarDate),
    [calendarAnchor, minCalendarDate]
  );
  const setCalendarDate = useCallback((next: SetStateAction<Date>) => {
    setCalendarAnchor(current => typeof next === 'function' ? next(current ?? minCalendarDate) : next);
  }, [minCalendarDate]);

  const calendarTimeBounds = useMemo(() => {
    const base = dayjs.utc(safeCalendarDate);
    if (!base.isValid()) {
      const fallback = todayStart;
      return {
        min: fallback.startOf('day').toDate(),
        max: fallback.endOf('day').toDate(),
      };
    }

    let minBound = base.startOf('day');
    let maxBound = base.endOf('day');

    return {
      min: minBound.toDate(),
      max: maxBound.toDate(),
    };
  }, [safeCalendarDate, todayStart]);

  const expandedSlots = useMemo(() => expandShiftDraftSlots(slots), [slots]);
  const calendarEvents = useMemo<CalendarEvent[]>(() => {
    const counts = new Map<number, number>();
    return expandedSlots.flatMap(slot => {
      const date = dayjs.utc(slot.date);
      if (!slot.date || !date.isValid()) return [];
      const occurrenceIndex = counts.get(slot.sourceIndex) ?? 0;
      counts.set(slot.sourceIndex, occurrenceIndex + 1);
      // Match the posting validator: midnight-crossing drafts finish on the next
      // calendar date, not after an assumed 24-hour UTC interval (DST varies).
      if (!isValidShiftPostingTimeRange(slot.startTime, slot.endTime)) return [];
      const start = dayjs.utc(`${date.format('YYYY-MM-DD')}T${slot.startTime.slice(0, 5)}`).toDate();
      const endDate = slot.endTime.slice(0, 5) < slot.startTime.slice(0, 5) ? date.add(1, 'day') : date;
      const end = dayjs.utc(`${endDate.format('YYYY-MM-DD')}T${slot.endTime.slice(0, 5)}`).toDate();
      if (!isValidDate(start) || !isValidDate(end) || end <= start) return [];
      return [{ id: `${slot.sourceIndex}-${occurrenceIndex}-${start.toISOString()}`,
        title: `${formatSlotTime(slot.startTime)} — ${formatSlotTime(slot.endTime)}`,
        start, end, resource: { slotIndex: slot.sourceIndex, occurrenceIndex } }];
    });
  }, [expandedSlots]);

  const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates]);
  const getDefaultTimesForDate = useCallback(
    (date: string, fallback: SlotTime = { startTime: slotStartTime, endTime: slotEndTime }) =>
      pharmacyHoursForDate(selectedPharmacy, date, fallback),
    [selectedPharmacy, slotEndTime, slotStartTime]
  );
  const slotDateHours = useMemo(
    () => (slotDate ? getDefaultTimesForDate(slotDate) : null),
    [getDefaultTimesForDate, slotDate]
  );
  const closedSelectedDates = useMemo(
    () => selectedDates.map((date) => ({ date, hours: getDefaultTimesForDate(date) })).filter((item) => item.hours.closed),
    [getDefaultTimesForDate, selectedDates]
  );
  useEffect(() => {
    if (editingShiftId || privateDateEdit || !selectedPharmacy || !slotDate || selectedDates.length > 0 || slots.length > 0) return;
    const hours = getDefaultTimesForDate(slotDate);
    setSlotStartTime(hours.startTime);
    setSlotEndTime(hours.endTime);
  }, [editingShiftId, privateDateEdit, getDefaultTimesForDate, selectedDates.length, selectedPharmacy, slotDate, slots.length]);
  const mergeSelectedDates = useCallback(
    (incomingDates: string[], timeOverride?: { startTime: string; endTime: string }) => {
      if (!incomingDates.length) return;

      const { valid: normalizedIncoming, past, late } = splitPostableDates(incomingDates, todayIso);
      if (past.length || late.length) setTimetableError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
      if (!normalizedIncoming.length) return;

      setSelectedDates((prev) => {
        const merged = Array.from(new Set([...prev, ...normalizedIncoming])).sort();
        return merged;
      });

      setSelectedDateTimes((prev) => {
        const next = { ...prev };
        normalizedIncoming.forEach((date) => {
          if (timeOverride) {
            next[date] = timeOverride;
          } else if (!next[date]) {
            const hours = getDefaultTimesForDate(date);
            next[date] = { startTime: hours.startTime, endTime: hours.endTime };
          }
        });
        return next;
      });

      const latest = normalizedIncoming[normalizedIncoming.length - 1];
      if (latest && !privateDateEdit) {
        const latestHours = timeOverride ?? getDefaultTimesForDate(latest);
        setSlotDate(latest);
        setSlotStartTime(latestHours.startTime);
        setSlotEndTime(latestHours.endTime);
      }
    },
    [getDefaultTimesForDate, privateDateEdit, todayIso]
  );

  useEffect(() => {
    if (slots.length === 0) return;
    const firstValidEvent = calendarEvents.find((event) => !Number.isNaN(event.start.getTime()));
    if (firstValidEvent && isValidDate(firstValidEvent.start)) {
      setCalendarAnchor(firstValidEvent.start);
    }
  }, [calendarEvents, slots.length]);

  const eventStyleGetter = useCallback((_event: CalendarEvent, _start: Date, _end: Date, _isSelected: boolean) => {
    const style = {
      backgroundColor: 'var(--ct-tone-violet-bg, #EFE9FD)',
      borderRadius: '6px',
      color: 'var(--ct-tone-violet-fg, #3C18A8)',
      border: '1px solid var(--ct-tone-violet-fg, #3C18A8)',
      padding: '2px 5px',
    };
    return { style };
  }, []);

  const dayPropGetter = useCallback(
    (date: Date) => {
      const iso = dayjs.utc(date).format('YYYY-MM-DD');
      const hours = getDefaultTimesForDate(iso);
      if (hours.closed) {
        return {
          style: {
            backgroundColor: 'var(--ct-status-red-bg, #FDE8E7)',
            boxShadow: selectedDateSet.has(iso)
              ? 'inset 0 0 0 2px var(--ct-status-red-fg, #B42318)'
              : 'inset 0 0 0 1px var(--ct-border-color, #E5ECF7)',
          },
        };
      }
      if (selectedDateSet.has(iso)) {
        return {
          style: {
            backgroundColor: 'var(--ct-tone-violet-bg, #EFE9FD)',
            boxShadow: 'inset 0 0 0 2px var(--ct-tone-violet-fg, #3C18A8)',
          },
        };
      }
      return {};
    },
    [getDefaultTimesForDate, selectedDateSet]
  );

  const addSlotEntries = (
    entries: SlotEntry[],
    options?: { clearDates?: string[]; clearAllSelected?: boolean; resetRecurring?: boolean }
  ): boolean => {
    const existingKeys = new Set(slots.map(slotEntryKey));
    const filtered = entries.filter(entry => !existingKeys.has(slotEntryKey(entry)));

    if (!filtered.length) {
      setTimetableError('Those dates are already in your list.');
      return false;
    }

    setSlots((prev) => [...prev, ...filtered]);
    setTimetableError('');
    showSnackbar(`${filtered.length} timetable entr${filtered.length > 1 ? 'ies' : 'y'} added.`);

    if (options?.clearAllSelected) {
      setSelectedDates([]);
      setSelectedDateTimes({});
    } else if (options?.clearDates?.length) {
      setSelectedDates((prev) => prev.filter((date) => !options.clearDates?.includes(date)));
      setSelectedDateTimes((prev) => {
        const next = { ...prev };
        options.clearDates?.forEach((date) => {
          delete next[date];
        });
        return next;
      });
    }

    if (options?.resetRecurring) {
      setIsRecurring(false);
      setRecurringDays([]);
      setRecurringEndDate('');
    }

    return true;
  };

  const handleAddManualSlot = (): boolean => {
    if (!slotStartTime || !slotEndTime) {
      setTimetableError('Set a start and finish time.');
      return false;
    }
    if (!isValidShiftPostingTimeRange(slotStartTime, slotEndTime)) {
      setTimetableError('Enter valid start and finish times.');
      return false;
    }

    if (!slotDate) {
      setTimetableError('Pick a date first.');
      return false;
    }

    if (isRecurring && (!recurringEndDate || recurringDays.length === 0)) {
      setTimetableError('Pick the weekdays and the date it repeats until.');
      return false;
    }

    const { past, late } = splitPostableDates([slotDate, ...(isRecurring ? [recurringEndDate] : [])], todayIso);
    if (past.length || late.length) {
      setTimetableError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
      return false;
    }

    const newEntries: SlotEntry[] = [{
      date: slotDate,
      startTime: slotStartTime,
      endTime: slotEndTime,
      isRecurring,
      recurringDays: isRecurring ? recurringDays : [],
      recurringEndDate: isRecurring ? recurringEndDate : '',
    }];

    const added = addSlotEntries(newEntries, { resetRecurring: true });
    if (added && privateDateEdit) setPrivateDateEdit(null);
    return added;
  };

  const handleAddSelectedDate = (date: string): boolean => {
    const custom = selectedDateTimes[date] || { startTime: slotStartTime, endTime: slotEndTime };
    if (!custom.startTime || !custom.endTime) {
      setTimetableError('Set a start and finish time.');
      return false;
    }
    if (!isValidShiftPostingTimeRange(custom.startTime, custom.endTime)) {
      setTimetableError('Enter valid start and finish times.');
      return false;
    }
    const { past, late } = splitPostableDates([date], todayIso);
    if (past.length || late.length) {
      setTimetableError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
      return false;
    }
    return addSlotEntries([{
      date,
      startTime: custom.startTime,
      endTime: custom.endTime,
      isRecurring: false,
      recurringDays: [],
      recurringEndDate: '',
    }], { clearDates: [date] });
  };

  const handleAddAllSelectedDates = (): boolean => {
    if (!selectedDates.length) {
      setTimetableError('Tap at least one day on the calendar.');
      return false;
    }

    const { valid: validDates, past, late } = splitPostableDates(selectedDates, todayIso);
    if (!validDates.length) {
      setTimetableError(past.length ? 'That date has passed. Pick today or later.' : 'Choose a date within the next six months.');
      return false;
    }
    if (validDates.length < selectedDates.length) {
      showSnackbar(late.length ? 'Dates outside the six-month posting window were left out.' : 'Past dates were left out.');
    }

    const newEntries: SlotEntry[] = [];
    for (const date of validDates) {
      const custom = selectedDateTimes[date] || { startTime: slotStartTime, endTime: slotEndTime };
      if (!custom.startTime || !custom.endTime) {
        setTimetableError('Set a start and finish time.');
        return false;
      }
      if (!isValidShiftPostingTimeRange(custom.startTime, custom.endTime)) {
        setTimetableError('Each selected day must have valid start and finish times.');
        return false;
      }
      newEntries.push({
        date,
        startTime: custom.startTime,
        endTime: custom.endTime,
        isRecurring: false,
        recurringDays: [],
        recurringEndDate: '',
      });
    }

    return addSlotEntries(newEntries, { clearAllSelected: true });
  };

  const clearPrivateDateEdit = () => {
    if (!privateDateEdit) return;
    setPrivateDateEdit(null);
    setSlotDate('');
    setSlotStartTime(privateDateEdit.original.startTime);
    setSlotEndTime(privateDateEdit.original.endTime);
    setIsRecurring(false);
    setRecurringDays([]);
    setRecurringEndDate('');
    setTimetableError('');
  };

  const keepOriginalDate = () => {
    if (!privateDateEdit) return;
    const { original, index } = privateDateEdit;
    setSlots(current => current.some(entry => slotEntryKey(entry) === slotEntryKey(original))
      ? current : [...current.slice(0, index), original, ...current.slice(index)]);
    clearPrivateDateEdit();
  };

  const handleEditSlot = (index: number) => {
    const slot = slots[index];
    if (!slot || privateDateEdit) return;

    setSlotDate(slot.date);
    setSlotStartTime(slot.startTime);
    setSlotEndTime(slot.endTime);
    setIsRecurring(slot.isRecurring);
    setRecurringDays(slot.recurringDays || []);
    setRecurringEndDate(slot.recurringEndDate || '');
    // An explicit edit owns the manual editor until Add date or Keep original.
    // Do not create a second copy in the independent calendar selection.
    if (protectPrivateDateEdits) {
      setPrivateDateEdit({ original: slot, index });
      setTimetableError('');
    } else {
      setSelectedDates((current) =>
        current.includes(slot.date) ? current : [...current, slot.date].sort()
      );
      setSelectedDateTimes((current) => ({
        ...current,
        [slot.date]: { startTime: slot.startTime, endTime: slot.endTime },
      }));
    }
    setCalendarDate(dayjs.utc(slot.date).toDate());
    setSlots((current) => current.filter((_, idx) => idx !== index));
  };

  return { slots, setSlots, privateDateEdit, setPrivateDateEdit, clearPrivateDateEdit, keepOriginalDate, slotDate, setSlotDate, slotStartTime, setSlotStartTime, slotEndTime, setSlotEndTime, isRecurring, setIsRecurring, recurringDays, setRecurringDays, recurringEndDate, setRecurringEndDate, selectedDates, setSelectedDates, selectedDateTimes, setSelectedDateTimes, calendarView, setCalendarView, timetableError, setTimetableError, todayStart, calendarNow, calendarDate: safeCalendarDate, setCalendarDate, minCalendarDate, maxCalendarDate, safeCalendarDate, calendarTimeBounds, expandedSlots, calendarEvents, selectedDateSet, getDefaultTimesForDate, slotDateHours, closedSelectedDates, mergeSelectedDates, eventStyleGetter, dayPropGetter, addSlotEntries, handleAddManualSlot, handleAddSelectedDate, handleAddAllSelectedDates, handleEditSlot };
}
