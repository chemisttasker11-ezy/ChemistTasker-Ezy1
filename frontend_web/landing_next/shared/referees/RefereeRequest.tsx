'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { browserGetRefereeRequest, browserSubmitReferee, browserRejectReferee, refereePathToken, refereeUsesAccount,
  emptyRefereeDraft, refereeFields, reviewRefereeDraft, refereeFailureStatus, refereeValidationErrors,
  type RefereeDraft, type RefereeTextField, type RefereeRequestContext, type RefereeResponseInput } from '@chemisttasker/shared-core';
import { fetchWithBrowserSession, getSessionGeneration, loginHref, watchSession } from '../browser-session';

type Mode = 'questionnaire' | 'decline';
type Phase = 'loading' | 'open' | 'error' | 'denied' | 'unavailable' | 'session' | 'submitted' | 'declined';
type Props = { token: unknown; mode: Mode; baseUrl: string; accountId?: number | null; accountEmail?: string | null;
  authLoading: boolean; publicUnavailableRecovery?: boolean; navigate: (path: string) => void; signOut: () => Promise<unknown> };
const recommendation = 'Would you re-employ or recommend this candidate? (required)';
const destination = (token: string, mode: Mode) => `${mode === 'decline' ? '/onboarding/referee-reject/' : '/referee/questionnaire/'}${encodeURIComponent(token)}`;
const parseToken = (value: unknown) => { try { return typeof value === 'string' ? refereePathToken(value) : null; } catch { return null; } };

function ReferenceSupportLink() {
  return <Button variant="outlined" href="/contact" referrerPolicy="no-referrer">Contact support</Button>;
}

