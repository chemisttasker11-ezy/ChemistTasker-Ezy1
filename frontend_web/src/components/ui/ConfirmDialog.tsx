import type { ReactNode } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';

/** Confirm a consequential action: names it, explains it, shows progress and locks while working. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  busyLabel,
  busy,
  confirmDisabled = false,
  acknowledgement,
  reviewLayout = false,
  destructive = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel: string;
  busy: boolean;
  confirmDisabled?: boolean;
  acknowledgement?: ReactNode;
  reviewLayout?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth={reviewLayout ? 'sm' : 'xs'} fullWidth aria-labelledby="ct-confirm-title"
      slotProps={reviewLayout ? { paper: { sx: { mx: { xs: 1.5, sm: 4 }, my: { xs: 1.5, sm: 4 },
        width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' }, maxHeight: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' } } } } : undefined}>
      <DialogTitle id="ct-confirm-title" sx={{ fontWeight: 600, ...(reviewLayout && { px: { xs: 2, sm: 3 }, pb: 1.25 }) }}>{title}</DialogTitle>
      <DialogContent tabIndex={reviewLayout ? 0 : undefined} role={reviewLayout ? 'region' : undefined}
        aria-label={reviewLayout ? 'Review details' : undefined}
        sx={reviewLayout ? { px: { xs: 2, sm: 3 }, pb: 1.5, '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 } } : undefined}>
        <Typography component="div" sx={{ color: "var(--ct-text-secondary)", fontSize: 15, lineHeight: 1.55 }}>{body}</Typography>
      </DialogContent>
      {acknowledgement && <Box sx={{ px: { xs: 2, sm: 3 }, pt: 0.5, borderTop: 1, borderColor: 'divider' }}>
        {acknowledgement}
      </Box>}
      <DialogActions sx={{ px: reviewLayout ? { xs: 2, sm: 3 } : 3, pb: reviewLayout ? 2 : 2.5 }}>
        <Button onClick={onClose} disabled={busy} sx={{ minHeight: reviewLayout ? 44 : 40 }}>{cancelLabel}</Button>
        <Button
          variant="contained"
          color={destructive ? "error" : "primary"}
          onClick={onConfirm}
          disabled={busy || confirmDisabled}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
          sx={{ minHeight: reviewLayout ? 44 : 40 }}
        >
          {busy ? busyLabel : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
