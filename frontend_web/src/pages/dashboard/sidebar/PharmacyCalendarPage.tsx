import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Checkbox,
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    FormControl,
    IconButton,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Tabs,
    Typography,
    alpha,
    useTheme,
} from "@mui/material";
import {
    Event as EventIcon,
    Assignment as AssignmentIcon,
    Cake as CakeIcon,
    ChevronLeft,
    ChevronRight,
    Add as AddIcon,
    CalendarMonth as CalendarIcon,
    InfoOutlined,
} from "@mui/icons-material";
import {
    addDays,
    addMonths,
    endOfMonth,
    endOfWeek,
    format,
    isSameDay,
    isSameMonth,
    startOfMonth,
    startOfWeek,
    subMonths,
} from "date-fns";
import {
    actOnWorkNote,
    ApiError,
    createCalendarEvent,
    createWorkNote,
    deleteCalendarEvent,
    deleteWorkNote,
    fetchMembershipsByPharmacy,
    getCalendarDraftReadiness,
    pharmacyCalendarToday,
    signOffCalendarWorkNote,
    getCalendarFeed,
    toggleWorkNoteChecklistItem,
    updateCalendarEvent,
    updateWorkNote,
} from "@chemisttasker/shared-core";
import { useSearchParams } from "react-router-dom";
import {
    type ItemType,
    type CalendarItem,
    WEEKDAYS,
    normalizeList,
    toDate,
    formatTimeRange,
    ROLE_LABELS,
    EMPLOYMENT_TYPE_LABELS,
    formatChoiceLabel,
} from "./PharmacyCalendarPage.model";

import PharmacyCalendarDialogs from "./PharmacyCalendarDialogs";
import PharmacyCalendarWeek from "./PharmacyCalendarWeek";
import CalendarTargets from "./CalendarTargets";
import CalendarWeekDrafts, { type CalendarDraftEditor } from "./CalendarWeekDrafts";
import PlannerOccurrenceDialog from "./PlannerOccurrenceDialog";
import CalendarScopeGate, { type CalendarScopeProps } from "../../../features/calendar/CalendarScopeGate";
import CalendarOperationsPanel from "../../../features/calendar/CalendarOperationsPanel";
import { useAdminScope } from "../../../contexts/AdminScopeContext";
import { getSessionGeneration } from "../../../../landing_next/shared/browser-session";

export default function PharmacyCalendarPage({ delegated = false, ownerCalendar = false }: { delegated?: boolean; ownerCalendar?: boolean }) {
    return delegated ? <DelegatedPharmacyCalendar /> : (
        <CalendarScopeGate>{props => <CalendarContent key={JSON.stringify(props.scope)} {...props} ownerCalendar={ownerCalendar} />}</CalendarScopeGate>
    );
}

function DelegatedPharmacyCalendar() {
    const { pharmacyId } = useAdminScope();
    return <CalendarScopeGate delegatedPharmacyId={pharmacyId}>{props =>
        <CalendarContent key={JSON.stringify(props.scope)} {...props} delegated />
    }</CalendarScopeGate>;
}

function calendarLinkDate(value: string | null): Date | null {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = toDate(value);
    return date && Number.isFinite(date.getTime()) && format(date, "yyyy-MM-dd") === value ? date : null;
}

type CalendarAssignee = Awaited<ReturnType<typeof fetchMembershipsByPharmacy>>[number];
type AssigneeDirectory = { status: "loading" | "retryable" | "unavailable" } | { status: "ready"; members: CalendarAssignee[] };
const NO_ASSIGNEES: CalendarAssignee[] = [];
const NO_CALENDAR_ITEMS: CalendarItem[] = [];
type CalendarFeedState = { range: string; status: "loading" | "failed" }
    | { range: string; status: "ready"; items: CalendarItem[] };

