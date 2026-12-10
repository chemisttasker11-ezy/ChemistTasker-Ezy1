import PlannedBreakSummary from '../../features/workforce/PlannedBreakSummary';
import type { MouseEvent, ReactNode } from 'react';
import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CalendarViewDayRoundedIcon from '@mui/icons-material/CalendarViewDayRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import moment from 'moment';
import type { DayStackedBucket } from './RosterGridViews.model';

type ShiftAction = {
  slotId: number;
  assignmentId?: number;
  date: string;
  workerId?: number | null;
  workerName?: string;
  role: string;
  startTime: string;
  endTime: string;
};

type Props = {
  weekStart: string;
  days: DayStackedBucket[];
  weeklyMetrics: ReactNode;
  isPublished: boolean;
  pharmacyId: number | null;
  canEditSlot: (slotId: number) => boolean;
  onAdd: (date: string) => void;
  onEdit: (event: MouseEvent<HTMLElement>, data: ShiftAction) => void;
};

export default function RosterStackedDayView({ weekStart, days, weeklyMetrics, isPublished, pharmacyId, canEditSlot, onAdd, onEdit }: Props) {
  const start = moment(weekStart, 'YYYY-MM-DD');
  const byDate = new Map(days.map((day) => [day.date, day]));
  return (
    <Box component="section" aria-label="Day-by-day roster planner" data-ct-tokens="" sx={{ mb: 2 }}>
      <Paper variant="outlined" sx={{
        display: 'flex', flexDirection: 'column', gap: 1, mb: 1.5, px: { xs: 1.25, sm: 2 }, py: { xs: 1.25, sm: 1.5 },
        borderColor: 'var(--ct-border-color)', borderRadius: '12px', boxShadow: 'none', bgcolor: 'var(--ct-surface-bg)',
      }}>
        <Stack direction="row" alignItems="flex-start" useFlexGap flexWrap="wrap" gap={1.25} justifyContent="space-between">
          <Stack direction="row" alignItems="center" gap={1.25} sx={{ flex: '1 1 16rem', minWidth: 0 }}>
            <Box sx={{
              width: 34, height: 34, display: 'grid', placeItems: 'center', flexShrink: 0, borderRadius: '9px',
              bgcolor: 'var(--ct-tone-violet-bg)', color: 'var(--ct-accent-strong)',
            }}><CalendarViewDayRoundedIcon sx={{ fontSize: 19 }} /></Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography component="h3" sx={{ fontFamily: 'var(--ct-font-display)', color: 'var(--ct-text-primary)', fontSize: '1.2rem', fontWeight: 750, lineHeight: 1.2 }}>Daily staffing plan</Typography>
              <Typography sx={{ mt: .3, color: 'var(--ct-text-secondary)', fontSize: '.8125rem', lineHeight: 1.4 }}>
                {isPublished ? 'Review shifts and vacancies by day.' : 'Review coverage and edit eligible draft shifts. Changes are checked against roster rules.'}
              </Typography>
            </Box>
          </Stack>
          <Chip size="small" label={isPublished ? 'Published · view only' : 'Draft · editable'} sx={{
            bgcolor: isPublished ? 'var(--ct-status-green-bg)' : 'var(--ct-status-amber-bg)',
            color: isPublished ? 'var(--ct-status-green-fg)' : 'var(--ct-status-amber-fg)', fontWeight: 800,
          }} />
        </Stack>
        <Stack role="group" aria-label="Week totals" direction="row" useFlexGap flexWrap="wrap" gap={.75} sx={{ pl: { sm: 5.5 } }}>
          {weeklyMetrics}
        </Stack>
      </Paper>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))', xl: 'repeat(3,minmax(0,1fr))' }, gap: 1.5 }}>
        {Array.from({ length: 7 }, (_, offset) => {
          const date = moment(start).add(offset, 'day');
          const dayStr = date.format('YYYY-MM-DD');
          const isCurrentDay = date.isSame(moment(), 'day');
          const bucket = byDate.get(dayStr);
          const shifts = [...(bucket?.shifts || [])].sort((a, b) => a.start_time.localeCompare(b.start_time));
          const vacantCount = shifts.filter((item) => item.type === 'VACANT').length;
          return (
            <Paper component="article" variant="outlined" key={dayStr} sx={{
              borderColor: isCurrentDay ? 'var(--ct-accent-strong)' : 'var(--ct-border-color)',
              borderRadius: '13px', boxShadow: 'none', overflow: 'hidden', minWidth: 0,
            }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ bgcolor: isCurrentDay ? 'var(--ct-tone-violet-bg)' : 'var(--ct-subtle-bg)', py: 1.5, px: 1.75 }}>
                <Box>
                  <Typography component="h4" sx={{ fontSize: 15, fontWeight: 850, color: 'var(--ct-text-primary)' }}>{date.format('dddd D MMM')}</Typography>
                  <Typography sx={{ color: isCurrentDay ? 'var(--ct-text-primary)' : 'var(--ct-text-secondary)', fontSize: 12.5 }}>{shifts.length} shifts · {vacantCount} vacant</Typography>
                </Box>
                <Button onClick={() => onAdd(dayStr)} disabled={isPublished || !pharmacyId} variant="outlined" size="small"
                  startIcon={<AddRoundedIcon />} aria-label={'Add draft shift for ' + date.format('dddd D MMM')}
                  sx={{ minHeight: 44, color: 'var(--ct-accent-strong)', borderColor: 'var(--ct-border-color)', fontWeight: 800, textTransform: 'none', px: 1.5 }}>
                  Add
                </Button>
              </Stack>
              {shifts.length === 0 ? (
                <Typography sx={{ p: 2, color: 'var(--ct-text-secondary)', fontSize: 13.5 }}>No shifts scheduled.</Typography>
              ) : (
                <Stack spacing={0} sx={{ px: 1.75, pb: 1 }}>
                  {shifts.map((item, i) => {
                    const editable = typeof item.slot_id === 'number' && canEditSlot(item.slot_id);
                    const name = item.type === 'VACANT' ? 'Vacant shift' : (item.worker_name || 'Team member');
                    return (
                      <Stack key={item.slot_id ?? i} direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ py: 1.35, borderBottom: '1px solid var(--ct-border-color)' }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ color: item.type === 'VACANT' ? 'var(--ct-status-amber-fg)' : 'var(--ct-text-primary)', fontWeight: 800, fontSize: 13.5, overflowWrap: 'anywhere' }}>{name}</Typography>
                          <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12.5 }}>
                            {item.role.replaceAll('_', ' ')} · {item.start_time.slice(0, 5)} – {item.end_time.slice(0, 5)}
                          </Typography>
                          <PlannedBreakSummary value={item.planned_breaks} legacyUnpaidMinutes={item.planned_break_minutes} />
                        </Box>
                        {editable ? (
                          <Button size="small" onClick={(event) => onEdit(event, {
                            slotId: item.slot_id!, assignmentId: item.assignment_id, date: dayStr,
                            workerId: item.worker_id ?? null, workerName: item.worker_name,
                            role: item.role, startTime: item.start_time, endTime: item.end_time,
                          })} startIcon={<EditOutlinedIcon />}
                            sx={{ minHeight: 44, px: 0.65, color: 'var(--ct-accent-strong)', textTransform: 'none', fontSize: 12.5, fontWeight: 800, flexShrink: 0 }}>
                            Edit
                          </Button>
                        ) : (
                          <Typography sx={{ color: 'var(--ct-text-secondary)', fontWeight: 700, fontSize: 12, flexShrink: 0 }}>View only</Typography>
                        )}
                      </Stack>
                    );
                  })}
                </Stack>
              )}
            </Paper>
          );
        })}
      </Box>
    </Box>
  );
}
