import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Stack } from '@mui/material';
import { Download } from 'lucide-react';
import { workforce } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export default function PayrollExportButton({ periodId, pharmacyId, disabled }: {
  periodId: number; pharmacyId: number | null; disabled?: boolean;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scope = `${user?.id ?? 'none'}:${pharmacyId}:${periodId}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const alive = useRef(true);
  const running = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const download = async () => {
    if (running.current || disabled || !user?.id) return;
    running.current = true;
    const session = getSessionGeneration();
    const current = () => alive.current && scopeRef.current === scope && getSessionGeneration() === session;
    setBusy(true);
    setError('');
    try {
      const document = await workforce.downloadPayrollCsv(periodId);
      if (!current()) return;
      const url = URL.createObjectURL(new Blob([document.csv], { type: 'text/csv;charset=utf-8' }));
      const link = window.document.createElement('a');
      link.href = url;
      link.download = document.filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause: any) {
      if (current()) setError(cause?.message || 'Unable to download payroll time. Refresh the period and try again.');
    } finally {
      running.current = false;
      if (current()) setBusy(false);
    }
  };
  return <Stack spacing={1}>
    <Button variant="outlined" startIcon={<Download size={16} />} disabled={disabled || busy}
      onClick={() => void download()} sx={{ minHeight: 40 }}>
      {busy ? 'Preparing CSV…' : 'Download payroll CSV'}
    </Button>
    {error && <Alert severity="error">{error}</Alert>}
  </Stack>;
}
