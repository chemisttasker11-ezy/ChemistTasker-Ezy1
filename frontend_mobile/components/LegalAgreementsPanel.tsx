import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { Button, Checkbox, Text, List } from 'react-native-paper';
import { acceptLegalAgreements, getApiConfig, getLegalAgreements, legalDocumentPath, type LegalAgreementStatus } from '@chemisttasker/shared-core';
import { openWebPage } from '@/features/explore/webLinks';

const currentSession = () => getApiConfig().getSessionGeneration?.();

/** Read-only menu cue, never a write or a login gate. A panel visit reads fresh status. */
export function useLegalAgreementPrompt(accountId: number | string | null | undefined) {
  const focused = useIsFocused();
  const network = useNetInfo();
  const enabled = focused && network.isConnected !== false && network.isInternetReachable !== false;
  const session = currentSession();
  const activation = useRef({ enabled, epoch: 0 });
  if (activation.current.enabled !== enabled) activation.current = { enabled, epoch: activation.current.epoch + 1 };
  const scope = JSON.stringify([accountId, session, activation.current.epoch]);
  const live = useRef(scope); live.current = scope;
  const [pendingScope, setPendingScope] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || accountId == null) return;
    const controller = new AbortController();
    let active = true;
    const current = () => active && live.current === scope && currentSession() === session;
    setPendingScope(null);
    if (!current()) { controller.abort(); return; }
    void getLegalAgreements(controller.signal).then(value => {
      if (current() && value.requires_acceptance === true) setPendingScope(scope);
    }).catch(() => {});
    return () => { active = false; controller.abort(); };
  }, [enabled, scope]);
  return enabled && accountId != null && pendingScope === scope;
}

export default function LegalAgreementsPanel({ accountId }: { accountId: number | string }) {
  const [snapshot, setSnapshot] = useState<{ scope: string; value: LegalAgreementStatus } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  const focused = useIsFocused();
  const network = useNetInfo();
  const online = network.isConnected !== false && network.isInternetReachable !== false;
  const session = currentSession();
  const scope = JSON.stringify([accountId, session, attempt, focused, online]);
  const renderedScope = useRef(scope);
  renderedScope.current = scope;
  const alive = useRef(false);
  const busy = useRef(false);
  const latest = useRef<LegalAgreementStatus | null>(null);
  const generation = useRef(0);
  const status = focused && online && snapshot?.scope === scope ? snapshot.value : null;
  const owns = (request: number) => alive.current && generation.current === request
    && renderedScope.current === scope && currentSession() === session;
  useEffect(() => {
    const controller = new AbortController();
    alive.current = true;
    const request = ++generation.current;
    busy.current = false; latest.current = null;
    setSaving(false); setSnapshot(null); setAccepted(false); setError('');
    if (focused && online && owns(request)) {
      void getLegalAgreements(controller.signal).then(value => {
        if (owns(request)) { latest.current = value; setSnapshot({ scope, value }); }
      }).catch(() => {
        if (owns(request)) setError('Your agreement history could not be loaded.');
      });
    }
    return () => { alive.current = false; ++generation.current; latest.current = null; controller.abort(); };
  }, [scope]);
  const agree = async () => {
    const request = generation.current;
    if (!status?.requires_acceptance || latest.current !== status || !accepted || busy.current || !owns(request)) return;
    busy.current = true; setSaving(true); setError('');
    try {
      const result = await acceptLegalAgreements(status.current_versions);
      if (owns(request)) { latest.current = result; setSnapshot({ scope, value: result }); setAccepted(false); }
    } catch {
      if (owns(request)) {
        latest.current = null; setSnapshot(null); setAccepted(false);
        setError('We couldn’t confirm that your agreement was recorded. Reload to check before trying again.');
      }
    } finally { if (owns(request)) { busy.current = false; setSaving(false); } }
  };
  const openDocument = async (key: 'terms-of-service' | 'privacy-policy') => {
    const request = generation.current;
    if (!status || latest.current !== status || !owns(request)) return;
    try { await openWebPage(legalDocumentPath(key, status.current_versions[key])); }
    catch { if (owns(request)) setError('The document could not be opened. Please try again.'); }
  };
  return <View>
    <Text variant="titleLarge">Your legal agreements</Text>
    {error ? <><Text accessibilityRole="alert">{error}</Text><Button disabled={saving} onPress={() => retry(value => value + 1)}>Reload agreements</Button></> : null}
    {!online ? <Text>Connect to view your legal agreements.</Text> : null}
    {focused && online && !status && !error ? <Text>Loading agreement history…</Text> : null}
    {status ? <>
      <List.Item title="Terms of Service" right={props => <List.Icon {...props} icon="chevron-right" />} onPress={() => void openDocument('terms-of-service')} />
      <List.Item title="Privacy Policy" right={props => <List.Icon {...props} icon="chevron-right" />} onPress={() => void openDocument('privacy-policy')} />
      {status.requires_acceptance ? <>
        <Text>Please review your Terms of Service and Privacy Policy.</Text>
        <Checkbox.Item status={accepted ? 'checked' : 'unchecked'} disabled={saving} onPress={() => setAccepted(value => !value)}
          label="I have read and agree to these versions of the Terms of Service and Privacy Policy." />
        <Button disabled={!accepted || saving} loading={saving} onPress={() => void agree()}>Record my agreement</Button>
      </> : <Text accessibilityRole="text">Your agreement to the current documents is recorded.</Text>}
      {status.agreements.map(row => <Text key={`${row.document}:${row.version}`}>
        {row.document === 'terms-of-service' ? 'Terms of Service' : 'Privacy Policy'} · {row.version} · {new Date(row.accepted_at).toLocaleDateString('en-AU')}
      </Text>)}
      {!status.agreements.length ? <Text>No agreement versions to show yet. Terms you accepted at sign-up stay on record.</Text> : null}
    </> : null}
  </View>;
}
