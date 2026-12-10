import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Add, ContentCopyOutlined, LockOutlined, MenuBookOutlined } from '@mui/icons-material';
import { addDays, format } from 'date-fns';
import { ApiError, copyLastCalendarWeek, createCalendarDraft, createCalendarTaskStarter, deleteCalendarTaskStarter, getCalendarTaskStarters, deleteCalendarDraft, getCalendarDrafts, getCalendarDraftRoster, getCalendarWeekSummary, previewCalendarDraftCopy, publishCalendarDrafts, updateCalendarDraft, type CalendarDraft, type CalendarDraftFields, type CalendarTaskStarter, type CalendarWeekSummary } from '@chemisttasker/shared-core';

type Member = { id: number; label: string };
export type CalendarDraftEditor = { open: () => void };

type Props = {
    editorRef: Ref<CalendarDraftEditor>;
    pharmacy: number;
    pharmacyName: string;
    week: string;
    date: string;
    members: Member[];
    directoryReady: boolean;
    retryDirectory: () => void;
    isCurrent: () => boolean;
    onPublish: () => void;
    onDenied: () => void;
    activity?: number;
};
type Editor = { source?: CalendarDraft; fields: CalendarDraftFields; removing?: boolean };

const rosterLabel = { on_duty: 'On duty', off_duty: 'Off duty', roster_missing: 'Roster missing' } as const;
const initialFields = (date: string): CalendarDraftFields => ({ date, title: '', body: '', assignee_ids: [], checklist: [] });

