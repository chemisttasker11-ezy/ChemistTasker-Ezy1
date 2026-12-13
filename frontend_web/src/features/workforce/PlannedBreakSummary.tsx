import { formatSlotClock } from '@chemisttasker/shared-core';
import { Typography } from '@mui/material';
import type { PlannedRosterBreakApi } from '@chemisttasker/shared-core';

export default function PlannedBreakSummary({ value = [], legacyUnpaidMinutes = 0 }: {
  value?: PlannedRosterBreakApi[]; legacyUnpaidMinutes?: number;
}) {
  if (!value.length && !legacyUnpaidMinutes) return null;
  return <Typography variant="body2" color="text.secondary">
    Planned: {value.length ? value.map(row => `${row.kind === 'PAID' ? 'Paid' : 'Unpaid'} ${row.minutes} min at ${formatSlotClock(row.start_time)}`).join(' · ')
      : `Unpaid ${legacyUnpaidMinutes} min (time not scheduled)`}
  </Typography>;
}
