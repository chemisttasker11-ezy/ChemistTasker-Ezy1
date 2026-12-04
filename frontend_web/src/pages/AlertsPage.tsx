import React from 'react';
import { Alert, Box, Button, Checkbox, FormControl, FormControlLabel, InputLabel, List, ListItem, ListItemText, NativeSelect, Stack, Typography } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { getAlerts, getAlertById, markAlertsRead, getAlertPreferences, updateAlertPreferences, updateAlertEventPreference } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../landing_next/shared/browser-session';
import { verifiedAccountAlertPath, verifiedAccountAlertFamily } from '../features/notifications/marketplaceNotification';

type Row = { id: number; title: string; body: string; read_at: string | null; created_at: string; action_url: string | null; payload?: Record<string, unknown> };
type Preferences = Awaited<ReturnType<typeof getAlertPreferences>>;
type AlertChannel = keyof Parameters<typeof updateAlertEventPreference>[1];

export default function AlertsPage() {
  const { user } = useAuth();
  return <AlertsContent key={`${user?.id ?? 'signed-out'}:${getSessionGeneration()}`} />;
}

function AlertsContent() {
  const { user } = useAuth();
  const account = React.useRef(user);
  account.current = user;
  const session = getSessionGeneration();
  const navigate = useNavigate();
  const pathname = useLocation().pathname;
  const screen = React.useRef(pathname);
  screen.current = pathname;
  const settingsView = pathname.endsWith('/settings');
  const active = React.useRef(true);
  const [loading, setLoading] = React.useState(true);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [page, setPage] = React.useState(1);
  const [more, setMore] = React.useState(false);
  const [error, setError] = React.useState('');
  const generation = React.useRef(0);
  const opening = React.useRef<number | null>(null);
  const openGeneration = React.useRef(0);
  const [openingId, setOpeningId] = React.useState<number | null>(null);
  React.useEffect(() => { openGeneration.current++; opening.current = null; setOpeningId(null); }, [user, session, pathname]);
  const current = () => active.current && account.current === user && session === getSessionGeneration() && screen.current === pathname;
  const load = React.useCallback(async (target = 1) => {
    const request = ++generation.current;
    if (target === 1) setLoading(true);
    try {
      const result = await getAlerts(target);
      if (request !== generation.current) return;
      const incoming = (Array.isArray(result) ? result : result.results) as Row[];
      setRows(previous => target === 1 ? incoming : [...previous, ...incoming.filter(row => !previous.some(item => item.id === row.id))]);
      setPage(target); setMore(Boolean(result.next)); setError('');
    } catch { if (active.current && request === generation.current) setError('Alerts could not be loaded. Try again.'); }
    finally { if (active.current && request === generation.current) setLoading(false); }
  }, []);
  React.useEffect(() => {
    active.current = true;
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('chemisttasker-alert-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 15000);
    return () => { active.current = false; generation.current++; window.removeEventListener('chemisttasker-alert-changed', refresh); document.removeEventListener('visibilitychange', refresh); window.clearInterval(timer); };
  }, [load]);
  const read = async (ids?: number[]) => {
    try { await markAlertsRead(ids); if (!active.current) return; await load(); if (active.current) window.dispatchEvent(new Event('chemisttasker-alert-changed')); }
    catch { if (active.current) setError('Read status could not be saved. Try again.'); }
  };
  const openAlert = async (row: Row) => {
    const marketplace = verifiedAccountAlertPath(row.action_url, row.payload);
    if (marketplace === undefined) {
      const path = safeAlertPath(row.action_url);
      if (path && current()) { void read([row.id]); navigate(path); }
      return;
    }
    if (!marketplace || !current() || !user?.id || opening.current != null || !Number.isSafeInteger(row.id) || row.id <= 0) return;
    const request = ++openGeneration.current;
    opening.current = row.id; setOpeningId(row.id); setError('');
    try {
      const alert = await getAlertById(row.id);
      if (!current() || request !== openGeneration.current || alert.id !== row.id) return;
      const destination = verifiedAccountAlertPath(alert.action_url, alert.payload);
      const sameFamily = verifiedAccountAlertFamily(row.payload) === verifiedAccountAlertFamily(alert.payload);
      if (!destination || !sameFamily) { setError('This alert no longer has an available destination. Refresh alerts.'); return; }
      void read([row.id]);
      // Marketplace and legal pages belong to the existing Next app.
      if (destination.startsWith('/dashboard/') || destination.startsWith('/onboarding/')) navigate(destination);
      else window.location.assign(destination);
    } catch { if (current() && request === openGeneration.current) setError('This alert is no longer available. Refresh alerts and try again.'); }
    finally {
      if (request === openGeneration.current) { opening.current = null; if (current()) setOpeningId(null); }
    }
  };
  return <Box sx={{ maxWidth: 850, mx: 'auto', p: { xs: 2, md: 4 } }}>
    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
      <Typography variant="h4" component="h1">{settingsView ? "Alert settings" : "Alerts"}</Typography>
      <Button onClick={() => settingsView ? navigate("/dashboard/alerts") : navigate("/dashboard/alerts/settings")}>{settingsView ? "Back to alerts" : "Settings"}</Button>
    </Stack>
    {!settingsView && error && <Alert severity="error" sx={{ my: 2 }}>{error} <Button onClick={() => void load()}>Retry</Button></Alert>}
    {!settingsView && loading && !rows.length && <Typography sx={{ my: 3 }}>Loading alerts…</Typography>}
    {!settingsView && !loading && !rows.length && !error && <Typography sx={{ my: 3 }}>No alerts yet.</Typography>}
    {!settingsView && <Button onClick={() => void read()}>Mark all read</Button>}
    {!settingsView && <List>{rows.map(row => <ListItem key={row.id} divider>
      <ListItemText primary={<Stack direction="row" spacing={1}><Typography fontWeight={row.read_at ? 400 : 700}>{row.title}</Typography>{row.payload?.important === true && <Typography color="error">Important</Typography>}</Stack>} secondary={<>{row.body}<br />{new Date(row.created_at).toLocaleString()}</>} />
      {!row.read_at && <Button onClick={() => void read([row.id])}>Mark read</Button>}
      {(verifiedAccountAlertPath(row.action_url, row.payload) !== undefined ? verifiedAccountAlertPath(row.action_url, row.payload) : safeAlertPath(row.action_url)) && <Button disabled={openingId != null} onClick={() => void openAlert(row)}>{openingId === row.id ? 'Checking…' : 'Open'}</Button>}
    </ListItem>)}</List>}
    {!settingsView && more && <Button onClick={() => void load(page + 1)}>Load older alerts</Button>}
    {settingsView && user?.id != null && <AlertPreferencesSection />}
  </Box>;
}

function AlertPreferencesSection() {
  const session = getSessionGeneration();
  const active = React.useRef(false);
  const request = React.useRef(0);
  const pending = React.useRef(false);
  const needsReload = React.useRef(true);
  const [busy, setBusy] = React.useState(true);
  const [preferences, setPreferences] = React.useState<Preferences | null>(null);
  const [selectedKind, setSelectedKind] = React.useState('');
  const [error, setError] = React.useState('');

  const run = React.useCallback(async (operation: () => Promise<Preferences>, failure: string) => {
    if (!active.current || session !== getSessionGeneration() || pending.current) return;
    const attempt = ++request.current;
    const current = () => active.current && session === getSessionGeneration() && attempt === request.current;
    pending.current = true; setBusy(true);
    try {
      const result = await operation();
      if (!current()) return;
      needsReload.current = false; setPreferences(result); setError('');
    } catch {
      if (current()) { needsReload.current = true; setError(failure); }
    } finally {
      if (current()) { pending.current = false; setBusy(false); }
    }
  }, [session]);
  const reload = React.useCallback(() => run(getAlertPreferences, 'Couldn’t load your alert settings. Try again.'), [run]);
  React.useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current++; pending.current = false; };
  }, [session]);
  React.useEffect(() => { void reload(); }, [reload]);

  const change = (category: string, key: 'app_enabled' | 'email_enabled', checked: boolean) => {
    if (!needsReload.current) void run(() => updateAlertPreferences(category, { [key]: checked }),
      'Couldn’t confirm your change. Reload your settings before trying again.');
  };
  const changeEvent = (kind: string, key: AlertChannel, value: boolean | null) => {
    if (!needsReload.current) void run(() => updateAlertEventPreference(kind, { [key]: value }),
      'Couldn’t confirm your change. Reload your settings before trying again.');
  };
  const events = Object.entries(preferences?.events ?? {});
  const eventCategories = [...new Set(events.map(([, event]) => event.category))];
  const selectedEvent = preferences?.events?.[selectedKind];
  const disabled = busy || Boolean(error);
  return <>
    <Typography variant="h6" component="h2" sx={{ mt: 4 }}>Alert preferences</Typography>
    <Typography variant="body2">Confirmations, money, and security alerts are mandatory.</Typography>
    {error && <Alert severity="error" sx={{ my: 2 }}>{error} <Button disabled={busy} onClick={() => void reload()}>Retry</Button></Alert>}
    {busy && !preferences && !error && <Typography role="status" sx={{ my: 3 }}>Loading alert settings…</Typography>}
    {preferences && Object.entries(preferences.categories).map(([category, value]) => <Box key={category} sx={{ mt: 2 }}>
      <Typography sx={{ textTransform: 'capitalize' }}>{category === 'hub_tags' ? 'Hub tag emails' : category}</Typography>
      {category === 'hub_tags' ? <Typography variant="body2">In-app mentions stay on.</Typography> : <FormControlLabel label="In app" control={<Checkbox disabled={disabled} checked={value.app_enabled} onChange={e => change(category, 'app_enabled', e.target.checked)} />} />}
      <FormControlLabel label="Email" control={<Checkbox disabled={disabled} checked={value.email_enabled} onChange={e => change(category, 'email_enabled', e.target.checked)} />} />
    </Box>)}
    {events.length > 0 && <Stack spacing={2} sx={{ mt: 4, maxWidth: 460 }}>
      <Typography variant="h6" component="h2">Individual alerts</Typography>
      <FormControl fullWidth>
        <InputLabel variant="standard" htmlFor="alert-type" shrink>Alert type</InputLabel>
        <NativeSelect inputProps={{ id: 'alert-type' }} value={selectedEvent ? selectedKind : ''} disabled={disabled}
          onChange={e => setSelectedKind(e.target.value)}>
          <option value="">Choose an alert</option>
          {eventCategories.map(category => <optgroup key={category}
            label={category === 'hub_tags' ? 'Hub tags' : category.charAt(0).toUpperCase() + category.slice(1)}>
            {events.filter(([, value]) => value.category === category).map(([kind, value]) =>
              <option key={kind} value={kind}>{value.label}</option>)}
          </optgroup>)}
        </NativeSelect>
      </FormControl>
      {selectedEvent && (['app_enabled', 'email_enabled'] as const).map(channel => {
        const override = selectedEvent.channels[channel];
        if (override === undefined) return null;
        const categoryDefault = preferences?.categories[selectedEvent.category]?.[channel] ?? true;
        return <FormControl key={channel} fullWidth>
          <InputLabel variant="standard" htmlFor={`alert-${channel}`} shrink>{channel === 'app_enabled' ? 'In-app delivery' : 'Email delivery'}</InputLabel>
          <NativeSelect inputProps={{ id: `alert-${channel}` }} value={override === null ? 'default' : String(override)}
            disabled={disabled} onChange={e => {
              const choice = e.target.value;
              if (choice === 'default' || choice === 'true' || choice === 'false') {
                changeEvent(selectedKind, channel, choice === 'default' ? null : choice === 'true');
              }
            }}>
            <option value="default">Use category setting ({categoryDefault ? 'on' : 'off'})</option>
            <option value="true">On</option>
            <option value="false">Off</option>
          </NativeSelect>
        </FormControl>;
      })}
    </Stack>}
  </>;
}

function safeAlertPath(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  try {
    const target = new URL(value, window.location.origin);
    if (target.origin !== window.location.origin || !(target.pathname.startsWith('/dashboard/') || ['/kiosk-link', '/attendance-pin'].includes(target.pathname))) return null;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch { return null; }
}



