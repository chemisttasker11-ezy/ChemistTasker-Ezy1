import React, { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { Button, HelperText, Text } from 'react-native-paper';
import { useIsFocused } from '@react-navigation/native';
import { useNetInfo } from '@react-native-community/netinfo';
import { getRegionalEscalationPolicy, organizationPolicySessionIsCurrent, setRegionalEscalationPolicy,
  type RegionalEscalationPolicy as Policy } from '@chemisttasker/shared-core';

export default function RegionalEscalationPolicy({ organizationId }: { organizationId: number }) {
  const focused = useIsFocused(), network = useNetInfo();
  const online = useRef(true); online.current = network.isConnected !== false && network.isInternetReachable !== false;
  const active = useRef(organizationId); active.current = organizationId;
  const visible = useRef(focused); visible.current = focused;
  const alive = useRef(true), serial = useRef(0), pending = useRef(false);
  const loadedSession = useRef<() => boolean>(() => false);
  const [record, setRecord] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const refresh = async () => {
    if (pending.current || !alive.current || !visible.current || active.current !== organizationId) return;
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
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { alive.current = false; serial.current += 1; listener.remove(); };
  }, [organizationId, focused]);
  const change = async () => {
    if (!alive.current || !visible.current || AppState.currentState !== 'active' || active.current !== organizationId || pending.current || busy || !loadedSession.current() || record?.organization_id !== organizationId) return;
    if (!online.current) { setError('Reconnect before changing regional escalation.'); return; }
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
  return <View style={{ padding: 16, gap: 12 }}>
    <Text variant="titleMedium">Regional shift escalation</Text>
    <Text>When enabled, managers can share with a selected current region between their owner group and the whole organization. Region Admin pharmacy assignments define the regions. This does not send organization-wide worker broadcasts.</Text>
    {current && <Text>Status: {current.enabled ? 'Enabled' : 'Off'} · Regions: {current.regions.join(', ') || 'No current regions assigned'}</Text>}
    {error ? <HelperText type="error" visible>{error}</HelperText> : null}
    {busy && <Text accessibilityLiveRegion="polite">Checking regional policy…</Text>}
    {current && <Button disabled={busy || !focused} onPress={() => void change()}>{current.enabled ? 'Disable regional escalation' : 'Enable regional escalation'}</Button>}
    <Button disabled={busy || !focused} onPress={() => void refresh()}>Refresh regional policy</Button>
  </View>;
}
