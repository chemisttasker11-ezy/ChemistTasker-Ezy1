import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getCalendarScopes, isAdminPersonaAssignment, type CalendarScopeApi } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export type CalendarScopeProps = {
  scopes: CalendarScopeApi[];
  scope: CalendarScopeApi;
  checking: boolean;
  select: (id: number | null, date: string) => void;
  refresh: () => Promise<void>;
};
type Props = { children: (value: CalendarScopeProps) => ReactNode; delegatedPharmacyId?: number };
type DelegatedCalendarAuthority = { pharmacyId: number; allowedPharmacies: ReadonlySet<number> };

export default function CalendarScopeGate({ children, delegatedPharmacyId }: Props) {
  const { user, adminAssignments } = useAuth();
  if (!user) return null;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  const inactiveAssignments = new Set((user.admin_assignments ?? [])
    .filter(row => (row as typeof row & { is_active?: boolean }).is_active === false)
    .map(row => Number(row.id)));
  const delegated = delegatedPharmacyId === undefined ? undefined : {
    pharmacyId: delegatedPharmacyId,
    // Match the routed Admin persona policy. The current-user payload only exposes active
    // assignments; an additional Calendar scope (such as an owner or working-day row) is not an Admin assignment.
    allowedPharmacies: new Set(adminAssignments.filter(row =>
      row.id != null && !inactiveAssignments.has(row.id) && isAdminPersonaAssignment(row)
    ).map(row => row.pharmacy_id)),
  };
  return <AccountCalendarScopes key={`${user.id}:${getSessionGeneration()}:${authority}:${delegatedPharmacyId ?? 'personal'}`}
    delegated={delegated}>{children}</AccountCalendarScopes>;
}

function AccountCalendarScopes({ children, delegated }: Pick<Props, 'children'> & { delegated?: DelegatedCalendarAuthority }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const isDelegated = delegated !== undefined;
  const requested = isDelegated ? null : params.get('pharmacy_id');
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
      if (!isDelegated) setSelected(previous => {
        const candidate = Number(requestedRef.current);
        if (rows.some(row => row.pharmacy_id === candidate)) return candidate;
        return rows.some(row => row.pharmacy_id === previous) ? previous : rows[0]?.pharmacy_id ?? null;
      });
    } catch {
      if (current()) { setScopes([]); setSelected(null); setError('Calendar access could not be checked. Please try again.'); }
    } finally { if (current()) setChecking(false); }
  }, [isDelegated, session]);
  useEffect(() => {
    active.current = true;
    void refresh();
    const reload = () => { void refresh(); };
    window.addEventListener('focus', reload); window.addEventListener('online', reload);
    return () => { active.current = false; generation.current++; window.removeEventListener('focus', reload); window.removeEventListener('online', reload); };
  }, [refresh]);
  useEffect(() => {
    if (isDelegated) return;
    const id = Number(requested);
    if (scopes.some(row => row.pharmacy_id === id)) setSelected(id);
  }, [isDelegated, requested, scopes]);
  const permitted = delegated ? scopes.filter(row => delegated.allowedPharmacies.has(row.pharmacy_id)) : scopes;
  const select = (id: number | null, date: string) => {
    if (checking || id == null || !permitted.some(row => row.pharmacy_id === id)) return;
    if (delegated) {
      if (id === delegated.pharmacyId || session !== getSessionGeneration()) return;
      const next = new URLSearchParams({ workspace: 'internal', pharmacy_id: String(id), date });
      // Commit the new route and retire the old calendar before the next frame.
      // Do not carry a pharmacy-specific note ID into the new calendar.
      navigate(`/dashboard/admin/${id}/calendar?${next.toString()}`, { flushSync: true });
      return;
    }
    setSelected(id);
    const next = new URLSearchParams(params); next.set('pharmacy_id', String(id));
    setParams(next, { replace: true });
  };
  const scope = permitted.find(row => row.pharmacy_id === (delegated ? delegated.pharmacyId : selected));
  if (scope) return children({ scopes: permitted, scope, checking, select, refresh });
  return <Box sx={{ p: 3 }}><Stack spacing={2}>
    <Typography component="h1" variant="h5">Pharmacy Calendar</Typography>
    {checking ? <Stack direction="row" spacing={1}><CircularProgress size={22} /><Typography role="status">Checking calendar access…</Typography></Stack>
      : error ? <Alert severity="error" action={<Button onClick={() => void refresh()}>Retry</Button>}>{error}</Alert>
        : <Alert severity="info">No pharmacy calendar is available. An active membership or confirmed booked shift gives access to its permitted days.</Alert>}
  </Stack></Box>;
}