export function RefereeRequestContent({ token, mode, baseUrl, generation, navigate, signOut, accountId, publicUnavailableRecovery }: Omit<Props, 'token' | 'authLoading'> & { token: string; generation: number }) {
  const mounted = useRef(true), focused = useRef(true), request = useRef(0), busyRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onlineRef = useRef(typeof navigator === 'undefined' || navigator.onLine !== false);
  const touched = useRef(false), pending = useRef<{ kind: Mode; payload?: RefereeResponseInput } | null>(null);
  const [phase, setPhase] = useState<Phase>('loading'), [context, setContext] = useState<RefereeRequestContext | null>(null);
  const [draft, setDraft] = useState<RefereeDraft>(() => emptyRefereeDraft());
  const [errors, setErrors] = useState<Record<string, string>>({}), [message, setMessage] = useState('');
  const [online, setOnline] = useState(onlineRef.current), [busy, setBusy] = useState(false), [slow, setSlow] = useState(false);
  const [confirmation, setConfirmation] = useState<Mode | null>(null), [uncertain, setUncertain] = useState(false), [recordedNow, setRecordedNow] = useState(false);
  const current = () => mounted.current && focused.current && generation === getSessionGeneration();
  const transport = (id: number) => ({ baseUrl, fetchImpl: ((input, init) => {
    // UUID requests fetch CSRF before POST. Recheck after that await as well.
    if (!current() || request.current !== id) return Promise.reject(new Error('The current reference request changed.'));
    return fetchWithBrowserSession(input, init);
  }) as typeof fetch });
  const eraseDraft = () => { pending.current = null; touched.current = false; setDraft(emptyRefereeDraft()); setConfirmation(null); setUncertain(false); };
  const start = () => {
    const id = ++request.current; busyRef.current = true; setBusy(true); setMessage(''); setSlow(false); clearTimeout(timer.current);
    timer.current = setTimeout(() => { if (current() && request.current === id) setSlow(true); }, 5000); return id;
  };
  const finish = (id: number) => {
    if (request.current !== id) return;
    clearTimeout(timer.current); timer.current = undefined; busyRef.current = false;
    if (current()) { setBusy(false); setSlow(false); }
  };
  const terminal = (state: RefereeRequestContext['state']) => {
    if (state === 'OPEN') return false;
    eraseDraft(); setPhase(state === 'SUBMITTED' ? 'submitted' : 'declined'); return true;
  };
  const denied = (failure: unknown) => {
    const status = refereeFailureStatus(failure);
    if (status !== 401 && status !== 403 && status !== 404) return false;
    setContext(null); eraseDraft(); setErrors({});
    if (publicUnavailableRecovery && (status === 404 || (status === 403 && !refereeUsesAccount(token)))) {
      setPhase('unavailable');
      setMessage('This reference link is no longer available. Ask the person who invited you to send a fresh link.');
      return true;
    }
    setPhase(status === 401 ? 'session' : 'denied');
    setMessage(status === 401 ? 'Sign in again to continue with this reference request.'
      : status === 404 ? 'No available reference request was found. The link may have expired or been withdrawn.'
      : 'This reference request is unavailable for the current account or link. Open the original email, or use the account that received the app request.');
    return true;
  };
  const load = useCallback(async () => {
    if (!current() || busyRef.current) return;
    if (!onlineRef.current) { setBusy(false); setSlow(false); setPhase('error'); setMessage('Reconnect to load the reference request.'); return; }
    const id = start(); setPhase('loading'); setContext(null);
    try {
      const result = await browserGetRefereeRequest(transport(id), token);
      if (!current() || request.current !== id) return;
      setContext(result);
      if (!terminal(result.state)) {
        if (!touched.current) setDraft(emptyRefereeDraft(result.referee_name));
        if (pending.current) {
          setUncertain(true); setConfirmation(pending.current.kind);
          setMessage('The request is still open, but the previous response may still be arriving. Retry the same response, or refresh its status again.');
        } else { setUncertain(false); setConfirmation(null); }
        setPhase('open');
      }
    } catch (failure) {
      if (!current() || request.current !== id) return;
      if (!denied(failure)) { setPhase('error'); setMessage('The reference request could not be loaded. Your draft stays on this screen while you retry.'); }
    } finally { finish(id); }
  }, [token, generation, baseUrl, publicUnavailableRecovery]);
  useEffect(() => {
    mounted.current = true; focused.current = true; void load();
    const connectivity = () => { onlineRef.current = navigator.onLine !== false; if (mounted.current) setOnline(onlineRef.current); };
    const blur = () => { focused.current = false; request.current++; busyRef.current = false; clearTimeout(timer.current); };
    const focus = () => { focused.current = true; void load(); };
    window.addEventListener('online', connectivity); window.addEventListener('offline', connectivity);
    window.addEventListener('blur', blur); window.addEventListener('focus', focus);
    return () => { mounted.current = false; request.current++; busyRef.current = false; pending.current = null; clearTimeout(timer.current);
      window.removeEventListener('online', connectivity); window.removeEventListener('offline', connectivity);
      window.removeEventListener('blur', blur); window.removeEventListener('focus', focus); };
  }, [load]);
  const editable = () => current() && !busyRef.current && !pending.current;
  const update = (key: RefereeTextField, value: string) => {
    if (!editable()) return;
    touched.current = true; setDraft(previous => ({ ...previous, [key]: value })); setConfirmation(null); setErrors({}); setMessage('');
  };
  const review = () => {
    if (!editable() || !onlineRef.current || phase !== 'open') return;
    const result = reviewRefereeDraft(draft); setErrors(result.errors); if (result.payload) { setConfirmation('questionnaire'); setMessage(''); }
  };
  const submit = async () => {
    if (!current() || busyRef.current || !onlineRef.current || !context || phase !== 'open' || !confirmation) return;
    let attempt = pending.current;
    if (!attempt) {
      const result = confirmation === 'questionnaire' ? reviewRefereeDraft(draft) : null;
      if (result && !result.payload) { setErrors(result.errors); setConfirmation(null); return; }
      attempt = { kind: confirmation, ...(result?.payload ? { payload: result.payload } : {}) }; pending.current = attempt;
    }
    const id = start();
    try {
      const result = attempt.kind === 'decline' ? await browserRejectReferee(transport(id), token)
        : await browserSubmitReferee(transport(id), token, attempt.payload!);
      if (!current() || request.current !== id) return;
      setRecordedNow(result.state === (attempt.kind === 'decline' ? 'DECLINED' : 'SUBMITTED'));
      setContext(result); terminal(result.state);
    } catch (failure) {
      if (!current() || request.current !== id) return;
      if (!denied(failure)) {
        if (refereeFailureStatus(failure) === 400) {
          pending.current = null; setUncertain(false); setConfirmation(null); const validation = refereeValidationErrors(failure); setErrors(validation);
          setMessage(Object.keys(validation).length ? 'Review the highlighted response fields.' : 'This response could not be accepted. Refresh the request to check whether it was already answered.');
        } else {
          setUncertain(true); setMessage(refereeFailureStatus(failure) === 409 ? 'This request changed or is busy. Refresh its status, or retry the same response.'
            : 'Your response could not be confirmed. Retry the same response, or refresh to check whether it was recorded.');
        }
      }
    } finally { finish(id); }
  };
  const signin = async () => {
    if (!current() || busyRef.current) return;
    const target = loginHref(destination(token, mode));
    if (accountId) {
      const id = start();
      try { await signOut(); } catch { if (current()) setMessage('Sign-out could not be completed. Retry before changing accounts.'); }
      finally { finish(id); }
      return;
    }
    navigate(target);
  };
  const disabled = busy || !online || uncertain;
  const input = (key: RefereeTextField) => {
    const field = refereeFields.find(row => row.key === key)!;
    return <TextField key={key} label={field.label} value={draft[key]} onChange={event => update(key, event.target.value)}
      disabled={disabled} error={!!errors[key]} helperText={errors[key]} multiline={!field.maxLength} minRows={field.maxLength ? undefined : 3}
      slotProps={{ htmlInput: { maxLength: field.maxLength } }} fullWidth />;
  };
  const choices = (key: RefereeTextField, title: string, options: readonly string[]) => <FormControl component="fieldset" error={!!errors[key]} disabled={disabled}>
    <FormLabel component="legend">{title}</FormLabel><RadioGroup aria-label={title} value={draft[key]} onChange={(_, value) => update(key, value)}>
      {options.map(value => <FormControlLabel key={value} value={value} control={<Radio />} label={value === 'with reservations' ? 'With reservations' : value[0].toUpperCase() + value.slice(1)} />)}
    </RadioGroup>{errors[key] && <Alert severity="error">{errors[key]}</Alert>}</FormControl>;
  return <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, width: '100%', maxWidth: 820, mx: 'auto', overflowWrap: 'anywhere' }}><Stack spacing={3}>
    <Typography variant="h4" component="h1">{mode === 'decline' ? 'Decline reference request' : 'Reference questionnaire'}</Typography>
    {!online && <Alert severity="warning">You are offline. Reconnect before loading or sending a reference. Nothing is queued for automatic submission.</Alert>}
    {busy && <Box role="status"><CircularProgress size={24} /> {phase === 'loading' ? 'Loading the current request…' : 'Recording your response…'}</Box>}
    {slow && <Alert severity="info">This is taking longer than expected. Please wait; do not send a second response.</Alert>}
    {message && <Alert severity="warning">{message}</Alert>}
    {phase === 'unavailable' && <ReferenceSupportLink />}
    {(phase === 'session' || (phase === 'denied' && refereeUsesAccount(token))) && <Button disabled={busy} onClick={() => void signin()}>{accountId ? 'Sign out and use invited account' : 'Sign in to continue'}</Button>}
    {['error', 'denied', 'session'].includes(phase) && <Button disabled={busy || !online} onClick={() => void load()}>Retry request</Button>}
    {(phase === 'submitted' || phase === 'declined') && <Alert severity="success"><Typography variant="h6" component="h2">{phase === 'submitted' ? 'Reference submitted' : 'Reference declined'}</Typography>
      {recordedNow ? 'Your response has been recorded. Thank you.' : 'This request has already been answered. No further response is needed.'}</Alert>}
    {phase === 'open' && context && <>
      <Stack spacing={1}><Typography variant="h5" component="h2">{context.candidate_name || 'Candidate'}</Typography><Typography>{context.position_applied_for || 'ChemistTasker role'}</Typography>
        <Typography>Your response is sent to ChemistTasker and updates the candidate's reference status. Do not include unrelated personal or patient information.</Typography></Stack>
      {mode === 'questionnaire' && <>
        <Typography variant="h6" component="h2">About your work together</Typography>
        {(['referee_name', 'referee_position', 'relationship_to_candidate', 'association_period', 'contact_details', 'role_and_responsibilities'] as const).map(input)}
        {choices('reliability_rating', 'Reliability and punctuality', ['Excellent', 'Good', 'Satisfactory', 'Needs Improvement'])}{input('professionalism_notes')}
        {choices('skills_rating', 'Technical knowledge and skills', ['Excellent', 'Good', 'Satisfactory', 'Needs Improvement'])}{input('skills_strengths_weaknesses')}
        {input('teamwork_communication_notes')}{input('feedback_conflict_notes')}
        <FormControlLabel label="I have conduct concerns to explain" control={<Checkbox checked={draft.conduct_concerns} disabled={disabled} onChange={(_, checked) => {
          if (editable()) { touched.current = true; setDraft(previous => ({ ...previous, conduct_concerns: checked, conduct_explanation: checked ? previous.conduct_explanation : '' })); setConfirmation(null); }
        }} />}/>
        {draft.conduct_concerns && input('conduct_explanation')}
        {choices('compliance_adherence', 'Safety and regulatory adherence', ['Yes', 'No', 'Unsure'])}{input('compliance_incidents')}
        {choices('would_rehire', recommendation, ['yes', 'no', 'with reservations'])}{input('rehire_explanation')}{input('additional_comments')}
        {!confirmation && <Button variant="contained" disabled={disabled} onClick={review}>Review response</Button>}
      </>}
      {!confirmation && <Button disabled={disabled} onClick={() => { if (editable() && onlineRef.current) setConfirmation('decline'); }}>Decline to provide a reference</Button>}
      {confirmation && <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
        <Typography variant="h6" component="h2">{confirmation === 'decline' ? 'Confirm your decision' : 'Confirm your reference'}</Typography>
        <Typography>{confirmation === 'decline' ? 'Declining records that you will not provide this reference. The candidate will be notified.'
          : `Recommendation: ${draft.would_rehire}. Review the answers above before sending. A recorded response cannot be replaced from this form.`}</Typography>
        <Button variant="contained" disabled={busy || !online} onClick={() => void submit()}>{uncertain ? 'Retry same response' : confirmation === 'decline' ? 'Confirm decline' : 'Send reference'}</Button>
        {!uncertain && <Button disabled={busy} onClick={() => { if (editable()) setConfirmation(null); }}>Keep reviewing</Button>}
      </Stack></Paper>}
      <Button disabled={busy || !online} onClick={() => void load()}>Refresh request status</Button>
      {mode === 'decline' && <Button disabled={busy || uncertain} onClick={() => { if (editable()) navigate(destination(token, 'questionnaire')); }}>Open questionnaire instead</Button>}
    </>}
  </Stack></Paper>;
}

