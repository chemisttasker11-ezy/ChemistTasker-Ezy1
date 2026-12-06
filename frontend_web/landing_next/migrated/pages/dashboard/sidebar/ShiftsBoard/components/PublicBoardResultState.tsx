import { Button, Paper, Typography } from '@mui/material';
import { RotateCw } from 'lucide-react';
import { Link as RouterLink } from '@/public/navigation';

const copy = {
  unavailable: {
    title: 'We couldn’t load shifts',
    detail: 'Your search and filters are still set.',
    action: 'Reload shifts',
  },
  'invalid-organization': {
    title: 'This organisation link doesn’t work',
    detail: 'You can still browse public shifts from all pharmacies.',
    action: 'Browse all public shifts',
  },
  filtered: {
    title: 'No shifts match your search',
    detail: 'Clear your filters to see the full list.',
    action: 'Clear filters',
  },
  empty: {
    title: 'No public shifts right now',
    detail: 'New listings will appear here when pharmacies post them.',
    action: 'Check for new shifts',
  },
} as const;

type Props = {
  kind: keyof typeof copy;
  loading: boolean;
  onReload: () => void;
  onClearFilters: () => void;
};

export default function PublicBoardResultState({ kind, loading, onReload, onClearFilters }: Props) {
  const message = copy[kind];
  const filtered = kind === 'filtered';
  const actionSx = {
    mt: 1.75,
    minHeight: 44,
    '&:focus-visible': { outline: '2px solid var(--public-purple)', outlineOffset: 3 },
  };
  return (
    <Paper
      variant="outlined"
      sx={{
        p: { xs: 2.25, md: 3.25 },
        borderRadius: '14px',
        borderColor: 'var(--public-line)',
        boxShadow: 'none !important',
        color: 'var(--public-ink)',
      }}
    >
      <div role="status">
        <Typography component="h3" sx={{ fontSize: 21, lineHeight: 1.24 }}>
          {loading ? 'Checking current listings…' : message.title}
        </Typography>
        {!loading && (
          <Typography variant="body2" sx={{ mt: 0.75, color: 'var(--public-muted)', maxWidth: '58ch' }}>
            {message.detail}
          </Typography>
        )}
      </div>
      {!loading && (kind === 'invalid-organization' ? (
        <Button component={RouterLink} to="/shifts/public-board" variant="contained" sx={actionSx}>
          {message.action}
        </Button>
      ) : (
        <Button
          variant={kind === 'empty' ? 'outlined' : 'contained'}
          onClick={filtered ? onClearFilters : onReload}
          startIcon={!filtered ? <RotateCw size={16} aria-hidden="true" /> : undefined}
          sx={actionSx}
        >
          {message.action}
        </Button>
      ))}
    </Paper>
  );
}
