import { Box, Typography } from '@mui/material';
import type { ShiftEngagementTerms } from '@chemisttasker/shared-core';

export function CancellationPayTerms({ policy }: { policy: NonNullable<ShiftEngagementTerms['cancellationPolicy']> }) {
  return (
    <Box>
      <Typography fontWeight={700}>Pharmacy cancellation pay</Typography>
      <Typography variant="body2">If the pharmacy cancels, these percentages apply to the agreed pay for each affected shift date. Workers do not pay a cancellation penalty.</Typography>
      <Box component="table" aria-label="Pharmacy cancellation pay by notice"
        sx={{ width: '100%', borderCollapse: 'collapse', my: 0.5, fontSize: '0.875rem',
          '& th, & td': { py: 0.25, borderBottom: 1, borderColor: 'divider' },
          '& th': { textAlign: 'left', fontWeight: 400 },
          '& td': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', pl: 1 } }}>
        <tbody>
          {policy.bands.map(({ notice, percent }) => (
            <tr key={notice}><th scope="row">{notice}</th><td>{percent}%</td></tr>
          ))}
        </tbody>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>Policy version {policy.version}</Typography>
    </Box>
  );
}
