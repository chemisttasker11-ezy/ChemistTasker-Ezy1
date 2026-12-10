import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Add, ContentCopyOutlined, LockOutlined, MenuBookOutlined } from '@mui/icons-material';
import { addDays, format } from 'date-fns';
import { ApiError, copyLastCalendarWeek, createCalendarDraft, createCalendarTaskStarter, deleteCalendarTaskStarter, getCalendarTaskStarters, deleteCalendarDraft, getCalendarDrafts, getCalendarWeekSummary, previewCalendarDraftCopy, publishCalendarDrafts, updateCalendarDraft, type CalendarDraft, type CalendarDraftFields, type CalendarTaskStarter, type CalendarWeekSummary } from '@chemisttasker/shared-core';

type Member = { id: number; label: string };
type Props = {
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

const initialFields = (date: string): CalendarDraftFields => ({ date, title: '', body: '', assignee_ids: [], checklist: [] });

export default function CalendarWeekDrafts({ pharmacy, pharmacyName, week, date, members, directoryReady, retryDirectory, isCurrent, onPublish, onDenied, activity = 0 }: Props) {
    const [drafts, setDrafts] = useState<CalendarDraft[] | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [failed, setFailed] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [editor, setEditor] = useState<Editor | null>(null);
    const [review, setReview] = useState<CalendarDraft[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [copyOpen, setCopyOpen] = useState(false);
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
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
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
        if (!copyOpen) return;
        const controller = new AbortController();
        setCopyPreview(null);
        setCopyFailed(false);
        previewCalendarDraftCopy(pharmacy, week, controller.signal).then(result => {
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
    }, [copyOpen, pharmacy, week]);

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
    const update = (value: Partial<CalendarDraftFields>) => setEditor(previous => previous ? { ...previous, fields: { ...previous.fields, ...value } } : null);
    const openDraft = (source?: CalendarDraft) => {
        setError('');
        setEditor({ source, fields: source ? { date: source.date, title: source.title, body: source.body, assignee_ids: source.assignee_ids, checklist: source.checklist ?? [] } : initialFields(date) });
    };
    const beginReview = () => { setError(''); setReview(drafts ?? []); };
    async function run<T>(operation: () => Promise<T>, done: string | ((result: T) => string), after?: () => void) {
        if (busy || !canAct()) return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const result = await operation();
            if (!canAct()) return;
            setEditor(null);
            setReview(null);
            setNotice(typeof done === 'function' ? done(result) : done);
            setRefresh(value => value + 1);
            after?.();
        } catch (cause) {
            if (!canAct()) return;
            if (cause instanceof ApiError && cause.status === 403) { onDenied(); return; }
            setError(cause instanceof ApiError && cause.status === 400
                ? 'A draft or assignment changed. Check the selection or reload the latest drafts before trying again.'
                : 'The change was not confirmed. Reload to check the latest drafts before retrying.');
        } finally {
            if (canAct()) setBusy(false);
        }
    }
    const chosen = review?.filter(row => !row.blocker) ?? [];
    const namesVerified = directoryReady && chosen.every(row => row.assignee_ids.every(id => members.some(member => member.id === id)));
    return <Paper component="section" variant="outlined" aria-labelledby="calendar-drafts-heading" sx={{ p: { xs: 1.5, sm: 2.5 }, mb: 2, borderRadius: 3 }}>
        <Stack spacing={1.5}>
            <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center" flexWrap="wrap">
                <div><Typography variant="h6" component="h3" id="calendar-drafts-heading">Private work drafts</Typography>
                    <Typography variant="body2" color="text.secondary">Drafts are visible only to managers with access to this pharmacy.</Typography>
                    {summary && <Typography variant="body2" color="text.secondary" aria-label="Weekly work summary">
                        This week: {summary.notes} {summary.notes === 1 ? 'note' : 'notes'} · {summary.notes_completed} completed · {summary.notes_signed_off} signed off · {summary.drafts_open} {summary.drafts_open === 1 ? 'draft' : 'drafts'} open{summary.drafts_unassigned ? ` (${summary.drafts_unassigned} needs assignment)` : ''}
                    </Typography>}</div>
                <Stack direction="row" gap={0.75} flexWrap="wrap">
                    <Button variant="outlined" startIcon={<MenuBookOutlined />} onClick={() => { setError(''); setStartersOpen(true); }} disabled={busy} sx={{ minHeight: 44 }}>Starters</Button>
                    <Button variant="outlined" startIcon={<ContentCopyOutlined />} onClick={() => { setError(''); setCopyOpen(true); }} disabled={busy} sx={{ minHeight: 44 }}>Copy last week</Button>
                    <Button variant="outlined" startIcon={<Add />} onClick={() => openDraft()} disabled={busy} sx={{ minHeight: 44 }}>Add draft</Button>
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
                    <Stack direction="row" alignItems="center" gap={0.75}><Chip size="small" label={row.blocker ? 'Needs assignment' : 'Draft'} color={row.blocker ? 'warning' : 'default'} />
                        <Button size="small" aria-label={`Edit draft ${row.title}`} onClick={() => openDraft(row)} sx={{ minHeight: 44 }}>Edit</Button></Stack>
                </Stack>
            </Paper>)}
            {Boolean(drafts?.length) && <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <Typography variant="body2">{ready.length} ready · {(drafts?.length ?? 0) - ready.length} held</Typography>
                <Button variant="contained" startIcon={<LockOutlined />} onClick={beginReview} disabled={busy} sx={{ minHeight: 44 }}>Review &amp; publish</Button>
            </Stack>}
        </Stack>
        <Dialog open={copyOpen} fullWidth maxWidth="sm" onClose={() => !busy && setCopyOpen(false)}>
            <DialogTitle>Copy last week to draft?</DialogTitle>
            <DialogContent dividers><Stack spacing={1}>
                <Typography fontWeight={650}>{pharmacyName} · Week of {dayLabel(week)}</Typography>
                <Typography variant="body2">Source: week of {format(addDays(new Date(`${week}T12:00:00`), -7), 'EEE d MMM')}.</Typography>
                <Typography variant="body2">Copies only one-off work notes, without assignees or completions. Events and repeating work are not copied. Nothing is published.</Typography>
                {copyFailed ? <Alert severity="error">Could not check the previous week. Close this and try again.</Alert>
                    : !copyPreview ? <CircularProgress size={20} aria-label="Checking last week" />
                    : copyPreview.source_count > copyPreview.limit ? <Alert severity="warning">Too many notes to copy in one action. Add drafts individually.</Alert>
                    : <Typography>{copyPreview.source_count} one-off work {copyPreview.source_count === 1 ? 'note' : 'notes'} found. Anything already copied to this week will be skipped.</Typography>}
                {error && <Alert severity="error">{error}</Alert>}
            </Stack></DialogContent>
            <DialogActions><Button onClick={() => setCopyOpen(false)} disabled={busy}>Cancel</Button><Button variant="contained"
                disabled={busy || !copyPreview?.source_count || copyPreview.source_count > copyPreview.limit}
                onClick={() => void run(() => copyLastCalendarWeek(pharmacy, week), result =>
                    `${result.created_count} copied to draft. ${result.already_copied_count} already copied.`, () => setCopyOpen(false))}>Copy to draft</Button></DialogActions>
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
        <Dialog open={Boolean(editor)} fullWidth maxWidth="sm" onClose={() => !busy && setEditor(null)}>
            <DialogTitle>{editor?.removing ? 'Remove draft?' : editor?.source ? 'Edit private draft' : 'Add private draft'}</DialogTitle>
            {editor && <DialogContent dividers>
                {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                {editor.removing ? <Typography>{editor.fields.title} will not be added to Calendar.</Typography> : <Stack spacing={2}>
                    {startersFailed && <Alert severity="info" action={<Button onClick={() => setRefresh(value => value + 1)}>Retry starters</Button>}>Saved starters could not be loaded.</Alert>}
                    {Boolean(starters?.length) && <TextField select label="Start from a starter (optional)" value=""
                        onChange={event => {
                            const chosen = starters?.find(row => row.id === Number(event.target.value));
                            if (chosen) update({ title: chosen.title, body: chosen.body });
                        }} disabled={busy}>
                        {starters!.map(row => <MenuItem key={row.id} value={row.id}>{row.title}</MenuItem>)}
                    </TextField>}
                    <TextField label="Title" value={editor.fields.title} onChange={event => update({ title: event.target.value })} disabled={busy} inputProps={{ maxLength: 255 }} />
                    <TextField label="Date" type="date" value={editor.fields.date} onChange={event => update({ date: event.target.value })} disabled={busy} slotProps={{ inputLabel: { shrink: true } }} />
                    <TextField label="Instructions (optional)" multiline minRows={2} value={editor.fields.body} onChange={event => update({ body: event.target.value })} disabled={busy} inputProps={{ maxLength: 4000 }} />
                    <TextField label="Checklist (optional, one per line)" multiline minRows={2} value={(editor.fields.checklist ?? []).join('\n')} disabled={busy}
                        onChange={event => update({ checklist: event.target.value.split('\n').slice(0, 20) })}
                        helperText="Up to 20 lines, 200 characters each. Lines are added to the published work note." />
                    {!directoryReady && <Alert severity="info" action={<Button onClick={retryDirectory}>Retry staff list</Button>}>Staff list unavailable. You can still save an unassigned draft.</Alert>}
                    {directoryReady && <TextField select label="Assignees (optional in draft)" value={editor.fields.assignee_ids}
                        onChange={event => update({ assignee_ids: (event.target.value as unknown as number[]) })}
                        disabled={busy} slotProps={{ select: { multiple: true } }}>
                        {members.map(member => <MenuItem key={member.id} value={member.id}>{member.label}</MenuItem>)}
                        {editor.fields.assignee_ids.filter(id => !members.some(member => member.id === id)).map(id => <MenuItem key={id} value={id}>Unavailable staff member</MenuItem>)}
                    </TextField>}
                </Stack>}
            </DialogContent>}
            <DialogActions sx={{ flexWrap: 'wrap' }}>
                <Button onClick={() => setEditor(null)} disabled={busy}>Cancel</Button>
                {error && <Button disabled={busy} onClick={() => { setEditor(null); setRefresh(value => value + 1); }}>Reload drafts</Button>}
                {editor?.source && !editor.removing && <Button color="error" disabled={busy} onClick={() => setEditor({ ...editor, removing: true })}>Remove</Button>}
                {editor?.source && editor.removing ? <Button color="error" variant="contained" disabled={busy} onClick={() => {
                    const source = editor.source!;
                    void run(() => deleteCalendarDraft(pharmacy, source.id, source.revision), 'Draft removed.');
                }}>Remove draft</Button> : editor && <Button variant="contained" disabled={busy || !editor.fields.title.trim() || !editor.fields.date || (!directoryReady && editor.fields.assignee_ids.length > 0)} onClick={() => {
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
                    <Typography variant="body2">{chosen.length} ready to publish. {(review?.length ?? 0) - chosen.length} will stay in draft.</Typography>
                    {!namesVerified && <Alert severity="warning" action={<Button onClick={retryDirectory}>Retry staff list</Button>}>Make sure every assignee is shown in the current staff list before publishing.</Alert>}
                    {error && <Alert severity="error">{error}</Alert>}
                    {review?.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 1.25 }}>
                        <Typography fontWeight={650} sx={{ overflowWrap: 'anywhere' }}>{dayLabel(row.date)} · {row.title}</Typography>
                        <Typography variant="body2" color={row.blocker ? 'warning.main' : 'text.secondary'}>{row.blocker ? `Held: ${row.blocker}` : directoryReady ? assigneeList(row.assignee_ids) : 'Staff list unavailable'}</Typography>
                        {Boolean(row.checklist?.length) && <Typography variant="body2" color="text.secondary">Checklist: {row.checklist!.length} {row.checklist!.length === 1 ? 'item' : 'items'}</Typography>}
                    </Paper>)}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap' }}><Button onClick={() => setReview(null)} disabled={busy}>Back</Button>
                {error && <Button disabled={busy} onClick={() => { setReview(null); setRefresh(value => value + 1); }}>Reload drafts</Button>}
                <Button variant="contained" disabled={busy || !namesVerified || !chosen.length || Boolean(error)} onClick={() => {
                    void run(() => publishCalendarDrafts(pharmacy, week, chosen.map(({ id, revision }) => ({ id, revision }))),
                        `${chosen.length} ${chosen.length === 1 ? 'work note published' : 'work notes published'} to Calendar.`, onPublish);
                }}>Publish {chosen.length} {chosen.length === 1 ? 'work note' : 'work notes'}</Button>
            </DialogActions>
        </Dialog>
    </Paper>;
}
