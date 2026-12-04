import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { getShiftPharmacyName, getShiftRoleLabel } from '../utils/shift';
import { formatWorkerOfferOccurrence, isSameWorkerOfferOccurrence, type DatedWorkerOffer, type WorkerOfferOccurrence } from '../utils/recurringWorkerOffers';

type Props = {
  rows: readonly DatedWorkerOffer[];
  busy: boolean;
  onConfirm: (selection: WorkerOfferOccurrence) => void;
  onDecline: (selection: WorkerOfferOccurrence) => void;
};

export default function DatedWorkerOffers({ rows, busy, onConfirm, onDecline }: Props) {
  const [decline, setDecline] = useState<WorkerOfferOccurrence | null>(null);
  const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
  const activeDecline = decline && rows.some(row => isSameWorkerOfferOccurrence(decline, row.offer)) ? decline : null;
  if (!rows.length) return null;

  return (
    <Stack component="section" aria-label="Offers for specific dates" spacing={1.25}>
      <Typography component="h2" variant="h6">Offers for specific dates</Typography>
      {rows.map(({ offer, shift, occurrence }) => {
        const date = occurrence ? formatWorkerOfferOccurrence(occurrence) : null;
        return (
          <Stack key={offer.id} spacing={1} direction={{ xs: 'column', md: 'row' }} justifyContent="space-between"
            alignItems={{ xs: 'stretch', md: 'center' }} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 2 }}>
            <Stack spacing={0.25} sx={{ minWidth: 0 }}>
              <Typography fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>{getShiftPharmacyName(shift)}</Typography>
              <Typography color="text.secondary">{getShiftRoleLabel(shift)}</Typography>
              <Typography role={date ? undefined : 'status'}>{date ?? 'The offered date or time is unavailable. Refresh Offers before responding.'}</Typography>
              {occurrence?.visibleRate &&
                <Typography color="text.secondary">{aud.format(Number(occurrence.visibleRate))} / hour</Typography>}
            </Stack>
            {occurrence && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Button variant="contained" sx={{ minHeight: 44 }} disabled={busy}
                  aria-label={`Confirm offer for ${date}`} onClick={() => onConfirm(occurrence)}>Confirm offer</Button>
                <Button variant="outlined" sx={{ minHeight: 44 }} disabled={busy}
                  aria-label={`Decline offer for ${date}`} onClick={() => setDecline(occurrence)}>Decline offer</Button>
              </Stack>
            )}
          </Stack>
        );
      })}
      <Dialog open={Boolean(activeDecline)} onClose={() => setDecline(null)} aria-labelledby="dated-offer-decline-title">
        <DialogTitle id="dated-offer-decline-title">Decline this offer?</DialogTitle>
        <DialogContent>
          {activeDecline && <Typography>This declines only the offer for {formatWorkerOfferOccurrence(activeDecline)}.</Typography>}
        </DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => setDecline(null)}>Cancel</Button>
          <Button color="error" disabled={busy} onClick={() => {
            if (!activeDecline) return;
            setDecline(null);
            onDecline(activeDecline);
          }}>Decline offer</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