function CalendarContent({ scopes: memberships, scope, checking, select: setSelectedPharmacyId, refresh: refreshScope, delegated = false, ownerCalendar = false }: CalendarScopeProps & { delegated?: boolean; ownerCalendar?: boolean }) {
    const selectedPharmacyId = scope.pharmacy_id;
    const canManage = scope.can_manage && !checking;
    const canWriteNotes = scope.can_write_notes && !checking;
    const session = useRef(getSessionGeneration()).current;
    const active = useRef(false), checked = useRef(!checking), feedGeneration = useRef(0);
    checked.current = !checking;
    const isAlive = () => active.current && session === getSessionGeneration();
    const isCurrent = () => isAlive() && checked.current;
    useEffect(() => { active.current = true; return () => { active.current = false; feedGeneration.current++; }; }, []);
    const theme = useTheme();
    const isDarkMode = theme.palette.mode === "dark";
    const pageBg = isDarkMode ? "var(--ct-page-bg, #07111f)" : "#f8fafc";
    const cardBg = isDarkMode ? "var(--ct-elevated-bg, #101b2f)" : "#FFFFFF";
    const subtleBg = isDarkMode ? alpha(theme.palette.common.white, 0.045) : alpha(theme.palette.primary.main, 0.04);
    const hoverBg = isDarkMode ? alpha(theme.palette.primary.light, 0.12) : alpha(theme.palette.primary.main, 0.08);
    const borderColor = isDarkMode ? alpha(theme.palette.common.white, 0.12) : "rgba(15, 23, 42, 0.10)";
    const [searchParams, setSearchParams] = useSearchParams();
    const [localMonth, setCurrentMonth] = useState(() => pharmacyCalendarToday(scope.timezone));
    const [localDay, setSelectedDay] = useState(() => pharmacyCalendarToday(scope.timezone));
    const dateParam = searchParams.get("date");
    // The link owns the selected civil day on the owner and delegated Calendar routes.
    // Other shared Calendar entry points keep their previous date navigation.
    const dateFromUrl = delegated || ownerCalendar;
    const linkedDate = useMemo(() => dateFromUrl ? calendarLinkDate(dateParam) : null, [dateParam, dateFromUrl]);
    const selectedDay = linkedDate ?? localDay;
    const currentMonth = dateFromUrl ? selectedDay : localMonth;
    const [filterType, setFilterType] = useState<ItemType>("all");
    const [planningWeek, setPlanningWeek] = useState(false);
    const [targetsOpen, setTargetsOpen] = useState(false);
    const canOpenTargets = !checking && scope.working_dates === null && (canWriteNotes || canManage);
    const showTargets = targetsOpen && canOpenTargets && selectedPharmacyId !== null;
    const draftEditor = useRef<CalendarDraftEditor>(null);
    const showWeek = planningWeek && scope.can_manage && scope.can_write_notes && scope.working_dates === null;
    const [assignees, setAssignees] = useState<AssigneeDirectory>({ status: "loading" });
    const memberGeneration = useRef(0);
    const [feed, setFeed] = useState<CalendarFeedState | null>(null);
    const [feedVersion, setFeedVersion] = useState(0);
    const [readiness, setReadiness] = useState<{ month: string; days: Record<string, { total: number; unassigned: number; rosterUnconfirmed?: number }> } | null>(null);
    const [changeError, setChangeError] = useState<string | null>(null);
    const [eventModalOpen, setEventModalOpen] = useState(false);
    const [noteModalOpen, setNoteModalOpen] = useState(false);
    const [eventSaving, setEventSaving] = useState(false);
    const [noteSaving, setNoteSaving] = useState(false);
    const [signOffBusy, setSignOffBusy] = useState(false);
    const [editingOccurrence, setEditingOccurrence] = useState<{ pharmacy: number; noteId: number; title: string; date: string; assigneeIds: number[] } | null>(null);
    const checklistInFlight = useRef(new Set<string>());
    const [pendingChecklist, setPendingChecklist] = useState<Set<string>>(() => new Set());
    const [eventError, setEventError] = useState<string | null>(null);
    const [noteError, setNoteError] = useState<string | null>(null);
    const [editingEventId, setEditingEventId] = useState<number | null>(null);
    const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
    const [expandedId, setExpandedId] = useState<number | string | null>(null);
    const selectedDayRef = useRef(selectedDay);
    const currentMonthRef = useRef(currentMonth);
  const [eventForm, setEventForm] = useState({
    title: "",
    date: format(selectedDay, "yyyy-MM-dd"),
    allDay: true,
    startTime: "",
    endTime: "",
    description: "",
    recurrence: {
      freq: "NONE",
      interval: 1,
      until: "",
    },
  });
  const [noteForm, setNoteForm] = useState({
    title: "",
    body: "",
    date: format(selectedDay, "yyyy-MM-dd"),
    notify: false,
    isGeneral: false,
    assigneeIds: [] as number[],
    recurrence: {
      freq: "NONE",
      interval: 1,
      until: "",
    },
  });

    const loadAssignees = useCallback(async () => {
        if (!canWriteNotes || !active.current || !checked.current || session !== getSessionGeneration()) return;
        const request = ++memberGeneration.current;
        const current = () => active.current && checked.current && session === getSessionGeneration() && request === memberGeneration.current;
        setAssignees({ status: "loading" });
        try {
            const members = await fetchMembershipsByPharmacy(selectedPharmacyId);
            if (!current()) return;
            setAssignees({ status: "ready", members: members.filter(member =>
                member.isActive && Number(member.pharmacyId) === selectedPharmacyId && Number.isSafeInteger(member.id) && member.id > 0
            ) });
        } catch (error) {
            if (!current()) return;
            const status = error instanceof ApiError ? error.status : undefined;
            setAssignees({ status: status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429
                ? "unavailable" : "retryable" });
        }
    }, [canWriteNotes, selectedPharmacyId, session]);

    useEffect(() => {
        if (canWriteNotes) void loadAssignees();
        else setAssignees({ status: "loading" });
        return () => { memberGeneration.current++; };
    }, [canWriteNotes, loadAssignees]);

    const pharmacyMembers = assignees.status === "ready" && canWriteNotes ? assignees.members : NO_ASSIGNEES;
    const validAssigneeIds = noteForm.assigneeIds.filter(id => pharmacyMembers.some(member => member.id === id));
    const assigneeSelectionVerified = assignees.status === "ready"
        && validAssigneeIds.length === noteForm.assigneeIds.length;

    useEffect(() => {
        const newDate = format(selectedDay, "yyyy-MM-dd");
        const newPharma = selectedPharmacyId ? String(selectedPharmacyId) : null;
        const currentDate = searchParams.get("date");
        const currentPharma = searchParams.get("pharmacy_id");

        // keep search params in sync for deep link without causing loops
        if (!delegated && (currentDate !== newDate || currentPharma !== newPharma)) {
            const params = new URLSearchParams(searchParams);
            params.set("date", newDate);
            if (newPharma) {
                params.set("pharmacy_id", newPharma);
            } else {
                params.delete("pharmacy_id");
            }
            setSearchParams(params, { replace: true });
        }

        setEventForm(prev => ({ ...prev, date: newDate }));
        setNoteForm(prev => ({ ...prev, date: newDate }));
    }, [delegated, selectedDay, selectedPharmacyId, setSearchParams]);

    useEffect(() => {
        selectedDayRef.current = selectedDay;
        currentMonthRef.current = currentMonth;
    }, [selectedDay, currentMonth]);

    const dateRange = useMemo(() => {
        const start = showWeek ? startOfWeek(selectedDay, { weekStartsOn: 1 }) : startOfMonth(currentMonth);
        const end = showWeek ? endOfWeek(selectedDay, { weekStartsOn: 1 }) : endOfMonth(start);
        return {
            from: format(start, "yyyy-MM-dd"),
            to: format(end, "yyyy-MM-dd"),
        };
    }, [currentMonth, selectedDay, showWeek]);

    // An empty day is known only after this pharmacy's current range has loaded.
    const range = `${dateRange.from}:${dateRange.to}`;
    const currentFeed = !checking && feed?.range === range ? feed : null;
    const items = currentFeed?.status === "ready" ? currentFeed.items : NO_CALENDAR_ITEMS;
    const loading = !checking && (!currentFeed || currentFeed.status === "loading");

    const loadFeed = useCallback(async () => {
        const request = ++feedGeneration.current;
        const current = () => isCurrent() && request === feedGeneration.current;
        if (!selectedPharmacyId || checking || !isCurrent()) return;
        setFeed({ range, status: "loading" });
        setChangeError(null);
        try {
            const feed = await getCalendarFeed({
                pharmacy_id: selectedPharmacyId,
                date_from: dateRange.from,
                date_to: dateRange.to,
            });
            const eventsRaw = normalizeList(feed?.events);
            const notesRaw = normalizeList(feed?.work_notes);

            const mappedEvents: CalendarItem[] = normalizeList(eventsRaw).map((evt: any) => {
                const dateObj = toDate(evt.date) ?? new Date();
                const type: CalendarItem["type"] = evt.source === "birthday" ? "birthday" : "event";
                const rawId = evt.id;
                const id = typeof rawId === "number" ? rawId : String(rawId ?? "");
                const seriesId = evt.series_id ?? (typeof rawId === "number" ? rawId : undefined);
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
                    readOnly: evt.source !== "manual",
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
                        "Assignee"
                );
                const rawId = note.id;
                const id = typeof rawId === "number" ? rawId : String(rawId ?? "");
                const seriesId = note.series_id ?? (typeof rawId === "number" ? rawId : undefined);
                return {
                    id,
                    seriesId,
                    isOccurrence: Boolean(note.is_occurrence),
                    type: "note",
                    title: note.title,
                    date: dateObj,
                    time: typeof note.due_time === "string" ? note.due_time.slice(0, 5) : undefined,
                    allDay: !note.due_time,
                    source: "work_note",
                    assignees: assigneeNames,
                    completedBy: Array.isArray(note.completed_by) ? note.completed_by : [],
                    checklistItems: ((note.checklist_items ?? note.checklistItems ?? []) as any[]).map((line: any) => ({
                        id: line.id,
                        label: line.label,
                        done: Boolean(line.done),
                        completedBy: Array.isArray(line.completed_by) ? line.completed_by : line.completedBy,
                    })),
                    assigneeMembershipIds: (note.assignees ?? []).map((a: any) => a.membershipId ?? a.membership_id),
                    status: (note.status ?? "").toString().toUpperCase(),
                    noteData: note,
                };
            });

            const combined = [...mappedEvents, ...mappedNotes].filter(item => scope.working_dates === null || (item.type !== "birthday" && scope.working_dates.includes(format(item.date, "yyyy-MM-dd"))));
            if (current()) { setFeed({ range, status: "ready", items: combined }); setFeedVersion(value => value + 1); }
        } catch (e: any) {
            if (!current()) return;
            setFeed({ range, status: "failed" });
            if (e?.status === 403) void refreshScope();
        }
    }, [selectedPharmacyId, dateRange.from, dateRange.to, range, checking, session, refreshScope, scope.working_dates]);

    useEffect(() => {
        void loadFeed();
        return () => { feedGeneration.current++; };
    }, [loadFeed]);

    const canPlan = scope.can_manage && scope.can_write_notes && scope.working_dates === null;
    const readinessMonth = format(startOfMonth(currentMonth), "yyyy-MM-dd");
    useEffect(() => {
        if (!canPlan || !selectedPharmacyId || checking) { setReadiness(null); return; }
        const controller = new AbortController();
        getCalendarDraftReadiness(selectedPharmacyId, readinessMonth, controller.signal).then(result => {
            if (controller.signal.aborted || !isCurrent()) return;
            setReadiness({
                month: readinessMonth,
                days: Object.fromEntries(result.days.map(row => [row.date, { total: row.total, unassigned: row.unassigned, rosterUnconfirmed: row.roster_unconfirmed }])),
            });
        }).catch((cause: unknown) => {
            if (controller.signal.aborted || !isCurrent()) return;
            setReadiness(null);
            if (cause instanceof ApiError && cause.status === 403) void refreshScope();
        });
        return () => controller.abort();
    }, [canPlan, selectedPharmacyId, readinessMonth, checking, refreshScope]);

    const readinessForDay = (day: Date): "ready" | "roster" | "needs" | null => {
        if (!canPlan || checking || readiness?.month !== readinessMonth) return null;
        const key = format(day, "yyyy-MM-dd");
        const drafts = readiness.days[key] ?? { total: 0, unassigned: 0, rosterUnconfirmed: undefined };
        const dayNotes = getEventsForDay(day).filter(item => item.type === "note" && !item.noteData?.is_general);
        const planned = drafts.total + dayNotes.length;
        if (!planned) return null;
        const unassigned = drafts.unassigned + dayNotes.filter(item => (item.assigneeMembershipIds?.length ?? 0) === 0).length;
        if (unassigned > 0) return "needs";
        return drafts.total && !dayNotes.length && drafts.rosterUnconfirmed === 0 ? "ready" : "roster";
    };

    const selectDay = (day: Date, openNote = false) => {
        if (!dateFromUrl) {
            setSelectedDay(day);
            return;
        }
        const date = format(day, "yyyy-MM-dd");
        if (date === dateParam && (openNote || !searchParams.has("note_id"))) return;
        setSearchParams(previous => {
            const next = new URLSearchParams(previous);
            next.set("date", date);
            if (!openNote) next.delete("note_id");
            return next;
        }, { replace: true });
    };

    useEffect(() => {
        if (!dateFromUrl && dateParam) {
            const parsed = toDate(dateParam);
            if (parsed) {
                if (!isSameDay(parsed, selectedDayRef.current)) {
                    setSelectedDay(parsed);
                }
                if (!isSameMonth(parsed, currentMonthRef.current)) {
                    setCurrentMonth(parsed);
                }
            }
        }

        const noteParam = searchParams.get("note_id");
        if (noteParam) {
            const noteId = Number(noteParam);
            if (Number.isFinite(noteId)) {
                const target = items.find((itm) => itm.type === "note" && (itm.seriesId === noteId || itm.id === noteId));
                if (target) {
                    setExpandedId(target.id);
                    if (!isSameDay(target.date, selectedDayRef.current)) {
                        selectDay(target.date, true);
                    }
                    if (!dateFromUrl && !isSameMonth(target.date, currentMonthRef.current)) {
                        setCurrentMonth(target.date);
                    }
                }
            }
        }
    }, [searchParams, items, dateFromUrl, dateParam]);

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
        const noteId = typeof item.id === "number" ? item.id : item.seriesId;
        if (!noteId || signOffBusy || !isCurrent() || item.isOccurrence || item.noteData?.recurrence?.freq) return;
        setSignOffBusy(true);
        setChangeError(null);
        try {
            await signOffCalendarWorkNote(selectedPharmacyId, noteId);
            if (isCurrent()) await loadFeed();
        } catch (e: any) {
            if (!isCurrent()) return;
            if (e?.status === 403) void refreshScope();
            setChangeError(e?.status === 400
                ? "Only completed work can be signed off. Reload the calendar and check the note."
                : "The sign-off was not confirmed. Reload to check the note before retrying.");
        } finally {
            if (isCurrent()) setSignOffBusy(false);
        }
    };

    const getEventsForDay = (day: Date) => (checking ? [] : items).filter(item => isSameDay(item.date, day));

    const filteredItems = useMemo(() => {
        if (!selectedDay || checking) return [];
        return items
            .filter(item => isSameDay(item.date, selectedDay))
            .filter(item => {
                if (filterType === "all") return true;
                if (filterType === "events") return item.type === "event";
                if (filterType === "notes") return item.type === "note";
                if (filterType === "birthdays") return item.type === "birthday";
                return true;
            });
    }, [selectedDay, items, filterType, checking]);

    const handlePrevMonth = () => {
        if (dateFromUrl) return selectDay(subMonths(selectedDay, 1));
        setCurrentMonth(prev => subMonths(prev, 1));
        setSelectedDay(prev => subMonths(prev, 1));
    };
    const handleNextMonth = () => {
        if (dateFromUrl) return selectDay(addMonths(selectedDay, 1));
        setCurrentMonth(prev => addMonths(prev, 1));
        setSelectedDay(prev => addMonths(prev, 1));
    };
    const handleToday = () => {
        const today = pharmacyCalendarToday(scope.timezone);
        if (dateFromUrl) return selectDay(today);
        setCurrentMonth(today);
        setSelectedDay(today);
    };

    const handleOpenEventModal = () => {
        if (!canManage || !isCurrent()) return;
        setEventError(null);
        setEditingEventId(null);
        setEventForm(prev => ({
            ...prev,
            date: format(selectedDay, "yyyy-MM-dd"),
            title: "",
            description: "",
            startTime: "",
            endTime: "",
            allDay: true,
            recurrence: {
                freq: "NONE",
                interval: 1,
                until: "",
            },
        }));
        setEventModalOpen(true);
    };

    const handleOpenNoteModal = () => {
        if (!canWriteNotes || !isCurrent()) return;
        setNoteError(null);
        setEditingNoteId(null);
        setNoteForm({
            title: "",
            body: "",
            date: format(selectedDay, "yyyy-MM-dd"),
            notify: false,
            isGeneral: false,
            assigneeIds: [],
            recurrence: {
                freq: "NONE",
                interval: 1,
                until: "",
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
      title: evt.title || "",
      description: evt.description || "",
      date: evt.date || format(selectedDay, "yyyy-MM-dd"),
      allDay: Boolean(evt.all_day ?? true),
      startTime: evt.start_time || "",
      endTime: evt.end_time || "",
      recurrence: {
        freq: (rec.freq || "NONE").toString().toUpperCase(),
        interval: Number(rec.interval || 1),
        until: rec.until_date || "",
      },
    });
    setEventModalOpen(true);
  };

  const handleCreateOrUpdateEvent = async () => {
    if (!selectedPharmacyId || !canManage || !isCurrent()) return;
    if (!eventForm.title.trim()) {
      setEventError("Title is required.");
      return;
        }
        setEventSaving(true);
        setEventError(null);
        try {
      const recurrence =
        eventForm.recurrence.freq !== "NONE"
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
        await updateCalendarEvent(editingEventId, payload);
      } else {
        await createCalendarEvent(payload);
      }
            if (!isAlive()) return;
            setEventModalOpen(false);
            setEditingEventId(null);
            void loadFeed();
        } catch (e: any) {
            if (isAlive()) setEventError(e?.message || "Failed to save event.");
        } finally {
            if (isAlive()) setEventSaving(false);
        }
    };

    const checklistKey = (item: CalendarItem, lineId: number) =>
        `${selectedPharmacyId}:${getBaseItemId(item)}:${format(item.date, "yyyy-MM-dd")}:${lineId}`;

    const handleToggleChecklist = async (item: CalendarItem, lineId: number, checked: boolean) => {
        if (!canWriteNotes || !isCurrent() || !item.noteData || currentFeed?.status !== "ready") return;
        const baseId = getBaseItemId(item);
        if (!baseId) return;
        const key = checklistKey(item, lineId);
        if (checklistInFlight.current.has(key)) return;
        checklistInFlight.current.add(key);
        setPendingChecklist(new Set(checklistInFlight.current));
        setChangeError(null);
        try {
            await toggleWorkNoteChecklistItem(baseId, lineId, { occurrence_date: format(item.date, "yyyy-MM-dd"), checked });
            if (isCurrent()) await loadFeed();
        } catch {
            if (isCurrent()) {
                setChangeError("The checklist change wasn't confirmed. Check the latest state before trying again.");
                await loadFeed();
            }
        } finally {
            checklistInFlight.current.delete(key);
            setPendingChecklist(new Set(checklistInFlight.current));
        }
    };

  const handleEditNote = (item: CalendarItem) => {
    if (!canWriteNotes || !isCurrent() || !item.noteData) return;
    const note = item.noteData;
    if (note.planner_managed && !canManage) return;
    const baseId = getBaseItemId(item);
    if (!baseId) return;
    if (item.isOccurrence) {
        if (canManage && !note.is_general) setEditingOccurrence({
            pharmacy: selectedPharmacyId, noteId: baseId, title: item.title, date: format(item.date, "yyyy-MM-dd"),
            assigneeIds: item.assigneeMembershipIds?.filter(id => Number.isFinite(id)) ?? [],
        });
        return;
    }
    setEditingNoteId(baseId);
    setNoteError(null);
    const rec = note.recurrence || {};
    setNoteForm({
      title: note.title || "",
      body: note.body || "",
      date: note.date || format(selectedDay, "yyyy-MM-dd"),
      notify: Boolean(note.notify_on_shift_start),
      isGeneral: Boolean(note.is_general),
      assigneeIds: item.assigneeMembershipIds?.filter((id) => Number.isFinite(id)) ?? [],
      recurrence: {
        freq: (rec.freq || "NONE").toString().toUpperCase(),
        interval: Number(rec.interval || 1),
        until: rec.until_date || "",
      },
    });
    setNoteModalOpen(true);
  };

    const handleCreateOrUpdateNote = async () => {
        if (!selectedPharmacyId || !canWriteNotes || !isCurrent() || noteSaving || (!noteForm.isGeneral && !assigneeSelectionVerified)) return;
        if (!noteForm.title.trim()) {
            setNoteError("Title is required.");
            return;
        }
        setNoteSaving(true);
        setNoteError(null);
        try {
      const recurrence =
        noteForm.recurrence.freq !== "NONE"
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
                await updateWorkNote(editingNoteId, payload);
            } else {
                await createWorkNote(payload);
            }
            if (!isAlive()) return;
            setNoteModalOpen(false);
            setEditingNoteId(null);
            void loadFeed();
        } catch (e: any) {
            if (isAlive()) setNoteError(e?.message || "Failed to save work note.");
        } finally {
            if (isAlive()) setNoteSaving(false);
        }
    };

    const getBaseItemId = (item: CalendarItem) => {
        if (item.seriesId) return item.seriesId;
        if (typeof item.id === "number") return item.id;
        const parsed = Number.parseInt(String(item.id), 10);
        return Number.isFinite(parsed) ? parsed : null;
    };

    const getTypeColor = (type: CalendarItem["type"]) => {
        switch (type) {
            case "event": return theme.palette.primary.main;
            case "note": return "#f59e0b";
            case "birthday": return "#10b981";
            default: return theme.palette.primary.main;
        }
    };

    const getTypeIcon = (type: CalendarItem["type"]) => {
        switch (type) {
            case "event": return <EventIcon fontSize="small" />;
            case "note": return <AssignmentIcon fontSize="small" />;
            case "birthday": return <CakeIcon fontSize="small" />;
            default: return <EventIcon fontSize="small" />;
        }
    };

    const getMemberLabel = (member: any) => {
        const userDetails = member?.userDetails ?? member?.user_details ?? member?.user ?? {};
        const fullName =
            userDetails?.fullName ||
            userDetails?.full_name ||
            [userDetails?.firstName ?? userDetails?.first_name, userDetails?.lastName ?? userDetails?.last_name]
                .filter(Boolean)
                .join(" ");
        const name =
            member?.invitedName ||
            member?.invited_name ||
            member?.name ||
            fullName ||
            userDetails?.email ||
            member?.email ||
            `Member ${member?.id ?? ""}`;
        const details = [
            formatChoiceLabel(member?.role, ROLE_LABELS),
            member?.jobTitle ?? member?.job_title,
            formatChoiceLabel(member?.employmentType ?? member?.employment_type, EMPLOYMENT_TYPE_LABELS),
        ].filter(Boolean);
        return [name, ...details].join(" | ");
    };

    const plannerMembers = pharmacyMembers.filter(member => member.status === "ACCEPTED" && member.role !== "CONTACT")
        .map(member => ({ id: member.id, label: getMemberLabel(member) }));

    const getPharmacyId = (m: any) =>
        m?.pharmacyId ?? m?.pharmacy_id ?? m?.pharmacyDetail?.id ?? m?.pharmacy?.id ?? null;

    const getPharmacyLabel = (m: any) =>
        m?.pharmacyName || m?.name ||
        m?.pharmacyDetail?.name ||
        m?.pharmacy?.name ||
        (getPharmacyId(m) !== null
            ? `Pharmacy ${getPharmacyId(m)}`
            : `Pharmacy ${m?.id ?? ""}`);

    const noPharmacies = memberships.length === 0;

    return (
        <Box sx={{ p: { xs: 2, md: 4 }, minHeight: "100vh", bgcolor: pageBg, color: "text.primary" }}>
            <Paper
                elevation={0}
                sx={{
                    p: 3,
                    mb: 3,
                    borderRadius: 3,
                    background: cardBg,
                    border: "1px solid",
                    borderColor,
                }}
            >
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={2}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                        <Box
                            sx={{
                                width: 48,
                                height: 48,
                                borderRadius: 2,
                                background: theme.palette.primary.main,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "white",
                            }}
                        >
                            <CalendarIcon />
                        </Box>
                        <Box>
                            <Typography
                                variant="h5"
                                component="h1"
                                sx={{
                                    fontWeight: 700,
                                    fontFamily: '"Inter", "Roboto", sans-serif',
                                    letterSpacing: "-0.02em",
                                }}
                            >
                                Pharmacy Calendar
                            </Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ fontFamily: '"Inter", sans-serif' }}>
                                View pharmacy events, work notes, and birthdays
                            </Typography>
                        </Box>
                    </Box>
                    {!showTargets && <Stack direction="row" spacing={1.5}>
                        <Button
                            variant="outlined"
                            startIcon={<AddIcon />}
                            disabled={!canManage}
                            onClick={handleOpenEventModal}
                            sx={{
                                borderRadius: 2,
                                textTransform: "none",
                                fontWeight: 600,
                                fontFamily: '"Inter", sans-serif',
                                px: 2.5,
                            }}
                        >
                            Add Event
                        </Button>
                        <Button
                            variant="contained"
                            startIcon={<AssignmentIcon />}
                            disabled={!canWriteNotes}
                            onClick={handleOpenNoteModal}
                            sx={{
                                borderRadius: 2,
                                textTransform: "none",
                                fontWeight: 600,
                                fontFamily: '"Inter", sans-serif',
                                px: 2.5,
                                background: theme.palette.primary.main,
                                boxShadow: `0 4px 14px 0 ${alpha(theme.palette.primary.main, 0.4)}`,
                                "&:hover": {
                                    background: theme.palette.primary.dark,
                                },
                            }}
                        >
                            Add Work Note
                        </Button>
                    </Stack>}
                </Stack>

                <Stack direction={{ xs: "column", sm: "row" }} spacing={2} mt={2} alignItems={{ xs: "flex-start", sm: "center" }}>
                    <FormControl size="small" sx={{ minWidth: 220 }}>
                        <InputLabel id="pharmacy-select-label">Pharmacy</InputLabel>
                        <Select
                            labelId="pharmacy-select-label"
                            value={selectedPharmacyId ?? ""}
                            label="Pharmacy"
                            onChange={(e) => {
                                const date = format(selectedDay, "yyyy-MM-dd");
                                const raw = e.target.value;
                                if (typeof raw === "string" && raw === "") {
                                    setSelectedPharmacyId(null, date);
                                    return;
                                }
                                const nextId = Number(raw);
                                setSelectedPharmacyId(Number.isFinite(nextId) ? nextId : null, date);
                            }}
                            disabled={checking || memberships.length === 0}
                        >
                            {memberships.map((m) => (
                                <MenuItem key={m.id} value={getPharmacyId(m) ?? ""}>
                                    {getPharmacyLabel(m)}
                                </MenuItem>
                            ))}
                        </Select>
                    </FormControl>
                    <Typography variant="body2" color="text.secondary" sx={{ fontFamily: '"Inter", sans-serif' }}>
                        Showing items for the selected pharmacy. Org-wide events not included yet.
                    </Typography>
                </Stack>
            </Paper>

            {checking && <Alert severity="info" sx={{ mb: 2 }}>Checking calendar access…</Alert>}
            {!checking && scope.working_dates !== null && <Alert severity="info" sx={{ mb: 2 }}>
                Read-only calendar for your confirmed working days: {scope.working_dates.join(", ") || "None"}. Other days, birthdays and staff details are not available.
            </Alert>}
            {!checking && scope.working_dates === null && !scope.can_manage && <Alert severity="info" sx={{ mb: 2 }}>Events are read-only. {scope.can_write_notes ? "You can manage work notes." : "Work notes are read-only."}</Alert>}
            {canOpenTargets && <Stack direction="row" gap={1} flexWrap="wrap" mb={2} role="group" aria-label="Calendar view">
                <Button aria-pressed={!showWeek && !showTargets} variant={!showWeek && !showTargets ? "contained" : "outlined"} onClick={() => { setTargetsOpen(false); setPlanningWeek(false); }} sx={{ minHeight: 44 }}>Calendar</Button>
                {canManage && canWriteNotes && <Button aria-pressed={showWeek && !showTargets} variant={showWeek && !showTargets ? "contained" : "outlined"} onClick={() => { setTargetsOpen(false); setPlanningWeek(true); }} sx={{ minHeight: 44 }}>Planner</Button>}
                <Button aria-pressed={showTargets} variant={showTargets ? "contained" : "outlined"} onClick={() => setTargetsOpen(true)} sx={{ minHeight: 44 }}>KPIs</Button>
            </Stack>}
            {showTargets && selectedPharmacyId !== null ? <CalendarTargets key={`${session}:${selectedPharmacyId}`} pharmacy={selectedPharmacyId} name={scope.name} /> : <>
            {showWeek && !checking && <PharmacyCalendarWeek date={selectedDay} items={items} status={currentFeed?.status}
                select={date => { selectDay(date); if (!dateFromUrl) setCurrentMonth(date); }} goToday={handleToday} addDraft={() => draftEditor.current?.open()} addEvent={handleOpenEventModal}
                addNote={handleOpenNoteModal} editEvent={handleEditEvent} editNote={handleEditNote}
                signOffNote={item => void handleSignOff(item)} signOffBusy={signOffBusy}
                toggleChecklist={canWriteNotes ? (item, line, checked) => void handleToggleChecklist(item, line.id, checked) : undefined}
                isChecklistPending={(item, line) => pendingChecklist.has(checklistKey(item, line.id))} />}
            {showWeek && !checking && <CalendarWeekDrafts editorRef={draftEditor} key={`${selectedPharmacyId}:${dateRange.from}`} pharmacy={selectedPharmacyId} pharmacyName={scope.name}
                week={dateRange.from} date={format(selectedDay, "yyyy-MM-dd")} members={plannerMembers}
                directoryReady={assignees.status === "ready"} retryDirectory={() => void loadAssignees()}
                isCurrent={isCurrent} onPublish={() => void loadFeed()} onDenied={() => void refreshScope()} activity={feedVersion} />}
            {!checking && <CalendarOperationsPanel scope={scope} date={format(selectedDay, "yyyy-MM-dd")} onDenied={refreshScope} />}
            {(currentFeed?.status === "failed" || (!checking && changeError)) && (
                <Alert severity="error" action={<Button onClick={() => void loadFeed()}>Retry calendar</Button>} sx={{ mb: 3, borderRadius: 2 }}>
                    {currentFeed?.status === "failed" ? "Unable to load calendar data." : changeError}
                </Alert>
            )}

            {noPharmacies ? (
                <Alert severity="info" sx={{ borderRadius: 2 }}>
                    You don't have any active pharmacy memberships, so the calendar is empty for now.
                </Alert>
            ) : !showWeek ? (
                <Stack direction={{ xs: "column", lg: "row" }} spacing={3}>
                    <Paper
                        elevation={0}
                        sx={{
                            flex: 2,
                            p: 3,
                            borderRadius: 3,
                            background: cardBg,
                            border: "1px solid",
                            borderColor,
                            position: "relative",
                        }}
                    >
                        {loading && (
                            <Box
                                sx={{
                                    position: "absolute",
                                    inset: 0,
                                    bgcolor: subtleBg,
                                    zIndex: 1,
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    borderRadius: 3,
                                }}
                            >
                                <CircularProgress size={32} />
                            </Box>
                        )}
                        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={3}>
                            <Stack direction="row" alignItems="center" spacing={2}>
                                <Typography
                                    variant="h5"
                                    sx={{
                                        fontWeight: 700,
                                        fontFamily: '"Inter", sans-serif',
                                        letterSpacing: "-0.01em",
                                    }}
                                >
                                    {format(currentMonth, "MMMM yyyy")}
                                </Typography>
                                <Stack direction="row" spacing={0.5}>
                                    <IconButton
                                        onClick={handlePrevMonth}
                                        size="small"
                                        sx={{
                                            border: "1px solid",
                                            borderColor: "divider",
                                            borderRadius: 1.5,
                                            "&:hover": { bgcolor: hoverBg },
                                        }}
                                    >
                                        <ChevronLeft fontSize="small" />
                                    </IconButton>
                                    <IconButton
                                        onClick={handleNextMonth}
                                        size="small"
                                        sx={{
                                            border: "1px solid",
                                            borderColor: "divider",
                                            borderRadius: 1.5,
                                            "&:hover": { bgcolor: hoverBg },
                                        }}
                                    >
                                        <ChevronRight fontSize="small" />
                                    </IconButton>
                                </Stack>
                            </Stack>
                            <Button
                                variant="text"
                                onClick={handleToday}
                                sx={{
                                    textTransform: "none",
                                    fontWeight: 600,
                                    fontFamily: '"Inter", sans-serif',
                                    color: theme.palette.primary.main,
                                }}
                            >
                                Today
                            </Button>
                        </Stack>

                        <Box
                            sx={{
                                display: "grid",
                                gridTemplateColumns: "repeat(7, 1fr)",
                                mb: 1,
                            }}
                        >
                            {WEEKDAYS.map(day => (
                                <Typography
                                    key={day}
                                    sx={{
                                        textAlign: "center",
                                        py: 1.5,
                                        fontWeight: 600,
                                        fontSize: "0.75rem",
                                        color: "text.secondary",
                                        fontFamily: '"Inter", sans-serif',
                                        letterSpacing: "0.05em",
                                    }}
                                >
                                    {day}
                                </Typography>
                            ))}
                        </Box>

                        <Box
                            sx={{
                                display: "grid",
                                gridTemplateColumns: "repeat(7, 1fr)",
                                gap: 0.5,
                            }}
                        >
                            {calendarDays.map((day, idx) => {
                                const dayEvents = getEventsForDay(day);
                                const dayReadiness = readinessForDay(day);
                                const readinessLabel = dayReadiness === "ready" ? "Ready to publish" : dayReadiness === "roster" ? "Roster review needed" : "Needs assignment";
                                const isCurrentMonth = isSameMonth(day, currentMonth);
                                const isSelected = isSameDay(day, selectedDay);
                                const isTodayDate = isSameDay(day, pharmacyCalendarToday(scope.timezone));

                                return (
                                    <Box
                                        key={idx}
                                        onClick={() => selectDay(day)}
                                        sx={{
                                            aspectRatio: "1",
                                            p: 0.75,
                                            cursor: "pointer",
                                            borderRadius: 2,
                                            position: "relative",
                                            transition: "all 0.2s ease",
                                            bgcolor: isSelected
                                                ? alpha(theme.palette.primary.main, isDarkMode ? 0.22 : 0.1)
                                                : "transparent",
                                            border: "2px solid",
                                            borderColor: isSelected
                                                ? theme.palette.primary.main
                                                : isTodayDate
                                                    ? alpha(theme.palette.primary.main, 0.3)
                                                    : "transparent",
                                            "&:hover": {
                                                bgcolor: hoverBg,
                                            },
                                        }}
                                    >
                                        <Typography
                                            sx={{
                                                fontWeight: isTodayDate || isSelected ? 700 : 500,
                                                fontSize: "0.9rem",
                                                fontFamily: '"Inter", sans-serif',
                                                color: !isCurrentMonth
                                                    ? "text.disabled"
                                                    : isSelected
                                                        ? theme.palette.primary.main
                                                        : isTodayDate
                                                            ? theme.palette.primary.main
                                                            : "text.primary",
                                            }}
                                        >
                                            {format(day, "d")}
                                        </Typography>

                                        {dayReadiness && (
                                            <Box
                                                component="span"
                                                role="img"
                                                aria-label={`${format(day, "MMMM d")}: ${readinessLabel.toLowerCase()}`}
                                                title={readinessLabel}
                                                sx={{
                                                    position: "absolute",
                                                    top: 5,
                                                    right: 5,
                                                    width: 8,
                                                    height: 8,
                                                    borderRadius: dayReadiness === "needs" ? 1 : "50%",
                                                    bgcolor: dayReadiness === "ready" ? "success.main" : dayReadiness === "roster" ? "info.main" : "warning.main",
                                                }}
                                            />
                                        )}

                                        {dayEvents.length > 0 && (
                                            <Stack
                                                direction="row"
                                                spacing={0.3}
                                                sx={{
                                                    position: "absolute",
                                                    bottom: 4,
                                                    left: "50%",
                                                    transform: "translateX(-50%)",
                                                }}
                                            >
                                                {dayEvents.slice(0, 3).map((event, i) => (
                                                    <Box
                                                        key={i}
                                                        sx={{
                                                            width: 6,
                                                            height: 6,
                                                            borderRadius: "50%",
                                                            bgcolor: getTypeColor(event.type),
                                                        }}
                                                    />
                                                ))}
                                            </Stack>
                                        )}
                                    </Box>
                                );
                            })}
                        </Box>

                        <Stack direction="row" gap={{ xs: 1.25, sm: 2.5 }} flexWrap="wrap" mt={3} pt={2} borderTop="1px solid" sx={{ borderColor: "divider" }}>
                            {([
                                { label: "Events", color: theme.palette.primary.main, square: false },
                                { label: "Work Notes", color: "#f59e0b", square: false },
                                { label: "Birthdays", color: "#10b981", square: false },
                                ...(canPlan ? [
                                    { label: "Ready to publish", color: theme.palette.success.main, square: false },
                                    { label: "Roster review needed", color: theme.palette.info.main, square: false },
                                    { label: "Needs assignment", color: theme.palette.warning.main, square: true },
                                ] : []),
                            ]).map(item => (
                                <Stack key={item.label} direction="row" alignItems="center" spacing={1}>
                                    <Box sx={{ width: 8, height: 8, borderRadius: item.square ? 1 : "50%", bgcolor: item.color }} />
                                    <Typography
                                        variant="caption"
                                        sx={{ color: "text.secondary", fontFamily: '"Inter", sans-serif' }}
                                    >
                                        {item.label}
                                    </Typography>
                                </Stack>
                            ))}
                        </Stack>
                    </Paper>

                    <Paper
                        elevation={0}
                        sx={{
                            flex: 1,
                            p: 3,
                            borderRadius: 3,
                            background: cardBg,
                            border: "1px solid",
                            borderColor,
                            minWidth: { lg: 360 },
                            maxHeight: { lg: "75vh" },
                            overflowY: "auto",
                        }}
                    >
                        <Typography
                            variant="h6"
                            sx={{
                                fontWeight: 700,
                                fontFamily: '"Inter", sans-serif',
                                mb: 2,
                                letterSpacing: "-0.01em",
                            }}
                        >
                            {format(selectedDay, "MMMM d, yyyy")}
                        </Typography>

                        <Tabs
                            value={filterType}
                            onChange={(_, newValue) => setFilterType(newValue)}
                            variant="scrollable"
                            scrollButtons="auto"
                            sx={{
                                mb: 3,
                                "& .MuiTab-root": {
                                    textTransform: "none",
                                    fontWeight: 600,
                                    fontFamily: '"Inter", sans-serif',
                                    minHeight: 40,
                                    fontSize: "0.85rem",
                                },
                                "& .MuiTabs-indicator": {
                                    height: 3,
                                    borderRadius: 1.5,
                                },
                            }}
                        >
                            <Tab label="All" value="all" />
                            <Tab label="Events" value="events" icon={<EventIcon sx={{ fontSize: 16 }} />} iconPosition="start" />
                            <Tab label="Notes" value="notes" icon={<AssignmentIcon sx={{ fontSize: 16 }} />} iconPosition="start" />
                            <Tab label="Birthdays" value="birthdays" icon={<CakeIcon sx={{ fontSize: 16 }} />} iconPosition="start" />
                        </Tabs>

                        <Stack spacing={2}>
                            {filteredItems.map((item) => (
                                <Card
                                    key={item.id}
                                    component="article"
                                    aria-label={item.title}
                                    variant="outlined"
                                    sx={{
                                        borderRadius: 2.5,
                                        border: "1px solid",
                                        borderColor: "divider",
                                        transition: "all 0.2s ease",
                                        cursor: "pointer",
                                        "&:hover": {
                                            borderColor: getTypeColor(item.type),
                                            boxShadow: `0 4px 12px ${alpha(getTypeColor(item.type), 0.15)}`,
                                        },
                                    }}
                                    onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                                >
                                    <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                                        <Stack direction="row" spacing={1.5} alignItems="flex-start">
                                            <Box
                                                sx={{
                                                    width: 36,
                                                    height: 36,
                                                    borderRadius: 2,
                                                    bgcolor: alpha(getTypeColor(item.type), 0.12),
                                                    color: getTypeColor(item.type),
                                                    display: "flex",
                                                    alignItems: "center",
                                                    justifyContent: "center",
                                                    flexShrink: 0,
                                                }}
                                            >
                                                {getTypeIcon(item.type)}
                                            </Box>
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Stack direction="row" justifyContent="space-between" alignItems="start" mb={0.5}>
                                                    <Box
                                                        component="button"
                                                        type="button"
                                                        aria-expanded={expandedId === item.id}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            setExpandedId(expandedId === item.id ? null : item.id);
                                                        }}
                                                        sx={{
                                                            ...theme.typography.subtitle2,
                                                            color: 'text.primary',
                                                            background: 'none',
                                                            border: 0,
                                                            p: 0,
                                                            textAlign: 'left',
                                                            overflowWrap: 'anywhere',
                                                            cursor: 'pointer',
                                                            fontWeight: 600,
                                                            lineHeight: 1.3,
                                                            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 3 },
                                                        }}
                                                    >
                                                        {item.title}
                                                    </Box>
                                                    {item.readOnly && (
                                                        <Chip
                                                            label="Read-only"
                                                            size="small"
                                                            sx={{
                                                                height: 20,
                                                                fontSize: "0.65rem",
                                                                bgcolor: alpha(theme.palette.secondary.main, 0.1),
                                                                color: theme.palette.secondary.main,
                                                            }}
                                                        />
                                                    )}
                                                </Stack>

                                                <Typography
                                                    variant="body2"
                                                    sx={{
                                                        color: "text.secondary",
                                                        fontFamily: '"Inter", sans-serif',
                                                        fontSize: "0.8rem",
                                                        mb: item.assignees || item.status ? 1 : 0,
                                                    }}
                                                >
                                                    {item.allDay ? "All Day" : item.time || "Time not set"}
                                                </Typography>

                                                {item.assignees && (
                                                    <Stack direction="row" spacing={0.5} flexWrap="wrap" mb={0.5}>
                                                        {item.assignees.map((assignee, idx) => (
                                                            <Chip
                                                                key={idx}
                                                                label={assignee}
                                                                size="small"
                                                                sx={{
                                                                    height: 22,
                                                                    fontSize: "0.7rem",
                                                                    fontFamily: '"Inter", sans-serif',
                                                                    bgcolor: alpha(theme.palette.primary.main, 0.08),
                                                                }}
                                                            />
                                                        ))}
                                                    </Stack>
                                                )}

                                                {item.status && (
                                                    <Chip
                                                        label={item.status}
                                                        size="small"
                                                        sx={{
                                                            height: 22,
                                                            fontSize: "0.7rem",
                                                            fontWeight: 600,
                                                            bgcolor: item.status === "OPEN"
                                                                ? alpha("#f59e0b", 0.12)
                                                                : alpha("#10b981", 0.12),
                                                            color: item.status === "OPEN" ? "#d97706" : "#059669",
                                                        }}
                                                    />
                                                )}
                                                {expandedId === item.id && (
                                                    <Box sx={{ mt: 1 }}>
                                                        {item.description && (
                                                            <Typography
                                                                variant="body2"
                                                                sx={{ color: "text.primary", fontFamily: '"Inter", sans-serif', mb: 0.5 }}
                                                            >
                                                                {item.description}
                                                            </Typography>
                                                        )}
                                                        {item.noteData?.body && (
                                                            <Typography
                                                                variant="body2"
                                                                sx={{ color: "text.primary", fontFamily: '"Inter", sans-serif', mb: 0.5 }}
                                                            >
                                                                {item.noteData.body}
                                                            </Typography>
                                                        )}
                                                        {Boolean(item.checklistItems?.length) && (
                                                            <Box sx={{ mt: 0.5 }}>
                                                                {item.checklistItems!.map((line) => (
                                                                    <Stack key={line.id} direction="row" spacing={0.5} alignItems="flex-start"
                                                                        onClick={(e) => e.stopPropagation()}>
                                                                        <Checkbox
                                                                            size="small"
                                                                            checked={line.done}
                                                                            disabled={!canWriteNotes || pendingChecklist.has(checklistKey(item, line.id))}
                                                                            onChange={(_, checked) => void handleToggleChecklist(item, line.id, checked)}
                                                                            inputProps={{ "aria-label": `${line.done ? "Untick" : "Tick"} ${line.label}` }}
                                                                            sx={{ minHeight: 44, minWidth: 44 }}
                                                                        />
                                                                        <Typography
                                                                            variant="body2"
                                                                            sx={{
                                                                                color: line.done ? "text.secondary" : "text.primary",
                                                                                textDecoration: line.done ? "line-through" : "none",
                                                                                fontFamily: '"Inter", sans-serif',
                                                                            }}
                                                                        >
                                                                            {line.label}
                                                                            {line.completedBy && line.completedBy.length > 0 && (
                                                                                <Box component="span" sx={{ color: "text.secondary", fontSize: "0.75rem" }}>
                                                                                    {` (${line.completedBy.length}/${(item.assignees ?? []).length || line.completedBy.length} - ${line.completedBy.join(", ")})`}
                                                                                </Box>
                                                                            )}
                                                                        </Typography>
                                                                    </Stack>
                                                                ))}
                                                            </Box>
                                                        )}
                                                        {item.completedBy && item.completedBy.length > 0 && (
                                                            <Box sx={{ mt: 0.5 }}>
                                                                <Typography
                                                                    variant="body2"
                                                                    sx={{ color: "text.secondary", fontFamily: '"Inter", sans-serif' }}
                                                                >
                                                                    Completed by
                                                                </Typography>
                                                                <Stack spacing={0.25} sx={{ mt: 0.25 }}>
                                                                    {item.completedBy.map((name, idx) => (
                                                                        <Typography
                                                                            key={`${name}-${idx}`}
                                                                            variant="body2"
                                                                            sx={{ color: "text.secondary", fontFamily: '"Inter", sans-serif' }}
                                                                        >
                                                                            - {name}
                                                                        </Typography>
                                                                    ))}
                                                                </Stack>
                                                            </Box>
                                                        )}
                                                    </Box>
                                                )}
                                                <Stack direction="row" spacing={1} mt={1}>
                                                    {item.type === "event" && !item.readOnly && canManage && (
                                                        <>
                                                            <Button
                                                                size="small"
                                                                variant="text"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleEditEvent(item);
                                                                }}
                                                            >
                                                                Edit
                                                            </Button>
                                                            <Button
                                                                size="small"
                                                                variant="text"
                                                                color="error"
                                                                onClick={async (e) => {
                                                                    e.stopPropagation();
                                                                    if (!canManage || !isCurrent() || !window.confirm("Delete this event?")) return;
                                                                    try {
                                                                        const baseId = getBaseItemId(item);
                                                                        if (!baseId) return;
                                                                        await deleteCalendarEvent(baseId);
                                                                        if (isCurrent()) void loadFeed();
                                                                    } catch (e) {
                                                                        if (isCurrent()) setChangeError("This calendar change could not be saved. Please retry.");
                                                                    }
                                                                }}
                                                            >
                                                                Delete
                                                            </Button>
                                                        </>
                                                    )}
                                                    {item.type === "note" && canWriteNotes && (
                                                        <>
                                                            {(!item.noteData?.planner_managed || canManage) && (!item.isOccurrence || (canManage && !item.noteData?.is_general)) && <Button
                                                                size="small"
                                                                variant="text"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleEditNote(item);
                                                                }}
                                                            >
                                                                {item.isOccurrence ? 'Change this occurrence' : 'Edit'}
                                                            </Button>}
                                                            {(!item.noteData?.planner_managed || canManage) && !item.isOccurrence && <Button
                                                                size="small"
                                                                variant="text"
                                                                color="error"
                                                                onClick={async (e) => {
                                                                    e.stopPropagation();
                                                                    if (!canWriteNotes || (item.noteData?.planner_managed && !canManage) || !isCurrent() || !window.confirm("Delete this work note?")) return;
                                                                    try {
                                                                        const baseId = getBaseItemId(item);
                                                                        if (!baseId) return;
                                                                        await deleteWorkNote(baseId);
                                                                        if (isCurrent()) void loadFeed();
                                                                    } catch (e) {
                                                                        if (isCurrent()) setChangeError("This calendar change could not be saved. Please retry.");
                                                                    }
                                                                }}
                                                            >
                                                                Delete
                                                            </Button>}
                                                            {item.status && (
                                                                <Button
                                                                    size="small"
                                                                    variant="outlined"
                                                                    onClick={async (e) => {
                                                                        e.stopPropagation();
                                                                        try {
                                                                            if (!canWriteNotes || !isCurrent()) return;
                                                                            const action = item.status === "DONE" ? "mark_open" : "mark_done";
                                                                            const baseId = getBaseItemId(item);
                                                                            if (!baseId) return;
                                                                            const occurrenceDate = format(item.date, "yyyy-MM-dd");
                                                                            await actOnWorkNote(
                                                                                baseId,
                                                                                action,
                                                                                { occurrence_date: occurrenceDate }
                                                                            );
                                                                            if (isCurrent()) void loadFeed();
                                                                        } catch (e) {
                                                                            if (isCurrent()) setChangeError("This calendar change could not be saved. Please retry.");
                                                                        }
                                                                    }}
                                                                >
                                                                    {item.status === "DONE" ? "Mark Open" : "Mark Done"}
                                                                </Button>
                                                            )}
                                                        </>
                                                    )}
                                                </Stack>
                                            </Box>
                                        </Stack>
                                    </CardContent>
                                </Card>
                            ))}

                            {currentFeed?.status === "ready" && filteredItems.length === 0 && (
                                <Box
                                    sx={{
                                        textAlign: "center",
                                        py: 6,
                                        px: 2,
                                    }}
                                >
                                    <Box
                                        sx={{
                                            width: 56,
                                            height: 56,
                                            borderRadius: "50%",
                                            bgcolor: alpha(theme.palette.text.secondary, 0.08),
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            mx: "auto",
                                            mb: 2,
                                        }}
                                    >
                                        <InfoOutlined sx={{ color: "text.disabled", fontSize: 28 }} />
                                    </Box>
                                    <Typography
                                        variant="body1"
                                        sx={{
                                            color: "text.secondary",
                                            fontFamily: '"Inter", sans-serif',
                                            fontWeight: 500,
                                        }}
                                    >
                                        No items scheduled for this day
                                    </Typography>
                                </Box>
                            )}
                        </Stack>
                    </Paper>
                </Stack>
            ) : null}

            </>}
            {!showTargets && editingOccurrence && editingOccurrence.pharmacy === selectedPharmacyId && canManage && canWriteNotes && <PlannerOccurrenceDialog
                key={`${editingOccurrence.pharmacy}:${editingOccurrence.noteId}:${editingOccurrence.date}`}
                noteId={editingOccurrence.noteId} title={editingOccurrence.title} date={editingOccurrence.date}
                currentAssignees={editingOccurrence.assigneeIds} members={plannerMembers} directoryReady={assignees.status === "ready"}
                retryDirectory={() => void loadAssignees()} isCurrent={isCurrent} onClose={() => setEditingOccurrence(null)}
                onSaved={loadFeed} onDenied={() => void refreshScope()} />}
            <PharmacyCalendarDialogs
                eventModalOpen={eventModalOpen && canManage}
                setEventModalOpen={setEventModalOpen}
                eventForm={eventForm}
                setEventForm={setEventForm}
                eventSaving={eventSaving}
                eventError={eventError}
                editingEventId={editingEventId}
                handleCreateOrUpdateEvent={handleCreateOrUpdateEvent}
                noteModalOpen={noteModalOpen && canWriteNotes}
                setNoteModalOpen={setNoteModalOpen}
                noteForm={noteForm}
                setNoteForm={setNoteForm}
                noteSaving={noteSaving}
                noteError={noteError}
                editingNoteId={editingNoteId}
                handleCreateOrUpdateNote={handleCreateOrUpdateNote}
                selectedPharmacyId={selectedPharmacyId}
                pharmacyMembers={pharmacyMembers}
                assigneeStatus={assignees.status}
                validAssigneeIds={validAssigneeIds}
                assigneeSelectionVerified={assigneeSelectionVerified}
                retryAssignees={loadAssignees}
                getMemberLabel={getMemberLabel}
            />
        </Box>
    );
}
