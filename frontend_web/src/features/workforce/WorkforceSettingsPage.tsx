import { BRAND_COLORS } from '../../constants/brandTheme';
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';
import {
  Alert,
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  FormControlLabel,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { ApiError, STAFF_ROLE_OPTIONS, attendance, canManageKioskDevices, fetchPharmaciesService } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';
import { useWorkforceSettingsRead } from './useWorkforceSettingsRead';
import type { WorkforceCoverageRequirement, WorkforceWorkSettings } from '@chemisttasker/shared-core';
import EmploymentEngagementsPanel from './EmploymentEngagementsPanel';
import {
  createCoverageRequirement,
  deleteCoverageRequirement,
  getPayrollConfiguration,
  listCoverageRequirements,
  listWorkSettings,
  saveWorkSettings,
  updatePayrollConfiguration,
} from './api';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
type CoverageResult = { scope: string } & (
  | { status: 'ready'; rows: WorkforceCoverageRequirement[] }
  | { status: 'failed' | 'restricted' }
);

const exactWorkSettings = async (id: number) => {
  const rows = await listWorkSettings(id);
  if (!Array.isArray(rows)) throw new Error('Invalid work settings response.');
  return rows;
};
const exactPayroll = async (id: number) => {
  const config = await getPayrollConfiguration(id);
  if (Number(config?.pharmacy_id) !== id || typeof config.use_chemisttasker_payroll !== 'boolean') {
    throw new Error('Invalid payroll configuration response.');
  }
  return config;
};
type KioskDevice = {
  id: number; device_name?: string; platform?: string; client_kind?: string; app_version?: string; is_active: boolean;
  activated_at?: string; last_seen_at?: string; last_sync_at?: string; last_contiguous_sequence?: number; revoked_at?: string;
};
const loadKioskDevices = async (id: number): Promise<KioskDevice[]> => {
  const response = await attendance.getManagerKioskDevices(id) as { devices?: KioskDevice[] } | null;
  if (!Array.isArray(response?.devices)) throw new Error('Invalid kiosk list response.');
  return response.devices;
};
const focusStyle = { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 };

function ReadRecovery({ message, action, onRetry, actionRef }: { message: string; action?: string; onRetry?: () => void; actionRef?: Ref<HTMLButtonElement> }) {
  return <Alert severity="warning" sx={{
    '& .MuiAlert-message': { minWidth: 0, overflow: 'visible' },
    '& .MuiAlert-icon': { color: 'var(--ct-status-amber-fg)', alignSelf: 'start' },
  }}>
    <Typography variant="body2">{message}</Typography>
    {action && onRetry && <Button ref={actionRef} color="inherit" type="button" disableFocusRipple
      sx={{ mt: 0.5, ml: -1, minHeight: 44, '&.Mui-focusVisible, &:focus-visible': focusStyle }}
      onClick={onRetry}>{action}</Button>}
  </Alert>;
}

function ContractedHoursField({ minutes, readOnly, saving, onCommit }: {
  minutes: number | null; readOnly: boolean; saving: boolean; onCommit: (raw: string) => void;
}) {
  const savedDisplay = minutes == null ? '' : (minutes / 60).toFixed(2);
  const [draft, setDraft] = useState(savedDisplay);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(savedDisplay);
  }, [savedDisplay]);
  return <TextField size="small" label="Contracted h/week" value={draft} sx={{ width: 190 }}
    helperText={saving ? 'Saving contracted hours…' : undefined}
    slotProps={{ input: { readOnly: readOnly || saving }, formHelperText: { role: 'status' } }}
    onFocus={() => { editing.current = true; }}
    onChange={event => setDraft(event.target.value)}
    onBlur={event => {
      editing.current = false;
      onCommit(event.target.value);
    }} />;
}

