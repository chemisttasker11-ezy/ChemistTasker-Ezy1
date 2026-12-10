import { Alert, Box, Button, Checkbox, Chip, CircularProgress, IconButton, Paper, Stack, Typography, useMediaQuery, useTheme } from '@mui/material';
import { Add, ChevronLeft, ChevronRight, Event, ListAlt } from '@mui/icons-material';
import { addDays, endOfWeek, format, startOfWeek } from 'date-fns';
import type { CalendarItem, ChecklistLine } from './PharmacyCalendarPage.model';

type Props = {
    date: Date;
    items: CalendarItem[];
    status?: 'loading' | 'failed' | 'ready';
    select: (date: Date) => void;
    goToday: () => void;
    addDraft: () => void;
    addEvent: () => void;
    addNote: () => void;
    editEvent: (item: CalendarItem) => void;
    editNote: (item: CalendarItem) => void;
    signOffNote?: (item: CalendarItem) => void;
    signOffBusy?: boolean;
    toggleChecklist?: (item: CalendarItem, line: ChecklistLine, checked: boolean) => void;
    isChecklistPending?: (item: CalendarItem, line: ChecklistLine) => boolean;
};

const dateKey = (date: Date) => format(date, 'yyyy-MM-dd');

export default function PharmacyCalendarWeek({ date, items, status, select, goToday, addDraft, addEvent, addNote, editEvent, editNote, signOffNote, signOffBusy, toggleChecklist, isChecklistPending }: Props) {
    const theme = useTheme();
    const fullWeekPreview = useMediaQuery(theme.breakpoints.up('lg'));
    const start = startOfWeek(date, { weekStartsOn: 1 });
    const end = endOfWeek(date, { weekStartsOn: 1 });
    const day = dateKey(date);
    const byDay = new Map<string, CalendarItem[]>();
    for (const item of items) {
        if (!Number.isFinite(item.date.getTime())) continue;
        const key = dateKey(item.date);
        if (!byDay.has(key)) byDay.set(key, []);
        byDay.get(key)!.push(item);
    }
    const agenda = [...(byDay.get(day) ?? [])].sort((a, b) =>
        (a.allDay ? '' : a.time ?? '').localeCompare(b.allDay ? '' : b.time ?? '') || a.title.localeCompare(b.title));

    return <Paper variant="outlined" component="section" aria-labelledby="calendar-week-heading" sx={{ p: { xs: 1.5, sm: 2.5 }, mb: 2, borderRadius: 3 }}>
        <Stack spacing={2}>
            <Stack direction="row" gap={1} alignItems="center" justifyContent="space-between" flexWrap="wrap">
                <Box>
                    <Typography component="h2" variant="h5" fontWeight={700} id="calendar-week-heading">Weekly planner</Typography>
                    <Typography variant="body2" color="text.secondary">{format(start, 'd MMM yyyy')} to {format(end, 'd MMM yyyy')}</Typography>
                </Box>
                <Stack direction="row" gap={0.5} alignItems="center" flexWrap="wrap">
                    <Button variant="contained" startIcon={<Add />} onClick={addDraft} sx={{ minHeight: 44, mr: { sm: 1 } }}>Add draft</Button>
                    <IconButton aria-label="Previous week" onClick={() => select(addDays(date, -7))} sx={{ minWidth: 44, minHeight: 44 }}><ChevronLeft /></IconButton>
                    <Button onClick={goToday} sx={{ minHeight: 44 }}>Today</Button>
                    <IconButton aria-label="Next week" onClick={() => select(addDays(date, 7))} sx={{ minWidth: 44, minHeight: 44 }}><ChevronRight /></IconButton>
                </Stack>
            </Stack>
            <Box role="group" aria-label="Days of the week" sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(4, minmax(0, 1fr))', sm: 'repeat(7, minmax(0, 1fr))' }, gap: 0.75 }}>
                {Array.from({ length: 7 }, (_, offset) => {
                    const entry = addDays(start, offset);
                    const key = dateKey(entry);
                    const scheduled = byDay.get(key) ?? [];
                    const count = scheduled.length;
                    const needsAssignment = scheduled.some(item => item.type === 'note' && item.noteData?.is_general === false && !item.assigneeMembershipIds?.length);
                    const selected = key === day;
                    const descriptionId = `planner-preview-${key}`;
                    return <Button key={key} aria-label={format(entry, 'EEEE d MMMM yyyy')} aria-describedby={status === 'ready' ? descriptionId : undefined}
                        aria-pressed={selected} onClick={() => select(entry)} variant="outlined"
                        sx={{ flexDirection: 'column', justifyContent: { xs: 'center', lg: 'flex-start' }, alignItems: { xs: 'center', lg: 'flex-start' },
                            minHeight: { xs: 50, lg: 104 }, minWidth: 0, borderRadius: 2, p: { xs: 0.5, lg: 1.25 }, textTransform: 'none',
                            bgcolor: selected ? 'action.selected' : 'background.paper', borderColor: selected ? 'primary.main' : 'divider',
                            color: selected ? 'primary.main' : 'text.primary', textAlign: { xs: 'center', lg: 'left' },
                            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
                        <Box component="span" sx={{ fontWeight: selected ? 750 : 650 }}>{format(entry, 'EEE d')}</Box>
                        {status === 'ready' && <Box component="span" id={descriptionId} sx={{ display: 'block', width: '100%', minWidth: 0, color: 'text.secondary' }}>
                            <Typography component="span" variant="caption" sx={{ display: 'block' }}>{count} {count === 1 ? 'item' : 'items'}</Typography>
                            {fullWeekPreview && scheduled.slice(0, 2).map(item => <Typography component="span" key={`${item.type}:${item.id}`} variant="caption" noWrap
                                sx={{ display: { xs: 'none', lg: 'block' }, maxWidth: '100%' }}>{item.title}</Typography>)}
                            {fullWeekPreview && needsAssignment && <Typography component="span" variant="caption" sx={{ display: { xs: 'none', lg: 'block' }, color: 'warning.dark', lineHeight: 1.25, mt: 0.5 }}>Needs assignment</Typography>}
                        </Box>}
                    </Button>;
                })}
            </Box>
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
                <Box>
                    <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: '0.09em' }}>Published calendar</Typography>
                    <Typography component="h3" variant="h6" fontWeight={700}>{format(date, 'EEEE d MMMM')}</Typography>
                </Box>
                <Stack direction="row" gap={1} flexWrap="wrap">
                    <Button variant="outlined" startIcon={<Event />} onClick={addEvent} sx={{ minHeight: 44 }}>Add event</Button>
                    <Button variant="outlined" startIcon={<ListAlt />} onClick={addNote} sx={{ minHeight: 44 }}>Share work note now</Button>
                </Stack>
            </Stack>
            {(status === undefined || status === 'loading') && <CircularProgress aria-label="Loading calendar week" size={23} />}
            {status === 'ready' && agenda.length === 0 && <Alert severity="info">Nothing scheduled for this day.</Alert>}
            {status === 'ready' && agenda.length > 0 && <Stack spacing={0.75} component="ul" aria-label="Selected day agenda" sx={{ p: 0, m: 0, listStyle: 'none' }}>
                {agenda.map(item => {
                    const note = item.type === 'note';
                    const editable = (note && (!item.isOccurrence || !item.noteData?.is_general)) || (item.type === 'event' && !item.readOnly);
                    const label = note ? 'Work note' : item.type === 'birthday' ? 'Birthday' : 'Event';
                    return <Paper component="li" variant="outlined" key={`${item.type}:${item.id}`} sx={{ borderRadius: 2, borderInlineStart: 3, borderInlineStartColor: note ? 'primary.main' : 'info.main', px: 1.5, py: 1 }}>
                        <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                            <Typography component="span" variant="body2" color="text.secondary" sx={{ minWidth: 66 }}>{item.allDay ? 'All day' : item.time || 'Time not set'}</Typography>
                            <Box sx={{ flex: '1 1 130px', minWidth: 0, overflowWrap: 'anywhere' }}>
                                <Typography component="p" fontWeight={650}>{item.title}</Typography>
                                {note && Boolean(item.assignees?.length) && <Typography variant="body2" color="text.secondary">{item.assignees?.join(', ')}</Typography>}
                                {!note && item.description && <Typography variant="body2" color="text.secondary">{item.description}</Typography>}
                                {note && Boolean(item.checklistItems?.length) && (
                                    <Stack component="ul" aria-label={`Checklist for ${item.title}`} sx={{ p: 0, m: 0, mt: 0.5, listStyle: 'none' }}>
                                        {item.checklistItems!.map((line) => (
                                            <Stack component="li" key={line.id} direction="row" spacing={0.5} alignItems="center">
                                                <Checkbox size="small" checked={line.done} disabled={!toggleChecklist || Boolean(isChecklistPending?.(item, line))}
                                                    onChange={(_, checked) => toggleChecklist?.(item, line, checked)}
                                                    inputProps={{ 'aria-label': `${line.done ? 'Untick' : 'Tick'} ${line.label}` }}
                                                    sx={{ minHeight: 44, minWidth: 44 }} />
                                                <Typography variant="body2" color={line.done ? 'text.secondary' : 'text.primary'}
                                                    sx={{ textDecoration: line.done ? 'line-through' : 'none' }}>
                                                    {line.label}
                                                    {line.completedBy && line.completedBy.length > 0 && (
                                                        <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>
                                                            {` (${line.completedBy.join(', ')})`}
                                                        </Box>
                                                    )}
                                                </Typography>
                                            </Stack>
                                        ))}
                                    </Stack>
                                )}
                            </Box>
                            <Chip label={label} icon={note ? <ListAlt /> : <Event />} size="small" variant="outlined" />
                            {note && item.status === 'DONE' && <Chip label="Done" size="small" color="success" />}
                            {note && item.noteData?.signed_off_at
                                ? <Chip label={`Signed off${item.noteData?.signed_off_by_name ? ` by ${item.noteData.signed_off_by_name}` : ''}`} size="small" color="primary" variant="outlined" />
                                : note && (item.noteData?.can_sign_off ?? item.status === 'DONE') && !item.isOccurrence && !item.noteData?.recurrence?.freq && signOffNote && <Button type="button" size="small" variant="outlined" color="primary"
                                    aria-label={`Sign off ${item.title}`} disabled={signOffBusy} onClick={() => signOffNote(item)} sx={{ minHeight: 44 }}>Sign off</Button>}
                            {editable && <Button type="button" size="small" aria-label={item.isOccurrence && note ? `Change this occurrence of ${item.title}` : `Edit ${item.title}`}
                                onClick={() => note ? editNote(item) : editEvent(item)} sx={{ minHeight: 44 }}>{item.isOccurrence && note ? 'Change this occurrence' : 'Edit'}</Button>}
                        </Stack>
                    </Paper>;
                })}
            </Stack>}
            <Typography variant="body2" color="text.secondary">Use a private draft to plan without sharing. Items shared now follow the calendar’s usual visibility rules.</Typography>
        </Stack>
    </Paper>;
}
