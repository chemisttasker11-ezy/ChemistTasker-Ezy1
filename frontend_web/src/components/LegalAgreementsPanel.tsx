import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Link, Typography } from '@mui/material';
import { acceptLegalAgreements, getLegalAgreements, legalDocumentPath, type LegalAgreementStatus } from '@chemisttasker/shared-core';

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
  return <Box sx={{ mb: 3 }}>
    <Typography variant="h6">Your legal agreements</Typography>
    {error ? <Alert severity="error" action={<Button disabled={saving} onClick={() => retry(value => value + 1)}>Reload</Button>}>{error}</Alert> : null}
    {!status && !error ? <Typography role="status">Loading agreement history…</Typography> : null}
    {status ? <>
      <Typography variant="body2">
        <Link href={legalDocumentPath('terms-of-service', status.current_versions['terms-of-service'])} target="_blank" rel="noopener">Terms of Service</Link>
        {' and '}<Link href={legalDocumentPath('privacy-policy', status.current_versions['privacy-policy'])} target="_blank" rel="noopener">Privacy Policy</Link>
      </Typography>
      {status.requires_acceptance ? <>
        <FormControlLabel control={<Checkbox disabled={saving} checked={accepted} onChange={event => setAccepted(event.target.checked)} />}
          label="I have read and agree to these versions of the Terms of Service and Privacy Policy." />
        <Button disabled={!accepted || saving} onClick={() => void agree()}>{saving ? 'Recording agreement…' : 'Record my agreement'}</Button>
      </> : <Alert severity="success">Your agreement to the current documents is recorded.</Alert>}
      {status.agreements.length ? <ul>{status.agreements.map(row => <li key={`${row.document}:${row.version}`}>
        {row.document === 'terms-of-service' ? 'Terms of Service' : 'Privacy Policy'} · {row.version} · {new Date(row.accepted_at).toLocaleDateString('en-AU')}
      </li>)}</ul> : <Typography variant="body2">No versioned agreements are recorded yet. Any earlier signup confirmation is retained separately.</Typography>}
    </> : null}
  </Box>;
}
