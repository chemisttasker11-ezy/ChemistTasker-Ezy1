import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { attendance } from '@chemisttasker/shared-core';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

type NoticeState = { scope: string } & (
  { kind: 'ready'; code: string } | { kind: 'unavailable' | 'expired' | 'retry' }
);

function temporaryNoticeFailure(error: unknown) {
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
    return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return true;
}

export default function KioskNoticeCode({ kind }: { kind: 'pairing' | 'pin' }) {
  const [params] = useSearchParams();
  const { user, activePersona, activeAdminPharmacyId } = useAuth();
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pairing = kind === 'pairing';
  const authorizationIds = pairing ? params.getAll('authorization_id') : [];
  const authorizationId = authorizationIds.length === 1 && /^\d+$/.test(authorizationIds[0])
    && Number.isSafeInteger(Number(authorizationIds[0])) && Number(authorizationIds[0]) > 0
    ? authorizationIds[0]
    : undefined;
  const canRead = user?.id != null && (!pairing || authorizationId !== undefined);
  const generation = getSessionGeneration();
  const scope = JSON.stringify([kind, authorizationId, user?.id, generation, attempt]);
  const current = notice?.scope === scope ? notice : null;

  useEffect(() => {
    if (!canRead) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const isCurrent = () => active && getSessionGeneration() === generation;
    attendance.getNoticeCode(kind, authorizationId).then(data => {
      if (!isCurrent()) return;
      const remaining = Date.parse(data?.expires_at ?? '') - Date.now();
      if (typeof data?.code !== 'string' || !data.code.trim() || !Number.isFinite(remaining)) {
        setNotice({ scope, kind: 'unavailable' });
      } else if (remaining <= 0) {
        setNotice({ scope, kind: 'expired' });
      } else {
        setNotice({ scope, kind: 'ready', code: data.code });
        timer = setTimeout(() => {
          if (isCurrent()) setNotice({ scope, kind: 'expired' });
        }, remaining);
      }
    }).catch(error => {
      if (isCurrent()) setNotice({ scope, kind: temporaryNoticeFailure(error) ? 'retry' : 'unavailable' });
    });
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [kind, authorizationId, canRead, generation, scope]);

  const issue = pairing && !authorizationId ? 'unavailable'
    : current?.kind === 'ready' ? undefined : current?.kind;
  const ownerPharmacies = pairing && user?.role === 'OWNER' && activePersona !== 'admin';
  const adminHome = activePersona === 'admin' && activeAdminPharmacyId != null && activeAdminPharmacyId > 0
    ? `/dashboard/admin/${activeAdminPharmacyId}/overview` : null;
  const recovery = !pairing ? '/dashboard/attendance'
    : ownerPharmacies ? '/dashboard/owner/manage-pharmacies/my-pharmacies'
    : adminHome ?? resolveDashboardPath(user?.role);
  const recoveryLabel = !pairing ? 'Open My attendance' : ownerPharmacies ? 'Open My Pharmacies' : 'Go to my dashboard';
  const recoveryCopy = pairing
    ? 'Choose the pharmacy you want to pair and request a new code from its settings or the mobile app.'
    : 'Manage your PIN in My attendance. If you’re setting it up at a counter terminal, ask your pharmacy manager for a new verification code.';

  return (
    <Box component="main" sx={{ p: issue ? { xs: 2, sm: 4 } : 4 }}>
      <Typography variant="h5" component="h1">
        {pairing ? 'Kiosk pairing code' : 'Kiosk PIN verification code'}
      </Typography>
      {current?.kind === 'ready' ? (
        <Typography>{current.code}</Typography>
      ) : !issue ? (
        <Typography role="status">Loading code…</Typography>
      ) : (
        <Stack spacing={1.5} sx={{ mt: 1.5, maxWidth: 500 }}>
          <Typography role="status" color="text.primary">
            {issue === 'expired' ? 'This code has expired.'
              : issue === 'retry' ? 'We couldn’t check your code right now.'
              : 'This code is unavailable or has expired.'}
          </Typography>
          <Typography color="text.secondary">
            {issue === 'retry' ? 'Try opening this notice again.' : recoveryCopy}
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
            {issue === 'retry' && (
              <Button variant="contained" onClick={() => setAttempt(attempt + 1)} sx={{ minHeight: 44 }}>
                Try again
              </Button>
            )}
            <Button component={Link} to={recovery} variant={issue === 'retry' ? 'outlined' : 'contained'} sx={{ minHeight: 44 }}>
              {recoveryLabel}
            </Button>
          </Stack>
        </Stack>
      )}
    </Box>
  );
}
