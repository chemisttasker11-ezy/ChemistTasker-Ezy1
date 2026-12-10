import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, FormControlLabel, Link, Stack, Typography } from '@mui/material';
import { acceptLegalAgreements, getApiConfig, getLegalAgreements, legalDocumentPath, type LegalAgreementStatus } from '@chemisttasker/shared-core';

const currentSession = () => getApiConfig().getSessionGeneration?.();

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
function useLegalOnline() {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setOnline(isOnline());
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online;
}

/** Read-only menu cue, never a write or a login gate. A panel visit reads fresh status. */
export function useLegalAgreementPrompt(accountId: number | string | null | undefined, visible: boolean) {
  const online = useLegalOnline();
  const enabled = visible && online;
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
  const focused = true;
  const online = useLegalOnline();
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
    if (!status?.requires_acceptance || latest.current !== status || !accepted || busy.current || !owns(request) || !isOnline()) return;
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
  return <Stack spacing={2} sx={{ p: { xs: 2, sm: 3 }, border: 1, borderColor: 'divider', borderRadius: 2 }}>
    <Typography variant="h6">Your legal agreements</Typography>
    {error ? <Alert severity="error" action={<Button disabled={saving} onClick={() => retry(value => value + 1)}>Reload</Button>}>{error}</Alert> : null}
    {!online ? <Typography variant="body2" color="text.secondary">Connect to view your legal agreements.</Typography> : null}
    {focused && online && !status && !error ? <Typography variant="body2" color="text.secondary" role="status">Loading agreement history…</Typography> : null}
    {status ? <>
      <Typography variant="body2" color="text.secondary">
        <Link href={legalDocumentPath('terms-of-service', status.current_versions['terms-of-service'])} target="_blank" rel="noopener">Terms of Service</Link>
        {' and '}<Link href={legalDocumentPath('privacy-policy', status.current_versions['privacy-policy'])} target="_blank" rel="noopener">Privacy Policy</Link>
      </Typography>
      {status.requires_acceptance ? <>
        <Typography variant="body2" color="text.secondary">Please review your Terms of Service and Privacy Policy.</Typography>
        <FormControlLabel sx={{ m: 0, minHeight: 44 }}
          slotProps={{ typography: { variant: 'body2', color: 'text.secondary' } }}
          control={<Checkbox sx={{ width: 44, height: 44, flexShrink: 0 }} disabled={saving} checked={accepted} onChange={event => setAccepted(event.target.checked)} />}
          label="I have read and agree to these versions of the Terms of Service and Privacy Policy." />
        <Button sx={{ alignSelf: 'flex-start' }} disabled={!accepted || saving} onClick={() => void agree()}>{saving ? 'Recording agreement…' : 'Record my agreement'}</Button>
      </> : <Alert severity="success">Your agreement to the current documents is recorded.</Alert>}
      {status.agreements.length ? <Typography component="ul" variant="body2" color="text.secondary" sx={{ pl: 3 }}>{status.agreements.map(row => <li key={`${row.document}:${row.version}`}>
        {row.document === 'terms-of-service' ? 'Terms of Service' : 'Privacy Policy'} · {row.version} · {new Date(row.accepted_at).toLocaleDateString('en-AU')}
      </li>)}</Typography> : <Typography variant="body2" color="text.secondary">No versioned agreements are recorded yet. Any earlier signup confirmation is retained separately.</Typography>}
    </> : null}
  </Stack>;
}