export default function WorkforceSettingsPage() {
  const { hasCapability, user } = useAuth();
  const initialPharmacy = Number(new URLSearchParams(window.location.search).get('pharmacy_id') || '') || null;
  const [session] = useState(getSessionGeneration);
  const [sessionInvalidated, setSessionInvalidated] = useState(false);
  const identity = JSON.stringify([user?.id, session]);
  const [pharmacyDirectory, setPharmacyDirectory] = useState<{ identity: string; rows: Array<{ id: number; name: string }> }>();
  const pharmacies = !sessionInvalidated && pharmacyDirectory?.identity === identity ? pharmacyDirectory.rows : [];
  const [pharmacyId, setPharmacyId] = useState<number | null>(initialPharmacy);
  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') === 'employment' ? 2 : 0);
  const [coverageResult, setCoverageResult] = useState<CoverageResult | null>(null);
  const [coverageRevision, setCoverageRevision] = useState(0);
  const coverageHeading = useRef<HTMLHeadingElement>(null);
  const staffPanel = useRef<HTMLDivElement>(null);
  const hoursRetry = useRef<HTMLButtonElement>(null);
  const payrollRetry = useRef<HTMLButtonElement>(null);
  const focusAfterRetry = useRef<'hours' | 'payroll' | null>(null);
  const hoursWrites = useRef(new Map<string, object>());
  const [pendingHours, setPendingHours] = useState<ReadonlySet<string>>(() => new Set());
  const hoursWriteKey = (membershipId: number) => `${identity}:${pharmacyId}:${membershipId}`;
  const [revokeDevice, setRevokeDevice] = useState<KioskDevice | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [kioskMessage, setKioskMessage] = useState('');
  const [payrollSavingFor, setPayrollSavingFor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [coverageForm, setCoverageForm] = useState({ weekday: 0, start_time: '08:00', end_time: '18:00', role: 'PHARMACIST', minimum_staff: 1 });

  const canManageRoster = pharmacyId
    ? hasCapability('MANAGE_ROSTER', pharmacyId)
    : hasCapability('MANAGE_ROSTER');
  const canManageStaff = canManageRoster || (
    pharmacyId
      ? hasCapability('MANAGE_STAFF', pharmacyId)
      : hasCapability('MANAGE_STAFF')
  );
  const canManageKiosk = pharmacyId != null && canManageKioskDevices(user, pharmacyId);
  const verifiedPharmacy = !sessionInvalidated && pharmacies.some(row => row.id === pharmacyId);
  const verifiedStaffPharmacy = verifiedPharmacy && canManageStaff ? pharmacyId : null;
  const staffRead = useWorkforceSettingsRead(verifiedStaffPharmacy, identity, session, exactWorkSettings);
  const payrollRead = useWorkforceSettingsRead(verifiedStaffPharmacy, identity, session, exactPayroll);
  const kioskRead = useWorkforceSettingsRead(verifiedPharmacy && canManageKiosk ? pharmacyId : null, identity, session, loadKioskDevices);
  const staff = staffRead.result?.status === 'ready' ? staffRead.result.value : [];
  const payrollConfig = payrollRead.result?.status === 'ready' ? payrollRead.result.value : null;
  const payrollSaveScope = `${identity}:${pharmacyId}`;
  const payrollSaving = payrollSavingFor === payrollSaveScope;
  const kioskDevices = kioskRead.result?.status === 'ready' ? kioskRead.result.value : [];
  const canEditHours = canManageStaff && Boolean(payrollConfig) && staffRead.result?.status === 'ready';
  const coverageScope = JSON.stringify([user?.id, pharmacyId, coverageRevision]);
  const coverage = canManageRoster && coverageResult?.scope === coverageScope ? coverageResult : null;
  const reloadCoverage = () => setCoverageRevision(revision => revision + 1);

  useEffect(() => {
    if (!pharmacyId || !canManageRoster) return;
    let current = true;
    void listCoverageRequirements(pharmacyId).then((rows) => {
      if (current) {
        setCoverageResult(Array.isArray(rows)
          ? { scope: coverageScope, status: 'ready', rows }
          : { scope: coverageScope, status: 'failed' });
      }
    }).catch((err) => {
      if (current) {
        setCoverageResult({ scope: coverageScope, status: err instanceof ApiError && err.status === 403 ? 'restricted' : 'failed' });
      }
    });
    return () => { current = false; };
  }, [canManageRoster, coverageScope, pharmacyId]);

  useLayoutEffect(() => {
    const invalidate = () => { if (getSessionGeneration() !== session) setSessionInvalidated(true); };
    const unsubscribe = watchSession(invalidate);
    invalidate();
    return unsubscribe;
  }, [session]);

  useEffect(() => {
    if (!user || sessionInvalidated || getSessionGeneration() !== session) return;
    let current = true;
    fetchPharmaciesService({}).then((rows) => {
      if (!current || getSessionGeneration() !== session) return;
      const next = (rows || []).map(row => ({ id: Number(row.id), name: row.name || `Pharmacy #${row.id}` }));
      setPharmacyDirectory({ identity, rows: next });
      if (next.length) setPharmacyId((id) => id && next.some((row) => row.id === id) ? id : next[0].id);
    }).catch((err: unknown) => {
      if (current && getSessionGeneration() === session) setError(err instanceof Error ? err.message : 'Unable to load pharmacies.');
    });
    return () => { current = false; };
  }, [identity, session, sessionInvalidated, user?.id]);

  useEffect(() => {
    if (!canManageRoster && tab === 0) setTab(1);
    if (!canManageKiosk && tab === 3) setTab(canManageRoster ? 0 : 1);
  }, [canManageRoster, canManageKiosk, tab]);

  useEffect(() => {
    const target = focusAfterRetry.current;
    if (!target) return;
    const result = target === 'hours' ? staffRead.result : payrollRead.result;
    if (result?.status === 'loading') return;
    focusAfterRetry.current = null;
    if (result?.status === 'failed' && document.activeElement === staffPanel.current) {
      (target === 'hours' ? hoursRetry : payrollRetry).current?.focus();
    }
  }, [staffRead.result?.status, payrollRead.result?.status]);

  const saveHours = async (row: WorkforceWorkSettings, raw: string) => {
    if (!canEditHours || !staffRead.current() || !payrollRead.current()) return;
    const hours = raw.trim() === '' ? null : Number(raw);
    if (hours != null && (!Number.isFinite(hours) || hours < 0 || hours > 168)) {
      setError('Contracted hours must be between 0 and 168 per week.');
      return;
    }
    const minutes = hours == null ? null : Math.round(hours * 60);
    if (minutes === row.contracted_weekly_minutes) return;
    const writeKey = hoursWriteKey(row.membership_id);
    if (hoursWrites.current.has(writeKey)) return;
    const request = {};
    hoursWrites.current.set(writeKey, request);
    setPendingHours(previous => new Set(previous).add(writeKey));
    const current = () => staffRead.current() && payrollRead.current() && hoursWrites.current.get(writeKey) === request;
    setError('');
    try {
      // The existing POST defaults absent metadata to null/empty. Keep the values already
      // read on this membership rather than unintentionally replacing them.
      const saved = await saveWorkSettings({ membership_id: row.membership_id, contracted_weekly_minutes: minutes,
        effective_from: row.effective_from, work_pattern: row.work_pattern });
      if (!current()) return;
      if (saved?.membership_id !== row.membership_id || saved.contracted_weekly_minutes !== minutes) {
        setError('Couldn’t verify the saved contracted hours for this staff member.');
        return;
      }
      // Only refresh this row from its authoritative mutation result. A member editing
      // the next row must never lose their draft or focus when this response arrives.
      staffRead.updateReadyValue(rows => rows.map(existing => existing.membership_id === saved.membership_id
        ? { ...existing, contracted_weekly_minutes: saved.contracted_weekly_minutes,
          effective_from: saved.effective_from, work_pattern: saved.work_pattern }
        : existing));
    } catch (err: any) {
      if (current()) setError(err?.response?.data?.error || err?.message || 'Unable to save contracted hours.');
    } finally {
      if (hoursWrites.current.get(writeKey) === request) {
        hoursWrites.current.delete(writeKey);
        setPendingHours(previous => {
          const next = new Set(previous);
          next.delete(writeKey);
          return next;
        });
      }
    }
  };

  const staffReadNotice = staffRead.result?.status === 'failed' ? (
    <ReadRecovery message="Couldn’t load contracted hours for this pharmacy." action="Retry contracted hours" actionRef={hoursRetry}
      onRetry={() => { focusAfterRetry.current = 'hours'; staffPanel.current?.focus(); staffRead.reload(); }} />
  ) : staffRead.result?.status === 'unavailable' ? (
    <ReadRecovery message="Contracted hours aren’t available for this pharmacy." />
  ) : staffRead.result?.status === 'loading' ? (
    <Typography role="status" color="text.secondary">Loading contracted hours…</Typography>
  ) : null;

  const payrollReadNotice = payrollRead.result?.status === 'failed' ? (
    <ReadRecovery message="Couldn’t verify payroll settings for this pharmacy. Editing is paused." action="Retry payroll settings" actionRef={payrollRetry}
      onRetry={() => { focusAfterRetry.current = 'payroll'; staffPanel.current?.focus(); payrollRead.reload(); }} />
  ) : payrollRead.result?.status === 'unavailable' ? (
    <ReadRecovery message="Payroll settings aren’t available for this pharmacy. Editing is paused." />
  ) : payrollRead.result?.status === 'loading' ? (
    <Typography role="status" color="text.secondary">Checking payroll settings…</Typography>
  ) : null;

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <Stack spacing={2.5}>
        <Box>
          <Typography component="h1" variant="h4" fontWeight={800} color="text.primary">Workforce settings</Typography>
          <Typography color="text.secondary">Set staffing minimums, contracted hours and employment terms for each pharmacy.</Typography>
        </Box>
        <FormControl size="small" sx={{ maxWidth: 320 }}><InputLabel id="workforce-pharmacy">Pharmacy</InputLabel><Select labelId="workforce-pharmacy" value={pharmacyId ?? ''} label="Pharmacy" onChange={(e) => { setError(''); setCoverageResult(null); setCoverageOpen(false); setPharmacyId(Number(e.target.value)); }}>{pharmacies.map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}</Select></FormControl>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
        {kioskMessage && <Alert severity="success" onClose={() => setKioskMessage('')}>{kioskMessage}</Alert>}

        <Paper variant="outlined" sx={{ borderRadius: 3 }}>
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" scrollButtons="auto"><Tab label="Coverage requirements" disabled={!canManageRoster} /><Tab label="Contracted hours" disabled={!canManageStaff} /><Tab label="Employment & pay" disabled={!canManageStaff} /><Tab label="Kiosk devices" disabled={!canManageKiosk} /></Tabs>
          <Box sx={{ p: 2 }}>
            {tab === 0 && canManageRoster && (
              <Stack component="section" aria-labelledby="coverage-rules-heading" spacing={2}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1.5}>
                  <Typography component="h2" id="coverage-rules-heading" ref={coverageHeading} tabIndex={-1} variant="h6" fontWeight={750}>
                    Coverage rules
                  </Typography>
                  {coverage?.status === 'ready' && (
                    <Button variant="contained" sx={{ minHeight: 44, flexShrink: 0 }} onClick={() => setCoverageOpen(true)}>
                      Add rule
                    </Button>
                  )}
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  Set the minimum number of staff you need in each role, by day and time.
                </Typography>
                {pharmacyId == null && <Typography color="text.secondary">Select a pharmacy to see its coverage rules.</Typography>}
                {pharmacyId != null && !coverage && <Typography role="status">Loading coverage rules…</Typography>}
                {coverage?.status === 'restricted' && (
                  <Alert severity="warning">You don’t have permission to manage coverage rules for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.</Alert>
                )}
                {coverage?.status === 'failed' && (
                  <Stack spacing={1} alignItems="flex-start">
                    <Alert severity="error">Couldn’t load coverage rules for this pharmacy.</Alert>
                    <Button variant="outlined" sx={{ minHeight: 44 }} onClick={() => { coverageHeading.current?.focus(); reloadCoverage(); }}>
                      Reload coverage rules
                    </Button>
                  </Stack>
                )}
                {coverage?.status === 'ready' && (
                  <>
                    {!coverage.rows.length && (
                      <Alert severity="info">
                        No coverage rules yet. Add your first rule to start checking staffing levels against a minimum.
                      </Alert>
                    )}
                    {coverage.rows.map((row) => (
                      <Paper key={row.id} variant="outlined" sx={{ p: 1.5 }}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                          <Box flex={1}>
                            <Typography fontWeight={750}>{DAYS[row.weekday]} · {row.start_time}–{row.end_time}</Typography>
                            <Typography variant="body2" color="text.secondary">
                              {STAFF_ROLE_OPTIONS.find(option => option.value === row.role)?.label || row.role.replaceAll('_', ' ')}
                              {' · Minimum '}{row.minimum_staff}
                            </Typography>
                          </Box>
                          <Button color="error" onClick={async () => { await deleteCoverageRequirement(row.id); reloadCoverage(); }}>Delete</Button>
                        </Stack>
                      </Paper>
                    ))}
                  </>
                )}
              </Stack>
            )}
            {tab === 1 && canManageStaff && (
              <Stack ref={staffPanel} component="section" aria-label="Contracted hours" tabIndex={-1}
                sx={{ '&:focus': focusStyle }} spacing={1.5}>
                <Alert severity="info">Contracted hours are displayed for comparison in timesheets. Leave blank when unknown rather than inventing a value.</Alert>
                {staffReadNotice}
                {payrollReadNotice}
                {staffRead.result?.status === 'ready' && !staff.length && (
                  <Typography color="text.secondary">No staff to show for this pharmacy.</Typography>
                )}
                {staff.map((row) => <Paper key={`${pharmacyId}:${row.membership_id}`} variant="outlined" sx={{ p: 1.5 }}><Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}><Box flex={1}><Typography fontWeight={800}>{row.worker_name}</Typography><Typography variant="body2" color="text.secondary">{row.role} · {row.employment_type}</Typography></Box><ContractedHoursField minutes={row.contracted_weekly_minutes} readOnly={!canEditHours} saving={pendingHours.has(hoursWriteKey(row.membership_id))} onCommit={raw => { void saveHours(row, raw); }} /></Stack></Paper>)}
              </Stack>
            )}
            {tab === 2 && pharmacyId && canManageStaff && (
              <Stack ref={staffPanel} component="section" aria-label="Employment and pay" tabIndex={-1}
                sx={{ '&:focus': focusStyle }} spacing={1.5}>
                {staffReadNotice}
                {payrollReadNotice}
                {payrollConfig && !payrollConfig.use_chemisttasker_payroll && (
                  <Alert severity="info">
                    Dated employment terms are optional in timesheet-only mode. When recorded, their dates must cover new rostered work. Renew expiring terms here; existing assignments keep their agreed pay.
                  </Alert>
                )}
                {payrollConfig && staffRead.result?.status === 'ready' && <EmploymentEngagementsPanel pharmacyId={pharmacyId} staff={staff} />}
              </Stack>
            )}
            {tab === 3 && pharmacyId && canManageKiosk && (
              <Stack spacing={1.5}>
                <Alert severity="info">
                  Revoking a kiosk blocks QR and new online authorization immediately. A native terminal may drain already-signed offline evidence, but revoked-device evidence cannot silently create attendance.
                </Alert>
                {kioskRead.result?.status === 'loading' && <Typography role="status">Loading kiosk terminals…</Typography>}
                {kioskRead.result?.status === 'failed' && <Alert severity="error">Unable to load kiosk terminals.</Alert>}
                {kioskRead.result?.status === 'unavailable' && <Alert severity="warning">Kiosk terminals aren’t available for this pharmacy.</Alert>}
                {kioskRead.result?.status === 'ready' && !kioskDevices.length && <Alert severity="info">No kiosk terminals are registered for this pharmacy.</Alert>}
                {kioskDevices.map((device) => (
                  <Paper key={device.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                    <Stack spacing={1.5}>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
                        <Box flex={1}>
                          <Typography fontWeight={900} color={BRAND_COLORS.navy}>{device.device_name || 'Kiosk terminal'}</Typography>
                          <Typography variant="body2" color="text.secondary">
                            {[
                              device.platform || 'Unknown platform',
                              String(device.client_kind || '').replaceAll('_', ' '),
                              device.app_version ? `v${device.app_version}` : null,
                            ].filter(Boolean).join(' · ')}
                          </Typography>
                        </Box>
                        <Typography variant="body2" fontWeight={900} color={device.is_active ? 'success.main' : 'text.secondary'}>
                          {device.is_active ? 'Active' : 'Revoked'}
                        </Typography>
                        {device.is_active && <Button color="error" variant="outlined" onClick={() => setRevokeDevice(device)}>Revoke</Button>}
                      </Stack>
                      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
                        {[
                          ['Activated', device.activated_at ? new Date(device.activated_at).toLocaleString() : '—'],
                          ['Last seen', device.last_seen_at ? new Date(device.last_seen_at).toLocaleString() : 'Never'],
                          ['Last sync', device.last_sync_at ? new Date(device.last_sync_at).toLocaleString() : 'Never'],
                          ['Received sequence', String(device.last_contiguous_sequence || 0)],
                        ].map(([label, value]) => (
                          <Box key={label} sx={{ flex: 1, p: 1.25, borderRadius: 2, bgcolor: '#F5F8FC' }}>
                            <Typography variant="caption" color="text.secondary" fontWeight={800}>{label}</Typography>
                            <Typography variant="body2" fontWeight={800} color={BRAND_COLORS.navy}>{value}</Typography>
                          </Box>
                        ))}
                      </Stack>
                      {!device.is_active && device.revoked_at && (
                        <Alert severity="warning">
                          Revoked {new Date(device.revoked_at).toLocaleString()}. This terminal must be paired again before it can record new attendance.
                        </Alert>
                      )}
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            )}
          </Box>
        </Paper>
        {pharmacyId && payrollConfig && (
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
            <Stack spacing={1.5}>
              <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" gap={2} alignItems={{ md: 'center' }}>
                <Box>
                  <Typography fontWeight={900}>Use ChemistTasker Payroll</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Optional. Leave this off while you continue using your existing payroll system; ChemistTasker will still manage rosters, attendance and timesheets.
                  </Typography>
                </Box>
                <FormControlLabel
                  control={(
                    <Switch
                      checked={payrollConfig.use_chemisttasker_payroll}
                      disabled={payrollSaving}
                      onChange={async (_, checked) => {
                        if (!payrollRead.current()) return;
                        setPayrollSavingFor(payrollSaveScope);
                        setError('');
                        try {
                          const next = await updatePayrollConfiguration(pharmacyId, checked);
                          if (Number(next.pharmacy_id) !== pharmacyId || typeof next.use_chemisttasker_payroll !== 'boolean') {
                            throw new Error('Unable to verify the updated payroll configuration.');
                          }
                          payrollRead.replaceReadyValue(next);
                        } catch (err: any) {
                          if (payrollRead.current()) setError(err?.message || 'Unable to update payroll configuration.');
                        } finally {
                          setPayrollSavingFor(previous => previous === payrollSaveScope ? null : previous);
                        }
                      }}
                    />
                  )}
                  label={payrollConfig.use_chemisttasker_payroll ? 'Enabled' : 'Disabled'}
                />
              </Stack>
              {payrollConfig.use_chemisttasker_payroll ? (
                <Alert severity="info">
                  <strong>Before ChemistTasker processes payroll:</strong> each TFN staff member needs dated employment terms with employment type, Award classification and Award/above-award rates; part-time staff also need agreed ordinary hours. The worker must complete TFN and super fund name, USI and member number in onboarding. ABN workers continue through invoicing.
                </Alert>
              ) : (
                <Alert severity="success">
                  Timesheet-only mode: Award classifications and ChemistTasker pay rates are not required. Approved hours remain available for export/hand-off to your existing payroll process. ABN shift workers continue through invoicing.
                </Alert>
              )}
            </Stack>
          </Paper>
        )}
      </Stack>
      <Dialog open={!!revokeDevice} onClose={() => !revokeBusy && setRevokeDevice(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Revoke kiosk terminal?</DialogTitle>
        <DialogContent dividers>
          <Typography>
            {revokeDevice?.device_name || 'This kiosk'} will lose QR and attendance authorization. Already-signed offline evidence can still be drained for review so it is not lost.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={revokeBusy} onClick={() => setRevokeDevice(null)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={revokeBusy || !revokeDevice}
            onClick={async () => {
              if (!revokeDevice) return;
              setRevokeBusy(true);
              setError('');
              try {
                await attendance.revokeManagerKioskDevice(Number(revokeDevice.id));
                setKioskMessage(`${revokeDevice.device_name || 'Kiosk terminal'} was revoked.`);
                setRevokeDevice(null);
                kioskRead.reload();
              } catch (err: any) {
                setError(err?.response?.data?.error || err?.message || 'Unable to revoke kiosk.');
              } finally {
                setRevokeBusy(false);
              }
            }}
          >
            {revokeBusy ? 'Revoking…' : 'Revoke kiosk'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={coverageOpen && coverage?.status === 'ready'} onClose={() => setCoverageOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add coverage requirement</DialogTitle>
        <DialogContent dividers><Stack spacing={2} pt={0.5}>
          <FormControl><InputLabel>Day</InputLabel><Select value={coverageForm.weekday} label="Day" onChange={(e) => setCoverageForm((f) => ({ ...f, weekday: Number(e.target.value) }))}>{DAYS.map((day, index) => <MenuItem key={day} value={index}>{day}</MenuItem>)}</Select></FormControl>
          <Stack direction="row" spacing={1}><TextField type="time" label="Start" InputLabelProps={{ shrink: true }} value={coverageForm.start_time} onChange={(e) => setCoverageForm((f) => ({ ...f, start_time: e.target.value }))} fullWidth /><TextField type="time" label="End" InputLabelProps={{ shrink: true }} value={coverageForm.end_time} onChange={(e) => setCoverageForm((f) => ({ ...f, end_time: e.target.value }))} fullWidth /></Stack>
          <FormControl><InputLabel>Role</InputLabel><Select value={coverageForm.role} label="Role" onChange={(e) => setCoverageForm((f) => ({ ...f, role: String(e.target.value) }))}>{STAFF_ROLE_OPTIONS.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}</Select></FormControl>
          <TextField type="number" label="Minimum staff" value={coverageForm.minimum_staff} inputProps={{ min: 1 }} onChange={(e) => setCoverageForm((f) => ({ ...f, minimum_staff: Number(e.target.value) }))} />
        </Stack></DialogContent>
        <DialogActions><Button onClick={() => setCoverageOpen(false)}>Cancel</Button><Button variant="contained" disabled={!pharmacyId} onClick={async () => { if (!pharmacyId || coverage?.status !== 'ready') return; await createCoverageRequirement({ pharmacy_id: pharmacyId, ...coverageForm }); setCoverageOpen(false); reloadCoverage(); }}>Add rule</Button></DialogActions>
      </Dialog>
    </Container>
  );
}
