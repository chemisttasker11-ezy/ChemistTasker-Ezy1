import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Checkbox, Text } from 'react-native-paper';
import { acceptLegalAgreements, getLegalAgreements, legalDocumentPath, type LegalAgreementStatus } from '@chemisttasker/shared-core';
import { openWebPage } from '@/features/explore/webLinks';

export default function LegalAgreementsPanel({ accountId }: { accountId: number | string }) {
  const [status, setStatus] = useState<LegalAgreementStatus | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  const alive = useRef(false);
  const busy = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    alive.current = true;
    generation.current += 1;
    busy.current = false;
    setSaving(false);
    let current = true;
    setStatus(null); setAccepted(false); setError('');
    getLegalAgreements().then(value => { if (current) setStatus(value); })
      .catch(() => { if (current) setError('Your agreement history could not be loaded.'); });
    return () => { current = false; alive.current = false; };
  }, [accountId, attempt]);
  const agree = async () => {
    if (!status || !accepted || busy.current || !alive.current) return;
    const scope = generation.current;
    busy.current = true; setSaving(true); setError('');
    try {
      const result = await acceptLegalAgreements(status.current_versions);
      if (alive.current && scope === generation.current) { setStatus(result); setAccepted(false); }
    } catch { if (alive.current && scope === generation.current) setError('The agreement was not recorded. Reload and review the latest documents before trying again.'); }
    finally { if (alive.current && scope === generation.current) { busy.current = false; setSaving(false); } }
  };
  const openDocument = async (key: 'terms-of-service' | 'privacy-policy') => {
    if (!status) return;
    const scope = generation.current;
    try { await openWebPage(legalDocumentPath(key, status.current_versions[key])); }
    catch { if (alive.current && scope === generation.current) setError('The document could not be opened. Please try again.'); }
  };
  return <View>
    <Text variant="titleLarge">Your legal agreements</Text>
    {error ? <><Text accessibilityRole="alert">{error}</Text><Button disabled={saving} onPress={() => retry(value => value + 1)}>Reload agreements</Button></> : null}
    {!status && !error ? <Text>Loading agreement history…</Text> : null}
    {status ? <>
      <Button onPress={() => void openDocument('terms-of-service')}>Terms of Service</Button>
      <Button onPress={() => void openDocument('privacy-policy')}>Privacy Policy</Button>
      {status.requires_acceptance ? <>
        <Checkbox.Item status={accepted ? 'checked' : 'unchecked'} disabled={saving} onPress={() => setAccepted(value => !value)}
          label="I have read and agree to these versions of the Terms of Service and Privacy Policy." />
        <Button disabled={!accepted || saving} loading={saving} onPress={() => void agree()}>Record my agreement</Button>
      </> : <Text accessibilityRole="text">Your agreement to the current documents is recorded.</Text>}
      {status.agreements.map(row => <Text key={`${row.document}:${row.version}`}>
        {row.document === 'terms-of-service' ? 'Terms of Service' : 'Privacy Policy'} · {row.version} · {new Date(row.accepted_at).toLocaleDateString('en-AU')}
      </Text>)}
      {!status.agreements.length ? <Text>No versioned agreements are recorded yet. Any earlier signup confirmation is retained separately.</Text> : null}
    </> : null}
  </View>;
}
