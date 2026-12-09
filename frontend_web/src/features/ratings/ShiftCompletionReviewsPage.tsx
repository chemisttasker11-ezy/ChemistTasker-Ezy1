import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Container, FormControlLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, getShiftCompletionReviews, recordShiftCompletionReview, type ShiftCompletionReview, type ShiftCompletionReviewsPage, type ShiftCompletionReviewInput } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { resolveDashboardPath } from '../../utils/dashboardPath';

export default function ShiftCompletionReviewsPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const ids = params.getAll('pharmacy_id');
  const pharmacyId = ids.length === 1 && /^[1-9]\d*$/.test(ids[0]) ? Number(ids[0]) : 0;
  if (!user) return null;
  const dashboardPath = resolveDashboardPath(user.role);
  if (!Number.isSafeInteger(pharmacyId) || pharmacyId < 1) {
    return <Container maxWidth="md" sx={{ py: 3 }}><Stack spacing={2}>
      <Typography variant="h4" component="h1">Completed shift reviews</Typography>
      <Alert severity="error">Open shift reviews from a pharmacy notification.</Alert>
      <DashboardExit dashboardPath={dashboardPath} />
    </Stack></Container>;
  }
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <Reviews key={`${user.id}:${getSessionGeneration()}:${authority}:${pharmacyId}`} accountId={Number(user.id)} pharmacyId={pharmacyId} dashboardPath={dashboardPath} />;
}

function DashboardExit({ dashboardPath }: { dashboardPath: string }) {
  return <Button component={Link} to={dashboardPath} sx={{ alignSelf: 'flex-start', minHeight: 44 }}>
    Return to my dashboard
  </Button>;
}

function Reviews({ accountId, pharmacyId, dashboardPath }: { accountId: number; pharmacyId: number; dashboardPath: string }) {
  const [data, setData] = useState<ShiftCompletionReviewsPage | null>(null);
  const [page, setPage] = useState(1), [busy, setBusy] = useState(true), [error, setError] = useState('');
  const [loadDenied, setLoadDenied] = useState(false);
  const [dirty, setDirty] = useState<Record<number, boolean>>({});
  const dirtyRef = useRef(false); dirtyRef.current = Object.values(dirty).some(Boolean);
  const active = useRef(false), generation = useRef(0), session = useRef(getSessionGeneration()).current;
  const current = useCallback(() => active.current && session === getSessionGeneration(), [session]);
  const load = useCallback(async () => {
    if (!current()) return;
    const request = ++generation.current;
    setBusy(true); setError(''); setLoadDenied(false); if (!dirtyRef.current) setData(null);
    try {
      const result = await getShiftCompletionReviews(pharmacyId, page);
      if (!current() || request !== generation.current) return;
      if (result.account_id !== accountId || result.pharmacy_id !== pharmacyId) throw new Error('Wrong scope');
      setData(result);
    } catch (failure) {
      if (!current() || request !== generation.current) return;
      setData(null);
      if (failure instanceof ApiError && failure.status === 403) setLoadDenied(true);
      else setError('We couldn’t load shift reviews. Try refreshing this pharmacy’s reviews.');
    }
    finally { if (current() && request === generation.current) setBusy(false); }
  }, [accountId, pharmacyId, page, current]);
  useEffect(() => {
    active.current = true; void load();
    const focus = () => { void load(); }; window.addEventListener('focus', focus);
    return () => { active.current = false; generation.current++; window.removeEventListener('focus', focus); };
  }, [load]);
  const changed = useCallback((id: number, value: boolean) => setDirty(old => old[id] === value ? old : { ...old, [id]: value }), []);
  const saved = (row: ShiftCompletionReview) => { if (current()) setData(old => old && ({ ...old, results: old.results.map(item => item.assignment_id === row.assignment_id ? row : item) })); };
  return <Container maxWidth="md" sx={{ py: 3 }}><Stack spacing={2}>
    <Typography variant="h4" component="h1">Completed shift reviews</Typography>
    {data && <Typography variant="h6">{data.pharmacy_name}</Typography>}
    <Typography>Confirm whether the worker filled the shift and leave a short private note. This review does not change attendance, payroll, invoices or public ratings.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {loadDenied ? <>
      <Alert severity="warning">You don’t have access to these shift reviews. If you think this is a mistake, contact the pharmacy’s owner or admin.</Alert>
      <DashboardExit dashboardPath={dashboardPath} />
    </> : <Button disabled={busy} sx={error ? { minHeight: 44 } : undefined} onClick={() => void load()}>Refresh reviews</Button>}
    {busy && <Typography role="status">Loading completed shifts…</Typography>}
    {data?.results.map(row => <CompletionCard key={`${row.assignment_id}:${row.version}`} row={row} pharmacyId={pharmacyId} current={current} onSaved={saved} onDirty={changed} onDenied={() => { setData(null); setError('Your pharmacy access could not be confirmed. Refresh before continuing.'); }} />)}
    {data?.results.length === 0 && <Typography>No completed confirmed posted shifts are available.</Typography>}
    {data && <Stack direction="row" spacing={2}><Button disabled={busy || dirtyRef.current || !data.previous} onClick={() => setPage(value => value - 1)}>Previous</Button><Typography>Page {page}</Typography><Button disabled={busy || dirtyRef.current || !data.next} onClick={() => setPage(value => value + 1)}>Next</Button></Stack>}
  </Stack></Container>;
}

