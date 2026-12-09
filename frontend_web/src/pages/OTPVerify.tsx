import React, { useState } from 'react';
import { useNavigate, Link as RouterLink, useLocation } from 'react-router-dom';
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
import PublicLogoTopBar from '../components/PublicLogoTopBar';
import { loginHref, returnDestination } from '../../landing_next/shared/browser-session';

export default function OTPVerify() {
  const navigate = useNavigate();
  const location = useLocation();
  const signInPath = loginHref(returnDestination() ?? '');
  // --- All logic is unchanged ---
  const emailFromState = location.state?.email || '';
  const [email, setEmail] = useState(emailFromState);
  const [otp, setOtp] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [correcting, setCorrecting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatus('');
    setLoading(true);
    try {
      await browserVerifyEmailOtp({ baseUrl: API_BASE_URL }, email, otp);
      clearRegistrationCorrection();
      setStatus('Verification successful! Redirecting...');
      setTimeout(() => navigate(signInPath, { state: { email } }), 800);

    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err) {
        setError((err as any)?.payload?.detail || 'Verification failed. Please check your code.');
      } else {
        setError('An unexpected error occurred. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCorrection = async () => {
    const token = getRegistrationCorrection(email);
    if (!token || !newEmail.trim()) return;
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
    setError('');
    setStatus('');
    setLoading(true);
    try {
      await browserResendEmailOtp({ baseUrl: API_BASE_URL }, email);
      setStatus('A new code has been sent to your email.');
    } catch (err) {
      setError('Could not resend code. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PublicLogoTopBar />
      <AuthLayout title="Email Verification">
        <Box
          sx={{
            mb: 3,
            p: 2.25,
            borderRadius: 3,
            background: 'linear-gradient(135deg, rgba(0,169,157,0.12), rgba(15,23,42,0.04))',
            border: '1px solid rgba(148,163,184,0.22)',
          }}
        >
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 0.5 }}>
            Confirm your email
          </Typography>
          <Typography variant="body2" color="text.secondary">
            This is the email verification step. We ask for it after registration, or when you try to log in before your email has been verified. Enter the code sent to your inbox to activate email login for this account.
          </Typography>
        </Box>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {status && <Alert severity="success" sx={{ mb: 2 }}>{status}</Alert>}
        <form onSubmit={handleVerify}>
          <Stack spacing={1.5}>
            <TextField fullWidth margin="normal" label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            <TextField fullWidth margin="normal" label="Enter OTP Code" value={otp} onChange={e => setOtp(e.target.value)} required />
          </Stack>
          <Box mt={3}>
            <Button fullWidth type="submit" variant="contained" disabled={loading} sx={{ py: 1.5, backgroundColor: '#00a99d', '&:hover': {backgroundColor: '#00877d'} }}>
              {loading ? <CircularProgress size={24} color="inherit" /> : 'Verify'}
            </Button>
          </Box>
        </form>
        <Box mt={2} textAlign="center">
          <Link component="button" onClick={handleResend} disabled={loading} color="#00a99d">
            Resend Code
          </Link>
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
          <Link component={RouterLink} to={signInPath} fontWeight="bold" color="#00a99d">
            Login
          </Link>
        </Typography>
      </AuthLayout>
    </>
  );
}
