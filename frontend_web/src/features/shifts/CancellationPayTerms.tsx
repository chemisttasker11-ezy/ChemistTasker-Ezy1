import { Box, Typography } from '@mui/material';
import type { ShiftEngagementTerms } from '@chemisttasker/shared-core';

export function CancellationPayTerms({ policy }: { policy: NonNullable<ShiftEngagementTerms['cancellationPolicy']> }) {
  return (
    <Box>
      <Typography fontWeight={700}>Pharmacy cancellation pay</Typography>
      <Typography variant="body2">If the pharmacy cancels, these percentages apply to the agreed pay for each affected shift date. Workers do not pay a cancellation penalty.</Typography>
      <ul>
        {policy.bands.map(({ notice, percent }) => (
          <li key={notice}>{notice} · {percent}%</li>
        ))}
      </ul>
    </Box>
  );
}
