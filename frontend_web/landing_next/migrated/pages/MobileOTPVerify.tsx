import {returnDestination,finishDestination,announceSession} from '../../shared/browser-session';
import React, { useEffect, useState } from 'react';
import { canSkipOverseasMobileCheck, skipMobileOverseas } from '@chemisttasker/shared-core';
import { Link as RouterLink } from '@/public/navigation';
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
import AuthLayout from '../layouts/AuthLayout';
import { verifyBrowserMobileOtp } from '../utils/browserMobileOtp';
import { mobileRequestOtp, mobileResendOtp } from '@chemisttasker/shared-core';
import { useAuth } from '../contexts/AuthContext';

const stepPanel = {
  minWidth: 0,
  p: { xs: 1.5, sm: 2.5 },
  border: 1,
  borderColor: 'divider',
  borderRadius: 3,
  bgcolor: 'background.paper',
} as const;

function StepHeading({ number, id, title }: { number: number; id: string; title: string }) {
  return (
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
      <Box aria-hidden="true" sx={{
        width: 28, height: 28, flex: '0 0 28px', display: 'grid', placeItems: 'center',
        borderRadius: '50%', bgcolor: '#EEE6FA', color: '#43208A', fontWeight: 700,
      }}>
        {number}
      </Box>
      <Typography component="h2" variant="h6" id={id} sx={{ fontSize: '1.125rem', color: 'text.primary' }}>
        {title}
      </Typography>
    </Stack>
  );
}