export default function RefereeRequest(props: Props) {
  const [, setSession] = useState(getSessionGeneration());
  useEffect(() => watchSession(() => setSession(getSessionGeneration())), []);
  const generation = getSessionGeneration(), token = parseToken(props.token);
  if (props.publicUnavailableRecovery && !token) {
    // This link cannot open under any account. Give the visitor a useful next
    // action without making them wait for the independent session check.
    return <Stack spacing={2}>
      <Alert severity="warning">{props.token == null
        ? 'No reference request selected. Open the link from your email or app notification. If you can’t find it, ask the person who invited you for a fresh link.'
        : 'This reference link is invalid. Open the complete original link, or ask the person who invited you for a fresh link.'}</Alert>
      <ReferenceSupportLink />
    </Stack>;
  }
  if (props.authLoading) return <Box role="status"><CircularProgress size={24} /> Checking the current account…</Box>;
  if (!token) return <Alert severity="error">{props.token == null ? 'No reference request selected. Open the link from your email or app notification.' : 'This reference link is invalid. Open the complete original link.'}</Alert>;
  if (refereeUsesAccount(token) && !props.accountId) return <Stack spacing={2}><Typography>Sign in with the account that received this reference request.</Typography>
    <Button variant="contained" onClick={() => { if (generation === getSessionGeneration()) props.navigate(loginHref(destination(token, props.mode))); }}>Sign in to continue</Button></Stack>;
  return <RefereeRequestContent key={`${props.accountId ?? 'anonymous'}:${props.accountEmail ?? ''}:${generation}:${token}:${props.mode}`} {...props} token={token} generation={generation} />;
}
