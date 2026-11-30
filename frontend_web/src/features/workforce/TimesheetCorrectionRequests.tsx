import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { correctionContextLines, correctionMoment, createAsyncScope, getApiConfig, workforce,
  type WorkforceCorrectionWorkspace, type WorkforceCorrectionWrite } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';

export default function TimesheetCorrectionRequests({ timesheetId, revisionNumber, managerMode }: {
  timesheetId: number; revisionNumber: number | null; managerMode: boolean;
}) {
  const { user } = useAuth();
  const session = getApiConfig().getSessionGeneration?.() ?? 0;
  const stamp = `${user?.id ?? ''}:${timesheetId}:${session}`;
  const live = useRef(stamp); live.current = stamp;
  const scope = useRef(createAsyncScope()).current;
  const [loaded, setLoaded] = useState<{ stamp: string; data: WorkforceCorrectionWorkspace } | null>(null);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [contextKey, setContextKey] = useState(''), [eventId, setEventId] = useState('');
  const [body, setBody] = useState(''), [responses, setResponses] = useState<Record<number, string>>({});
  const running = useRef(false), pending = useRef<WorkforceCorrectionWrite | null>(null);
  const data = loaded?.stamp === stamp ? loaded.data : null;
  const selected = data?.contexts.find(row => row.key === contextKey);
  const inScope = () => live.current === stamp && (getApiConfig().getSessionGeneration?.() ?? 0) === session;

  const load = async () => {
    if (!inScope() || !user?.id) return;
    const ticket = scope.begin('read');
    setLoading(true); setLoaded(null); setError('');
    try {
      const next = await ticket.run(() => workforce.getCorrectionRequests(timesheetId));
      if (!inScope()) return;
      if (next.timesheet_id !== timesheetId) throw new Error('The timesheet changed. Open its details again.');
      if (pending.current && next.requests.some(row => row.request_key === pending.current?.request_key)) {
        pending.current = null; setBody(''); setNotice('Your request is recorded below.');
      }
      setLoaded({ stamp, data: next });
      if (!next.contexts.some(row => row.key === contextKey)) { setContextKey(''); setEventId(''); }
    } catch (cause: any) {
      if (ticket.isCurrent() && inScope()) {
        if ([401, 403, 404].includes(cause?.status ?? cause?.response?.status)) { pending.current = null; setBody(''); setResponses({}); }
        setError(cause?.payload?.detail || cause?.message || 'Unable to load correction requests.');
      }
    } finally { if (ticket.isCurrent() && inScope()) setLoading(false); }
  };
  useEffect(() => {
    scope.activate(); running.current = false; pending.current = null;
    setBody(''); setContextKey(''); setEventId(''); setResponses({}); setNotice(''); setBusy(false);
    void load();
    return () => scope.dispose();
  }, [stamp, scope]);
  const seenRevision = useRef(revisionNumber);
  useEffect(() => {
    if (seenRevision.current !== revisionNumber) { seenRevision.current = revisionNumber; void load(); }
  }, [revisionNumber]);

  const save = async (decision?: { id: number; status: 'RESOLVED' | 'DECLINED' }) => {
    if (!inScope() || running.current || loading || !data) return;
    if (decision ? !managerMode || !data.can_decide || !responses[decision.id]?.trim()
      : !pending.current && (!data.can_request || !selected || !body.trim())) return;
    if (!navigator.onLine) { setError('Reconnect to send the request. Your note is kept here.'); return; }
    const ticket = scope.begin('write');
    running.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (decision) await ticket.run(() => workforce.decideTimesheetCorrection(timesheetId, decision.id,
        { status: decision.status, manager_response: responses[decision.id].trim() }));
      else {
        pending.current ??= { request_key: crypto.randomUUID(), revision_number: data.revision_number!,
          context_key: selected!.key, event_id: eventId ? Number(eventId) : null, kind: 'GENERAL', body: body.trim() };
        await ticket.run(() => workforce.requestTimesheetCorrection(timesheetId, pending.current!));
      }
      if (!inScope()) return;
      if (!decision) { pending.current = null; setBody(''); }
      setNotice(decision ? 'Response recorded. The worker can read it here.' : 'Request sent to the timesheet managers.');
      await load();
    } catch (cause: any) {
      if (!ticket.isCurrent() || !inScope()) return;
      const status = cause?.status ?? cause?.response?.status;
      if ([400, 401, 403, 409].includes(status)) pending.current = null;
      if ([401, 403].includes(status)) { setLoaded(null); setBody(''); setResponses({}); }
      if (status === 409) await load();
      setError(cause?.payload?.detail || cause?.response?.data?.detail || cause?.message || 'The result is unknown. Retry the same request to check it safely.');
    } finally { if (ticket.isCurrent() && inScope()) { running.current = false; setBusy(false); } }
  };

  const formDisabled = busy || Boolean(pending.current);
  return <Box component="section"><Stack spacing={1.5}>
    <Typography component="h3" variant="h6">Shift correction requests</Typography>
    <Typography variant="body2">Choose the work entry and explain the mistake. Your manager reviews the request. Recorded attendance and invoice amounts are changed through their existing review steps.</Typography>
    {loading && <Typography role="status">Loading correction requests…</Typography>}
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    <Button disabled={busy} onClick={() => void load()}>Refresh requests</Button>
    {data?.unavailable_reason && <Alert severity="info">{data.unavailable_reason}</Alert>}
    {data && (data.can_request || pending.current) && <>
      <TextField select label="Shift or attendance entry" value={contextKey} disabled={formDisabled} onChange={event => { setContextKey(event.target.value); setEventId(''); }}>
        <MenuItem value="">Choose an entry</MenuItem>
        {data.contexts.map(row => <MenuItem key={row.key} value={row.key}>{row.context.date} · {correctionMoment(row.context.rostered_start || row.context.actual_start, row.context.timezone)}</MenuItem>)}
      </TextField>
      {selected && <>
        {correctionContextLines(selected.context).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
        <TextField select label="Related attendance event" value={eventId} disabled={formDisabled} onChange={event => setEventId(event.target.value)}>
          <MenuItem value="">Whole entry or missing event</MenuItem>
          {selected.events.map(event => <MenuItem key={event.event_id} value={String(event.event_id)}>{event.event_type.replace(/_/g, ' ')} · {correctionMoment(event.effective_timestamp, selected.context.timezone)}</MenuItem>)}
        </TextField>
      </>}
      <TextField label="What needs correcting?" multiline minRows={2} inputProps={{ maxLength: 2000 }} value={body} disabled={formDisabled} onChange={event => setBody(event.target.value)} />
      <Button variant="outlined" disabled={busy || loading || (!pending.current && (!selected || !body.trim()))} onClick={() => void save()}>{pending.current ? 'Retry same request' : 'Send correction request'}</Button>
    </>}
    {data && !data.requests.length && <Typography variant="body2">No shift correction requests yet.</Typography>}
    {data?.requests.map(row => <Box key={row.id} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
      <Stack spacing={1}>
        <Typography fontWeight={600}>Request {row.id} · {row.status.replace(/_/g, ' ')}</Typography>
        {correctionContextLines(row.context).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{row.body}</Typography>
        {row.manager_response && <Typography sx={{ whiteSpace: 'pre-wrap' }}>Manager response: {row.manager_response}</Typography>}
        {managerMode && data.can_decide && row.status === 'OPEN' && <>
          <TextField label={`Response to request ${row.id}`} multiline inputProps={{ maxLength: 2000 }} value={responses[row.id] || ''} disabled={busy} onChange={event => setResponses(previous => ({ ...previous, [row.id]: event.target.value }))} />
          <Typography variant="caption">Review any required attendance correction first. Recording a response does not change hours or pay.</Typography>
          <Stack direction="row" spacing={1}><Button disabled={busy || !responses[row.id]?.trim()} onClick={() => void save({ id: row.id, status: 'RESOLVED' })}>Record as resolved</Button><Button disabled={busy || !responses[row.id]?.trim()} onClick={() => void save({ id: row.id, status: 'DECLINED' })}>Decline request</Button></Stack>
        </>}
      </Stack>
    </Box>)}
  </Stack></Box>;
}