export default function MobileOTPVerify() {
  const { user, setUser, login } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName]   = useState('');
  const [username, setUsername]   = useState('');
  const [mobile, setMobile]   = useState('');
  const [otp, setOtp]         = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus]   = useState('');
  const [error, setError]     = useState('');
  const [identityLocked, setIdentityLocked] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [feedbackStep, setFeedbackStep] = useState<'details' | 'code' | 'overseas'>('details');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!user) return;
    setFirstName(user.first_name || user.firstName || '');
    setLastName(user.last_name || user.lastName || '');
    setUsername(user.username || '');
    setMobile(user.mobile_number || '');
  }, [user]);

  const extractError = (err: unknown, fallback: string) => {
    const anyErr = err as any;
    const data = anyErr?.response?.data ?? anyErr?.payload;
    if (typeof data?.detail === 'string' && data.detail) return data.detail;
    if (typeof data?.error === 'string' && data.error) return data.error;
    if (data && typeof data === 'object') {
      const firstValue = Object.values(data)[0];
      if (Array.isArray(firstValue) && typeof firstValue[0] === 'string') return firstValue[0];
      if (typeof firstValue === 'string') return firstValue;
    }
    return fallback;
  };

  const requestCode = async () => {
    setFeedbackStep('details');
    setError('');
    setStatus('');
    setLoading(true);
    try {
      const sent: any = await mobileRequestOtp({
        first_name: firstName,
        last_name: lastName,
        username,
        mobile_number: mobile,
      });
      if (sent?.debug_otp) setOtp(sent.debug_otp);
      setStatus(sent?.debug_otp ? `Test mode: no SMS sent. Your code is ${sent.debug_otp}.` : 'We sent a code to your mobile.');
      setResendCooldown(30);
    } catch (err) {
      setError(extractError(err, 'Failed to send code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackStep('code');
    setError('');
    setStatus('');
    setLoading(true);
    try {
      const data = await verifyBrowserMobileOtp(otp);
      if (data?.access && data?.refresh && data?.user && typeof login === 'function') {
        login(data.access, data.refresh, data.user);
      }
      announceSession('login');
      setIdentityLocked(true);
      setUser((prev) =>
        prev
          ? {
              ...prev,
              first_name: firstName,
              last_name: lastName,
              username,
              mobile_number: mobile,
              is_mobile_verified: true,
            }
          : data?.user || prev
      );
      setStatus('Mobile verified! Redirecting...');
      setTimeout(() => finishDestination(returnDestination()||'/dashboard'), 800);
    } catch (err) {
      setError(extractError(err, 'Verification failed.'));
    } finally {
      setLoading(false);
    }
  };

  const canSkipOverseas = canSkipOverseasMobileCheck(user);
  // Overseas newcomers without an Australian mobile: keep the legal name, skip the code, verify with photo ID instead.
  const handleSkipOverseas = async () => {
    setFeedbackStep('overseas');
    setError('');
    setStatus('');
    setLoading(true);
    try {
      // Same authenticated shared-core operation as Expo; the current user is present when this action is visible.
      await skipMobileOverseas({ first_name: firstName, last_name: lastName, username });
      setUser((prev) => (prev ? { ...prev, first_name: firstName, last_name: lastName, username, mobile_check_skipped: true } : prev));
      setStatus('Done. Next, upload photo ID to verify your profile.');
      setTimeout(() => window.location.assign('/dashboard/explorer/onboarding?step=identity'), 800);
    } catch (err) {
      setError(extractError(err, 'Could not skip the mobile check.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setFeedbackStep('code');
    setError('');
    setStatus('');
    setLoading(true);
    try {
      const resent: any = await mobileResendOtp({});
      if (resent?.debug_otp) setOtp(resent.debug_otp);
      setStatus(resent?.debug_otp ? `Test mode: no SMS sent. Your code is ${resent.debug_otp}.` : 'A new code has been sent to your mobile.');
      setResendCooldown(30);
    } catch (err) {
      setError(extractError(err, 'Could not resend code.'));
    } finally {
      setLoading(false);
    }
  };

  const feedback = error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>
    : status ? <Alert severity="success" role="status" sx={{ mt: 2 }}>{status}</Alert> : null;

  return (
      <AuthLayout title="Verify your mobile">
        <Typography variant="body1" sx={{ color: '#243451', lineHeight: 1.55, mb: 3 }}>
          Tell us which number to use, then enter the code we send to confirm it.
        </Typography>

        <form onSubmit={handleVerify}>
          <Stack spacing={2.5}>
            <Box component="section" aria-labelledby="mobile-details-title" sx={stepPanel}>
              <StepHeading number={1} id="mobile-details-title" title="Your mobile details" />
              <Box sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
                gap: 1.5,
              }}>
                <TextField
                  fullWidth
                  label="First Legal Name"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                  disabled={loading || identityLocked}
                />
                <TextField
                  fullWidth
                  label="Last Legal Name"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                  disabled={loading || identityLocked}
                />
                <TextField
                  fullWidth
                  label="Username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  disabled={loading || identityLocked}
                />
                <TextField
                  fullWidth
                  label="Mobile Number"
                  type="tel"
                  autoComplete="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="e.g., 041x xxx xxx"
                  required
                  disabled={loading || identityLocked}
                />
              </Box>
              {feedbackStep === 'details' && feedback}
              <Button
                type="button"
                onClick={requestCode}
                variant="outlined"
                disabled={loading || !mobile || !firstName || !lastName || !username}
                sx={{ mt: 2, minHeight: 44, borderColor: '#421CAD', color: '#421CAD', width: { xs: '100%', sm: 'auto' } }}
              >
                {loading ? <CircularProgress size={22} /> : 'Send Code'}
              </Button>
            </Box>

            <Box component="section" aria-labelledby="mobile-code-title" sx={{ ...stepPanel, borderColor: '#DCCFEF', bgcolor: '#FAF7FF' }}>
              <StepHeading number={2} id="mobile-code-title" title="Confirm your number" />
              <TextField
                fullWidth
                label="Verification code"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                autoComplete="one-time-code"
                inputProps={{ inputMode: 'numeric' }}
                required
                sx={{ bgcolor: '#fff' }}
              />
              {feedbackStep === 'code' && feedback}
              <Box sx={{ mt: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <Button
                  type="submit"
                  variant="contained"
                  disabled={loading}
                  sx={{ minHeight: 44, flex: '1 1 150px' }}
                >
                  {loading ? <CircularProgress size={24} color="inherit" /> : 'Verify mobile'}
                </Button>
                <Button
                  type="button"
                  onClick={handleResend}
                  disabled={loading || resendCooldown > 0}
                  sx={{ minHeight: 44, flex: { xs: '1 1 140px', sm: '0 1 auto' }, overflowWrap: 'anywhere' }}
                >
                  {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend code'}
                </Button>
              </Box>
            </Box>
          </Stack>
        </form>

        {canSkipOverseas && (
          <Box sx={{ mt: 3, p: 2, borderRadius: 3, border: '1px solid rgba(148,163,184,0.35)' }}>
            <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Joining from overseas?</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              No Australian mobile yet? Fill in your legal name and username above, then skip this step. You will verify with photo ID instead, and your profile shows an Overseas label.
            </Typography>
            {feedbackStep === 'overseas' && <Box sx={{ mb: 1.5 }}>{feedback}</Box>}
            <Button fullWidth variant="outlined" onClick={handleSkipOverseas} disabled={loading || !firstName || !lastName || !username}>
              Skip and verify with photo ID
            </Button>
          </Box>
        )}

        <Typography variant="body2" mt={3} textAlign="center">
          Back to{' '}
          <Link component={RouterLink} to="/login" fontWeight="bold" color="#421CAD">
            Login
          </Link>
        </Typography>
      </AuthLayout>
  );
}
