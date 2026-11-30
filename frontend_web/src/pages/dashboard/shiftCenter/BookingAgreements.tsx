import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { agreementEmailStatus, bookingAgreements, getApiConfig, type BookingAgreementSummary } from '@chemisttasker/shared-core';
import { useAuth } from '../../../contexts/AuthContext';

const getSessionGeneration = () => getApiConfig().getSessionGeneration?.();

export function BookingAgreements({ shiftId }: { shiftId: number }) {
  const { user } = useAuth();
  const scope = `${user?.id ?? 'none'}:${shiftId}:${getSessionGeneration()}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const [panel, setPanel] = useState<{ scope: string; rows: BookingAgreementSummary[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef(0), running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { operation.current++; running.current = false; setPanel(null); setBusy(false); setError(''); }, [scope]);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || !user?.id) return;
    running.current = true; setBusy(true); setError('');
    const intent = ++operation.current, session = getSessionGeneration();
    const current = () => alive.current && scopeRef.current === scope && operation.current === intent && session === getSessionGeneration();
    try { await action(current); }
    catch (cause: any) { if (current()) { if ([401, 403, 404].includes(cause?.status)) setPanel(null); setError(cause?.message || 'Unable to open the agreement.'); } }
    finally { if (operation.current === intent) running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    const rows = await bookingAgreements.list(shiftId);
    if (current()) setPanel({ scope, rows });
  });
  const download = (row: BookingAgreementSummary) => run(async current => {
    const blob = await bookingAgreements.pdf(row.id);
    if (!current()) return;
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `booking-agreement-${row.offer_id}-${row.version.slice(0, 12)}.pdf`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  });
  const visible = panel?.scope === scope;
  return <Stack spacing={1}>
    <Button disabled={busy} onClick={() => void browse()}>Agreed terms PDF</Button>
    {error && <Alert severity="error">{error}</Alert>}
    <Dialog open={visible} onClose={busy ? undefined : () => setPanel(null)} fullWidth maxWidth="sm">
      <DialogTitle>Agreed shift terms</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {visible && !panel.rows.length && <Typography>No agreement copy is available yet. For an anonymous pharmacy, confirm the booking first.</Typography>}
        {visible && panel.rows.map(row => <Stack key={row.id} spacing={0.5}>
          <Typography>{row.worker_name} · {row.current ? 'Latest terms' : 'Earlier terms'}</Typography>
          <Typography variant="body2">{new Date(row.created_at).toLocaleString()} · {agreementEmailStatus(row.email_status)}</Typography>
          <Button disabled={busy} onClick={() => void download(row)}>Download PDF · {row.version.slice(0, 12)}</Button>
        </Stack>)}
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setPanel(null)}>Close</Button></DialogActions>
    </Dialog>
  </Stack>;
}
