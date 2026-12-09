import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { confirmPharmacyProprietor, getPharmacyById, proprietorRequestIsCurrent,
  type PharmacyProprietorInput, type PharmacyProprietorStatus } from '@chemisttasker/shared-core';

export function ProprietorFields({ value, onChange, disabled = false, focusOnMount = false }: {
  value: PharmacyProprietorInput; onChange: (value: PharmacyProprietorInput) => void; disabled?: boolean; focusOnMount?: boolean;
}) {
  return <Box sx={{ mt: 3 }}>
    <Typography variant="h6">Proprietor pharmacist</Typography>
    <Typography variant="body2">You can finish pharmacy setup without a nomination. Before public pharmacist advertising, the current proprietor must have mobile confirmation and current AHPRA verification. We send a separate confirmation SMS when someone else nominates them.</Typography>
    <FormControlLabel label="I am the proprietor pharmacist" control={<Checkbox checked={value.self_nominated} disabled={disabled}
      slotProps={{ input: { autoFocus: focusOnMount } }}
      onChange={(_, checked) => onChange({ ...value, self_nominated: checked })} />} />
    {value.self_nominated ? <Alert severity="info">Your name, pharmacist registration and verified mobile come from your own account. Selecting this confirms that you are the proprietor.</Alert> :
      <Stack spacing={2} sx={{ mt: 1 }}>
        <TextField label="Proprietor first name" required value={value.first_name || ''} disabled={disabled} onChange={event => onChange({ ...value, first_name: event.target.value })} />
        <TextField label="Proprietor last name" required value={value.last_name || ''} disabled={disabled} onChange={event => onChange({ ...value, last_name: event.target.value })} />
        <TextField label="Proprietor Australian mobile" required type="tel" value={value.mobile_number || ''} disabled={disabled} onChange={event => onChange({ ...value, mobile_number: event.target.value })} />
        <TextField label="Proprietor AHPRA number" required placeholder="PHA0001234567" value={value.ahpra_number || ''} disabled={disabled} onChange={event => onChange({ ...value, ahpra_number: event.target.value })} />
      </Stack>}
  </Box>;
}

type MarketplaceReviewProfile = Awaited<ReturnType<typeof getPharmacyById>> & { marketplace_rereview_required_at?: string | null };

function unavailable(error: any) {
  return [401, 403, 404].includes(error?.status ?? error?.response?.status);
}

function message(error: any, readOnly = false) {
  const status = error?.status ?? error?.response?.status;
  if (status === 401) return 'Your session expired. Sign in again to view proprietor details.';
  if (status === 403 || status === 404) return 'You no longer have access to this pharmacy’s proprietor details. If you think this is a mistake, contact the pharmacy’s owner or admin.';
  if (readOnly) return 'We couldn’t load proprietor status.';
  const detail = error?.payload ?? error?.response?.data;
  return typeof detail?.detail === 'string' ? detail.detail : Array.isArray(detail) ? detail.join(' ') : error?.message || 'The check could not finish. Please retry.';
}

type VerificationState = {
  scope: string; loading: boolean; record: PharmacyProprietorStatus | null; error: string; allowed: boolean;
  marketplaceReviewIsCurrent: (() => boolean) | null; nominationEditIsCurrent?: () => boolean;
};

const recoveryButtonSx = { minHeight: 44, maxWidth: '100%', overflowWrap: 'anywhere' };

const initialState = (scope: string): VerificationState => ({
  scope, loading: true, record: null, error: '', allowed: true, marketplaceReviewIsCurrent: null,
});

