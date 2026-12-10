import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, Checkbox, Modal, Text } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { createAsyncScope, deleteMembershipService, getMembershipRemovalImpact, type MembershipRemovalImpact } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import MemberWorkReview from './MemberWorkReview';
import { colors } from '@/constants/tokens';

type Props = { membershipId: string | number; pharmacyId: string | number; name: string; onClose: () => void; onRemoved: () => void };
export default function MembershipRemovalDialog(props: Props) {
  const { user } = useAuth();
  return user ? <RemovalReview key={`${user.id}:${props.pharmacyId}:${props.membershipId}`} {...props} /> : null;
}

function RemovalReview({ membershipId, pharmacyId, name, onClose, onRemoved }: Props) {
  const router = useRouter(), scope = useRef(createAsyncScope()).current, pending = useRef(false);
  const [impact, setImpact] = useState<MembershipRemovalImpact | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [keep, setKeep] = useState(false), [error, setError] = useState('');
  useEffect(() => { scope.activate(); return () => scope.dispose(); }, [scope]);
  const load = useCallback(async () => {
    const ticket = scope.begin('review');
    setImpact(null); setKeep(false); setLoading(true); setError('');
    try {
      const next = await ticket.run(() => getMembershipRemovalImpact(membershipId));
      if (String(next.membership_id) !== String(membershipId) || String(next.pharmacy_id) !== String(pharmacyId)) throw new Error('The pharmacy selection changed. Close this review and try again.');
      setImpact(next);
    } catch (failure: any) { if (ticket.isCurrent()) setError(failure?.message || 'Unable to review remaining work.'); }
    finally { if (ticket.isCurrent()) setLoading(false); }
  }, [scope, membershipId, pharmacyId]);
  useEffect(() => { void load(); }, [load]);
  const acquire = () => { if (pending.current) return false; pending.current = true; setBusy(true); return true; };
  const release = () => { pending.current = false; setBusy(false); };
  const remove = async () => {
    if (!impact || !keep || !acquire()) return;
    const ticket = scope.begin('remove');
    if (!ticket.isCurrent()) { release(); return; }
    try {
      await ticket.run(() => deleteMembershipService(membershipId, 'keep', impact.review_token));
      onRemoved();
    } catch (failure: any) {
      if (ticket.isCurrent()) { setKeep(false); setImpact(null); setError(failure?.response?.data?.detail || failure?.payload?.detail || failure?.message || 'The work changed. Refresh and review it before removing this member.'); }
    } finally { if (ticket.isCurrent()) release(); }
  };
  return <Modal visible onDismiss={busy ? undefined : onClose} contentContainerStyle={{ margin: 20, padding: 20, backgroundColor: colors.surfaceBg, borderRadius: 16, maxHeight: '90%' }}>
    <ScrollView contentContainerStyle={{ gap: 14 }}><Text variant="titleLarge">Review work before removing {name}</Text>
      <Text>Membership access will end. Existing roster assignments, confirmed bookings and pay history stay in place. Review each occurrence and choose open cover where needed.</Text>
      {loading && <Text>Loading current assignments…</Text>}
      {!!error && <><Text accessibilityRole="alert">{error}</Text><Button disabled={busy} onPress={() => void load()}>Retry review</Button></>}
      {impact && <>
        {impact.assignments.length ? <MemberWorkReview key={impact.review_token} rows={impact.assignments} onSaved={load} acquire={acquire} release={release} /> : <Text>No remaining assignment was found at this pharmacy.</Text>}
        <Button disabled={busy} onPress={() => { onClose(); router.push(`/manager/roster?pharmacyId=${pharmacyId}` as any); }}>Review in roster</Button>
        <Button disabled={busy} onPress={() => { onClose(); router.push(`/booking-cancellations?pharmacy_id=${pharmacyId}&worker_id=${impact.worker_id}` as any); }}>Review confirmed booking cancellations</Button>
        <Text>The roster will remind you about remaining work for members who have left. Cancel or reassign confirmed bookings through their existing booking workflow.</Text>
        <Checkbox.Item status={keep ? 'checked' : 'unchecked'} disabled={busy} onPress={() => setKeep(value => !value)} label="I reviewed this work. Keep all remaining assignments and bookings when removing membership access." />
      </>}
      <Button disabled={busy} onPress={onClose}>Cancel</Button><Button mode="contained" disabled={busy || loading || !impact || !keep} onPress={() => void remove()}>{busy ? 'Working…' : 'Remove and keep reviewed work'}</Button>
    </ScrollView>
  </Modal>;
}