export default function CalendarWeekDrafts({ editorRef, pharmacy, pharmacyName, week, date, members, directoryReady, retryDirectory, isCurrent, onPublish, onDenied, activity = 0 }: Props) {
    const [drafts, setDrafts] = useState<CalendarDraft[] | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [failed, setFailed] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [editor, setEditor] = useState<Editor | null>(null);
    const [review, setReview] = useState<CalendarDraft[] | null>(null);
    const [reviewIds, setReviewIds] = useState<Set<number>>(() => new Set());
    const [confirmedWarnings, setConfirmedWarnings] = useState<Set<number>>(() => new Set());
    const [roster, setRoster] = useState<Awaited<ReturnType<typeof getCalendarDraftRoster>> | 'loading' | 'failed' | null>(null);
    const rosterRequest = useRef<AbortController | null>(null);
    const [busy, setBusy] = useState(false);
    const [copyMode, setCopyMode] = useState<'week' | 'day' | null>(null);
    const [copySourceDate, setCopySourceDate] = useState(date);
    const [copyTargetDate, setCopyTargetDate] = useState(date);
    const weekEnd = format(addDays(new Date(`${week}T12:00:00`), 6), 'yyyy-MM-dd');
    const validCopyDay = Boolean(copySourceDate && copyTargetDate && copySourceDate !== copyTargetDate && copyTargetDate >= week && copyTargetDate <= weekEnd);
    const [copyPreview, setCopyPreview] = useState<Awaited<ReturnType<typeof previewCalendarDraftCopy>> | null>(null);
    const [copyFailed, setCopyFailed] = useState(false);
    const [starters, setStarters] = useState<CalendarTaskStarter[] | null>(null);
    const [startersFailed, setStartersFailed] = useState(false);
    const [startersOpen, setStartersOpen] = useState(false);
    const [newStarter, setNewStarter] = useState<{ title: string; body: string } | null>(null);
    const [summary, setSummary] = useState<CalendarWeekSummary | null>(null);
    const alive = useRef(false);
    const canAct = () => alive.current && isCurrent();
    const latest = useRef({ isCurrent, onDenied });
    latest.current = { isCurrent, onDenied };
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; rosterRequest.current?.abort(); };
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        setFailed(false);
        setDrafts(null);
        getCalendarDrafts(pharmacy, week, controller.signal).then(result => {
            if (controller.signal.aborted || !latest.current.isCurrent()) return;
            setDrafts(result.items);
            setHasMore(result.has_more);
        }).catch((cause: unknown) => {
            if (controller.signal.aborted || !latest.current.isCurrent()) return;
            setFailed(true);
            if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
        });
        return () => controller.abort();
    }, [pharmacy, week, refresh]);

    useEffect(() => {
        if (!copyMode) return;
        setCopyPreview(null);
        setCopyFailed(false);
        if (copyMode === 'day' && !validCopyDay) return;
        const controller = new AbortController();
        const days = copyMode === 'day' ? { source_date: copySourceDate, target_date: copyTargetDate } : undefined;
        previewCalendarDraftCopy(pharmacy, week, controller.signal, days).then(result => {
            if (!controller.signal.aborted && latest.current.isCurrent()) {
                if (!Number.isInteger(result?.source_count)) setCopyFailed(true);
                else setCopyPreview(result);
            }
        }).catch((cause: unknown) => {
            if (!controller.signal.aborted && latest.current.isCurrent()) {
                setCopyFailed(true);
                if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
            }
        });
        return () => controller.abort();
    }, [copyMode, copySourceDate, copyTargetDate, pharmacy, week, validCopyDay]);

    useEffect(() => {
        const controller = new AbortController();
        getCalendarWeekSummary(pharmacy, week, controller.signal).then(result => {
            if (!controller.signal.aborted && latest.current.isCurrent()) setSummary(result);
        }).catch((cause: unknown) => {
            if (!controller.signal.aborted && latest.current.isCurrent()) {
                setSummary(null);
                if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
            }
        });
        return () => controller.abort();
    }, [pharmacy, week, refresh, activity]);

    useEffect(() => {
        const controller = new AbortController();
        setStartersFailed(false);
        getCalendarTaskStarters(pharmacy, controller.signal).then(result => {
            if (!controller.signal.aborted && latest.current.isCurrent()) setStarters(result.items);
        }).catch((cause: unknown) => {
            if (!controller.signal.aborted && latest.current.isCurrent()) {
                setStartersFailed(true);
                if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
            }
        });
        return () => controller.abort();
    }, [pharmacy, refresh]);

    const ready = drafts?.filter(row => !row.blocker) ?? [];
    const assigneeList = (ids: number[]) => ids.map(id => members.find(member => member.id === id)?.label ?? 'Unavailable staff member').join(', ');
    const dayLabel = (day: string) => format(new Date(`${day}T12:00:00`), 'EEE d MMM');
    const resetRoster = () => {
        rosterRequest.current?.abort();
        rosterRequest.current = null;
        setRoster(null);
    };
    const update = (value: Partial<CalendarDraftFields>) => {
        if ('date' in value || 'due_time' in value || 'requires_on_duty_pharmacist' in value) resetRoster();
        setEditor(previous => previous ? { ...previous, fields: { ...previous.fields, ...value } } : null);
    };
    const closeEditor = () => { resetRoster(); setEditor(null); };
    const openDraft = (source?: CalendarDraft) => {
        setError('');
        resetRoster();
        setEditor({ source, fields: source ? {
            date: source.date, title: source.title, body: source.body, assignee_ids: source.assignee_ids, checklist: source.checklist ?? [],
            recurrence: source.recurrence, due_time: source.due_time?.slice(0, 5) ?? null, notify_on_shift_start: source.notify_on_shift_start,
            requires_on_duty_pharmacist: source.requires_on_duty_pharmacist,
        } : initialFields(date) });
    };
    useImperativeHandle(editorRef, () => ({ open: () => { if (!busy && canAct()) openDraft(); } }));
    const openCopy = (mode: 'week' | 'day') => {
        setError('');
        setCopyPreview(null);
        setCopyFailed(false);
        setCopySourceDate(date);
        setCopyTargetDate(format(addDays(new Date(`${date}T12:00:00`), date === weekEnd ? -1 : 1), 'yyyy-MM-dd'));
        setCopyMode(mode);
    };
    const duplicateDraft = (row: CalendarDraft) => {
        setError('');
        resetRoster();
        setEditor({ fields: {
            ...initialFields(row.date), title: row.title, body: row.body, checklist: row.checklist ?? [],
            due_time: row.due_time?.slice(0, 5) ?? null, notify_on_shift_start: row.notify_on_shift_start,
            requires_on_duty_pharmacist: row.requires_on_duty_pharmacist,
        } });
    };
    const loadRoster = async () => {
        if (!editor?.fields.date || !canAct() || roster === 'loading') return;
        const controller = new AbortController();
        rosterRequest.current = controller;
        setRoster('loading');
        try {
            const result = await getCalendarDraftRoster(pharmacy, editor.fields, controller.signal);
            if (!controller.signal.aborted && canAct()) setRoster(result);
        } catch (cause) {
            if (controller.signal.aborted || !canAct()) return;
            setRoster('failed');
            if (cause instanceof ApiError && cause.status === 403) onDenied();
        }
    };
    const beginReview = () => {
        setError('');
        setReview(drafts ?? []);
        setReviewIds(new Set(ready.filter(row => !row.roster_warning).map(row => row.id)));
        setConfirmedWarnings(new Set());
    };
    const toggleSelection = (id: number, selected: boolean) => setReviewIds(previous => {
        const next = new Set(previous);
        if (selected) next.add(id);
        else next.delete(id);
        return next;
    });
    const confirmWarning = (id: number, confirmed: boolean) => setConfirmedWarnings(previous => {
        const next = new Set(previous);
        if (confirmed) next.add(id);
        else next.delete(id);
        return next;
    });
    async function run<T>(operation: () => Promise<T>, done: string | ((result: T) => string), after?: () => void) {
        if (busy || !canAct()) return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const result = await operation();
            if (!canAct()) return;
            closeEditor();
            setReview(null);
            setNotice(typeof done === 'function' ? done(result) : done);
            setRefresh(value => value + 1);
            after?.();
        } catch (cause) {
            if (!canAct()) return;
            if (cause instanceof ApiError && cause.status === 403) { onDenied(); return; }
            setError(cause instanceof ApiError && cause.status === 400
                ? cause.message
                : 'The change was not confirmed. Reload to check the latest drafts before retrying.');
        } finally {
            if (canAct()) setBusy(false);
        }
    }
    const chosen = review?.filter(row => !row.blocker && reviewIds.has(row.id)) ?? [];
    const namesVerified = !chosen.length || (directoryReady && chosen.every(row => row.assignee_ids.every(id => members.some(member => member.id === id))));
    const pendingWarning = chosen.some(row => row.roster_warning && !confirmedWarnings.has(row.id));
    const suggestedMembers = roster && typeof roster === 'object' ? members.filter(member => roster.membership_ids.includes(member.id)) : [];
    const checklistTooLong = editor?.fields.checklist?.some(line => line.trim().length > 200) ?? false;
    return <Paper component="section" variant="outlined" aria-labelledby="calendar-drafts-heading" sx={{ p: { xs: 1.5, sm: 2.5 }, mb: 2, borderRadius: 3 }}>
        <Stack spacing={1.5}>
            <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center" flexWrap="wrap">
                <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} alignItems="center">
                        <LockOutlined fontSize="small" color="primary" aria-hidden />
                        <Typography variant="h6" component="h3" id="calendar-drafts-heading">Private work drafts</Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">Drafts are visible only to managers with access to this pharmacy.</Typography>
                    {summary && <Typography variant="body2" color="text.secondary" aria-label="Weekly work summary">
                        This week: {summary.notes} {summary.notes === 1 ? 'note' : 'notes'} · {summary.notes_completed} completed · {summary.notes_signed_off} signed off · {summary.drafts_open} {summary.drafts_open === 1 ? 'draft' : 'drafts'} open{summary.drafts_unassigned ? ` (${summary.drafts_unassigned} needs assignment)` : ''}
                    </Typography>}</Box>
                <Stack direction="row" gap={0.75} flexWrap="wrap">
                    <Button variant="outlined" startIcon={<MenuBookOutlined />} onClick={() => { setError(''); setStartersOpen(true); }} disabled={busy} sx={{ minHeight: 44 }}>Starters</Button>
                    <Button variant="outlined" startIcon={<ContentCopyOutlined />} onClick={() => openCopy('week')} disabled={busy} sx={{ minHeight: 44 }}>Copy last week</Button>
                    <Button variant="text" startIcon={<ContentCopyOutlined />} onClick={() => openCopy('day')} disabled={busy} sx={{ minHeight: 44 }}>Copy day</Button>
                </Stack>
            </Stack>
            {notice && <Alert severity="success">{notice}</Alert>}
            {failed ? <Alert severity="error" action={<Button onClick={() => setRefresh(value => value + 1)}>Retry drafts</Button>}>Drafts could not be loaded.</Alert>
                : drafts === null ? <CircularProgress size={22} aria-label="Loading private drafts" />
                    : drafts.length === 0 && <Typography variant="body2" color="text.secondary">No private drafts for this week.</Typography>}
            {hasMore && <Alert severity="info">Showing the first 100 drafts. Refresh the list after publishing or removing some to see the rest.</Alert>}
            {drafts?.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 1.25, borderInlineStart: 3, borderInlineStartColor: row.blocker ? 'warning.main' : 'primary.main' }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={0.75}>
                    <div><Typography fontWeight={650} sx={{ overflowWrap: 'anywhere' }}>{dayLabel(row.date)} · {row.title}</Typography>
                        <Typography variant="body2" color="text.secondary">{row.blocker || (directoryReady ? assigneeList(row.assignee_ids) : 'Staff details unavailable')}</Typography></div>
                    <Stack direction="row" alignItems="center" gap={0.5} flexWrap="wrap">
                        <Chip size="small" label={row.roster_status ? rosterLabel[row.roster_status] : row.blocker ? 'Needs attention' : 'Draft'}
                            color={row.blocker || row.roster_warning ? 'warning' : 'default'} />
                        <Button size="small" aria-label={`Duplicate draft ${row.title}`} onClick={() => duplicateDraft(row)} disabled={busy} sx={{ minHeight: 44 }}>Duplicate</Button>
                        <Button size="small" aria-label={`Edit draft ${row.title}`} onClick={() => openDraft(row)} disabled={busy} sx={{ minHeight: 44 }}>Edit</Button>
                    </Stack>
                </Stack>
            </Paper>)}
            {Boolean(drafts?.length) && <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <Typography variant="body2">{ready.length} eligible to review · {(drafts?.length ?? 0) - ready.length} held</Typography>
                <Button variant="contained" startIcon={<LockOutlined />} onClick={beginReview} disabled={busy} sx={{ minHeight: 44 }}>Review &amp; publish</Button>
            </Stack>}
        </Stack>
        <Dialog open={Boolean(copyMode)} fullWidth maxWidth="sm" onClose={() => !busy && setCopyMode(null)}>
            <DialogTitle>{copyMode === 'day' ? 'Copy a day to draft' : 'Copy last week to draft?'}</DialogTitle>
            <DialogContent dividers><Stack spacing={1}>
                <Typography fontWeight={650}>{pharmacyName} · Week of {dayLabel(week)}</Typography>
                {copyMode === 'day' ? <Stack direction={{ xs: 'column', sm: 'row' }} gap={1}>
                    <TextField fullWidth label="Copy from" type="date" value={copySourceDate} disabled={busy} slotProps={{ inputLabel: { shrink: true } }}
                        onChange={event => { setCopyPreview(null); setCopySourceDate(event.target.value); }} />
                    <TextField fullWidth label="Copy to" type="date" value={copyTargetDate} disabled={busy} slotProps={{ inputLabel: { shrink: true } }}
                        inputProps={{ min: week, max: weekEnd }} onChange={event => { setCopyPreview(null); setCopyTargetDate(event.target.value); }} />
                </Stack> : <Typography variant="body2">Source: week of {format(addDays(new Date(`${week}T12:00:00`), -7), 'EEE d MMM')}.</Typography>}
                <Typography variant="body2">Copies only one-off work notes, keeping checklist text but not assignees or completions. Events and repeating work are not copied. Nothing is published.</Typography>
                {copyMode === 'day' && !validCopyDay ? <Alert severity="info">Choose two different dates and a destination in this displayed week.</Alert> : copyFailed ? <Alert severity="error">Could not check the previous week. Close this and try again.</Alert>
                    : !copyPreview ? <CircularProgress size={20} aria-label={copyMode === 'day' ? 'Checking source day' : 'Checking last week'} />
                    : copyPreview.source_count > copyPreview.limit ? <Alert severity="warning">Too many notes to copy in one action. Add drafts individually.</Alert>
                    : <Typography>{copyPreview.source_count} one-off work {copyPreview.source_count === 1 ? 'note' : 'notes'} found. Anything already copied to that destination will be skipped.</Typography>}
                {error && <Alert severity="error">{error}</Alert>}
            </Stack></DialogContent>
            <DialogActions><Button onClick={() => setCopyMode(null)} disabled={busy}>Cancel</Button><Button variant="contained"
                disabled={busy || !copyPreview?.source_count || copyPreview.source_count > copyPreview.limit}
                onClick={() => void run(() => copyLastCalendarWeek(pharmacy, week, copyMode === 'day' ? { source_date: copySourceDate, target_date: copyTargetDate } : undefined), result =>
                    `${result.created_count} copied to draft. ${result.already_copied_count} already copied.`, () => setCopyMode(null))}>Copy to draft</Button></DialogActions>
        </Dialog>
        <Dialog open={startersOpen} fullWidth maxWidth="sm" onClose={() => !busy && setStartersOpen(false)}>
            <DialogTitle>Work starters</DialogTitle>
            <DialogContent dividers><Stack spacing={1.25}>
                <Typography variant="body2">Reusable starting points for {pharmacyName} drafts. Starters are private to managers and never publish anything.</Typography>
                {error && <Alert severity="error">{error}</Alert>}
                {newStarter ? <Stack spacing={1.5}>
                    <TextField label="Starter name" value={newStarter.title} disabled={busy} inputProps={{ maxLength: 255 }}
                        onChange={event => setNewStarter({ ...newStarter, title: event.target.value })} />
                    <TextField label="Instructions (optional)" multiline minRows={2} value={newStarter.body} disabled={busy} inputProps={{ maxLength: 4000 }}
                        onChange={event => setNewStarter({ ...newStarter, body: event.target.value })} />
                    <Stack direction="row" gap={1} justifyContent="flex-end">
                        <Button onClick={() => setNewStarter(null)} disabled={busy}>Cancel</Button>
                        <Button variant="contained" disabled={busy || !newStarter.title.trim()} onClick={() => {
                            const fields = { title: newStarter.title.trim(), body: newStarter.body };
                            void run(() => createCalendarTaskStarter(pharmacy, fields), 'Starter saved.', () => setNewStarter(null));
                        }}>Save starter</Button>
                    </Stack>
                </Stack> : <>
                    {starters === null && !startersFailed && <CircularProgress size={20} aria-label="Loading starters" />}
                    {startersFailed && <Alert severity="error" action={<Button onClick={() => setRefresh(value => value + 1)}>Retry starters</Button>}>Starters could not be loaded.</Alert>}
                    {starters?.length === 0 && <Typography variant="body2" color="text.secondary">No starters yet. Save one to speed up weekly planning.</Typography>}
                    {starters?.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 1.25 }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                            <div><Typography fontWeight={650} sx={{ overflowWrap: 'anywhere' }}>{row.title}</Typography>
                                {row.body && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{row.body}</Typography>}</div>
                            <Button color="error" size="small" aria-label={`Delete starter ${row.title}`} disabled={busy} sx={{ minHeight: 44 }}
                                onClick={() => void run(() => deleteCalendarTaskStarter(pharmacy, row.id), 'Starter removed.')}>Delete</Button>
                        </Stack>
                    </Paper>)}
                </>}
            </Stack></DialogContent>
            <DialogActions><Button onClick={() => setStartersOpen(false)} disabled={busy}>Close</Button>
                {!newStarter && <Button variant="outlined" startIcon={<Add />} disabled={busy} onClick={() => { setError(''); setNewStarter({ title: '', body: '' }); }}>New starter</Button>}
            </DialogActions>
        </Dialog>
        <Dialog open={Boolean(editor)} fullWidth maxWidth="sm" onClose={() => !busy && closeEditor()}>
            <DialogTitle>{editor?.removing ? 'Remove draft?' : editor?.source ? 'Edit private draft' : 'Add private draft'}</DialogTitle>
            {editor && <DialogContent dividers>
                {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                {editor.removing ? <Typography>{editor.fields.title} will not be added to Calendar.</Typography> : <Stack spacing={2}>
                    <TextField autoFocus label="Title" value={editor.fields.title} onChange={event => update({ title: event.target.value })} disabled={busy} inputProps={{ maxLength: 255 }} />
                    <TextField label="Date" type="date" value={editor.fields.date} onChange={event => update({ date: event.target.value })} disabled={busy} slotProps={{ inputLabel: { shrink: true } }} />
                    {!directoryReady && <Alert severity="info" action={<Button onClick={retryDirectory}>Retry staff list</Button>}>Staff list unavailable. You can still save an unassigned draft.</Alert>}
                    {directoryReady && <>
                        <TextField select label="Assignees (optional in draft)" value={editor.fields.assignee_ids}
                            onChange={event => update({ assignee_ids: (event.target.value as unknown as number[]) })}
                            disabled={busy} slotProps={{ select: { multiple: true } }}>
                            {members.map(member => <MenuItem key={member.id} value={member.id}>{member.label}</MenuItem>)}
                            {editor.fields.assignee_ids.filter(id => !members.some(member => member.id === id)).map(id => <MenuItem key={id} value={id}>Unavailable staff member</MenuItem>)}
                        </TextField>
                        <Stack alignItems="flex-start" spacing={0.5}>
                            <Button size="small" onClick={() => void loadRoster()} disabled={busy || !editor.fields.date || roster === 'loading'} sx={{ minHeight: 44 }}>
                                {roster === 'loading' ? 'Checking roster…' : roster === 'failed' ? 'Retry roster suggestions' : 'Suggest from roster'}
                            </Button>
                            {roster === 'failed' && <Alert severity="warning">The published roster could not be checked. Choose the assignee manually or try again.</Alert>}
                            {roster && typeof roster === 'object' && (!roster.roster_published
                                ? <Alert severity="info">No published roster covers this date.</Alert>
                                : suggestedMembers.length ? <Stack alignItems="flex-start" spacing={0.25}>
                                    <Typography variant="body2">On duty: {suggestedMembers.map(member => member.label).join(', ')}</Typography>
                                    <Button size="small" onClick={() => update({ assignee_ids: [...new Set([...editor.fields.assignee_ids, ...suggestedMembers.map(member => member.id)])] })}
                                        disabled={busy || suggestedMembers.every(member => editor.fields.assignee_ids.includes(member.id))} sx={{ minHeight: 44 }}>Add suggested staff</Button>
                                </Stack> : <Alert severity="info">No matching staff are on duty.</Alert>)}
                        </Stack>
                    </>}
                    <Box component="details" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, px: 1.5 }}>
                        <Box component="summary" sx={{ py: 1.4, cursor: busy ? 'default' : 'pointer', fontWeight: 650, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}>More options</Box>
                        <Stack spacing={1.5} sx={{ pb: 1.5 }}>
                            {startersFailed && <Alert severity="info" action={<Button onClick={() => setRefresh(value => value + 1)}>Retry starters</Button>}>Saved starters could not be loaded.</Alert>}
                            {Boolean(starters?.length) && <TextField select label="Start from a starter (optional)" value=""
                                onChange={event => {
                                    const starter = starters?.find(row => row.id === Number(event.target.value));
                                    if (starter) update({ title: starter.title, body: starter.body });
                                }} disabled={busy}>
                                {starters!.map(row => <MenuItem key={row.id} value={row.id}>{row.title}</MenuItem>)}
                            </TextField>}
                            <TextField label="Instructions (optional)" multiline minRows={2} value={editor.fields.body} onChange={event => update({ body: event.target.value })} disabled={busy} inputProps={{ maxLength: 4000 }} />
                            <TextField label="Checklist (optional, one per line)" multiline minRows={2} value={(editor.fields.checklist ?? []).join('\n')} disabled={busy}
                                onChange={event => update({ checklist: event.target.value.split('\n').slice(0, 20) })}
                                error={checklistTooLong} helperText={checklistTooLong ? 'Keep each checklist line to 200 characters.' : 'Up to 20 lines, 200 characters each. Lines publish with the work note.'} />
                            <TextField id="planner-draft-repeat" select label="Repeat" value={editor.fields.recurrence?.freq ?? 'NONE'} disabled={busy}
                                onChange={event => {
                                    const freq = event.target.value as NonNullable<CalendarDraftFields['recurrence']>['freq'] | 'NONE';
                                    update({ recurrence: freq === 'NONE' ? null : { ...editor.fields.recurrence, freq, interval: editor.fields.recurrence?.interval ?? 1 } });
                                }}>
                                <MenuItem value="NONE">Does not repeat</MenuItem>
                                <MenuItem value="DAILY">Daily</MenuItem>
                                <MenuItem value="WEEKLY">Weekly</MenuItem>
                                <MenuItem value="MONTHLY">Monthly</MenuItem>
                            </TextField>
                            {editor.fields.recurrence && <TextField label="Repeat until (optional)" type="date" value={editor.fields.recurrence.until_date ?? ''}
                                disabled={busy} slotProps={{ inputLabel: { shrink: true } }} inputProps={{ min: editor.fields.date }}
                                onChange={event => {
                                    const { until_date: _previous, ...rule } = editor.fields.recurrence!;
                                    update({ recurrence: event.target.value ? { ...rule, until_date: event.target.value } : rule });
                                }} />}
                            <TextField label="Due time (optional)" type="time" value={editor.fields.due_time ?? ''} disabled={busy}
                                slotProps={{ inputLabel: { shrink: true } }} onChange={event => update({ due_time: event.target.value || null })}
                                helperText="Uses this pharmacy's local time." />
                            <FormControlLabel disabled={busy} control={<Checkbox checked={Boolean(editor.fields.notify_on_shift_start)} onChange={(_, checked) => update({ notify_on_shift_start: checked })} />}
                                label="Remind assigned staff at shift start" />
                            <FormControlLabel disabled={busy} control={<Checkbox checked={Boolean(editor.fields.requires_on_duty_pharmacist)} onChange={(_, checked) => update({ requires_on_duty_pharmacist: checked })} />}
                                label="Requires an on-duty pharmacist" />
                        </Stack>
                    </Box>
                </Stack>}
            </DialogContent>}
            <DialogActions sx={{ flexWrap: 'wrap' }}>
                <Button onClick={closeEditor} disabled={busy}>Cancel</Button>
                {error && <Button disabled={busy} onClick={() => { closeEditor(); setRefresh(value => value + 1); }}>Reload drafts</Button>}
                {editor?.source && !editor.removing && <Button color="error" disabled={busy} onClick={() => setEditor({ ...editor, removing: true })}>Remove</Button>}
                {editor?.source && editor.removing ? <Button color="error" variant="contained" disabled={busy} onClick={() => {
                    const source = editor.source!;
                    void run(() => deleteCalendarDraft(pharmacy, source.id, source.revision), 'Draft removed.');
                }}>Remove draft</Button> : editor && <Button variant="contained" disabled={busy || !editor.fields.title.trim() || !editor.fields.date || checklistTooLong
                    || Boolean(editor.fields.recurrence?.until_date && editor.fields.recurrence.until_date < editor.fields.date)
                    || (!directoryReady && editor.fields.assignee_ids.length > 0)} onClick={() => {
                    const { fields, source } = editor;
                    void run(() => source ? updateCalendarDraft(pharmacy, source.id, { ...fields, revision: source.revision }) : createCalendarDraft(pharmacy, fields), 'Draft saved privately.');
                }}>Save draft</Button>}
            </DialogActions>
        </Dialog>
        <Dialog open={review !== null} fullWidth maxWidth="sm" onClose={() => !busy && setReview(null)}>
            <DialogTitle>Review &amp; publish</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={1.25}>
                    <Typography fontWeight={650}>{pharmacyName} · Week of {dayLabel(week)}</Typography>
                    <Typography variant="body2">{chosen.length} selected to publish. {(review?.length ?? 0) - chosen.length} will stay in draft.</Typography>
                    {!namesVerified && <Alert severity="warning" action={<Button onClick={retryDirectory}>Retry staff list</Button>}>Make sure every assignee is shown in the current staff list before publishing.</Alert>}
                    {error && <Alert severity="error">{error}</Alert>}
                    {review?.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 1.25 }}>
                        {row.blocker ? (
                            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
                                <Typography fontWeight={650} sx={{ overflowWrap: 'anywhere' }}>{dayLabel(row.date)} · {row.title}</Typography>
                                <Button size="small" disabled={busy} aria-label={`Reassign ${row.title}`} onClick={() => { setReview(null); openDraft(row); }} sx={{ minHeight: 44 }}>Reassign</Button>
                            </Stack>
                        ) : <FormControlLabel disabled={busy} sx={{ m: 0, width: '100%', minHeight: 44, alignItems: 'center' }}
                            control={<Checkbox checked={reviewIds.has(row.id)} onChange={(_, checked) => toggleSelection(row.id, checked)}
                                inputProps={{ 'aria-label': `Publish ${row.title}` }} sx={{ mr: 0.5 }} />}
                            label={<Typography fontWeight={650} sx={{ overflowWrap: 'anywhere' }}>{dayLabel(row.date)} · {row.title}</Typography>} />}
                        <Typography variant="body2" color={row.blocker ? 'warning.main' : 'text.secondary'}>{row.blocker ? `Held: ${row.blocker}` : directoryReady ? assigneeList(row.assignee_ids) : 'Staff list unavailable'}</Typography>
                        {row.roster_status && <Typography variant="body2" color={row.roster_warning ? 'warning.main' : 'text.secondary'}>{rosterLabel[row.roster_status]}{row.roster_warning ? `: ${row.roster_warning}` : ''}</Typography>}
                        {!row.blocker && row.roster_warning && reviewIds.has(row.id) && <FormControlLabel disabled={busy} sx={{ m: 0 }}
                            control={<Checkbox checked={confirmedWarnings.has(row.id)} onChange={(_, checked) => confirmWarning(row.id, checked)} />}
                            label="Publish despite this roster warning" />}
                        {(row.due_time || row.recurrence || row.notify_on_shift_start) && <Typography variant="body2" color="text.secondary">
                            {[row.due_time && `Due ${row.due_time.slice(0, 5)}`, row.recurrence && `Repeats ${row.recurrence.freq.toLowerCase()}`, row.notify_on_shift_start && 'Shift-start reminder'].filter(Boolean).join(' · ')}
                        </Typography>}
                        {row.body && <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.body}</Typography>}
                        {Boolean(row.checklist?.length) && <Box sx={{ mt: 1 }}>
                            <Typography variant="body2" color="text.secondary" fontWeight={600}>Checklist: {row.checklist!.length} {row.checklist!.length === 1 ? 'item' : 'items'}</Typography>
                            <Box component="ol" aria-label={`Checklist for ${row.title}`} sx={{ my: 0.25, pl: 2.75 }}>
                                {row.checklist!.map((line, index) => <Typography key={index} component="li" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{line}</Typography>)}
                            </Box>
                        </Box>}
                    </Paper>)}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap' }}><Button onClick={() => setReview(null)} disabled={busy}>Back</Button>
                {error && <Button disabled={busy} onClick={() => { setReview(null); setRefresh(value => value + 1); }}>Reload drafts</Button>}
                <Button variant="contained" disabled={busy || !namesVerified || pendingWarning || !chosen.length || Boolean(error)} onClick={() => {
                    void run(() => publishCalendarDrafts(pharmacy, week, chosen.map(({ id, revision, roster_warning }) => ({
                        id, revision, ...(roster_warning && confirmedWarnings.has(id) ? { confirm_roster_warning: true, reviewed_roster_warning: roster_warning } : {}),
                    }))),
                        `${chosen.length} ${chosen.length === 1 ? 'work note published' : 'work notes published'} to Calendar.`, onPublish);
                }}>Publish {chosen.length} {chosen.length === 1 ? 'work note' : 'work notes'}</Button>
            </DialogActions>
        </Dialog>
    </Paper>;
}
