
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Divider,
  HelperText,
  Icon,
  IconButton,
  Menu,
  Portal,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { GuardedDatePickerModal as DatePickerModal, GuardedTimePickerModal as TimePickerModal } from '@/components/security/GuardedModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import CalendarScopeGate, { type CalendarScopeProps } from './CalendarScopeGate';
import CalendarOperationsPanel from './CalendarOperationsPanel';
import CalendarTargets from './CalendarTargets';
import CalendarWeekDrafts from './CalendarWeekDrafts';
import CalendarOccurrenceReassignment from './CalendarOccurrenceReassignment';
import { getSessionGeneration } from '@/utils/authSession';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isValid,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import {
  ApiError,
  actOnWorkNote,
  toggleWorkNoteChecklistItem,
  createCalendarEvent,
  createWorkNote,
  deleteCalendarEvent,
  deleteWorkNote,
  fetchMembershipsByPharmacy,
  getCalendarDraftReadiness,
  getCalendarFeed,
  pharmacyCalendarToday,
  signOffCalendarWorkNote,
  updateCalendarEvent,
  updateWorkNote,
} from '@chemisttasker/shared-core';
import {
  type ItemType,
  type CalendarItem,
  type ChecklistLine,
  mapNoteChecklistItems,
  WEEKDAYS,
  normalizeList,
  toDate,
  formatTimeRange,
  ROLE_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  formatChoiceLabel,
  parseTime,
  formatTime,
  withCalendarRequestBudget,
  pickAllowedCalendarPharmacyId,
  calendarFeedRange,
} from './calendarModel';


import { colors } from '@/constants/tokens';
export default function SharedCalendarScreen() {
  return <CalendarScopeGate>{props => <CalendarContent key={JSON.stringify(props.scope)} {...props} />}</CalendarScopeGate>;
}

