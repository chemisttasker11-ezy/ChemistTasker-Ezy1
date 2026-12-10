import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Text, TextInput } from 'react-native-paper';
import NetInfo from '@react-native-community/netinfo';
import { correctionContextLines, correctionMoment, createAsyncScope, getApiConfig, workforce,
  type WorkforceCorrectionWorkspace, type WorkforceCorrectionWrite } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { idempotencyKey } from '@/features/parity/utils';
import { colors, themed } from '@/constants/tokens';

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
    const ticket = scope.begin('write');
    running.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const connection = await ticket.run(() => NetInfo.fetch());
      if (!inScope()) return;
      if (connection.isConnected === false || connection.isInternetReachable === false) {
        setError('Reconnect to send the request. Your note is kept here.'); return;
      }
      if (decision) await ticket.run(() => workforce.decideTimesheetCorrection(timesheetId, decision.id,
        { status: decision.status, manager_response: responses[decision.id].trim() }));
      else {
        pending.current ??= { request_key: idempotencyKey(), revision_number: data.revision_number!,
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
  return <View style={{ gap: 12 }}>
    <Text variant="titleMedium">Shift correction requests</Text>
    <Text>Choose the work entry and explain the mistake. Your manager reviews the request. Recorded attendance and invoice amounts are changed through their existing review steps.</Text>
    {loading ? <Text accessibilityLiveRegion="polite">Loading correction requests…</Text> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
    <Button disabled={busy} onPress={() => void load()}>Refresh requests</Button>
    {data?.unavailable_reason ? <Text>{data.unavailable_reason}</Text> : null}
    {data && (data.can_request || pending.current) ? <>
      <Text>Shift or attendance entry</Text>
      <View style={{ gap: 8 }}>{data.contexts.map(row => <Chip key={row.key} selected={row.key === contextKey} disabled={formDisabled}
        onPress={() => { setContextKey(row.key); setEventId(''); }}>{row.context.date} · {correctionMoment(row.context.rostered_start || row.context.actual_start, row.context.timezone)}</Chip>)}</View>
      {selected ? <>
        {correctionContextLines(selected.context).map(line => <Text key={line}>{line}</Text>)}
        <Text>Related attendance event</Text>
        <Chip selected={!eventId} disabled={formDisabled} onPress={() => setEventId('')}>Whole entry or missing event</Chip>
        {selected.events.map(event => <Chip key={event.event_id} selected={eventId === String(event.event_id)} disabled={formDisabled}
          onPress={() => setEventId(String(event.event_id))}>{event.event_type.replace(/_/g, ' ')} · {correctionMoment(event.effective_timestamp, selected.context.timezone)}</Chip>)}
      </> : null}
      <TextInput label="What needs correcting?" multiline maxLength={2000} value={body} disabled={formDisabled} onChangeText={setBody} />
      <Button mode="outlined" disabled={busy || loading || (!pending.current && (!selected || !body.trim()))} onPress={() => void save()}>{pending.current ? 'Retry same request' : 'Send correction request'}</Button>
    </> : null}
    {data && !data.requests.length ? <Text>No shift correction requests yet.</Text> : null}
    {data?.requests.map(row => <View key={row.id} style={{ gap: 8, borderWidth: 1, borderColor: themed('#CBD5E1', colors.border), borderRadius: 8, padding: 12 }}>
      <Text variant="titleSmall">Request {row.id} · {row.status.replace(/_/g, ' ')}</Text>
      {correctionContextLines(row.context).map(line => <Text key={line}>{line}</Text>)}
      <Text>{row.body}</Text>
      {row.manager_response ? <Text>Manager response: {row.manager_response}</Text> : null}
      {managerMode && data.can_decide && row.status === 'OPEN' ? <>
        <TextInput label={`Response to request ${row.id}`} multiline maxLength={2000} value={responses[row.id] || ''} disabled={busy} onChangeText={value => setResponses(previous => ({ ...previous, [row.id]: value }))} />
        <Text>Review any required attendance correction first. Recording a response does not change hours or pay.</Text>
        <Button disabled={busy || !responses[row.id]?.trim()} onPress={() => void save({ id: row.id, status: 'RESOLVED' })}>Record as resolved</Button>
        <Button disabled={busy || !responses[row.id]?.trim()} onPress={() => void save({ id: row.id, status: 'DECLINED' })}>Decline request</Button>
      </> : null}
    </View>)}
  </View>;
}