export function ProprietorVerification({ pharmacyId, onEditProprietor, inEditor = false }: {
  pharmacyId: string | number; onEditProprietor?: () => void; inEditor?: boolean;
}) {
  const scope = String(pharmacyId), active = useRef(scope), mounted = useRef(true), pending = useRef(false), sequence = useRef(0);
  active.current = scope;
  const [state, setState] = useState(() => initialState(scope));
  const heading = useRef<HTMLHeadingElement>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy && !state.loading) return;
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, [busy, state.loading, scope]);
  const controller = useRef<AbortController | null>(null);
  const refresh = async () => {
    if (pending.current || !mounted.current || active.current !== scope) return;
    const serial = ++sequence.current, sameSession = proprietorRequestIsCurrent();
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    setState(previous => ({ ...previous, scope, loading: true, error: '' }));
    try {
      const pharmacy = await getPharmacyById(pharmacyId, abort.signal) as MarketplaceReviewProfile;
      if (!mounted.current || active.current !== scope || serial !== sequence.current || !sameSession()) return;
      // A malformed or unrelated response can’t disclose proprietor data or grant a new CTA.
      if (String(pharmacy.id) !== scope || typeof pharmacy.can_edit !== 'boolean') throw new Error('Unexpected pharmacy profile');
      const allowed = pharmacy.can_edit === true;
      const nominationEditIsCurrent = allowed ? sameSession : undefined;
      const pendingAt = pharmacy.marketplace_rereview_required_at;
      const marketplaceReviewIsCurrent = nominationEditIsCurrent
        && typeof pendingAt === 'string' && Number.isFinite(Date.parse(pendingAt)) ? sameSession : null;
      setState({ scope, loading: false, record: allowed ? pharmacy.proprietor || null : null, allowed,
        marketplaceReviewIsCurrent, nominationEditIsCurrent,
        error: allowed ? '' : 'You no longer have access to this pharmacy’s proprietor details. If you think this is a mistake, contact the pharmacy’s owner or admin.' });
    } catch (error) {
      if (mounted.current && active.current === scope && serial === sequence.current && sameSession() && !abort.signal.aborted)
        setState({ scope, loading: false, record: null, allowed: !unavailable(error), error: message(error, true), marketplaceReviewIsCurrent: null });
    }
  };
  useEffect(() => {
    mounted.current = true; pending.current = false; setBusy(false); setCode(''); void refresh();
    return () => { mounted.current = false; sequence.current += 1; controller.current?.abort(); };
  }, [scope]);
  const run = async (operation: 'send_sms' | 'confirm_sms' | 'recheck_ahpra') => {
    if (pending.current || !mounted.current || active.current !== scope || state.scope !== scope || !state.record || !state.allowed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setState(previous => ({ ...previous, error: 'Reconnect before sending a confirmation request.' })); return; }
    const nominationId = state.record.id, serial = ++sequence.current, sameSession = proprietorRequestIsCurrent();
    pending.current = true; setBusy(true); setState(previous => ({ ...previous, error: '' }));
    try {
      const record = await confirmPharmacyProprietor(pharmacyId, nominationId, operation, operation === 'confirm_sms' ? code : undefined);
      if (!mounted.current || active.current !== scope || serial !== sequence.current || !sameSession()) return;
      setState(previous => ({ ...previous, scope, loading: false, record, allowed: true, error: '' }));
      if (record.confirmed_at) setCode('');
    } catch (error) {
      if (mounted.current && active.current === scope && serial === sequence.current && sameSession()) {
        const denied = unavailable(error);
        if (denied) setCode('');
        setState(previous => ({ ...previous, record: denied ? null : previous.record, allowed: !denied,
          nominationEditIsCurrent: denied ? undefined : previous.nominationEditIsCurrent,
          marketplaceReviewIsCurrent: denied ? null : previous.marketplaceReviewIsCurrent, error: message(error) }));
      }
    } finally {
      if (mounted.current && active.current === scope && serial === sequence.current) { pending.current = false; setBusy(false); }
    }
  };
  const current = state.scope === scope ? state : initialState(scope);
  const record = current.record;
  const canEditNomination = !inEditor && onEditProprietor && current.nominationEditIsCurrent?.();
  return <Box component="section" aria-label="Proprietor confirmation" sx={{ p: 3, my: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
    <Typography ref={heading} tabIndex={-1} variant="h6" component={inEditor ? 'h3' : 'h2'}>Proprietor confirmation</Typography>
    {slow && <Typography role="status" variant="body2">This is taking longer than usual. Please keep this page open.</Typography>}
    {current.loading ? <Box role="status" aria-label="Loading proprietor confirmation"><CircularProgress size={22} /></Box> : <>
      {current.error && <Alert severity="error" sx={{ my: 1 }}>{current.error}</Alert>}
      {current.allowed && current.marketplaceReviewIsCurrent?.() && <Alert severity="warning" role="status" sx={{ my: 1 }}><Typography component="div" variant="subtitle2">Marketplace review</Typography>New trades for ordinary goods are paused for this pharmacy while your updated details are reviewed. You can still message and arrange pickups for existing agreements.</Alert>}
      {current.allowed && record ? <Stack spacing={1.5} sx={{ mt: 1 }}>
        <Typography>{record.first_name} {record.last_name} · {record.ahpra_number}</Typography>
        <Alert severity={record.verified ? 'success' : 'info'}>{record.verified ? 'Proprietor confirmation and AHPRA check complete.' : 'Proprietor checks are incomplete.'}</Alert>
        {record.public_pharmacist_advertising && <Alert severity={record.public_pharmacist_advertising.ready ? 'success' : 'warning'}>
          {record.public_pharmacist_advertising.state.replaceAll('_', ' ')}: {record.public_pharmacist_advertising.detail}
        </Alert>}
        <Typography variant="body2">AHPRA: {record.ahpra_status.replace('_', ' ')}. {record.ahpra_note}</Typography>
        <Typography variant="body2">Proprietor consent: {record.confirmed_at ? 'Confirmed' : 'Awaiting SMS confirmation'}.</Typography>
        {!record.confirmed_at && <>
          <Typography variant="body2">The SMS goes to {record.mobile_number}. Ask the proprietor to review the pharmacy name and provide the confirmation code only if the nomination is correct. This is separate from their account sign-in code.</Typography>
          {record.sms_status === 'failed' && <Alert severity="warning">The SMS could not be sent. The proprietor remains unconfirmed; retry when delivery is available.</Alert>}
          {record.retry_after_seconds > 0 && <Typography variant="body2">Wait about {record.retry_after_seconds} seconds before resending, then refresh the status.</Typography>}
          {record.locked_until && <Alert severity="warning">Too many incorrect codes. Retry after {new Date(record.locked_until).toLocaleString()}.</Alert>}
          <TextField label="Proprietor confirmation code" value={code} inputProps={{ inputMode: 'numeric', maxLength: 6 }} disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            <Button disabled={busy || code.length !== 6} onClick={() => void run('confirm_sms')}>Confirm code</Button>
            <Button disabled={busy} onClick={() => void run('send_sms')}>Send confirmation SMS</Button>
          </Stack>
        </>}
        {!record.verified && <Button disabled={busy} onClick={() => void run('recheck_ahpra')}>Recheck AHPRA</Button>}
      </Stack> : !current.error && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {inEditor ? 'Enter the proprietor details above, then save your changes.' : 'A proprietor must be added before advertising pharmacist shifts publicly.'}{' '}
        Setup, internal staffing and private drafts remain available.
      </Typography>}
      {current.allowed && <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
        {!record && !current.error && canEditNomination && <Button variant="contained" sx={recoveryButtonSx}
          onClick={() => { if (current.nominationEditIsCurrent?.()) onEditProprietor?.(); }}>Add proprietor details</Button>}
        <Button disabled={busy} sx={recoveryButtonSx} onClick={event => {
          // Move focus before the read replaces its button. Never reclaim focus after a response.
          if (document.activeElement === event.currentTarget) heading.current?.focus({ preventScroll: true });
          void refresh();
        }}>
          {current.error && !record ? 'Reload proprietor status' : 'Refresh status'}
        </Button>
      </Stack>}
      {busy && <Typography role="status" variant="body2">Checking…</Typography>}
    </>}
  </Box>;
}
