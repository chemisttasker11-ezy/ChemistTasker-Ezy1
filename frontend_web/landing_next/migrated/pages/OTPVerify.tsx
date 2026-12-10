import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, Link as RouterLink, useLocation } from '@/public/navigation';
import { authStepHref } from '@/public/auth-continuation';
import {
  TextField,
  Button,
  Box,
  CircularProgress,
  Alert,
  Link,
  Typography,
  Stack,
} from '@mui/material';
import { API_BASE_URL } from '../constants/api';
import { browserVerifyEmailOtp, browserResendEmailOtp, browserCorrectRegistrationEmail, getRegistrationCorrection, rememberRegistrationCorrection, clearRegistrationCorrection } from '@chemisttasker/shared-core';
import AuthLayout from '../layouts/AuthLayout'; // Import the new layout

export default function OTPVerify() {
  const navigate = useNavigate();
  const location = useLocation();
  const loginHref = authStepHref('/login', location.search);
  const emailFromState = location.state?.email || '';
  const [email, setEmail] = useState(emailFromState);
  const emailInput = useRef<HTMLInputElement>(null);
  const active = useRef(false);
  const verificationPending = useRef(false);
  const verificationComplete = useRef(false);
  const signInTimer = useRef<number | undefined>(undefined);
  const [resendEmailError, setResendEmailError] = useState('');
  const [otp, setOtp] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [correcting, setCorrecting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [verified, setVerified] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<React.ReactNode>('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (signInTimer.current !== undefined) window.clearTimeout(signInTimer.current);
    };
  }, []);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || verificationPending.current || verificationComplete.current) return;
    verificationPending.current = true;
    setError('');
    setStatus('');
    setLoading(true);
    try {
      await browserVerifyEmailOtp({ baseUrl: API_BASE_URL }, email, otp);
      clearRegistrationCorrection();
      if (!active.current) return;
      verificationComplete.current = true;
      setVerified(true);
      setStatus('Verification successful! Redirecting...');
      signInTimer.current = window.setTimeout(() => navigate(loginHref, { replace: true, state: { email } }), 800);

    } catch (err) {
      const failure = err as { status?: number; payload?: { detail?: string } } | null;
      if (!failure?.status || failure.status >= 500) {
        // A lost reply does not prove the code was wrong or unused.
        setError(<>We couldn’t confirm your email. Try again, or{' '}
          <Link component={RouterLink} to={loginHref} color="inherit" underline="always" fontWeight={700}>sign in</Link>
          {' '}if you’ve already verified it.</>);
      } else {
        setError(failure.payload?.detail || 'Verification failed. Please check your code.');
      }
    } finally {
      verificationPending.current = false;
      setLoading(false);
    }
  };

  const handleCorrection = async () => {
    const token = getRegistrationCorrection(email);
    if (loading || verificationPending.current || verificationComplete.current || !token || !newEmail.trim()) return;
    setLoading(true); setError(''); setStatus('');
    try {
      const result = await browserCorrectRegistrationEmail({ baseUrl: API_BASE_URL }, email, newEmail.trim(), token);
      rememberRegistrationCorrection(result.email, token);
      setEmail(result.email); setNewEmail(''); setOtp(''); setCorrecting(false);
      setStatus('A new code has been sent to the corrected email address.');
    } catch (err: any) {
      setError((Array.isArray(err?.payload?.new_email) ? err.payload.new_email[0] : err?.payload?.new_email) || err?.payload?.detail || 'Could not change email. Please try again.');
    } finally { setLoading(false); }
  };

  const handleResend = async () => {
    if (loading || verificationPending.current || verificationComplete.current || resendCooldown > 0) return;
    setError('');
    setStatus('');
    const input = emailInput.current;
    if (!input || !input.validity.valid) {
      setResendEmailError(input?.validity.typeMismatch
        ? 'Enter a valid email address.'
        : 'Enter the email address you used to sign up.');
      input?.focus();
      return;
    }
    setResendEmailError('');
    setLoading(true);
    try {
      await browserResendEmailOtp({ baseUrl: API_BASE_URL }, email);
      setStatus('If this email still needs verification, look for a new code in your inbox or junk folder.');
      setResendCooldown(30);
    } catch (err) {
      setError('We couldn’t request another code. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  return (
      <AuthLayout title="Verify your email">
        <Box sx={{ mb: 2.5 }}>
          <Typography variant="body1" sx={{ color: '#243451', lineHeight: 1.55 }}>
            Enter the verification code from your inbox to continue. If you don’t have a code, you can request another below.
          </Typography>
        </Box>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {status && <Alert severity="success" role="status" sx={{ mb: 2 }}>{status}</Alert>}
        <form onSubmit={handleVerify}>
          <Stack spacing={1.5}>
            <TextField
              fullWidth
              margin="normal"
              label="Email"
              type="email"
              value={email}
              onChange={e => { setEmail(e.target.value); setResendEmailError(''); setStatus(''); }}
              inputRef={emailInput}
              required
              autoComplete="email"
              error={Boolean(resendEmailError)}
              helperText={resendEmailError || 'Use the email address you signed up with.'}
              slotProps={{ formHelperText: { role: resendEmailError ? 'alert' : undefined } }}
            />
            <TextField fullWidth margin="normal" label="Verification code" value={otp} onChange={e => setOtp(e.target.value)} required autoComplete="one-time-code" inputProps={{ inputMode: 'numeric' }} />
          </Stack>
          <Box mt={3}>
            <Button fullWidth type="submit" variant="contained" disabled={loading || verified} sx={{ py: 1.5 }}>
              {loading ? <CircularProgress size={24} color="inherit" /> : 'Verify'}
            </Button>
          </Box>
        </form>
        <Box mt={2} textAlign="center">
          <Button type="button" variant="outlined" onClick={handleResend} disabled={loading || verified || resendCooldown > 0} sx={{ minHeight: 44 }}>
            {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend code'}
          </Button>
        </Box>
        {getRegistrationCorrection(email) && (
          <Box mt={2}>
            {!correcting ? <Button onClick={() => setCorrecting(true)} disabled={loading}>Change email address</Button> : <>
              <TextField fullWidth label="Correct email address" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} disabled={loading} />
              <Button onClick={handleCorrection} disabled={loading || !newEmail.trim()}>Send code to corrected email</Button>
              <Button onClick={() => setCorrecting(false)} disabled={loading}>Cancel</Button>
            </>}
          </Box>
        )}
        <Typography variant="body2" mt={3} textAlign="center">
          Back to{' '}
          <Link component={RouterLink} to={loginHref} fontWeight="bold" color="#421CAD">
            Login
          </Link>
        </Typography>
      </AuthLayout>
  );
}