function CalendarContent({ scopes: memberships, scope, checking, select: setSelectedPharmacyId, refresh: refreshScope }: CalendarScopeProps) {
  const selectedPharmacyId = scope.pharmacy_id;
  const canManage = scope.can_manage && !checking;
  const canWriteNotes = scope.can_write_notes && !checking;
  const session = useRef(getSessionGeneration()).current;
  const active = useRef(false), checked = useRef(!checking);
  checked.current = !checking;
  const isAlive = () => active.current && session === getSessionGeneration();
  const isCurrent = () => isAlive() && checked.current;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const theme = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ date?: string; pharmacy_id?: string; note_id?: string }>();

  const [currentMonth, setCurrentMonth] = useState(() => pharmacyCalendarToday(scope.timezone));
  const [selectedDay, setSelectedDay] = useState<Date>(() => pharmacyCalendarToday(scope.timezone));
  const [filterType, setFilterType] = useState<ItemType>('all');
  const [planningWeek, setPlanningWeek] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const canOpenTargets = !checking && scope.working_dates === null && (canWriteNotes || canManage);
  const showTargets = targetsOpen && canOpenTargets && selectedPharmacyId !== null;
  const showWeek = planningWeek && scope.can_manage && scope.can_write_notes && scope.working_dates === null;
  const canPlanWeek = scope.can_manage && scope.can_write_notes && scope.working_dates === null;
  const [pharmacyMembers, setPharmacyMembers] = useState<any[]>([]);
  const memberRequestGeneration = useRef(0);
  const feedRequestGeneration = useRef(0);
  const feedScopeRef = useRef('');
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersRefresh, setMembersRefresh] = useState(0);
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedFeedScope, setConfirmedFeedScope] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<{ pharmacy: number; month: string; days: Record<string, { total: number; unassigned: number; roster_unconfirmed?: number }> } | null>(null);
  const [feedVersion, setFeedVersion] = useState(0);
  const [signOffBusy, setSignOffBusy] = useState(false);
  const [reassignItem, setReassignItem] = useState<CalendarItem | null>(null);
  useEffect(() => { setReassignItem(null); }, [selectedPharmacyId, session, checking]);

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [eventSaving, setEventSaving] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | string | null>(null);
  const [pharmacyMenuVisible, setPharmacyMenuVisible] = useState(false);
  const [eventRepeatMenuVisible, setEventRepeatMenuVisible] = useState(false);
  const [noteRepeatMenuVisible, setNoteRepeatMenuVisible] = useState(false);
  const [eventDatePickerOpen, setEventDatePickerOpen] = useState(false);
  const [noteDatePickerOpen, setNoteDatePickerOpen] = useState(false);
  const [eventUntilPickerOpen, setEventUntilPickerOpen] = useState(false);
  const [noteUntilPickerOpen, setNoteUntilPickerOpen] = useState(false);
  const [eventStartTimeOpen, setEventStartTimeOpen] = useState(false);
  const [eventEndTimeOpen, setEventEndTimeOpen] = useState(false);
  const [assigneeMenuVisible, setAssigneeMenuVisible] = useState(false);
  const isWide = width >= (Platform.OS === 'web' ? 720 : 900);
  const compact = width < 420;

  const selectedDayRef = useRef(selectedDay);
  const currentMonthRef = useRef(currentMonth);

  const [eventForm, setEventForm] = useState({
    title: '',
    date: format(pharmacyCalendarToday(scope.timezone), 'yyyy-MM-dd'),
    allDay: true,
    startTime: '',
    endTime: '',
    description: '',
    recurrence: {
      freq: 'NONE',
      interval: 1,
      until: '',
    },
  });

  const [noteForm, setNoteForm] = useState({
    title: '',
    body: '',
    date: format(pharmacyCalendarToday(scope.timezone), 'yyyy-MM-dd'),
    notify: false,
    isGeneral: false,
    assigneeIds: [] as number[],
    recurrence: {
      freq: 'NONE',
      interval: 1,
      until: '',
    },
  });
  const getParamString = (value?: string | string[] | null) =>
    Array.isArray(value) ? value[0] : value ?? null;

  useEffect(() => {
    const request = ++memberRequestGeneration.current;
    // Members from one pharmacy cannot be selected for another pharmacy's note.
    setPharmacyMembers([]);
    if (!canWriteNotes || !selectedPharmacyId) {
      setMembersLoading(false);
      return () => { memberRequestGeneration.current += 1; };
    }
    setMembersLoading(true);
    void fetchMembershipsByPharmacy(selectedPharmacyId)
      .then((data) => {
        if (request === memberRequestGeneration.current && isCurrent()) setPharmacyMembers(data as any);
      })
      .catch(() => {
        if (request === memberRequestGeneration.current && isCurrent()) setPharmacyMembers([]);
      })
      .finally(() => {
        if (request === memberRequestGeneration.current && isCurrent()) setMembersLoading(false);
      });
    return () => { memberRequestGeneration.current += 1; };
  }, [selectedPharmacyId, canWriteNotes, session, membersRefresh]);

  useEffect(() => {
    const newDate = format(selectedDay, 'yyyy-MM-dd');
    setEventForm((prev) => ({ ...prev, date: newDate }));
    setNoteForm((prev) => ({ ...prev, date: newDate }));
  }, [selectedDay]);

  useEffect(() => {
    selectedDayRef.current = selectedDay;
    currentMonthRef.current = currentMonth;
  }, [selectedDay, currentMonth]);

  const dateRange = useMemo(() => calendarFeedRange(showWeek, selectedDay, currentMonth), [currentMonth, selectedDay, showWeek]);

  const scopeKey = `${selectedPharmacyId ?? ''}:${dateRange.from}:${dateRange.to}`;
  const loadFeed = useCallback(async () => {
    const request = ++feedRequestGeneration.current;
    if (feedScopeRef.current !== scopeKey) {
      // A previous pharmacy/month must never appear under the next selection.
      feedScopeRef.current = scopeKey;
      setConfirmedFeedScope(null);
      setItems([]);
    }
    if (!selectedPharmacyId || checking || !isCurrent()) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const feed = await withCalendarRequestBudget((signal) => getCalendarFeed({
        pharmacy_id: selectedPharmacyId,
        date_from: dateRange.from,
        date_to: dateRange.to,
      }, { signal }));
      const eventsRaw = normalizeList(feed?.events);
      const notesRaw = normalizeList(feed?.work_notes);

      const mappedEvents: CalendarItem[] = normalizeList(eventsRaw).map((evt: any) => {
        const dateObj = toDate(evt.date) ?? new Date();
        const type: CalendarItem['type'] = evt.source === 'birthday' ? 'birthday' : 'event';
        const rawId = evt.id;
        const id = typeof rawId === 'number' ? rawId : String(rawId ?? '');
        const seriesId = evt.series_id ?? (typeof rawId === 'number' ? rawId : undefined);
        return {
          id,
          seriesId,
          isOccurrence: Boolean(evt.is_occurrence),
          type,
          title: evt.title,
          date: dateObj,
          time: formatTimeRange(evt.start_time, evt.end_time),
          allDay: evt.all_day ?? !evt.start_time,
          source: evt.source,
          readOnly: evt.source !== 'manual',
          description: evt.description,
          eventData: evt,
        };
      });

      const mappedNotes: CalendarItem[] = normalizeList(notesRaw).map((note: any) => {
        const dateObj = toDate(note.date) ?? new Date();
        const assigneeNames = (note.assignees ?? []).map(
          (a: any) =>
            a.user_name ||
            a.userName ||
            a.name ||
            a.email ||
            a.user?.full_name ||
            'Assignee'
        );
        const rawId = note.id;
        const id = typeof rawId === 'number' ? rawId : String(rawId ?? '');
        const seriesId = note.series_id ?? (typeof rawId === 'number' ? rawId : undefined);
        return {
          id,
          seriesId,
          isOccurrence: Boolean(note.is_occurrence),
          type: 'note',
          title: note.title,
          date: dateObj,
          allDay: !note.due_time,
          time: typeof note.due_time === 'string' ? note.due_time.slice(0, 5) : undefined,
          source: 'work_note',
          assignees: assigneeNames,
          completedBy: Array.isArray(note.completed_by) ? note.completed_by : [],
          checklistItems: mapNoteChecklistItems(note),
          assigneeMembershipIds: (note.assignees ?? []).map((a: any) => a.membershipId ?? a.membership_id),
          status: (note.status ?? '').toString().toUpperCase(),
          noteData: note,
        };
      });

      const combined = [...mappedEvents, ...mappedNotes].filter(item => scope.working_dates === null || (item.type !== 'birthday' && scope.working_dates.includes(format(item.date, 'yyyy-MM-dd'))));
      if (request === feedRequestGeneration.current && isCurrent()) {
        setItems(combined);
        setConfirmedFeedScope(scopeKey);
        setFeedVersion((value) => value + 1);
      }
    } catch (failure: any) {
      if (request === feedRequestGeneration.current && isCurrent()) {
        setError('Unable to load calendar data.');
        // An authority denial clears prior rows and refreshes server scope.
        if (failure?.status === 403) { setItems([]); void refreshScope(); }
      }
    } finally {
      if (request === feedRequestGeneration.current && isCurrent()) setLoading(false);
    }
  }, [selectedPharmacyId, dateRange.from, dateRange.to, scopeKey, checking, session, refreshScope]);

  useEffect(() => {
    void loadFeed();
    return () => { feedRequestGeneration.current += 1; };
  }, [loadFeed]);

  useEffect(() => {
    const dateParam = getParamString(params?.date);
    if (dateParam) {
      const parsed = toDate(String(dateParam));
      if (parsed && isValid(parsed)) {
        const current = selectedDayRef.current;
        const currentStr = isValid(current) ? format(current, 'yyyy-MM-dd') : null;
        if (!currentStr || currentStr !== String(dateParam)) {
          setSelectedDay(parsed);
        }
        if (!isSameMonth(parsed, currentMonthRef.current)) {
          setCurrentMonth(parsed);
        }
      }
    }

    const noteParam = getParamString(params?.note_id);
    if (noteParam) {
      const noteId = Number(noteParam);
      if (Number.isFinite(noteId)) {
        const target = items.find(
          (itm) => itm.type === 'note' && (itm.seriesId === noteId || itm.id === noteId)
        );
        if (target) {
          setExpandedId(target.id);
          if (!isSameDay(target.date, selectedDayRef.current)) {
            setSelectedDay(target.date);
          }
          if (!isSameMonth(target.date, currentMonthRef.current)) {
            setCurrentMonth(target.date);
          }
        }
      }
    }
    const pharmacyParam = getParamString(params?.pharmacy_id);
    if (pharmacyParam) {
      const nextPharmacyId = Number(pharmacyParam);
      const authorized = pickAllowedCalendarPharmacyId(memberships, nextPharmacyId) === nextPharmacyId;
      if (authorized && Number.isInteger(nextPharmacyId) && nextPharmacyId > 0 && nextPharmacyId !== selectedPharmacyId) {
        setSelectedPharmacyId(nextPharmacyId);
      }
    }
  }, [params, items, selectedPharmacyId, memberships]);

  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const calStart = startOfWeek(monthStart);
    const calEnd = endOfWeek(monthEnd);

    const days: Date[] = [];
    let day = calStart;
    while (day <= calEnd) {
      days.push(day);
      day = addDays(day, 1);
    }
    return days;
  }, [currentMonth]);

  const handleSignOff = async (item: CalendarItem) => {
    const noteId = typeof item.id === 'number' ? item.id : item.seriesId;
    if (!noteId || signOffBusy || !isCurrent() || !selectedPharmacyId) return;
    setSignOffBusy(true);
    setError(null);
    try {
      await withCalendarRequestBudget(() => signOffCalendarWorkNote(selectedPharmacyId, noteId));
      if (isCurrent()) await loadFeed();
    } catch (cause: any) {
      if (!isCurrent()) return;
      if (cause?.status === 403) void refreshScope();
      setError(cause?.status === 400
        ? 'Sign-off needs all assigned staff to finish the note and its checklist. Check the work before trying again.'
        : 'The sign-off was not confirmed. Reload to check the note before retrying.');
    } finally {
      if (isCurrent()) setSignOffBusy(false);
    }
  };

  const hasCurrentFeed = !checking && confirmedFeedScope === scopeKey;
  const getEventsForDay = (day: Date) => (hasCurrentFeed ? items : []).filter((item) => isSameDay(item.date, day));

  const canPlan = canManage && canWriteNotes && scope.working_dates === null;
  const readinessMonth = format(startOfMonth(currentMonth), 'yyyy-MM-dd');
  useEffect(() => {
    if (!canPlan || !selectedPharmacyId || checking) { setReadiness(null); return; }
    const controller = new AbortController();
    getCalendarDraftReadiness(selectedPharmacyId, readinessMonth, controller.signal).then((result) => {
      if (controller.signal.aborted || !isCurrent()) return;
      setReadiness({
        pharmacy: selectedPharmacyId, month: readinessMonth,
        days: Object.fromEntries(result.days.map((row) => [row.date, { total: row.total, unassigned: row.unassigned, roster_unconfirmed: row.roster_unconfirmed }])),
      });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !isCurrent()) return;
      setReadiness(null);
      if (cause instanceof ApiError && cause.status === 403) void refreshScope();
    });
    return () => controller.abort();
  }, [canPlan, selectedPharmacyId, readinessMonth, checking, refreshScope, feedVersion]);

  const readinessForDay = (day: Date): 'ready' | 'needs' | 'check' | null => {
    if (!canPlan || readiness?.month !== readinessMonth || readiness.pharmacy !== selectedPharmacyId) return null;
    const key = format(day, 'yyyy-MM-dd');
    const drafts = readiness.days[key] ?? { total: 0, unassigned: 0 };
    const dayNotes = getEventsForDay(day).filter((item) => item.type === 'note' && !item.noteData?.is_general);
    const planned = drafts.total + dayNotes.length;
    if (!planned) return null;
    const unassigned = drafts.unassigned + dayNotes.filter((item) => (item.assigneeMembershipIds?.length ?? 0) === 0).length;
    return unassigned > 0 ? 'needs' : drafts.total > 0 && drafts.roster_unconfirmed === 0 ? 'ready' : 'check';
  };

  const filteredItems = useMemo(() => {
    if (!hasCurrentFeed || !selectedDay || !isValid(selectedDay)) return [];
    return items
      .filter((item) => isSameDay(item.date, selectedDay))
      .filter((item) => {
        if (filterType === 'all') return true;
        if (filterType === 'events') return item.type === 'event';
        if (filterType === 'notes') return item.type === 'note';
        if (filterType === 'birthdays') return item.type === 'birthday';
        return true;
      })
      .sort((a, b) => !showWeek ? 0 :
        (a.allDay ? '' : a.time ?? '').localeCompare(b.allDay ? '' : b.time ?? '') || a.title.localeCompare(b.title));
  }, [selectedDay, items, filterType, hasCurrentFeed, showWeek]);
  const handlePrevMonth = () => {
    setCurrentMonth((prev) => subMonths(prev, 1));
    setSelectedDay((prev) => subMonths(prev, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth((prev) => addMonths(prev, 1));
    setSelectedDay((prev) => addMonths(prev, 1));
  };

  const handleToday = () => {
    const today = pharmacyCalendarToday(scope.timezone);
    setCurrentMonth(today);
    setSelectedDay(today);
  };

  const handleOpenEventModal = () => {
    if (!canManage || !isCurrent()) return;
    setEventError(null);
    setEditingEventId(null);
    setEventForm((prev) => ({
      ...prev,
      date: format(selectedDay, 'yyyy-MM-dd'),
      title: '',
      description: '',
      startTime: '',
      endTime: '',
      allDay: true,
      recurrence: {
        freq: 'NONE',
        interval: 1,
        until: '',
      },
    }));
    setEventModalOpen(true);
  };

  const handleOpenNoteModal = () => {
    if (!canWriteNotes || !isCurrent()) return;
    setNoteError(null);
    setEditingNoteId(null);
    setNoteForm({
      title: '',
      body: '',
      date: format(selectedDay, 'yyyy-MM-dd'),
      notify: false,
      isGeneral: false,
      assigneeIds: [],
      recurrence: {
        freq: 'NONE',
        interval: 1,
        until: '',
      },
    });
    setNoteModalOpen(true);
  };

  const handleEditEvent = (item: CalendarItem) => {
    if (!canManage || !isCurrent() || !item.eventData) return;
    const evt = item.eventData;
    const baseId = getBaseItemId(item);
    if (!baseId) return;
    setEditingEventId(baseId);
    setEventError(null);
    const rec = evt.recurrence || {};
    setEventForm({
      title: evt.title || '',
      description: evt.description || '',
      date: evt.date || format(selectedDay, 'yyyy-MM-dd'),
      allDay: Boolean(evt.all_day ?? true),
      startTime: evt.start_time || '',
      endTime: evt.end_time || '',
      recurrence: {
        freq: (rec.freq || 'NONE').toString().toUpperCase(),
        interval: Number(rec.interval || 1),
        until: rec.until_date || '',
      },
    });
    setEventModalOpen(true);
  };

  const handleCreateOrUpdateEvent = async () => {
    if (!selectedPharmacyId || !canManage || !isCurrent()) return;
    if (!eventForm.title.trim()) {
      setEventError('Title is required.');
      return;
    }
    setEventSaving(true);
    setEventError(null);
    try {
      const recurrence =
        eventForm.recurrence.freq !== 'NONE'
          ? {
              freq: eventForm.recurrence.freq,
              interval: eventForm.recurrence.interval || 1,
              until_date: eventForm.recurrence.until || null,
            }
          : null;
      const payload = {
        pharmacy: selectedPharmacyId,
        title: eventForm.title,
        description: eventForm.description,
        date: eventForm.date,
        all_day: eventForm.allDay,
        start_time: eventForm.allDay ? null : eventForm.startTime || null,
        end_time: eventForm.allDay ? null : eventForm.endTime || null,
        recurrence,
      };
      if (editingEventId) {
        await withCalendarRequestBudget((signal) => updateCalendarEvent(editingEventId, payload, { signal }));
      } else {
        await withCalendarRequestBudget((signal) => createCalendarEvent(payload, { signal }));
      }
      if (!isAlive()) return;
      setEventModalOpen(false);
      setEditingEventId(null);
      if (isCurrent()) void loadFeed();
    } catch (e: any) {
      if (isAlive()) setEventError(e?.message || 'Failed to save event.');
    } finally {
      if (isAlive()) setEventSaving(false);
    }
  };

  const checklistPending = useRef(new Set<string>());
  const [checklistMessage, setChecklistMessage] = useState<string | null>(null);
  const handleToggleChecklist = async (item: CalendarItem, line: ChecklistLine) => {
    if (!canWriteNotes || !isCurrent() || !item.noteData) return;
    const baseId = getBaseItemId(item);
    if (!baseId) return;
    const occurrenceDate = format(item.date, 'yyyy-MM-dd');
    const key = `${baseId}:${line.id}:${occurrenceDate}`;
    if (checklistPending.current.has(key)) return;
    checklistPending.current.add(key);
    setChecklistMessage(null);
    try {
      await withCalendarRequestBudget((signal) => toggleWorkNoteChecklistItem(
        baseId,
        line.id,
        { occurrence_date: occurrenceDate, checked: !line.done },
        { signal }
      ));
      if (isCurrent()) await loadFeed();
    } catch {
      if (isCurrent()) {
        setChecklistMessage('The checklist change wasn’t confirmed. Check the refreshed calendar before trying again.');
        void loadFeed();
      }
    } finally {
      checklistPending.current.delete(key);
    }
  };

  const handleEditNote = (item: CalendarItem) => {
    if (!canWriteNotes || !isCurrent() || !item.noteData || (item.noteData.planner_managed && !canManage)) return;
    const note = item.noteData;
    const baseId = getBaseItemId(item);
    if (!baseId) return;
    setEditingNoteId(baseId);
    setNoteError(null);
    const rec = note.recurrence || {};
    setNoteForm({
      title: note.title || '',
      body: note.body || '',
      date: note.date || format(selectedDay, 'yyyy-MM-dd'),
      notify: Boolean(note.notify_on_shift_start),
      isGeneral: Boolean(note.is_general),
      assigneeIds: item.assigneeMembershipIds?.filter((id) => Number.isFinite(id)) ?? [],
      recurrence: {
        freq: (rec.freq || 'NONE').toString().toUpperCase(),
        interval: Number(rec.interval || 1),
        until: rec.until_date || '',
      },
    });
    setNoteModalOpen(true);
  };

  const handleCreateOrUpdateNote = async () => {
    if (!selectedPharmacyId || !canWriteNotes || !isCurrent()) return;
    if (!noteForm.title.trim()) {
      setNoteError('Title is required.');
      return;
    }
    setNoteSaving(true);
    setNoteError(null);
    try {
      const recurrence =
        noteForm.recurrence.freq !== 'NONE'
          ? {
              freq: noteForm.recurrence.freq,
              interval: noteForm.recurrence.interval || 1,
              until_date: noteForm.recurrence.until || null,
            }
          : null;
      const payload = {
        pharmacy: selectedPharmacyId,
        title: noteForm.title,
        body: noteForm.body,
        date: noteForm.date,
        notify_on_shift_start: noteForm.notify,
        is_general: noteForm.isGeneral,
        assignee_membership_ids: noteForm.isGeneral ? [] : noteForm.assigneeIds,
        recurrence,
      };
      if (editingNoteId) {
        await withCalendarRequestBudget((signal) => updateWorkNote(editingNoteId, payload, { signal }));
      } else {
        await withCalendarRequestBudget((signal) => createWorkNote(payload, { signal }));
      }
      if (!isAlive()) return;
      setNoteModalOpen(false);
      setEditingNoteId(null);
      if (isCurrent()) void loadFeed();
    } catch (e: any) {
      if (isAlive()) setNoteError(e?.message || 'Failed to save work note.');
    } finally {
      if (isAlive()) setNoteSaving(false);
    }
  };

  const getBaseItemId = (item: CalendarItem) => {
    if (item.seriesId) return item.seriesId;
    if (typeof item.id === 'number') return item.id;
    const parsed = Number.parseInt(String(item.id), 10);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const getTypeColor = (type: CalendarItem['type']) => {
    switch (type) {
      case 'event':
        return theme.colors.primary;
      case 'note':
        return colors.status.amber.solid;
      case 'birthday':
        return colors.status.green.solid;
      default:
        return theme.colors.primary;
    }
  };

  const getTypeIcon = (type: CalendarItem['type']) => {
    switch (type) {
      case 'event':
        return 'calendar';
      case 'note':
        return 'clipboard-text';
      case 'birthday':
        return 'cake-variant';
      default:
        return 'calendar';
    }
  };

  const getMemberLabel = (member: any) => {
    const userDetails = member?.userDetails ?? member?.user_details ?? member?.user ?? {};
    const fullName =
      userDetails?.fullName ||
      userDetails?.full_name ||
      [userDetails?.firstName ?? userDetails?.first_name, userDetails?.lastName ?? userDetails?.last_name]
        .filter(Boolean)
        .join(' ');
    const name =
      member?.invitedName ||
      member?.invited_name ||
      member?.name ||
      fullName ||
      userDetails?.email ||
      member?.email ||
      `Member ${member?.id ?? ''}`;
    const details = [
      formatChoiceLabel(member?.role, ROLE_LABELS),
      member?.jobTitle ?? member?.job_title,
      formatChoiceLabel(member?.employmentType ?? member?.employment_type, EMPLOYMENT_TYPE_LABELS),
    ].filter(Boolean);
    return [name, ...details].join(' | ');
  };

  const getPharmacyId = (m: any) =>
    m?.pharmacyId ?? m?.pharmacy_id ?? m?.pharmacyDetail?.id ?? m?.pharmacy?.id ?? null;

  const getPharmacyLabel = (m: any) =>
    m?.pharmacyName || m?.name ||
    m?.pharmacy_name ||
    m?.pharmacyDetail?.name ||
    m?.pharmacy?.name ||
    (getPharmacyId(m) !== null ? `Pharmacy ${getPharmacyId(m)}` : `Pharmacy ${m?.id ?? ''}`);

  const selectedAssigneeNames = useMemo(() => {
    if (!noteForm.assigneeIds.length) return '';
    const selected = new Set(noteForm.assigneeIds);
    return pharmacyMembers
      .filter((m) => selected.has(Number(m.id)))
      .map(getMemberLabel)
      .join(', ');
  }, [noteForm.assigneeIds, pharmacyMembers]);

  const noPharmacies = memberships.length === 0;

  const safeSelectedDay = isValid(selectedDay) ? selectedDay : new Date();
  const draftWeek = format(startOfWeek(safeSelectedDay, { weekStartsOn: 1 }), 'yyyy-MM-dd');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.headerCard}>
          <View style={styles.headerRow}>
            <View style={styles.headerIcon}>
              <IconButton icon="calendar" size={24} iconColor={theme.colors.onPrimary} />
            </View>
            <View style={styles.headerCopy}>
              <Text variant="titleLarge" style={styles.headerTitle}>
                Pharmacy Calendar
              </Text>
              <Text variant="bodySmall" style={styles.headerSubtitle}>
                Track events, work notes, and birthdays in one place.
              </Text>
            </View>
          </View>
        </View>

        {checking && <Text accessibilityRole="alert">Checking calendar access…</Text>}
        {checklistMessage && <HelperText accessibilityRole="alert" type="error" visible>{checklistMessage}</HelperText>}
        {!checking && scope.working_dates !== null && <Text>Read-only calendar for your confirmed working days: {scope.working_dates.join(', ') || 'None'}. Other days, birthdays and staff details are not available.</Text>}
        {!checking && scope.working_dates === null && !scope.can_manage && <Text>Events are read-only. {scope.can_write_notes ? 'You can manage work notes.' : 'Work notes are read-only.'}</Text>}
            <View style={styles.selectorRow}>
              <Text style={styles.selectorLabel}>Pharmacy</Text>
              <Menu
                visible={pharmacyMenuVisible}
                onDismiss={() => setPharmacyMenuVisible(false)}
                anchor={
                  <Button mode="outlined" disabled={checking} onPress={() => setPharmacyMenuVisible(true)}>
                    {selectedPharmacyId
                      ? getPharmacyLabel(memberships.find((m) => getPharmacyId(m) === selectedPharmacyId) || {})
                      : 'Select pharmacy'}
                  </Button>
                }
              >
                {memberships.map((m) => (
                  <Menu.Item
                    key={m.id}
                    title={getPharmacyLabel(m)}
                    onPress={() => {
                      setSelectedPharmacyId(getPharmacyId(m));
                      setPharmacyMenuVisible(false);
                    }}
                  />
                ))}
              </Menu>
            </View>

        {canOpenTargets && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityLabel="Calendar view">
          <Button mode={!showWeek && !showTargets ? 'contained' : 'outlined'} accessibilityState={{ selected: !showWeek && !showTargets }}
            onPress={() => { setTargetsOpen(false); setPlanningWeek(false); }}>Calendar</Button>
          {canPlanWeek && <Button mode={showWeek && !showTargets ? 'contained' : 'outlined'} accessibilityState={{ selected: showWeek && !showTargets }}
            onPress={() => { setTargetsOpen(false); setPlanningWeek(true); }}>Planner</Button>}
          <Button mode={showTargets ? 'contained' : 'outlined'} accessibilityState={{ selected: showTargets }} onPress={() => setTargetsOpen(true)}>KPIs</Button>
        </View>}
        {showTargets && selectedPharmacyId !== null ? <CalendarTargets key={`${session}:${selectedPharmacyId}`} pharmacy={selectedPharmacyId} name={scope.name} /> : <>
        {showWeek && !checking && selectedPharmacyId && (
          <CalendarWeekDrafts
            key={`${selectedPharmacyId}:${draftWeek}`}
            pharmacy={selectedPharmacyId}
            pharmacyName={scope.name}
            week={draftWeek}
            date={format(safeSelectedDay, 'yyyy-MM-dd')}
            members={pharmacyMembers
              .filter((member) => member.status === 'ACCEPTED' && member.role !== 'CONTACT')
              .map((member) => ({ id: member.id, label: getMemberLabel(member) }))}
            directoryReady={!membersLoading}
            retryDirectory={() => setMembersRefresh((value) => value + 1)}
            isCurrent={isCurrent}
            onPublish={() => void loadFeed()}
            onDenied={() => void refreshScope()}
            activity={feedVersion}
          />
        )}
        {!checking && <CalendarOperationsPanel scope={scope} date={format(safeSelectedDay, 'yyyy-MM-dd')} onDenied={refreshScope} />}
        <View style={[styles.mainGrid, isWide ? styles.mainGridWide : null]}>
          <Card style={[styles.card, isWide ? styles.calendarCardWide : null]}>
            <Card.Content>
            <View style={[styles.toolbarRow, compact && styles.compactToolbar]}>
              {showWeek ? (
                <View style={styles.monthNav}>
                  <IconButton icon="chevron-left" accessibilityLabel="Previous week" onPress={() => setSelectedDay((prev) => addDays(prev, -7))} />
                  <View>
                    <Text style={styles.monthLabel}>Weekly planner</Text>
                    <Text style={styles.weekRangeLabel}>
                      {format(startOfWeek(selectedDay, { weekStartsOn: 1 }), 'd MMM yyyy')} to {format(endOfWeek(selectedDay, { weekStartsOn: 1 }), 'd MMM yyyy')}
                    </Text>
                  </View>
                  <IconButton icon="chevron-right" accessibilityLabel="Next week" onPress={() => setSelectedDay((prev) => addDays(prev, 7))} />
                </View>
              ) : (
                <View style={styles.monthNav}>
                  <IconButton icon="chevron-left" accessibilityLabel="Previous month" onPress={handlePrevMonth} />
                  <Text style={styles.monthLabel}>{format(currentMonth, 'MMMM yyyy')}</Text>
                  <IconButton icon="chevron-right" accessibilityLabel="Next month" onPress={handleNextMonth} />
                </View>
              )}
              <Button mode="outlined" onPress={handleToday}>
                Today
              </Button>
            </View>

            {noPharmacies && (
              <HelperText type="info">
                You do not have any active pharmacy memberships, so the calendar is empty for now.
              </HelperText>
            )}

            {showWeek && (
              <View style={styles.weekStrip} accessibilityLabel="Days of the week">
                {Array.from({ length: 7 }, (_, offset) => addDays(startOfWeek(selectedDay, { weekStartsOn: 1 }), offset)).map((entry) => {
                  const count = hasCurrentFeed ? getEventsForDay(entry).length : 0;
                  const isSelected = isSameDay(entry, selectedDay);
                  return (
                    <TouchableOpacity
                      key={format(entry, 'yyyy-MM-dd')}
                      accessibilityRole="button"
                      accessibilityLabel={format(entry, 'EEEE d MMMM yyyy')}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setSelectedDay(entry)}
                      style={[styles.weekDayButton, isSelected && styles.weekDayButtonSelected]}
                    >
                      <Text style={[styles.weekDayLabel, isSelected && styles.weekDayTextSelected]}>{format(entry, 'EEE d')}</Text>
                      {hasCurrentFeed && (
                        <Text style={[styles.weekDayCount, isSelected && styles.weekDayTextSelected]}>
                          {count} {count === 1 ? 'item' : 'items'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {!showWeek && (
            <>
            <View style={styles.weekdayRow}>
              {WEEKDAYS.map((day) => (
                <Text key={day} accessibilityLabel={day} style={styles.weekdayLabel}>
                  {compact ? day.slice(0, 2) : day}
                </Text>
              ))}
            </View>

            <View style={styles.calendarGrid}>
              {calendarDays.map((day) => {
                const dayItems = getEventsForDay(day);
                const isCurrentMonth = isSameMonth(day, currentMonth);
                const isSelected = isSameDay(day, selectedDay);
                const isDayToday = isSameDay(day, pharmacyCalendarToday(scope.timezone));
                const types = Array.from(new Set(dayItems.map((item) => item.type)));
                const readinessMark = readinessForDay(day);

                return (
                  <TouchableOpacity
                    key={day.toISOString()}
                    style={[
                      styles.dayCell,
                      compact && styles.compactDayCell,
                      !isCurrentMonth && styles.dayCellMuted,
                      isSelected && styles.dayCellSelected,
                      isDayToday && styles.dayCellToday,
                    ]}
                        onPress={() => setSelectedDay(day)}
                        disabled={!isCurrentMonth && dayItems.length === 0}
                      >
                        <Text
                      style={[
                        styles.dayNumber,
                        isSelected && styles.dayNumberSelected,
                        !isCurrentMonth && styles.dayNumberMuted,
                      ]}
                    >
              {format(day, 'd')}
                    </Text>
                    {readinessMark && (
                      <View
                        accessibilityLabel={readinessMark === 'ready' ? `${format(day, 'MMMM d')}: ready for review` : readinessMark === 'check' ? `${format(day, 'MMMM d')}: check roster` : `${format(day, 'MMMM d')}: needs assignment`}
                        style={[styles.readinessMarker, readinessMark === 'ready' ? styles.readinessReady : readinessMark === 'check' ? { backgroundColor: theme.colors.secondary } : styles.readinessNeeds]}
                      />
                    )}
                    <View style={styles.dayDots}>
                      {types.map((type) => (
                        <View
                          key={`${format(day, 'yyyy-MM-dd')}-${type}`}
                          style={[styles.dayDot, { backgroundColor: getTypeColor(type) }]}
                        />
                      ))}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {canPlan && (
              <View style={styles.readinessLegend}>
                <View style={styles.readinessLegendItem}>
                  <View style={[styles.readinessLegendDot, styles.readinessReady]} />
                  <Text style={styles.readinessLegendText}>Ready for review</Text>
                </View>
                <View style={styles.readinessLegendItem}>
                  <View style={[styles.readinessLegendDot, styles.readinessNeeds]} />
                  <Text style={styles.readinessLegendText}>Needs assignment</Text>
                </View>
                <View style={styles.readinessLegendItem}>
                  <View style={[styles.readinessLegendDot, { backgroundColor: theme.colors.secondary }]} />
                  <Text style={styles.readinessLegendText}>Check roster</Text>
                </View>
              </View>
            )}

            </>
            )}


            <Divider style={styles.sectionDivider} />

            <View style={styles.actionsRow}>
              <Button mode="contained" onPress={handleOpenEventModal} disabled={!canManage}>
                Add Event
              </Button>
              <Button mode="contained" onPress={handleOpenNoteModal} disabled={!canWriteNotes}>
                {showWeek ? 'Share note now' : 'Add Work Note'}
              </Button>
            </View>
            </Card.Content>
          </Card>

          <Card style={[styles.card, isWide ? styles.summaryCardWide : null]}>
            <Card.Content>
            <View style={styles.dayHeader}>
              <Text variant="titleMedium" style={styles.dayHeaderTitle}>
                {format(safeSelectedDay, 'EEEE, MMM d')}
              </Text>
              <Text style={styles.dayHeaderSubtitle}>Items for selected day</Text>
            </View>

            <View style={styles.filterRow}>
              {(['all', 'events', 'notes', 'birthdays'] as ItemType[]).map((type) => (
                <Chip
                  key={type}
                  style={[styles.filterChip, filterType === type && styles.filterChipActive]}
                  textStyle={filterType === type ? styles.filterChipTextActive : undefined}
                  onPress={() => setFilterType(type)}
                >
                  {type === 'all'
                    ? 'All'
                    : type === 'events'
                      ? 'Events'
                      : type === 'notes'
                        ? 'Work Notes'
                        : 'Birthdays'}
                </Chip>
              ))}
            </View>

            {loading && (
              <View style={styles.loadingRow}>
                <ActivityIndicator />
                <Text>Loading calendar data...</Text>
              </View>
            )}

            {error && <><HelperText type="error">{error}</HelperText><Button onPress={() => void loadFeed()}>Retry calendar</Button></>}

            {!loading && !error && hasCurrentFeed && filteredItems.length === 0 && (
              <View style={styles.emptyState}>
                <Text style={styles.emptyStateText}>No items scheduled for this day</Text>
              </View>
            )}

            {filteredItems.map((item) => {
              const isExpanded = expandedId === item.id;
              const typeColor = getTypeColor(item.type);

              return (
                <TouchableOpacity
                  key={`${item.id}-${item.type}`}
                  onPress={() => setExpandedId(isExpanded ? null : item.id)}
                  activeOpacity={0.8}
                >
                  <Card style={styles.itemCard}>
                    <Card.Content>
                      <View style={styles.itemHeader}>
                        <View style={[styles.itemIcon, { backgroundColor: `${typeColor}22` }]}>
                          <IconButton icon={getTypeIcon(item.type)} size={18} iconColor={typeColor} />
                        </View>
                        <View style={styles.itemHeaderContent}>
                          <Text style={styles.itemTitle}>{item.title}</Text>
                          <Text style={styles.itemMeta}>
                            {item.allDay ? 'All day' : item.time || ''}
                          </Text>
                        </View>
                        {item.type === 'note' && item.status && (
                          <Chip style={styles.statusChip}>{item.status}</Chip>
                        )}
                      </View>

                      {isExpanded && (
                        <View style={styles.itemDetails}>
                          {item.type === 'note' && item.noteData?.body ? (
                            <Text style={styles.itemDetailText}>{item.noteData.body}</Text>
                          ) : null}
                          {item.type !== 'note' && item.description ? (
                            <Text style={styles.itemDetailText}>{item.description}</Text>
                          ) : null}
                          {item.assignees && item.assignees.length > 0 && (
                            <Text style={styles.itemDetailText}>
                              Assignees: {item.assignees.join(', ')}
                            </Text>
                          )}
                          {item.completedBy && item.completedBy.length > 0 && (
                            <Text style={styles.itemDetailText}>
                              Completed by: {item.completedBy.join(', ')}
                            </Text>
                          )}
                          {item.type === 'note' && item.checklistItems && item.checklistItems.length > 0 && (
                            <View style={styles.checklistBlock} accessibilityLabel={`Checklist for ${item.title}`}>
                              {item.checklistItems.map((line) => (
                                <TouchableOpacity
                                  key={line.id}
                                  style={styles.checklistRow}
                                  disabled={!canWriteNotes}
                                  accessibilityRole="checkbox"
                                  accessibilityState={{ checked: line.done, disabled: !canWriteNotes }}
                                  accessibilityLabel={`${line.done ? 'Untick' : 'Tick'} ${line.label}`}
                                  onPress={() => void handleToggleChecklist(item, line)}
                                >
                                  <View accessible={false} importantForAccessibility="no-hide-descendants">
                                    <Icon source={line.done ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                      size={22} color={canWriteNotes ? theme.colors.primary : theme.colors.onSurfaceDisabled} />
                                  </View>
                                  <Text style={[styles.checklistLabel, line.done && styles.checklistLabelDone]}>
                                    {line.label}
                                    {line.completedBy && line.completedBy.length > 0 ? ` (${line.completedBy.join(', ')})` : ''}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}

                          <View style={styles.itemActions}>
                            {item.type === 'event' && !item.readOnly && canManage && (
                              <Button mode="text" onPress={() => handleEditEvent(item)}>
                                Edit
                              </Button>
                            )}

                            {item.type === 'event' && !item.readOnly && canManage && (
                              <Button
                                mode="text"
                                textColor={theme.colors.error}
                                onPress={() => {
                                  Alert.alert('Delete event', 'Delete this event?', [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Delete',
                                      style: 'destructive',
                                      onPress: async () => {
                                        if (!canManage || !isCurrent()) return;
                                        try {
                                          const baseId = getBaseItemId(item);
                                          if (!baseId) return;
                                          await withCalendarRequestBudget((signal) => deleteCalendarEvent(baseId, { signal }));
                                          if (isCurrent()) void loadFeed();
                                        } catch {
                                          if (isCurrent()) setError('This calendar change could not be saved. Please retry.');
                                        }
                                      },
                                    },
                                  ]);
                                }}
                              >
                                Delete
                              </Button>
                            )}

                            {item.type === 'note' && item.isOccurrence && canManage && canWriteNotes && (
                              <Button mode="outlined" onPress={() => setReassignItem(item)}>Change just this occurrence</Button>
                            )}
                            {item.type === 'note' && canWriteNotes && (!item.noteData?.planner_managed || canManage) && (
                              <Button mode="text" onPress={() => handleEditNote(item)}>
                                {item.isOccurrence ? 'Edit series' : 'Edit'}
                              </Button>
                            )}

                            {item.type === 'note' && canWriteNotes && (!item.noteData?.planner_managed || canManage) && (
                              <Button
                                mode="text"
                                textColor={theme.colors.error}
                                onPress={() => {
                                  Alert.alert('Delete work note', item.isOccurrence ? 'Delete the entire repeating series?' : 'Delete this work note?', [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Delete',
                                      style: 'destructive',
                                      onPress: async () => {
                                        if (!canWriteNotes || !isCurrent()) return;
                                        try {
                                          const baseId = getBaseItemId(item);
                                          if (!baseId) return;
                                          await withCalendarRequestBudget((signal) => deleteWorkNote(baseId, { signal }));
                                          if (isCurrent()) void loadFeed();
                                        } catch {
                                          if (isCurrent()) setError('This calendar change could not be saved. Please retry.');
                                        }
                                      },
                                    },
                                  ]);
                                }}
                              >
                                Delete
                              </Button>
                            )}

                            {item.type === 'note' && item.status && canWriteNotes && (
                              <Button
                                mode="outlined"
                                onPress={async () => {
                                  try {
                                    if (!canWriteNotes || !isCurrent()) return;
                                    const action = item.status === 'DONE' ? 'mark_open' : 'mark_done';
                                    const baseId = getBaseItemId(item);
                                    if (!baseId) return;
                                    const occurrenceDate = format(item.date, 'yyyy-MM-dd');
                                    await withCalendarRequestBudget((signal) => actOnWorkNote(
                                      baseId,
                                      action,
                                      { occurrence_date: occurrenceDate },
                                      { signal }
                                    ));
                                    if (isCurrent()) void loadFeed();
                                  } catch {
                                    if (isCurrent()) setError('This calendar change could not be saved. Please retry.');
                                  }
                                }}
                              >
                                {item.status === 'DONE' ? 'Mark Open' : 'Mark Done'}
                              </Button>
                            )}

                            {item.type === 'note' && item.noteData?.signed_off_at ? (
                              <Chip compact mode="outlined" textStyle={{ color: theme.colors.primary }}>
                                Signed off{item.noteData?.signed_off_by_name ? ` by ${item.noteData.signed_off_by_name}` : ''}
                              </Chip>
                            ) : item.type === 'note' && (item.noteData?.can_sign_off ?? item.status === 'DONE') && !item.isOccurrence && !item.noteData?.recurrence?.freq && canManage && canWriteNotes && (
                              <Button
                                mode="outlined"
                                compact
                                accessibilityLabel={`Sign off ${item.title}`}
                                disabled={signOffBusy}
                                onPress={() => void handleSignOff(item)}
                              >
                                Sign off
                              </Button>
                            )}
                          </View>
                        </View>
                      )}
                    </Card.Content>
                  </Card>
                </TouchableOpacity>
              );
            })}
          </Card.Content>
          </Card>
        </View>
        </>}
      </ScrollView>
      <Portal>
        {reassignItem && canManage && canWriteNotes && selectedPharmacyId && getBaseItemId(reassignItem) != null && (
          <CalendarOccurrenceReassignment noteId={getBaseItemId(reassignItem)!} pharmacy={selectedPharmacyId}
            date={format(reassignItem.date, 'yyyy-MM-dd')} title={reassignItem.title}
            dueTime={reassignItem.noteData?.due_time} strict={reassignItem.noteData?.requires_on_duty_pharmacist}
            assigneeIds={reassignItem.assigneeMembershipIds ?? []}
            members={pharmacyMembers.filter((member) => member.status === 'ACCEPTED' && member.role !== 'CONTACT')
              .map((member) => ({ id: member.id, label: getMemberLabel(member) }))}
            isCurrent={isCurrent} onClose={() => setReassignItem(null)} onSaved={() => { setReassignItem(null); void loadFeed(); }} />
        )}
        <Dialog visible={eventModalOpen && canManage} onDismiss={() => setEventModalOpen(false)} style={styles.dialog}>
          <Dialog.Title>{editingEventId ? 'Update Event' : 'Create Event'}</Dialog.Title>
          <Dialog.ScrollArea style={styles.dialogScroll}>
            <ScrollView>
              <TextInput
                label="Title"
                value={eventForm.title}
                onChangeText={(text) => setEventForm((prev) => ({ ...prev, title: text }))}
                mode="outlined"
              />
              <TextInput
                label="Date"
                value={eventForm.date}
                onChangeText={(text) => setEventForm((prev) => ({ ...prev, date: text }))}
                mode="outlined"
                style={styles.dialogInput}
                right={<TextInput.Icon icon="calendar" onPress={() => setEventDatePickerOpen(true)} />}
              />
              <View style={styles.switchRow}>
                <Text>All day</Text>
                <Switch
                  value={eventForm.allDay}
                  onValueChange={(value) => setEventForm((prev) => ({ ...prev, allDay: value }))}
                />
              </View>
              <TextInput
                label="Start time"
                value={eventForm.startTime}
                onChangeText={(text) => setEventForm((prev) => ({ ...prev, startTime: text }))}
                mode="outlined"
                disabled={eventForm.allDay}
                style={styles.dialogInput}
                right={<TextInput.Icon icon="clock-outline" onPress={() => setEventStartTimeOpen(true)} />}
              />
              <TextInput
                label="End time"
                value={eventForm.endTime}
                onChangeText={(text) => setEventForm((prev) => ({ ...prev, endTime: text }))}
                mode="outlined"
                disabled={eventForm.allDay}
                style={styles.dialogInput}
                right={<TextInput.Icon icon="clock-outline" onPress={() => setEventEndTimeOpen(true)} />}
              />
              <TextInput
                label="Description"
                value={eventForm.description}
                onChangeText={(text) => setEventForm((prev) => ({ ...prev, description: text }))}
                mode="outlined"
                multiline
                style={styles.dialogInput}
              />

              <View style={styles.menuRow}>
                <Text style={styles.menuLabel}>Repeats</Text>
                <Menu
                  visible={eventRepeatMenuVisible}
                  onDismiss={() => setEventRepeatMenuVisible(false)}
                  anchor={
                    <Button mode="outlined" onPress={() => setEventRepeatMenuVisible(true)}>
                      {eventForm.recurrence.freq === 'NONE'
                        ? 'Does not repeat'
                        : eventForm.recurrence.freq}
                    </Button>
                  }
                >
                  {['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].map((freq) => (
                    <Menu.Item
                      key={freq}
                      title={freq === 'NONE' ? 'Does not repeat' : freq}
                      onPress={() => {
                        setEventForm((prev) => ({
                          ...prev,
                          recurrence: { ...prev.recurrence, freq },
                        }));
                        setEventRepeatMenuVisible(false);
                      }}
                    />
                  ))}
                </Menu>
              </View>

              {eventForm.recurrence.freq !== 'NONE' && (
                <TextInput
                  label="Interval"
                  value={String(eventForm.recurrence.interval)}
                  onChangeText={(text) =>
                    setEventForm((prev) => ({
                      ...prev,
                      recurrence: {
                        ...prev.recurrence,
                        interval: Number(text) || 1,
                      },
                    }))
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.dialogInput}
                />
              )}

              {eventForm.recurrence.freq !== 'NONE' && (
                <TextInput
                  label="Repeat until (optional)"
                  value={eventForm.recurrence.until}
                  onChangeText={(text) =>
                    setEventForm((prev) => ({
                      ...prev,
                      recurrence: { ...prev.recurrence, until: text },
                    }))
                  }
                  mode="outlined"
                  style={styles.dialogInput}
                  right={<TextInput.Icon icon="calendar" onPress={() => setEventUntilPickerOpen(true)} />}
                />
              )}

              {eventError && <HelperText type="error">{eventError}</HelperText>}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setEventModalOpen(false)} disabled={eventSaving}>
              Cancel
            </Button>
            <Button onPress={handleCreateOrUpdateEvent} disabled={eventSaving || !selectedPharmacyId}>
              {eventSaving ? 'Saving...' : editingEventId ? 'Update' : 'Create'}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={noteModalOpen && canWriteNotes} onDismiss={() => setNoteModalOpen(false)} style={styles.dialog}>
          <Dialog.Title>{editingNoteId ? 'Update Work Note' : 'Create Work Note'}</Dialog.Title>
          <Dialog.ScrollArea style={styles.dialogScroll}>
            <ScrollView>
              <TextInput
                label="Title"
                value={noteForm.title}
                onChangeText={(text) => setNoteForm((prev) => ({ ...prev, title: text }))}
                mode="outlined"
              />
              <TextInput
                label="Date"
                value={noteForm.date}
                onChangeText={(text) => setNoteForm((prev) => ({ ...prev, date: text }))}
                mode="outlined"
                style={styles.dialogInput}
                right={<TextInput.Icon icon="calendar" onPress={() => setNoteDatePickerOpen(true)} />}
              />
              <TextInput
                label="Details"
                value={noteForm.body}
                onChangeText={(text) => setNoteForm((prev) => ({ ...prev, body: text }))}
                mode="outlined"
                multiline
                style={styles.dialogInput}
              />
              <View style={styles.switchRow}>
                <Text>Notify assignees at shift start</Text>
                <Switch
                  value={noteForm.notify}
                  onValueChange={(value) => setNoteForm((prev) => ({ ...prev, notify: value }))}
                />
              </View>
              <View style={styles.switchRow}>
                <Text>Applies to all staff (general note)</Text>
                <Switch
                  value={noteForm.isGeneral}
                  onValueChange={(value) =>
                    setNoteForm((prev) => ({ ...prev, isGeneral: value, assigneeIds: [] }))
                  }
                />
              </View>

              <View style={styles.menuRow}>
                <Text style={styles.menuLabel}>Repeats</Text>
                <Menu
                  visible={noteRepeatMenuVisible}
                  onDismiss={() => setNoteRepeatMenuVisible(false)}
                  anchor={
                    <Button mode="outlined" onPress={() => setNoteRepeatMenuVisible(true)}>
                      {noteForm.recurrence.freq === 'NONE'
                        ? 'Does not repeat'
                        : noteForm.recurrence.freq}
                    </Button>
                  }
                >
                  {['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].map((freq) => (
                    <Menu.Item
                      key={freq}
                      title={freq === 'NONE' ? 'Does not repeat' : freq}
                      onPress={() => {
                        setNoteForm((prev) => ({
                          ...prev,
                          recurrence: { ...prev.recurrence, freq },
                        }));
                        setNoteRepeatMenuVisible(false);
                      }}
                    />
                  ))}
                </Menu>
              </View>

              {noteForm.recurrence.freq !== 'NONE' && (
                <TextInput
                  label="Interval"
                  value={String(noteForm.recurrence.interval)}
                  onChangeText={(text) =>
                    setNoteForm((prev) => ({
                      ...prev,
                      recurrence: {
                        ...prev.recurrence,
                        interval: Number(text) || 1,
                      },
                    }))
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.dialogInput}
                />
              )}

              {noteForm.recurrence.freq !== 'NONE' && (
                <TextInput
                  label="Repeat until (optional)"
                  value={noteForm.recurrence.until}
                  onChangeText={(text) =>
                    setNoteForm((prev) => ({
                      ...prev,
                      recurrence: { ...prev.recurrence, until: text },
                    }))
                  }
                  mode="outlined"
                  style={styles.dialogInput}
                  right={<TextInput.Icon icon="calendar" onPress={() => setNoteUntilPickerOpen(true)} />}
                />
              )}

              <View style={styles.assigneeSection}>
                <Text style={styles.menuLabel}>Assign to</Text>
                {noteForm.isGeneral ? (
                  <HelperText type="info">General note applies to all staff.</HelperText>
                ) : (
                  <>
                    <Menu
                      visible={assigneeMenuVisible}
                      onDismiss={() => setAssigneeMenuVisible(false)}
                      anchor={
                        <TextInput
                          label="Assign to"
                          value={selectedAssigneeNames}
                          mode="outlined"
                          editable={false}
                          style={styles.dialogInput}
                          right={<TextInput.Icon icon="chevron-down" onPress={() => setAssigneeMenuVisible(true)} />}
                          onPressIn={() => setAssigneeMenuVisible(true)}
                        />
                      }
                    >
                      {membersLoading && <Menu.Item title="Loading staff..." disabled />}
                      {!membersLoading && pharmacyMembers.length === 0 && (
                        <Menu.Item title="No staff found for this pharmacy." disabled />
                      )}
                      {pharmacyMembers.map((member) => {
                        const id = Number(member.id);
                        const checked = noteForm.assigneeIds.includes(id);
                        return (
                          <Menu.Item
                            key={member.id}
                            title={getMemberLabel(member)}
                            leadingIcon={checked ? 'check' : undefined}
                            onPress={() => {
                              setNoteForm((prev) => {
                                const next = new Set(prev.assigneeIds);
                                if (checked) {
                                  next.delete(id);
                                } else {
                                  next.add(id);
                                }
                                return { ...prev, assigneeIds: Array.from(next) };
                              });
                            }}
                          />
                        );
                      })}
                    </Menu>
                    <HelperText type="info">
                      {selectedAssigneeNames ? selectedAssigneeNames : 'Select staff to assign.'}
                    </HelperText>
                  </>
                )}
              </View>

              {noteError && <HelperText type="error">{noteError}</HelperText>}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setNoteModalOpen(false)} disabled={noteSaving}>
              Cancel
            </Button>
            <Button onPress={handleCreateOrUpdateNote} disabled={noteSaving || !selectedPharmacyId}>
              {noteSaving ? 'Saving...' : editingNoteId ? 'Update' : 'Create'}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <DatePickerModal
          locale="en"
          mode="single"
          visible={eventDatePickerOpen}
          onDismiss={() => setEventDatePickerOpen(false)}
          date={toDate(eventForm.date) ?? new Date()}
          onConfirm={({ date }) => {
            if (date) {
              setEventForm((prev) => ({ ...prev, date: format(date, 'yyyy-MM-dd') }));
            }
            setEventDatePickerOpen(false);
          }}
        />

        <DatePickerModal
          locale="en"
          mode="single"
          visible={noteDatePickerOpen}
          onDismiss={() => setNoteDatePickerOpen(false)}
          date={toDate(noteForm.date) ?? new Date()}
          onConfirm={({ date }) => {
            if (date) {
              setNoteForm((prev) => ({ ...prev, date: format(date, 'yyyy-MM-dd') }));
            }
            setNoteDatePickerOpen(false);
          }}
        />

        <DatePickerModal
          locale="en"
          mode="single"
          visible={eventUntilPickerOpen}
          onDismiss={() => setEventUntilPickerOpen(false)}
          date={toDate(eventForm.recurrence.until) ?? new Date()}
          onConfirm={({ date }) => {
            if (date) {
              setEventForm((prev) => ({
                ...prev,
                recurrence: { ...prev.recurrence, until: format(date, 'yyyy-MM-dd') },
              }));
            }
            setEventUntilPickerOpen(false);
          }}
        />

        <DatePickerModal
          locale="en"
          mode="single"
          visible={noteUntilPickerOpen}
          onDismiss={() => setNoteUntilPickerOpen(false)}
          date={toDate(noteForm.recurrence.until) ?? new Date()}
          onConfirm={({ date }) => {
            if (date) {
              setNoteForm((prev) => ({
                ...prev,
                recurrence: { ...prev.recurrence, until: format(date, 'yyyy-MM-dd') },
              }));
            }
            setNoteUntilPickerOpen(false);
          }}
        />

        <TimePickerModal
          visible={eventStartTimeOpen}
          onDismiss={() => setEventStartTimeOpen(false)}
          onConfirm={({ hours, minutes }) => {
            setEventForm((prev) => ({ ...prev, startTime: formatTime(hours, minutes) }));
            setEventStartTimeOpen(false);
          }}
          hours={parseTime(eventForm.startTime).hours}
          minutes={parseTime(eventForm.startTime).minutes}
        />

        <TimePickerModal
          visible={eventEndTimeOpen}
          onDismiss={() => setEventEndTimeOpen(false)}
          onConfirm={({ hours, minutes }) => {
            setEventForm((prev) => ({ ...prev, endTime: formatTime(hours, minutes) }));
            setEventEndTimeOpen(false);
          }}
          hours={parseTime(eventForm.endTime).hours}
          minutes={parseTime(eventForm.endTime).minutes}
        />
      </Portal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  mainGrid: {
    gap: 16,
  },
  mainGridWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  calendarCardWide: {
    flex: 1.2,
  },
  summaryCardWide: {
    flex: 1,
  },
  headerCard: {
    backgroundColor: colors.surfaceBg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  headerIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontWeight: '700',
    color: colors.textStrong,
  },
  headerSubtitle: {
    color: colors.textSubtle,
  },
  card: {
    borderRadius: 16,
    backgroundColor: colors.surfaceBg,
    marginBottom: 16,
  },
  toolbarRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  compactToolbar: { flexWrap: 'wrap', gap: 8 },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  monthLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textStrong,
  },
  selectorRow: {
    marginBottom: 12,
  },
  selectorLabel: {
    marginBottom: 6,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  weekRangeLabel: {
    fontSize: 12,
    opacity: 0.7,
  },
  weekStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  weekDayButton: {
    flexGrow: 1,
    minWidth: 72,
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  weekDayButtonSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  weekDayLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  weekDayCount: {
    fontSize: 11,
    opacity: 0.8,
  },
  weekDayTextSelected: {
    color: colors.onPrimary,
  },
  weekdayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 6,
  },
  weekdayLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 12,
    color: colors.textSubtle,
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    padding: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactDayCell: { minHeight: 36, paddingHorizontal: 2 },
  dayCellMuted: {
    opacity: 0.35,
  },
  dayCellSelected: {
    backgroundColor: colors.accentSoftBg,
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: colors.primary,
  },
  dayNumber: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textStrong,
  },
  dayNumberMuted: {
    color: colors.textFaint,
  },
  dayNumberSelected: {
    color: colors.accentText,
  },
  dayDots: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
  },
  dayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  readinessMarker: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 8,
    height: 8,
  },
  readinessReady: {
    borderRadius: 4,
    backgroundColor: colors.status.green.solid,
  },
  readinessNeeds: {
    borderRadius: 1,
    backgroundColor: colors.status.amber.solid,
  },
  readinessLegend: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 10,
  },
  readinessLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  readinessLegendDot: {
    width: 8,
    height: 8,
  },
  readinessLegendText: {
    fontSize: 12,
    color: colors.textFaint,
  },
  sectionDivider: {
    marginVertical: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  dayHeader: {
    marginBottom: 12,
  },
  dayHeaderTitle: {
    fontWeight: '700',
    color: colors.textStrong,
  },
  dayHeaderSubtitle: {
    color: colors.textSubtle,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    borderRadius: 16,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
  },
  filterChipTextActive: {
    color: colors.onPrimary,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 12,
  },
  emptyState: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyStateText: {
    color: colors.textSubtle,
  },
  itemCard: {
    marginBottom: 12,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemHeaderContent: {
    flex: 1,
    marginLeft: 8,
  },
  itemTitle: {
    fontWeight: '600',
    color: colors.textStrong,
  },
  itemMeta: {
    color: colors.textSubtle,
    fontSize: 12,
  },
  statusChip: {
    height: 24,
  },
  itemDetails: {
    marginTop: 12,
    gap: 6,
  },
  checklistBlock: {
    marginTop: 4,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  checklistLabel: {
    flex: 1,
    fontSize: 14,
  },
  checklistLabelDone: {
    textDecorationLine: 'line-through',
    opacity: 0.6,
  },
  itemDetailText: {
    color: colors.textSecondary,
  },
  itemActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  dialog: {
    backgroundColor: colors.surfaceBg,
  },
  dialogScroll: {
    maxHeight: 420,
  },
  dialogInput: {
    marginTop: 12,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  menuRow: {
    marginTop: 12,
  },
  menuLabel: {
    fontWeight: '600',
    marginBottom: 6,
  },
  assigneeSection: {
    marginTop: 12,
  },
  assigneeList: {
    gap: 8,
  },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
