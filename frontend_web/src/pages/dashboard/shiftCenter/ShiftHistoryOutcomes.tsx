import { useEffect, useState } from 'react';
import { Alert, Paper, Stack, Typography } from '@mui/material';
import { bookingCancellations, fetchShiftOffersService, type BookingCancellationCase, type ShiftOffer } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../../landing_next/shared/browser-session';
import { useAuth } from '../../../contexts/AuthContext';
import { getExpandedSlotsForDisplay } from '../sidebar/ShiftsBoard/utils/shift';

type Outcome = { key: string; date: string; pharmacy: string; status: string; worker?: string; reason?: string };

export default function ShiftHistoryOutcomes({ side, pharmacyId }: { side: 'worker' | 'manager'; pharmacyId?: number | null }) {
  const { user, activePersona, hasCapability } = useAuth();
  const session = getSessionGeneration();
  const scope = `${user?.id}:${activePersona}:${side}:${pharmacyId}:${session}`;
  const [history, setHistory] = useState<{ scope: string; cases: BookingCancellationCase[]; offers: ShiftOffer[]; incomplete: boolean }>();

  useEffect(() => {
    if (!user?.id) return;
    let current = true;
    void Promise.allSettled([
      bookingCancellations.list(side === 'worker' ? { worker_id: user.id } : { pharmacy_id: pharmacyId ?? undefined }),
      fetchShiftOffersService({ status: 'EXPIRED', allPages: true }),
    ]).then(([cases, offers]) => {
      if (!current || getSessionGeneration() !== session) return;
      setHistory({ scope, cases: cases.status === 'fulfilled' ? cases.value.cases : [],
        offers: offers.status === 'fulfilled' ? offers.value : [],
        incomplete: cases.status === 'rejected' || offers.status === 'rejected' });
    });
    return () => { current = false; };
  }, [scope, session, side, pharmacyId, user?.id]);

  if (!user || history?.scope !== scope) return null;
  const inScope = (workerId: number | null, siteId: number | null | undefined) => side === 'worker'
    ? workerId === user.id
    : workerId !== user.id && siteId != null && (!pharmacyId || pharmacyId === siteId) && hasCapability('MANAGE_ROSTER', siteId);

  const cases = history.cases.flatMap<Outcome>(item => {
    if (!inScope(item.worker_id, item.pharmacy_id) || (!item.cancelled_at && item.kind !== 'no_show')) return [];
    const status = item.kind === 'no_show'
      ? item.incident_state === 'counted' ? 'No-show confirmed' : 'No-show reported'
      : 'Cancelled';
    return item.snapshot.occurrences.map(occurrence => ({ key: `${item.id}:${occurrence.assignment_id}`, date: occurrence.date,
      pharmacy: item.pharmacy_name || 'Pharmacy', status, worker: side === 'manager' ? item.worker_name : undefined, reason: item.reason }));
  });
  const expired = history.offers.flatMap<Outcome>(offer => {
    const pharmacy = offer.shiftDetail?.pharmacyDetail;
    const siteId = pharmacy?.id ?? offer.shiftDetail?.pharmacy;
    if (offer.status !== 'EXPIRED' || !inScope(offer.user, typeof siteId === 'number' ? siteId : undefined)) return [];
    const slotDate = offer.offeredSlotDate ?? offer.slotDetail?.date;
    const dates = slotDate ? [slotDate] : getExpandedSlotsForDisplay(offer.shiftDetail?.slots ?? []).map(slot => slot.date);
    return (dates.length ? [...new Set(dates)] : [offer.expiresAt?.slice(0, 10) ?? '']).map(date => ({
      key: `offer:${offer.id}:${date}`, date, pharmacy: pharmacy?.name || 'Pharmacy', status: 'Offer expired',
    }));
  });
  const rows = [...cases, ...expired].sort((first, second) => second.date.localeCompare(first.date));
  if (!rows.length && !history.incomplete) return null;

  return <Stack component="section" spacing={1.5} sx={{ mt: 3 }} aria-labelledby="shift-history-outcomes">
    <Typography id="shift-history-outcomes" component="h2" variant="h6">Cancellations, no-shows and expired offers</Typography>
    {history.incomplete && <Alert severity="warning">Some shift history could not be loaded.</Alert>}
    {rows.map(row => <Paper key={row.key} variant="outlined" sx={{ p: 2 }}>
      <Typography fontWeight={700}>{row.status}{row.date ? ` · ${row.date}` : ''}</Typography>
      <Typography variant="body2">{row.pharmacy}{row.worker ? ` · ${row.worker}` : ''}</Typography>
      {row.reason && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.reason}</Typography>}
    </Paper>)}
  </Stack>;
}
