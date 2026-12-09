'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { ApiError, browserCheckPasswordResetLink } from '@chemisttasker/shared-core';

type Pair = { uid: string; token: string };
type Status = 'checking' | 'ready' | 'invalid' | 'unavailable' | 'throttled';
type Check = { pair: Pair; status: Status };

/** A check never authorises a write: Django checks the same link again on submit. */
export function PasswordResetLinkGate({ uid, token, baseUrl, children }: {
  uid?: string;
  token?: string;
  baseUrl: string;
  children: (pair: Pair, linkNoLongerValid: () => void) => ReactNode;
}) {
  const pair = useMemo(() => uid && token && uid.length <= 128 && token.length <= 256 ? { uid, token } : null, [uid, token, baseUrl]);
  const [check, setCheck] = useState<Check | null>(null);
  const [attempt, setAttempt] = useState(0);
  const status = !pair ? 'invalid' : check?.pair === pair ? check.status : 'checking';
  const message = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pair) return;
    const request = new AbortController();
    let current = true;
    const timeout = setTimeout(() => request.abort(), 12_000);
    void browserCheckPasswordResetLink({ baseUrl }, pair, request.signal).then(
      (valid) => { if (current) setCheck({ pair, status: valid ? 'ready' : 'invalid' }); },
      (error: unknown) => {
        if (current) setCheck({ pair, status: error instanceof ApiError && error.status === 429 ? 'throttled' : 'unavailable' });
      },
    ).finally(() => clearTimeout(timeout));
    return () => { current = false; clearTimeout(timeout); request.abort(); };
  }, [pair, baseUrl, attempt]);

  useEffect(() => {
    if (status === 'invalid' || status === 'unavailable' || status === 'throttled') message.current?.focus();
  }, [status]);

  if (pair && status === 'ready') return children(pair, () => {
    setCheck(current => current?.pair === pair ? { pair, status: 'invalid' } : current);
  });
  if (status === 'checking') return <Typography role="status">Checking your link…</Typography>;
  if (status === 'unavailable' || status === 'throttled') return (
    <Stack spacing={2} ref={message} tabIndex={-1}>
      <Alert severity="warning">
        {status === 'throttled' ? 'Too many link checks. Wait a moment, then try again.' : 'We couldn’t check this link right now.'}
      </Alert>
      <Button variant="contained" sx={{ minHeight: 44 }} onClick={() => {
        if (!pair) return;
        setCheck({ pair, status: 'checking' });
        setAttempt(value => value + 1);
      }}>
        Try again
      </Button>
    </Stack>
  );
  return (
    <Stack spacing={2} ref={message} tabIndex={-1}>
      <Alert severity="warning">This link is no longer available.</Alert>
      <Typography color="text.secondary">
        If you were invited to join, ask the person who invited you for a fresh invitation.
      </Typography>
      <Button variant="contained" href="/password-reset" referrerPolicy="no-referrer" sx={{ minHeight: 44 }}>
        Request a new reset link
      </Button>
    </Stack>
  );
}

export function passwordResetLinkRejected(error: unknown): boolean {
  // Vite may resolve its caller's SDK and this shared component's SDK from
  // separate installed copies. Use only the existing typed response shape.
  if (!error || typeof error !== 'object' || !('status' in error) || error.status !== 400 || !('payload' in error)) return false;
  const payload = error.payload;
  const detail = payload && typeof payload === 'object' && 'detail' in payload ? payload.detail : undefined;
  return detail === 'Invalid link.' || detail === 'Invalid or expired token.';
}
