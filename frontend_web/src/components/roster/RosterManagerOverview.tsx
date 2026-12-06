import { useMemo } from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import moment from 'moment';
import type { OpenShift, RosterAssignment, WorkerShiftRequest } from '@chemisttasker/shared-core';

type ReviewItem = {
  id: string;
  title: string;
  detail: string;
  date: string;
  onReview: () => void;
};

type Props = {
  calendarDate: Date;
  assignments: RosterAssignment[];
  openShifts: OpenShift[];
  workerRequests: WorkerShiftRequest[];
  loading: boolean;
  onReviewLeave: (assignment: RosterAssignment) => void;
  onReviewCover: (request: WorkerShiftRequest) => void;
};

/** Planning read-model only: actions return to the existing approval dialogs. */
export default function RosterManagerOverview({
  calendarDate, assignments, openShifts, workerRequests, loading,
  onReviewLeave, onReviewCover,
}: Props) {
  const start = moment(calendarDate).startOf('isoWeek').format('YYYY-MM-DD');
  const end = moment(calendarDate).endOf('isoWeek').format('YYYY-MM-DD');
  const inWeek = (day?: string | null) => Boolean(day && day >= start && day <= end);

  const summary = useMemo(() => {
    const weekAssignments = assignments.filter((row) => inWeek(row.slotDate));
    const openSlots = openShifts.flatMap((shift) => shift.slots || []).filter((slot) => inWeek(slot.date));
    const leave = weekAssignments.filter((row) => row.leaveRequest?.status === 'PENDING');
    const cover = workerRequests.filter((row) => row.status === 'PENDING' && inWeek(row.slotDate));
    const items: ReviewItem[] = [
      ...leave.map((row) => ({
        id: 'leave-' + row.id,
        title: [row.userDetail.firstName, row.userDetail.lastName].filter(Boolean).join(' ') || 'Team member',
        detail: 'Leave request awaiting review',
        date: row.slotDate,
        onReview: () => onReviewLeave(row),
      })),
      ...cover.map((row) => ({
        id: 'cover-' + row.id,
        title: row.requesterName || 'Team member',
        detail: 'Cover request awaiting review',
        date: row.slotDate,
        onReview: () => onReviewCover(row),
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return { assigned: weekAssignments.length, open: openSlots.length, requests: items };
  }, [assignments, openShifts, workerRequests, start, end, onReviewLeave, onReviewCover]);

  const empty = !loading && summary.assigned === 0 && summary.open === 0 && summary.requests.length === 0;
  const metrics = [
    { label: 'Assigned shifts', value: summary.assigned },
    { label: 'Open shift slots', value: summary.open },
    { label: 'Requests to review', value: summary.requests.length },
  ];

  return (
    <Paper component="section" aria-label="Weekly roster snapshot" variant="outlined" sx={{
      mb: 2, px: { xs: 1.75, md: 2.5 }, py: { xs: 1.25, md: 1.5 },
      borderColor: 'var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)',
      borderRadius: 'var(--ct-card-radius)', boxShadow: 'none',
    }}>
      <Typography component="h2" sx={{ color: 'var(--ct-text-primary)', fontFamily: 'var(--ct-font-display)', fontSize: 18, fontWeight: 600 }}>
        Weekly overview
      </Typography>
      {loading ? (
        <Typography role="status" sx={{ mt: 0.25, fontSize: 14, color: 'var(--ct-text-secondary)' }}>
          Loading this week’s overview…
        </Typography>
      ) : empty ? (
        <Typography sx={{ mt: 0.25, fontSize: 14, color: 'var(--ct-text-secondary)' }}>
          Nothing scheduled in this week.
        </Typography>
      ) : (
        <Box component="dl" sx={{
          m: 0, mt: 0.75, display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 95px), 1fr))',
          gap: { xs: 1, md: 2 },
        }}>
          {metrics.map(({ label, value }) => (
            <Box key={label} sx={{ minWidth: 0 }}>
              <Typography component="dt" sx={{ color: 'var(--ct-text-secondary)', fontSize: 13, lineHeight: 1.4 }}>
                {label}
              </Typography>
              <Typography component="dd" sx={{
                m: 0, mt: 0.25, color: 'var(--ct-text-primary)', fontSize: 21,
                fontWeight: 650, fontVariantNumeric: 'tabular-nums', lineHeight: 1.25,
              }}>
                {value}
              </Typography>
            </Box>
          ))}
        </Box>
      )}

      {!loading && summary.requests.length > 0 && (
        <Box sx={{ borderTop: '1px solid var(--ct-border-color)', mt: 2.25, pt: 1.75 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ mb: 0.5 }}>
            <Typography component="h3" sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 600, color: 'var(--ct-text-primary)', fontSize: 17 }}>
              Needs your decision
            </Typography>
            <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12.5 }}>{summary.requests.length} pending</Typography>
          </Stack>
          {summary.requests.slice(0, 4).map((item) => (
            <Stack key={item.id} direction="row" alignItems="center" justifyContent="space-between" gap={1.5}
              sx={{ py: 1, borderBottom: '1px solid var(--ct-border-color)' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ color: 'var(--ct-text-primary)', fontWeight: 700, fontSize: 14, overflowWrap: 'anywhere' }}>{item.title}</Typography>
                <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 12.5 }}>
                  {item.detail} · {moment(item.date).format('ddd D MMM')}
                </Typography>
              </Box>
              <Button onClick={item.onReview} size="small" endIcon={<ArrowForwardRoundedIcon />}
                sx={{ minHeight: 44, flexShrink: 0, fontWeight: 700, textTransform: 'none', color: 'var(--ct-accent-strong)' }}>
                Review
              </Button>
            </Stack>
          ))}
          {summary.requests.length > 4 && (
            <Typography sx={{ fontSize: 12.5, color: 'var(--ct-text-secondary)', mt: 1 }}>
              More pending requests are available on the roster calendar.
            </Typography>
          )}
        </Box>
      )}
    </Paper>
  );
}
