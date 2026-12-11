import React, { useEffect, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { ActivityIndicator, Button, Card, Text } from 'react-native-paper';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncScope, teamCover, teamCoverTerms, type TeamCoverBoard, type TeamCoverPreview } from '@chemisttasker/shared-core';
import { ChoiceChips, InfoNote, Section } from '@/features/parity/ParityUI';
import { Button as KitButton, ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';

type TeamCoverProps = { pharmacyId: number; onChanged?: () => void; onExit?: () => void };

export function TeamCover(props: TeamCoverProps) {
  const { user } = useAuth();
  return <TeamCoverPanel key={`${user?.id}:${props.pharmacyId}`} {...props} />;
}

export function TeamCoverPanel({ pharmacyId, onChanged, onExit }: TeamCoverProps) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360 || fontScale >= 1.3;
  const scope = useRef(createAsyncScope()).current, pending = useRef(false);
  const [board, setBoard] = useState<TeamCoverBoard | null>(null), [loading, setLoading] = useState(true);
  const [readIssue, setReadIssue] = useState<'unavailable' | 'access' | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const workerAction = (label: string, onPress: () => void) => compact
    ? <KitButton variant="outlined" label={label} disabled={busy} onPress={onPress} />
    : <Button disabled={busy} onPress={onPress}>{label}</Button>;
  const [targets, setTargets] = useState<Record<number, number>>({});
  const [preview, setPreview] = useState<TeamCoverPreview | null>(null);
  const [approve, setApprove] = useState<{ request: number; target: number; name: string } | null>(null);
  const load = async () => {
    scope.cancel('review'); setPreview(null); setApprove(null);
    const ticket = scope.begin('load'); setLoading(true); setError(''); setReadIssue(null);
    try {
      const result = await ticket.run(() => teamCover.list(pharmacyId));
      if (result?.pharmacy_id !== pharmacyId || !Array.isArray(result.requests)
        || result.requests.some(row => row == null || typeof row.start_time !== 'string' || typeof row.end_time !== 'string'
          || typeof row.role !== 'string' || !Array.isArray(row.candidates) || !Array.isArray(row.invitations))) {
        throw new Error('Unconfirmed team cover');
      }
      setBoard(result);
    }
    catch (e: unknown) {
      if (ticket.isCurrent()) {
        const status = (e as { status?: unknown } | null)?.status;
        setBoard(null);
        setReadIssue(status === 401 || status === 403 || status === 404 ? 'access' : 'unavailable');
      }
    }
    finally { if (ticket.isCurrent()) setLoading(false); }
  };
  useEffect(() => { scope.activate(); void load(); return () => scope.dispose(); }, [scope, pharmacyId]);
  const run = async (operation: () => Promise<unknown>, success: string) => {
    if (pending.current) return;
    const ticket = scope.begin('write'); pending.current = true; setBusy(true); setError(''); setNotice('');
    scope.cancel('review');
    try {
      const network = await ticket.run(() => NetInfo.fetch());
      if (network.isConnected === false || network.isInternetReachable === false) { setError('Reconnect to send this cover decision.'); return; }
      await ticket.run(operation); setPreview(null); setApprove(null); setNotice(success); onChanged?.(); await load();
    } catch (e: any) {
      if (ticket.isCurrent()) {
        setPreview(null); setApprove(null);
        if ([403, 404].includes(e?.status)) setBoard(null);
        setError(e?.message || 'The result could not be confirmed. Refresh before retrying.');
      }
    } finally { if (ticket.isCurrent()) { pending.current = false; setBusy(false); } }
  };
  const review = async (id: number) => {
    if (pending.current) return;
    const ticket = scope.begin('review'); setError(''); setPreview(null);
    try {
      const result = await ticket.run(() => teamCover.preview(id));
      if (result.request_id !== id || result.snapshot.pharmacy_id !== pharmacyId) throw new Error('The request changed pharmacies. Refresh before reviewing it.');
      setPreview(result);
    }
    catch (e: any) { if (ticket.isCurrent()) setError(e?.message || 'Unable to review this cover request. Refresh and contact the manager.'); }
  };
  return <Section title="Team cover" description="A colleague accepts their own staff terms, then a manager approves. The original worker stays assigned until replacement or an explicit manager release.">
    {!readIssue ? <Button mode="outlined" disabled={busy || loading} onPress={() => void load()}>Refresh team cover</Button> : null}
    {loading ? <ActivityIndicator accessibilityLabel="Loading team cover" /> : null}
    {readIssue ? <ContentState kind={readIssue === 'access' ? 'forbidden' : 'error'}
      title={readIssue === 'access' ? 'Team cover access unavailable' : 'Team cover did not load'}
      description={readIssue === 'access'
        ? 'We couldn’t verify that you can view cover requests at this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.'
        : 'Try again to check the latest requests at this pharmacy.'}
      actionLabel={readIssue === 'access' && onExit ? 'Open my roster' : 'Refresh team cover'}
      onAction={readIssue === 'access' && onExit ? onExit : () => void load()}
    /> : null}
    {error ? <InfoNote title="Team cover needs attention">{error}</InfoNote> : null}
    {notice ? <InfoNote title="Cover updated">{notice}</InfoNote> : null}
    {board ? <>
      <Text variant="titleMedium">{board.pharmacy_name}</Text>
      <Text>{board.worker_publication_enabled ? 'Workers can share their requests with this pharmacy’s team.' : 'A roster manager controls sharing and invitations for this pharmacy.'} Outside cover uses the existing posted shift review.</Text>
      {!board.requests.length ? <Text>No pending team cover requests.</Text> : null}
      {board.requests.map(row => <Card key={row.id} mode="outlined"><Card.Content style={{ gap: 10 }}>
        <Text variant="titleSmall">{row.requester_name} · {row.kind === 'SWAP' ? 'Named colleague request' : 'Cover request'}</Text>
        <Text>{row.date} · {row.start_time.slice(0, 5)}–{row.end_time.slice(0, 5)} · {row.timezone} · {row.role.replaceAll('_', ' ')}</Text>
        {row.request_timing?.message ? <InfoNote title="Request timing">{row.request_timing.message}</InfoNote> : null}
        {row.note ? <Text>{row.note}</Text> : null}
        <Text>{row.team_visible ? 'Shared with the internal pharmacy team' : 'Visible to the requester, managers and invited colleagues'}</Text>
        {row.can_invite ? <>
          {!row.team_visible ? <Button disabled={busy} onPress={() => void run(() => teamCover.publish(row.id), 'Request shared with this pharmacy’s internal team.')}>Share with team</Button> : null}
          <Text>Invite a colleague</Text><ChoiceChips value={String(targets[row.id] || '')} options={row.candidates.map(person => ({ value: String(person.id), label: person.name }))} disabled={busy} onChange={value => setTargets(old => ({ ...old, [row.id]: Number(value) }))} />
          <Button disabled={busy || !targets[row.id]} onPress={() => void run(() => teamCover.invite(row.id, targets[row.id]), 'Invitation sent. The colleague must accept before approval.')}>Send invitation</Button>
        </> : null}
        {row.invitations.map(invite => <View key={invite.id} style={{ gap: 8 }}>
          <Text>{invite.target_name}: {invite.status === 'ACCEPTED' && !invite.consent_current ? 'Needs to review changed terms or occurrence' : invite.status.toLowerCase()}</Text>
          {board.can_manage && invite.status === 'ACCEPTED' && invite.consent_current ? <Button disabled={busy} onPress={() => setApprove({ request: row.id, target: invite.target_id, name: invite.target_name })}>Review approval</Button> : null}
        </View>)}
        {row.can_respond ? <>{workerAction('Review my cover terms', () => void review(row.id))}<Button disabled={busy} onPress={() => void run(() => teamCover.respond(row.id, 'DECLINED'), 'Cover request declined. The original assignment remains.')}>Decline cover</Button></> : null}
        {preview?.request_id === row.id ? <View style={{ gap: 8 }}>
          <InfoNote title="Review your cover commitment">
            {[
              `${preview.snapshot.pharmacy_name} · ${preview.snapshot.date} · ${preview.snapshot.start_time.slice(0, 5)}–${preview.snapshot.end_time.slice(0, 5)} · ${preview.snapshot.timezone}`,
              ...teamCoverTerms(preview),
              'Your response is for this reviewed occurrence. Manager approval is still required.',
            ].join('\n\n')}
          </InfoNote>
          {workerAction('Accept cover and my terms', () =>
            void run(() => teamCover.respond(row.id, 'ACCEPTED', preview.version), 'Cover accepted. Waiting for manager approval.'))}
        </View> : null}
        {approve?.request === row.id ? <InfoNote title="Confirm replacement">
          <Text>Approve {approve.name} for this occurrence using their accepted staff terms? Unpublish the shift or roster week first if it is currently published, then republish the replacement.</Text>
          <Button disabled={busy} onPress={() => setApprove(null)}>Keep pending</Button>
          <Button disabled={busy} onPress={() => void run(() => teamCover.approve(approve.request, approve.target), 'Replacement approved. Review and republish the roster change.')}>Confirm replacement approval</Button>
        </InfoNote> : null}
      </Card.Content></Card>)}
    </> : null}
  </Section>;
}
