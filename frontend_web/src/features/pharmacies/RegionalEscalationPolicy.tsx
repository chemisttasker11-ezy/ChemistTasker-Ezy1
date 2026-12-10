import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { getRegionalEscalationPolicy, organizationPolicySessionIsCurrent, setRegionalEscalationPolicy,
  type RegionalEscalationPolicy as Policy } from '@chemisttasker/shared-core';

export default function RegionalEscalationPolicy({ organizationId }: { organizationId: number }) {
  const active = useRef(organizationId); active.current = organizationId;
  const alive = useRef(true), serial = useRef(0), pending = useRef(false);
  const loadedSession = useRef<() => boolean>(() => false);
  const [record, setRecord] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const refresh = async () => {
    if (pending.current || !alive.current || active.current !== organizationId) return;
    const generation = ++serial.current, sameSession = organizationPolicySessionIsCurrent();
    loadedSession.current = () => false;
    setBusy(true); setRecord(null); setError('');
    try {
      const result = await getRegionalEscalationPolicy(organizationId);
      if (alive.current && active.current === organizationId && serial.current === generation && sameSession()) { loadedSession.current = sameSession; setRecord(result); }
    } catch (err: any) {
      if (alive.current && active.current === organizationId && serial.current === generation && sameSession()) setError(err?.message || 'Could not load the current regional policy.');
    } finally {
      if (alive.current && active.current === organizationId && serial.current === generation) setBusy(false);
    }
  };
  useEffect(() => {
    alive.current = true; pending.current = false; void refresh();
    return () => { alive.current = false; serial.current += 1; };
  }, [organizationId]);
  const change = async () => {
    if (!alive.current || active.current !== organizationId || pending.current || busy || !loadedSession.current() || record?.organization_id !== organizationId) return;
    if (navigator.onLine === false) { setError('Reconnect before changing regional escalation.'); return; }
    const generation = ++serial.current, sameSession = organizationPolicySessionIsCurrent();
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await setRegionalEscalationPolicy(organizationId, !record.enabled, record.revision);
      if (alive.current && active.current === organizationId && serial.current === generation && sameSession()) { loadedSession.current = sameSession; setRecord(result); }
    } catch (err: any) {
      if (alive.current && active.current === organizationId && serial.current === generation && sameSession()) {
        loadedSession.current = () => false; setRecord(null); setError(`${err?.message || 'The change could not be confirmed.'} Refresh the recorded policy before retrying.`);
      }
    } finally {
      if (alive.current && active.current === organizationId && serial.current === generation) { pending.current = false; setBusy(false); }
    }
  };
  const current = record?.organization_id === organizationId ? record : null;
  return <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1.5}>
    <Typography variant="h6">Regional shift escalation</Typography>
    <Typography variant="body2">When this is on, managers can share a shift with one region: a step between their owner group and the whole organisation. Regions come from the pharmacies assigned to each region admin. It never broadcasts to every worker in the organisation.</Typography>
    {current && <Typography>Status: {current.enabled ? 'Enabled' : 'Off'} · Regions: {current.regions.join(', ') || 'No current regions assigned'}</Typography>}
    {error && <Alert severity="error">{error}</Alert>}
    {busy && <Typography role="status">Checking regional policy…</Typography>}
    {current && <Button disabled={busy} onClick={() => void change()}>{current.enabled ? 'Disable regional escalation' : 'Enable regional escalation'}</Button>}
    <Button disabled={busy} onClick={() => void refresh()}>Refresh regional policy</Button>
  </Stack></Paper>;
}
