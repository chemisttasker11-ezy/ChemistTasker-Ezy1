import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
    LinearProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import {
    createTarget, listTargets, listTargetContributions, newTarget, recordTargetContribution, targetAmount, targetDay, targetFormReady,
    targetPeriods, targetRoles, validTargetAmount, voidTargetContribution,
    type PharmacyTarget, type TargetEntry, type TargetFields, type TargetList, type TargetPeriod,
} from '@chemisttasker/shared-core';

export default function CalendarTargets({ pharmacy, name }: { pharmacy: number; name: string }) {
    const [data, setData] = useState<TargetList | null>(null);
    const [date, setDate] = useState('');
    const [reload, refresh] = useState(0);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [draft, setDraft] = useState<TargetFields | null>(null);
    const [recording, setRecording] = useState<PharmacyTarget | null>(null);
    const [history, setHistory] = useState<{ target: PharmacyTarget; rows: TargetEntry[] } | null>(null);
    const [amount, setAmount] = useState('1');
    const pending = useRef<{ id: number; amount: string; key: string; period: string } | null>(null);
    const running = useRef(false);
    const [busy, setBusy] = useState(false);
    const [confirmVoid, setConfirmVoid] = useState<number | null>(null);

    useEffect(() => {
        const abort = new AbortController();
        listTargets(pharmacy, date || undefined, abort.signal).then(result => {
            if (!abort.signal.aborted) { setData(result); setError(''); }
        }).catch(() => { if (!abort.signal.aborted) { setData(null); setError('Couldn’t load targets.'); } });
        return () => abort.abort();
    }, [pharmacy, date, reload]);

    function update(changes: Partial<TargetFields>) { setDraft(prev => prev ? ({ ...prev, ...changes }) : null); }

    async function action(run: () => Promise<void>, failure: string) {
        if (running.current) return;
        running.current = true;
        setBusy(true); setMessage('');
        try { await run(); } catch { setMessage(failure); }
        finally { running.current = false; setBusy(false); }
    }

    function save(event: FormEvent) {
        event.preventDefault();
        if (!draft || !targetFormReady(draft)) return;
        void action(async () => {
            await createTarget(pharmacy, draft);
            setDate(draft.starts_on === data?.today ? '' : draft.starts_on);
            setDraft(null);
            refresh(n => n + 1);
        }, 'Couldn’t create the target. Check the date, amount or existing targets and try again.');
    }

    function record(event: FormEvent) {
        event.preventDefault();
        if (!recording || !validTargetAmount(amount, recording.unit) || running.current) return;
        if (!pending.current) pending.current = { id: recording.id, amount, key: globalThis.crypto.randomUUID(), period: recording.period_start };
        const request = pending.current;
        if (request.id !== recording.id) return;
        void action(async () => {
            await recordTargetContribution(pharmacy, request.id, request.amount, request.key, request.period);
            pending.current = null;
            setRecording(null);
            refresh(n => n + 1);
        }, 'Couldn’t confirm the contribution. Retry uses the same request and won’t count it twice.');
    }

    async function readHistory(target: PharmacyTarget) {
        const result = await listTargetContributions(pharmacy, target.id, target.period_start);
        setHistory({ target, rows: result.items });
    }

    return <Stack component="section" aria-label="Pharmacy KPIs" spacing={2}>
        <Card variant="outlined" sx={{ borderRadius: 3, bgcolor: 'background.paper', borderTop: 3, borderTopColor: 'primary.main' }}>
            <CardContent><Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" gap={2}>
                <Box><Typography variant="overline" color="primary">Pharmacy performance</Typography><Typography component="h2" variant="h5">Pharmacy targets</Typography>
                    <Typography color="text.secondary">{name} · shared team progress</Typography></Box>
                {data?.can_manage && <Button sx={{ minHeight: 44 }} variant="contained" onClick={() => { setMessage(''); setDraft(newTarget(data.today)); }}>Set target</Button>}
            </Stack></CardContent>
        </Card>
        <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
            <TextField label="View targets on" type="date" value={date || data?.today || ''} onChange={e => { setData(null); setDate(e.target.value); }} slotProps={{ inputLabel: { shrink: true } }} />
            {date && <Button onClick={() => { setData(null); setDate(''); }}>Current targets</Button>}
        </Stack>
        {error ? <Alert severity="error" action={<Button onClick={() => refresh(n => n + 1)}>Retry</Button>}>{error}</Alert>
            : !data ? <Typography role="status">Loading targets…</Typography>
                : !data.items.length && <Alert severity="info">{data.can_manage ? 'No targets for this date. Set a target to get started.' : 'No targets for you on this date.'}</Alert>}
        {message && !draft && !recording && !history && <Alert severity="error">{message}</Alert>}
        {data?.items.map(target => {
            const percent = Math.min(100, Number(target.total) * 100 / Number(target.goal));
            return <Card key={target.id} variant="outlined" sx={{ borderRadius: 3 }}>
                <CardContent><Stack spacing={1.5}>
                    <Box><Typography component="h3" variant="h6">{target.title}</Typography><Typography variant="body2" color="text.secondary">
                        {targetDay(target.period_start)} – {targetDay(target.period_end)}
                    </Typography></Box>
                    <Typography fontWeight={800}>{targetAmount(target.total, target.unit)} / {targetAmount(target.goal, target.unit)}</Typography>
                    <LinearProgress aria-label={`${target.title} progress`} value={percent} variant="determinate" sx={{ height: 8, borderRadius: 4 }} />
                    <Typography variant="body2">{percent >= 100 ? 'Target reached' : 'In progress'} · Your contribution: {targetAmount(target.mine, target.unit)}</Typography>
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        {target.can_record && <Button variant="contained" sx={{ minHeight: 44 }} onClick={() => {
                            setMessage(''); setAmount(pending.current?.id === target.id ? pending.current.amount : target.unit === 'aud' ? '' : '1'); setRecording(target);
                        }} disabled={Boolean(pending.current && pending.current.id !== target.id)}>Record contribution</Button>}
                        <Button sx={{ minHeight: 44 }} disabled={busy} onClick={() => void action(() => readHistory(target), 'Couldn’t load contribution history. Try again.')}>{data.can_manage ? 'History' : 'My history'}</Button>
                    </Stack>
                </Stack></CardContent>
            </Card>;
        })}
        {draft && <Dialog open onClose={busy ? undefined : () => setDraft(null)} fullWidth maxWidth="xs">
            <Box component="form" onSubmit={save}><DialogTitle>Set a pharmacy target</DialogTitle>
                <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
                    {message && <Alert severity="error">{message}</Alert>}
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
                    <TextField label="Start date" type="date" required value={draft.starts_on} onChange={e => update({ starts_on: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: data?.today } }} />
                    {draft.period === 'custom' ? <TextField label="End date" type="date" required value={draft.ends_on || ''} onChange={e => update({ ends_on: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: draft.starts_on } }} />
                        : <FormControlLabel control={<Checkbox checked={draft.repeats} onChange={e => update({ repeats: e.target.checked })} />} label="Repeat each period" />}
                    {draft.unit === 'aud' ? <Typography variant="body2">Only authorised pharmacy managers can view or record financial targets.</Typography> : <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}><legend>Who can contribute?</legend>
                        {targetRoles.map(([id, title]) => <FormControlLabel key={id} control={<Checkbox disabled={data?.presets.some(preset => preset.id === draft.preset && preset.roles_locked)} checked={draft.roles.includes(id)}
                            onChange={e => update({ roles: e.target.checked ? [...draft.roles, id] : draft.roles.filter(role => role !== id) })} />} label={title} />)}
                    </Box>}
                </Stack></DialogContent><DialogActions><Button onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={busy || !targetFormReady(draft)}>Save target</Button></DialogActions></Box>
        </Dialog>}
        {recording && <Dialog open onClose={busy || pending.current ? undefined : () => setRecording(null)} fullWidth maxWidth="xs">
            <Box component="form" onSubmit={record}><DialogTitle>{recording.title}</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
                {message && <Alert severity="warning">{message}</Alert>}
                <TextField autoFocus label={recording.unit === 'aud' ? 'Amount (AUD)' : 'Quantity'} inputMode={recording.unit === 'aud' ? 'decimal' : 'numeric'} value={amount} disabled={busy || Boolean(pending.current)} onChange={e => setAmount(e.target.value)} />
            </Stack></DialogContent><DialogActions><Button onClick={() => { setRecording(null); setMessage(''); }} disabled={busy}>{pending.current ? 'Close for now' : 'Cancel'}</Button>
                <Button type="submit" variant="contained" disabled={busy || !validTargetAmount(amount, recording.unit)}>{pending.current && !busy ? 'Retry contribution' : 'Record'}</Button></DialogActions></Box>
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
                        await voidTargetContribution(pharmacy, history.target.id, row.id);
                        setConfirmVoid(null); refresh(n => n + 1); await readHistory(history.target);
                    }, 'Couldn’t confirm the correction. Retry to check it.');
                }}>{confirmVoid === row.id ? 'Confirm remove from total' : 'Correct contribution'}</Button>}</Stack>)}
            </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={() => { setHistory(null); setConfirmVoid(null); }}>Close</Button></DialogActions>
        </Dialog>}
    </Stack>;
}
