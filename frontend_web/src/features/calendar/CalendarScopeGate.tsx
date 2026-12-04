import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { getCalendarScopes, type CalendarScopeApi } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export type CalendarScopeProps = {
  scopes: CalendarScopeApi[];
  scope: CalendarScopeApi;
  checking: boolean;
  select: (id: number | null) => void;
  refresh: () => Promise<void>;
};
type Props = { children: (value: CalendarScopeProps) => ReactNode };

export default function CalendarScopeGate({ children }: Props) {
  const { user } = useAuth();
  if (!user) return null;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <AccountCalendarScopes key={`${user.id}:${getSessionGeneration()}:${authority}`}>{children}</AccountCalendarScopes>;
}

function AccountCalendarScopes({ children }: Props) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('pharmacy_id');
  const [scopes, setScopes] = useState<CalendarScopeApi[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const active = useRef(false);
  const generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const requestedRef = useRef(requested);
  requestedRef.current = requested;
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setChecking(true); setError('');
    try {
      const rows = await getCalendarScopes();
      if (!current()) return;
      if (!Array.isArray(rows)) throw new Error('Invalid calendar scope.');
      setScopes(rows);
      setSelected(previous => {
        const candidate = Number(requestedRef.current);
        if (rows.some(row => row.pharmacy_id === candidate)) return candidate;
        return rows.some(row => row.pharmacy_id === previous) ? previous : rows[0]?.pharmacy_id ?? null;
      });
    } catch {
      if (current()) { setScopes([]); setSelected(null); setError('Calendar access could not be checked. Please try again.'); }
    } finally { if (current()) setChecking(false); }
  }, [session]);
  useEffect(() => {
    active.current = true;
    void refresh();
    const reload = () => { void refresh(); };
    window.addEventListener('focus', reload); window.addEventListener('online', reload);
    return () => { active.current = false; generation.current++; window.removeEventListener('focus', reload); window.removeEventListener('online', reload); };
  }, [refresh]);
  useEffect(() => {
    const id = Number(requested);
    if (scopes.some(row => row.pharmacy_id === id)) setSelected(id);
  }, [requested, scopes]);
  const select = (id: number | null) => {
    if (checking || !scopes.some(row => row.pharmacy_id === id)) return;
    setSelected(id);
    const next = new URLSearchParams(params); next.set('pharmacy_id', String(id));
    setParams(next, { replace: true });
  };
  const scope = scopes.find(row => row.pharmacy_id === selected);
  if (scope) return children({ scopes, scope, checking, select, refresh });
  return <Box sx={{ p: 3 }}><Stack spacing={2}>
    <Typography component="h1" variant="h5">Pharmacy Calendar</Typography>
    {checking ? <Stack direction="row" spacing={1}><CircularProgress size={22} /><Typography role="status">Checking calendar access…</Typography></Stack>
      : error ? <Alert severity="error" action={<Button onClick={() => void refresh()}>Retry</Button>}>{error}</Alert>
        : <Alert severity="info">No pharmacy calendar is available. An active membership or confirmed booked shift gives access to its permitted days.</Alert>}
  </Stack></Box>;
}
