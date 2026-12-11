import { Box, Button, Card, CardContent, Chip, LinearProgress, Stack, TextField, MenuItem, Typography } from '@mui/material';
import { useState } from 'react';
import { groupTargetPortfolio, targetAmount, targetDay, type listTargetPortfolio } from '@chemisttasker/shared-core';

type Portfolio = Awaited<ReturnType<typeof listTargetPortfolio>>;
type PortfolioRow = Portfolio['items'][number];

export function targetLifecycleLabel(status?: PortfolioRow['status']) {
    switch (status) {
        case 'scheduled': return 'Scheduled';
        case 'paused': return 'Paused';
        case 'ended': return 'Ended';
        case 'completed': return 'Completed';
        default: return null;
    }
}

export default function CalendarTargetPortfolio({ items, onHistory, onManage, busy }: {
    items: PortfolioRow[];
    onHistory: (row: PortfolioRow) => void;
    onManage: (row: PortfolioRow) => void;
    busy: boolean;
}) {
    const [key, setKey] = useState('');
    const groups = groupTargetPortfolio(items);
    // A newly assigned target for just one other store is still reachable here.
    // Each unmatched row is a separate option, never a synthetic comparison.
    const matched = new Set(groups.flatMap(group => group.rows.map(row => `${row.pharmacy_id}:${row.id}`)));
    const choices = [...groups, ...items.filter(row => !matched.has(`${row.pharmacy_id}:${row.id}`)).map(row => ({
        id: `store:${row.pharmacy_id}:${row.id}`,
        title: row.title,
        period_start: row.period_start,
        period_end: row.period_end,
        rows: [row],
    }))];
    const group = choices.find(row => row.id === key) ?? choices[0];

    if (!group) return <Typography role="status">No managed stores have targets for this date.</Typography>;

    const { rows } = group;
    const description = (row: typeof group) =>
        `${row.title} · ${targetDay(row.period_start)} to ${targetDay(row.period_end)} · ${row.rows.length > 1 ? `${row.rows.length} stores` : row.rows[0].pharmacy_name}`;

    return <Stack component="section" aria-label="Across stores comparison" spacing={2}>
        <TextField select label="Measure to compare" value={group.id} onChange={event => setKey(event.target.value)} fullWidth
            sx={{ maxWidth: 560, '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}>
            {choices.map(row => <MenuItem key={row.id} value={row.id} sx={{ whiteSpace: 'normal' }}>{description(row)}</MenuItem>)}
        </TextField>
        <Box>
            <Typography component="h3" variant="h6">{group.title}</Typography>
            <Typography variant="body2" color="text.secondary">{targetDay(group.period_start)} to {targetDay(group.period_end)}</Typography>
        </Box>
        {rows.length === 1 && <Typography role="status">This target has no directly comparable store target for the selected period.</Typography>}
        <Box sx={{
            display: 'grid', gap: 2,
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' },
        }}>
            {rows.map(row => {
                const percent = Number(row.total) * 100 / Number(row.goal);
                const readablePercent = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 }).format(percent);
                const status = targetLifecycleLabel(row.status);
                return <Card component="article" aria-label={row.pharmacy_name} key={`${row.pharmacy_id}:${row.id}`}
                    variant="outlined" sx={{ borderRadius: 3, minWidth: 0 }}>
                    <CardContent><Stack spacing={1.25}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.5}>
                            <Typography component="h4" fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>{row.pharmacy_name}</Typography>
                            {status && <Chip label={status} variant="outlined" size="small" />}
                        </Stack>
                        <Typography fontWeight={800} sx={{ overflowWrap: 'anywhere' }}>{targetAmount(row.total, row.unit)} / {targetAmount(row.goal, row.unit)}</Typography>
                        <LinearProgress aria-label={`${row.pharmacy_name} target progress`} variant="determinate" value={Math.max(0, Math.min(percent, 100))}
                            sx={{ height: 6, borderRadius: 4, '@media (prefers-reduced-motion: reduce)': { '& .MuiLinearProgress-bar': { transition: 'none' } } }} />
                        <Typography variant="body2" color="text.secondary">{readablePercent}% of target</Typography>
                        <Stack direction="row" flexWrap="wrap" gap={1}>
                            <Button sx={{ minHeight: 44 }} disabled={busy} onClick={() => onHistory(row)}>History</Button>
                            {row.can_manage && <Button sx={{ minHeight: 44 }} disabled={busy} onClick={() => onManage(row)}>Manage target</Button>}
                        </Stack>
                    </Stack></CardContent>
                </Card>;
            })}
        </Box>
    </Stack>;
}