export function CompletionCard({ row, pharmacyId, current, onSaved, onDirty, onDenied }: {
  row: ShiftCompletionReview; pharmacyId: number; current: () => boolean;
  onDenied: () => void; onSaved: (row: ShiftCompletionReview) => void; onDirty: (id: number, dirty: boolean) => void;
}) {
  const [confirmed, setConfirmed] = useState<boolean | null>(null), [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [stale, setStale] = useState(false);
  const active = useRef(false), flight = useRef(false), pending = useRef<ShiftCompletionReviewInput | null>(null);
  const dirty = !row.review && (confirmed !== null || Boolean(note));
  const guard = useUnsavedChangesGuard({ value: { confirmed, note }, disabled: Boolean(row.review) });
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { onDirty(row.assignment_id, dirty); return () => onDirty(row.assignment_id, false); }, [dirty, row.assignment_id, onDirty]);
  const save = async () => {
    if (!active.current || !current() || flight.current || confirmed === null || row.review || stale) return;
    flight.current = true; setBusy(true); setError('');
    pending.current ??= { pharmacy_id: pharmacyId, assignment_id: row.assignment_id, version: row.version, confirmed_worked: confirmed, note: note.trim() };
    try {
      const result = await recordShiftCompletionReview(pending.current);
      if (!active.current || !current()) return;
      if (result.assignment_id !== row.assignment_id || result.worker_id !== row.worker_id) throw new Error('Wrong shift');
      pending.current = null; guard.markClean({ confirmed, note }); onSaved(result);
    } catch (failure: any) {
      if (!active.current || !current()) return;
      if ([401, 403, 404].includes(failure?.status)) { pending.current = null; guard.markClean({ confirmed, note }); onDenied(); return; }
      if (failure?.status === 409) { setStale(true); pending.current = null; }
      setError('The review was not saved. Refresh after discarding these edits if the shift or your access changed.');
    } finally { flight.current = false; if (active.current && current()) setBusy(false); }
  };
  const discard = () => { pending.current = null; setConfirmed(null); setNote(''); setStale(false); setError(''); guard.markClean({ confirmed: null, note: '' }); };
  return <Paper variant="outlined" sx={{ p: 2.5 }}><Stack spacing={1.5}>
    <Typography variant="h6">{row.worker_name} · {row.date}</Typography>
    <Typography variant="body2">Scheduled end: {new Date(row.ended_at).toLocaleString('en-AU', { timeZone: row.timezone })} ({row.timezone})</Typography>
    {row.expect_invoice && <Typography>If the work was completed, expect the contractor’s invoice.</Typography>}
    {row.review ? <><Typography>{row.review.confirmed_worked ? 'Manager confirmed the shift was worked.' : 'Manager marked the shift as needing review.'}</Typography><Typography sx={{ whiteSpace: 'pre-wrap' }}>{row.review.note || 'No private note.'}</Typography></> : <>
      <Typography>Did this worker fill the shift?</Typography>
      <RadioGroup value={confirmed === null ? '' : String(confirmed)} onChange={(_, value) => setConfirmed(value === 'true')}>
        <FormControlLabel value="true" control={<Radio />} label="Yes, the shift was worked" disabled={busy || Boolean(pending.current) || stale} />
        <FormControlLabel value="false" control={<Radio />} label="I cannot confirm it; review needed" disabled={busy || Boolean(pending.current) || stale} />
      </RadioGroup>
      <TextField label="How did the shift go? (private note)" multiline value={note} onChange={event => setNote(event.target.value)} inputProps={{ maxLength: 1000 }} disabled={busy || Boolean(pending.current) || stale} />
      {error && <Alert severity="error">{error}</Alert>}
      <Button disabled={busy || confirmed === null || stale} onClick={() => void save()}>Save shift review</Button>
      {dirty && <Button disabled={busy} onClick={discard}>Discard review edits</Button>}
    </>}
  </Stack></Paper>;
}
