import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
    LinearProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import {
    ApiError, createTarget, createTargetsForStores, listTargetPortfolio, listTargets, listTargetContributions, manageTarget, newTarget, recordTargetContribution, targetAmount, targetDay, targetFormReady,
    targetPeriods, targetRoles, validTargetAmount, voidTargetContribution,
    type PharmacyTarget, type TargetEntry, type TargetFields, type TargetList, type TargetPeriod,
} from '@chemisttasker/shared-core';
import CalendarTargetPortfolio, { targetLifecycleLabel } from './CalendarTargetPortfolio';

type Portfolio = Awaited<ReturnType<typeof listTargetPortfolio>>;
type ManagedTarget = { target: PharmacyTarget; pharmacyId: number; pharmacyName: string };

const pendingContributions = new Map<string, { amount: string; key: string; period: string }>();
const retryMessage = 'Couldn’t confirm the contribution. Retry uses the same request and won’t count it twice.';

export default function CalendarTargets({ pharmacy, name }: { pharmacy: number; name: string }) {
    const [data, setData] = useState<TargetList | null>(null);
    const [date, setDate] = useState('');
    const [reload, refresh] = useState(0);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [acrossStores, setAcrossStores] = useState(false);
    const [portfolio, setPortfolio] = useState<{ date: string; value: Portfolio } | null>(null);
    const [portfolioError, setPortfolioError] = useState(false);
    const [selectedStores, setSelectedStores] = useState<number[]>([pharmacy]);
    const [management, setManagement] = useState<ManagedTarget | null>(null);
    const [changedGoal, setChangedGoal] = useState('');
    const [goalEffective, setGoalEffective] = useState<'current' | 'next'>('current');
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [draft, setDraft] = useState<TargetFields | null>(null);
    const [recording, setRecording] = useState<PharmacyTarget | null>(null);
    const [history, setHistory] = useState<{ target: PharmacyTarget; pharmacyId: number; rows: TargetEntry[] } | null>(null);
    const [amount, setAmount] = useState('1');
    const pending = recording && pendingContributions.get(`${pharmacy}:${recording.id}`);
    const running = useRef(false);
    const [busy, setBusy] = useState(false);
    const [confirmVoid, setConfirmVoid] = useState<number | null>(null);

    // A new store or date must never show, or act on, the previous selection's targets.
    useEffect(() => { setData(null); setError(''); }, [pharmacy, date]);

    useEffect(() => {
        const abort = new AbortController();
        listTargets(pharmacy, date || undefined, abort.signal).then(result => {
            if (!abort.signal.aborted) { setData(result); setError(''); }
        }).catch(() => { if (!abort.signal.aborted) { setData(null); setError('Couldn’t load targets.'); } });
        return () => abort.abort();
    }, [pharmacy, date, reload]);

    const showAcross = Boolean(acrossStores && data?.can_manage);
    const loadPortfolio = Boolean((acrossStores || draft) && data?.can_manage);
    useEffect(() => {
        if (!loadPortfolio) return;
        const abort = new AbortController();
        listTargetPortfolio(date || undefined, abort.signal).then(value => {
            if (!abort.signal.aborted) { setPortfolio({ date, value }); setPortfolioError(false); }
        }).catch(() => { if (!abort.signal.aborted) { setPortfolio(null); setPortfolioError(true); } });
        return () => abort.abort();
    }, [loadPortfolio, date, reload]);

    const currentPortfolio = portfolio?.date === date ? portfolio.value : null;
    const stores = currentPortfolio?.pharmacies ?? [{ id: pharmacy, name, today: data?.today ?? '' }];
    const earliestStart = stores.filter(store => selectedStores.includes(store.id))
        .reduce((latest, store) => store.today > latest ? store.today : latest, '');
    const readyToSave = Boolean(draft && targetFormReady(draft) && selectedStores.length && draft.starts_on >= earliestStart
        && selectedStores.every(id => stores.some(store => store.id === id)));

    function update(changes: Partial<TargetFields>) { setDraft(prev => prev ? ({ ...prev, ...changes }) : null); }

    async function action(run: () => Promise<void>, failure: string) {
        if (running.current) return;
        running.current = true;
        setBusy(true); setMessage(''); setConfirmation('');
        try { await run(); } catch { setMessage(failure); }
        finally { running.current = false; setBusy(false); }
    }

    function save(event: FormEvent) {
        event.preventDefault();
        if (!draft || !readyToSave) return;
        void action(async () => {
            const localOnly = selectedStores.length === 1 && selectedStores[0] === pharmacy;
            if (localOnly) await createTarget(pharmacy, draft);
            else await createTargetsForStores([...selectedStores].sort((a, b) => a - b), draft);
            setDate(draft.starts_on === data?.today ? '' : draft.starts_on);
            setDraft(null);
            if (!localOnly) setAcrossStores(true);
            setConfirmation(selectedStores.length === 1 ? 'Target saved.' : `Target saved to ${selectedStores.length} pharmacies.`);
            refresh(n => n + 1);
        }, 'Couldn’t create the target. Check the date, amount or existing targets and try again.');
    }

    function record(event: FormEvent) {
        event.preventDefault();
        if (!recording || running.current) return;
        const slot = `${pharmacy}:${recording.id}`;
        const retry = pendingContributions.get(slot) ?? pending;
        if (!retry && (!recording.can_record || !validTargetAmount(amount, recording.unit))) return;
        const request = retry || { amount, key: globalThis.crypto.randomUUID(), period: recording.period_start };
        pendingContributions.set(slot, request);
        void action(async () => {
            try {
                await recordTargetContribution(pharmacy, recording.id, request.amount, request.key, request.period);
            } catch (cause) {
                if (!(cause instanceof ApiError) || cause.status < 400 || cause.status >= 500) throw cause;
                if (pendingContributions.get(slot) === request) pendingContributions.delete(slot);
                setMessage(cause.message);
                return;
            }
            if (pendingContributions.get(slot) === request) pendingContributions.delete(slot);
            setRecording(null);
            setConfirmation(`Recorded +${targetAmount(request.amount, recording.unit)} for ${recording.title}.`);
            refresh(n => n + 1);
        }, retryMessage);
    }

    async function readHistory(target: PharmacyTarget, pharmacyId: number) {
        const result = await listTargetContributions(pharmacyId, target.id, target.period_start);
        setHistory({ target, pharmacyId, rows: result.items });
    }

    function openManagement(target: PharmacyTarget, pharmacyId: number, pharmacyName: string) {
        setChangedGoal(target.next_goal?.goal ?? target.goal);
        setGoalEffective(target.can_adjust_next && target.status !== 'scheduled' ? 'next' : 'current');
        setConfirmEnd(false);
        setMessage('');
        setManagement({ target, pharmacyId, pharmacyName });
    }

    function updateManagement(change: Parameters<typeof manageTarget>[2]) {
        if (!management) return;
        void action(async () => {
            await manageTarget(management.pharmacyId, management.target.id, change);
            setManagement(null);
            setConfirmation(({ adjust: 'Goal updated.', pause: 'Target paused.', resume: 'Target resumed.', end: 'Target ended. History is still available.' })[change.action]);
            refresh(n => n + 1);
        }, 'Couldn’t update this target. Refresh the targets and try again.');
    }

    function openDraft() {
        if (!data?.can_manage) return;
        setMessage('');
        setConfirmation('');
        setSelectedStores([pharmacy]);
        setDraft(newTarget(data.today));
    }

    return <Stack component="section" aria-label="Pharmacy KPIs" spacing={2}>
        <Card variant="outlined" sx={{ borderRadius: 3, bgcolor: 'background.paper', borderTop: 3, borderTopColor: 'primary.main' }}>
            <CardContent><Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" gap={2}>
                <Box><Typography variant="overline" color="primary">Pharmacy performance</Typography><Typography component="h2" variant="h5">Pharmacy targets</Typography>
                    <Typography color="text.secondary">{name} · shared team progress</Typography></Box>
                {data?.can_manage && <Button sx={{ minHeight: 44 }} variant="contained" onClick={openDraft}>Set target</Button>}
            </Stack></CardContent>
        </Card>
        {data?.can_manage && <Stack direction="row" flexWrap="wrap" gap={1} role="group" aria-label="KPI scope">
            <Button sx={{ minHeight: 44 }} variant={showAcross ? 'outlined' : 'contained'} aria-pressed={!showAcross}
                onClick={() => setAcrossStores(false)}>This pharmacy</Button>
            <Button sx={{ minHeight: 44 }} variant={showAcross ? 'contained' : 'outlined'} aria-pressed={showAcross}
                onClick={() => setAcrossStores(true)}>Across stores</Button>
        </Stack>}
        <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
            <TextField label="View targets on" type="date" value={date || data?.today || ''} onChange={e => {
                if (!showAcross) setData(null);
                setPortfolioError(false);
                setDate(e.target.value);
            }} slotProps={{ inputLabel: { shrink: true } }} />
            {date && <Button onClick={() => { if (!showAcross) setData(null); setPortfolioError(false); setDate(''); }}>Current targets</Button>}
        </Stack>
        {error ? <Alert severity="error" action={<Button onClick={() => refresh(n => n + 1)}>Retry</Button>}>{error}</Alert>
            : !data ? <Typography role="status">Loading targets…</Typography>
                : !showAcross && !data.items.length && <Alert severity="info">{data.can_manage ? 'No targets for this date. Set a target to get started.' : 'No targets for you on this date.'}</Alert>}
        {message && !draft && !recording && !history && !management && <Alert severity="error">{message}</Alert>}
        {confirmation && <Alert role="status" severity="success" onClose={() => setConfirmation('')}>{confirmation}</Alert>}
        {showAcross && (portfolioError ? <Alert severity="error" action={<Button onClick={() => { setPortfolioError(false); refresh(n => n + 1); }}>Retry</Button>}>
            Couldn’t load the stores you manage.</Alert> : currentPortfolio ? <CalendarTargetPortfolio items={currentPortfolio.items} busy={busy}
                onManage={row => openManagement(row, row.pharmacy_id, row.pharmacy_name)}
                onHistory={row => void action(() => readHistory(row, row.pharmacy_id), 'Couldn’t load contribution history. Try again.')} />
                : <Typography role="status">Loading store comparison…</Typography>)}
        {!showAcross && data?.items.map(target => {
            const percent = Math.min(100, Number(target.total) * 100 / Number(target.goal));
            const status = targetLifecycleLabel(target.status);
            const retry = pendingContributions.get(`${pharmacy}:${target.id}`);
            return <Card key={target.id} variant="outlined" sx={{ borderRadius: 3 }}>
                <CardContent><Stack spacing={1.5}>
                    <Box><Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                        <Typography component="h3" variant="h6">{target.title}</Typography>{status && <Chip label={status} variant="outlined" size="small" />}
                    </Stack><Typography variant="body2" color="text.secondary">
                        {targetDay(target.period_start)} – {targetDay(target.period_end)}
                    </Typography></Box>
                    <Typography fontWeight={800}>{targetAmount(target.total, target.unit)} / {targetAmount(target.goal, target.unit)}</Typography>
                    <LinearProgress aria-label={`${target.title} progress`} value={percent} variant="determinate"
                        sx={{ height: 8, borderRadius: 4, '@media (prefers-reduced-motion: reduce)': { '& .MuiLinearProgress-bar': { transition: 'none' } } }} />
                    <Typography variant="body2">{percent >= 100 ? 'Target reached' : status || 'In progress'} · Your contribution: {targetAmount(target.mine, target.unit)}</Typography>
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        {(target.can_record || retry) && <Button variant="contained" sx={{ minHeight: 44 }} disabled={busy} onClick={() => {
                            setMessage(retry ? retryMessage : ''); setAmount(retry?.amount ?? (target.unit === 'aud' ? '' : '1')); setRecording(target);
                        }}>{retry ? 'Resume pending contribution' : 'Record contribution'}</Button>}
                        <Button sx={{ minHeight: 44 }} disabled={busy} onClick={() => void action(() => readHistory(target, pharmacy), 'Couldn’t load contribution history. Try again.')}>{data.can_manage ? 'History' : 'My history'}</Button>
                        {target.can_manage && <Button sx={{ minHeight: 44 }} disabled={busy} onClick={() => openManagement(target, pharmacy, name)}>Manage target</Button>}
                    </Stack>
                </Stack></CardContent>
            </Card>;
        })}
        {draft && <Dialog open onClose={busy ? undefined : () => setDraft(null)} fullWidth maxWidth="xs">
            <Box component="form" onSubmit={save}><DialogTitle>Set a pharmacy target</DialogTitle>
                <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
                    {message && <Alert severity="error">{message}</Alert>}
                    <Box component="fieldset" sx={{ m: 0, px: 1.5, pb: 1, border: '1px solid', borderColor: 'divider', borderRadius: 2, minWidth: 0 }}>
                        <Typography component="legend" variant="body2" fontWeight={700} sx={{ px: 0.5 }}>Pharmacies</Typography>
                        <Typography variant="body2" color="text.secondary">The same target will be set separately at every selected pharmacy.</Typography>
                        <Stack>
                            {stores.map(store => <FormControlLabel key={store.id} label={store.name} control={
                                <Checkbox disabled={busy} checked={selectedStores.includes(store.id)} onChange={event => {
                                    const chosen = event.target.checked;
                                    setSelectedStores(ids => chosen ? [...ids, store.id] : ids.filter(id => id !== store.id));
                                }} />} />)}
                        </Stack>
                        {portfolioError ? <Button size="small" onClick={() => { setPortfolioError(false); refresh(n => n + 1); }}>Retry loading other pharmacies</Button>
                            : !currentPortfolio && <Typography variant="body2" role="status">Checking for other pharmacies…</Typography>}
                        {!selectedStores.length && <Typography variant="body2" color="text.secondary">Select at least one pharmacy.</Typography>}
                    </Box>
                    <TextField select label="Start from a preset" value={draft.preset} onChange={e => {
                        const preset = data?.presets.find(row => row.id === e.target.value);
                        update({ preset: preset?.id || '', title: preset?.title || '', unit: preset?.unit || 'count', roles: preset?.roles || [] });
                    }}><MenuItem value="">Custom KPI</MenuItem>{data?.presets.map(row => <MenuItem key={row.id} value={row.id}>{row.title}</MenuItem>)}</TextField>
                    <TextField label="Target name" required value={draft.title} onChange={e => update({ title: e.target.value })} />
                    {!draft.preset && <TextField label="Unit" select value={draft.unit} onChange={e => update({ unit: e.target.value === 'aud' ? 'aud' : 'count' })}><MenuItem value="count">Count</MenuItem><MenuItem value="aud">AUD (manager only)</MenuItem></TextField>}
                    <TextField label={draft.unit === 'aud' ? 'Target amount (AUD)' : 'Target quantity'} required inputMode={draft.unit === 'aud' ? 'decimal' : 'numeric'} value={draft.goal} onChange={e => update({ goal: e.target.value })} />
                    <TextField select label="Period" value={draft.period} onChange={e => {
                        const period = e.target.value as TargetPeriod;
                        update({ period, ends_on: null, repeats: period !== 'custom' });
                    }}>{targetPeriods.map(([id, title]) => <MenuItem key={id} value={id}>{title}</MenuItem>)}</TextField>
                    <TextField label="Start date" type="date" required value={draft.starts_on} onChange={e => update({ starts_on: e.target.value })}
                        error={Boolean(draft.starts_on && draft.starts_on < earliestStart)}
                        helperText={draft.starts_on && draft.starts_on < earliestStart ? `Choose ${targetDay(earliestStart)} or later for these stores.` : undefined}
                        slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: earliestStart || data?.today } }} />
                    {draft.period === 'custom' ? <TextField label="End date" type="date" required value={draft.ends_on || ''} onChange={e => update({ ends_on: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: draft.starts_on } }} />
                        : <FormControlLabel control={<Checkbox checked={draft.repeats} onChange={e => update({ repeats: e.target.checked })} />} label="Repeat each period" />}
                    {draft.unit === 'aud' ? <Typography variant="body2">Only authorised pharmacy managers can view or record financial targets.</Typography> : <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}><legend>Who can contribute?</legend>
                        {targetRoles.map(([id, title]) => <FormControlLabel key={id} control={<Checkbox disabled={data?.presets.some(preset => preset.id === draft.preset && preset.roles_locked)} checked={draft.roles.includes(id)}
                            onChange={e => update({ roles: e.target.checked ? [...draft.roles, id] : draft.roles.filter(role => role !== id) })} />} label={title} />)}
                    </Box>}
                </Stack></DialogContent><DialogActions><Button onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={busy || !readyToSave}>Save target</Button></DialogActions></Box>
        </Dialog>}
        {management && <Dialog open onClose={busy ? undefined : () => setManagement(null)} maxWidth="xs" fullWidth>
            <DialogTitle>Manage target</DialogTitle>
            <DialogContent><Stack spacing={2}>
                <Box>
                    <Typography fontWeight={700}>{management.target.title}</Typography>
                    <Typography variant="body2" color="text.secondary">{management.pharmacyName}</Typography>
                </Box>
                {message && <Alert severity="error">{message}</Alert>}
                {management.target.next_goal && <Alert severity="info">Next goal: {targetAmount(management.target.next_goal.goal, management.target.unit)} from {targetDay(management.target.next_goal.effective_on)}.</Alert>}
                {confirmEnd ? <Alert severity="warning">End this target now? New contributions will stop. Previous goals and results stay in history.</Alert>
                    : <Box component="form" onSubmit={event => {
                        event.preventDefault();
                        if (validTargetAmount(changedGoal, management.target.unit)) updateManagement({ action: 'adjust', effective: goalEffective, goal: changedGoal });
                    }}>
                        <Stack spacing={1.5}>
                            <Typography variant="body2" color="text.secondary">Changes don’t rewrite closed periods.</Typography>
                            <TextField label="New goal" inputMode={management.target.unit === 'aud' ? 'decimal' : 'numeric'}
                                value={changedGoal} onChange={event => setChangedGoal(event.target.value)} disabled={busy} />
                            {management.target.can_adjust_next && management.target.status !== 'scheduled' && <TextField select label="Apply change" value={goalEffective} disabled={busy}
                                onChange={event => setGoalEffective(event.target.value === 'next' ? 'next' : 'current')}>
                                <MenuItem value="next">Next period</MenuItem><MenuItem value="current">Current period</MenuItem>
                            </TextField>}
                            <Button sx={{ minHeight: 44, alignSelf: 'flex-start' }} type="submit" variant="contained"
                                disabled={busy || !validTargetAmount(changedGoal, management.target.unit)}>Save goal</Button>
                        </Stack>
                    </Box>}
            </Stack></DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
                <Button disabled={busy} onClick={() => confirmEnd ? setConfirmEnd(false) : setManagement(null)}>{confirmEnd ? 'Keep target' : 'Close'}</Button>
                {confirmEnd ? <Button disabled={busy} variant="contained" color="error" onClick={() => updateManagement({ action: 'end' })}>Confirm end</Button>
                    : <>
                        {management.target.status !== 'scheduled' && <Button disabled={busy} onClick={() => updateManagement({ action: management.target.status === 'paused' ? 'resume' : 'pause' })}>
                            {management.target.status === 'paused' ? 'Resume' : 'Pause'}
                        </Button>}
                        <Button disabled={busy} color="error" onClick={() => setConfirmEnd(true)}>End target</Button>
                    </>}
            </DialogActions>
        </Dialog>}
        {recording && <Dialog open onClose={busy || pending ? undefined : () => setRecording(null)} fullWidth maxWidth="xs">
            <Box component="form" onSubmit={record}><DialogTitle>{recording.title}</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
                {message && <Alert severity="warning">{message}</Alert>}
                <TextField autoFocus label={recording.unit === 'aud' ? 'Amount (AUD)' : 'Quantity'} inputMode={recording.unit === 'aud' ? 'decimal' : 'numeric'} value={pending?.amount ?? amount} disabled={busy || Boolean(pending)} onChange={e => setAmount(e.target.value)} />
            </Stack></DialogContent><DialogActions><Button onClick={() => { setRecording(null); setMessage(''); }} disabled={busy}>{pending ? 'Close for now' : 'Cancel'}</Button>
                <Button type="submit" variant="contained" disabled={busy || (!pending && (!recording.can_record || !validTargetAmount(amount, recording.unit)))}>{pending && !busy ? 'Retry contribution' : 'Record'}</Button></DialogActions></Box>
        </Dialog>}
        {history && <Dialog open onClose={busy ? undefined : () => { setHistory(null); setConfirmVoid(null); }} maxWidth="xs" fullWidth>
            <DialogTitle>{history.target.title} history</DialogTitle><DialogContent><Stack spacing={2}>
                {message && <Alert severity="error">{message}</Alert>}
                {!history.rows.length && <Typography>No contributions yet.</Typography>}
                {history.rows.map(row => <Stack key={row.id} spacing={1}><Typography>
                    {targetAmount(row.value, history.target.unit)}{row.actor ? ` · ${row.actor}` : ''}{row.voided_at ? ' · Corrected' : ''}
                </Typography>{data?.can_manage && !row.voided_at && <Button disabled={busy} onClick={() => {
                    if (confirmVoid !== row.id) { setConfirmVoid(row.id); return; }
                    void action(async () => {
                        await voidTargetContribution(history.pharmacyId, history.target.id, row.id);
                        setConfirmVoid(null); refresh(n => n + 1); await readHistory(history.target, history.pharmacyId);
                    }, 'Couldn’t confirm the correction. Retry to check it.');
                }}>{confirmVoid === row.id ? 'Confirm remove from total' : 'Correct contribution'}</Button>}</Stack>)}
            </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={() => { setHistory(null); setConfirmVoid(null); }}>Close</Button></DialogActions>
        </Dialog>}
    </Stack>;
}
