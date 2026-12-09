import { useEffect, useRef, useState } from 'react';
import { ROLE_LABELS } from '@chemisttasker/shared-core';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, Typography } from '@mui/material';
import { getShiftPharmacyName, getShiftRoleLabel } from '../utils/shift';
import { formatWorkerOfferOccurrence, isSameWorkerOfferOccurrence, type DatedWorkerOffer, type WorkerOfferOccurrence } from '../utils/recurringWorkerOffers';

type Props = {
  rows: readonly DatedWorkerOffer[];
  busy: boolean;
  onConfirm: (selection: WorkerOfferOccurrence) => void;
  onDecline: (selection: WorkerOfferOccurrence) => void;
  onRefresh?: () => void;
  onRefreshOffer?: (id: number) => void;
  bookingHint?: string;
};

export default function DatedWorkerOffers({ rows, busy, onConfirm, onDecline, onRefresh, onRefreshOffer, bookingHint }: Props) {
  const [decline, setDecline] = useState<WorkerOfferOccurrence | null>(null);
  const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
  const activeDecline = decline && rows.some(row => isSameWorkerOfferOccurrence(decline, row.offer)) ? decline : null;
  const recovering = useRef<{ id: number; trigger: HTMLButtonElement; heading: HTMLElement | null } | null>(null);
  useEffect(() => {
    const target = recovering.current;
    if (!target || busy) return;
    recovering.current = null;
    if (document.activeElement !== document.body && document.activeElement !== target.trigger) return;
    if (rows.some(row => row.offer.id === target.id && row.occurrence)) target.heading?.focus();
    else if (target.trigger.isConnected) target.trigger.focus();
  }, [rows, busy]);
  if (!rows.length) return null;

  return (
    <Stack component="section" aria-label="Offers for specific dates" spacing={1.25} data-ct-tokens="">
      <Box>
        <Typography component="h2" sx={{ color: 'var(--ct-text-primary)', fontFamily: 'var(--ct-font-display)', fontWeight: 600, fontSize: { xs: 21, md: 23 }, lineHeight: 1.2 }}>
          Offers for specific dates
        </Typography>
        <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 14, mt: 0.5 }}>
          Each response applies only to the date shown. {bookingHint ?? 'Other dates stay unchanged.'}
        </Typography>
      </Box>
      {rows.map(({ offer, shift, occurrence }) => {
        const date = occurrence ? formatWorkerOfferOccurrence(occurrence) : null;
        const role = getShiftRoleLabel(shift);
        return (
          <Stack component="article" key={offer.id} gap={1.25} direction={{ xs: 'column', lg: 'row' }} justifyContent="space-between"
            alignItems={{ xs: 'stretch', lg: 'center' }} sx={{
              p: { xs: 1.5, md: 2 }, border: '1px solid var(--ct-border-color)', borderRadius: '14px',
              bgcolor: 'var(--ct-subtle-bg)',
            }}>
            <Stack spacing={0.5} sx={{ minWidth: 0 }}>
              <Typography component="h3" tabIndex={onRefreshOffer ? -1 : undefined} sx={{
                color: 'var(--ct-text-primary)', fontFamily: 'var(--ct-font-display)', fontWeight: 600,
                fontSize: { xs: 18, md: 20 }, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums',
                ...(onRefreshOffer && { '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: '3px', borderRadius: '2px' } }),
              }}>
                {date ?? 'Date or time unavailable'}
              </Typography>
              <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 14, overflowWrap: 'anywhere' }}>
                {getShiftPharmacyName(shift)} · {ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role}
              </Typography>
              {occurrence?.visibleRate &&
                <Typography sx={{ color: 'var(--ct-text-primary)', fontSize: 14, fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>
                  {aud.format(Number(occurrence.visibleRate))} / hour
                </Typography>}
              {!date && <Typography role="status" sx={{ color: 'var(--ct-text-secondary)', fontSize: 14 }}>
                Refresh your offers to check this date before responding.
              </Typography>}
            </Stack>
            {occurrence ? (
              <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ flexShrink: 0 }}>
                <Button variant="contained" sx={{ minHeight: 44 }} disabled={busy}
                  aria-label={`Accept offer for ${date}`} onClick={() => onConfirm(occurrence)}>Accept this date</Button>
                <Button variant="outlined" sx={{ minHeight: 44, '&:not(.Mui-disabled)': { color: 'var(--ct-accent-strong)' } }} disabled={busy}
                  aria-label={`Decline offer for ${date}`} onClick={() => setDecline(occurrence)}>Decline</Button>
              </Stack>
            ) : (onRefreshOffer || onRefresh) && (
              <Button variant="outlined" disabled={busy} onClick={event => {
                if (!onRefreshOffer) return onRefresh?.();
                const trigger = event.currentTarget;
                if (document.activeElement === trigger) {
                  recovering.current = { id: offer.id, trigger, heading: trigger.closest('article')?.querySelector('h3') ?? null };
                }
                onRefreshOffer(offer.id);
              }}
                sx={{ minHeight: 44, alignSelf: { xs: 'flex-start', lg: 'center' }, flexShrink: 0 }}>
                Refresh offers
              </Button>
            )}
          </Stack>
        );
      })}
      <Dialog open={Boolean(activeDecline)} onClose={() => setDecline(null)} aria-labelledby="dated-offer-decline-title" aria-describedby="dated-offer-decline-description">
        <DialogTitle id="dated-offer-decline-title">Decline this offer?</DialogTitle>
        <DialogContent>
          {activeDecline && <DialogContentText id="dated-offer-decline-description">
            This declines only the offer for <Box component="strong" sx={{ color: 'text.primary' }}>{formatWorkerOfferOccurrence(activeDecline)}</Box>. You can still respond to the other dates.
          </DialogContentText>}
        </DialogContent>
        <DialogActions>
          <Button autoFocus sx={{ minHeight: 44 }} onClick={() => setDecline(null)}>Cancel</Button>
          <Button color="error" sx={{ minHeight: 44 }} disabled={busy} onClick={() => {
            if (!activeDecline) return;
            setDecline(null);
            onDecline(activeDecline);
          }}>Decline offer</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
