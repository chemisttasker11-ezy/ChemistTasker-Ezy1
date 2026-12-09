import ReCAPTCHA from 'react-google-recaptcha';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link as RouterLink, useLocation } from 'react-router-dom';
import {
  Typography,
  TextField,
  Button,
  Box,
  CircularProgress,
  Alert,
  Link,
  InputAdornment,
  IconButton,
  Checkbox,
  FormControlLabel,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { API_BASE_URL } from '../constants/api';
import { browserLoginSession, browserCompleteTwoFactorLogin, browserSendTwoFactorLoginCode, rememberRegistrationCorrection, SESSION_ENDED_MESSAGE } from '@chemisttasker/shared-core';
import { hasOrganizationAccess } from '@chemisttasker/shared-core';
import { useAuth } from '../contexts/AuthContext';
import AuthLayout from '../layouts/AuthLayout';
import PublicLogoTopBar from '../components/PublicLogoTopBar';
import { resolveDashboardPath } from '../utils/dashboardPath';
import { getOwnerSetupStatus } from '../utils/ownerSetup';
import { setRobotsMeta } from '../utils/seo';
import { returnDestination, rememberDestination, finishDestination } from '../../landing_next/shared/browser-session';

const PERSONA_KEY_PREFIX = 'ct-active-persona';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const returnPath = returnDestination();
  const passwordHelp = returnPath ? `/password-reset?next=${encodeURIComponent(returnPath)}` : '/password-reset';

  useEffect(() => {
    rememberDestination(returnDestination());
    setRobotsMeta('noindex,follow');
    return () => setRobotsMeta();
  }, []);

  // All your state and logic functions are unchanged
  const [email, setEmail]       = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [challenge, setChallenge] = useState<{ challenge_token: string; methods: ('email' | 'authenticator' | 'backup')[]; email: string } | null>(null);
  const [method, setMethod] = useState<'email' | 'authenticator' | 'backup'>('email');
  const [code, setCode] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (challenge) codeRef.current?.focus();
  }, [challenge, method]);
  const [trustDevice, setTrustDevice] = useState(false);
  const [codeStatus, setCodeStatus] = useState('');
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [locked, setLocked] = useState(false);
  const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;

  const sendCode = async () => {
    if (!challenge || loading) return;
    setLoading(true); setError('');
    try {
      const sent = await browserSendTwoFactorLoginCode({ baseUrl: API_BASE_URL }, challenge.challenge_token);
      setCodeStatus(`Code sent. You can request another in ${sent.resend_after_seconds} seconds.`);
    } catch (err: any) { setError(err?.payload?.detail || 'Could not send a code. Please try again.'); }
    finally { setLoading(false); }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge && (!email || !password)) {
      setError('Please enter both email and password');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const data = challenge
        ? await browserCompleteTwoFactorLogin({ baseUrl: API_BASE_URL }, {
            challenge_token: challenge.challenge_token, method, code, remember_device: trustDevice,
          })
        : await browserLoginSession(
            { baseUrl: API_BASE_URL },
            { email: email.toLowerCase(), password, remember_me: rememberMe, ...(captchaToken ? { captcha_token: captchaToken } : {}), ...(recoveryCode ? { recovery_code: recoveryCode } : {}) },
          );
      const { access, refresh, user: userInfo } = data;
      if (!access || !userInfo) {
        throw new Error('Login response is missing the authenticated session');
      }

      // The refresh credential remains in the HttpOnly cookie for web clients.
      // Only the short-lived access token is intentionally exposed to JS memory.
      if (userInfo?.id != null) localStorage.removeItem(`${PERSONA_KEY_PREFIX}:${userInfo.id}`);
      login(access, refresh || '', userInfo, rememberMe);

      const requestedNext = returnDestination();
      if (!userInfo?.is_mobile_verified && !userInfo?.mobile_check_skipped) {
        rememberDestination(requestedNext);
        navigate('/mobile-verify');
        return;
      }

      // Keep existing verification and owner-onboarding gates before
      // honoring a public QR return path supplied via ?next=.
      if (hasOrganizationAccess(userInfo) && !['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER'].includes(userInfo.role)) {
        if (requestedNext) finishDestination(requestedNext, navigate);
        else navigate('/dashboard/organization/overview');
        return;
      }

      if (userInfo?.role === 'OWNER') {
        const ownerSetup = await getOwnerSetupStatus(userInfo);
        if (ownerSetup.nextPath) {
          navigate(ownerSetup.nextPath);
          return;
        }
      }

      if (requestedNext) finishDestination(requestedNext, navigate);
      else navigate(resolveDashboardPath(userInfo.role));
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err) {
        const status = Number((err as any).status);
        if (status >= 500) {
          setError('Service is temporarily unavailable. Please try again shortly.');
          return;
        }
        const data = (err as any)?.payload ?? (err as any)?.response?.data;
        const code = data?.code;
        if (data?.captcha_required) setCaptchaRequired(true);
        if (code === 'login_locked') { setLocked(true); setChallenge(null); setCode(''); }
        setCaptchaToken(null);
        if (code === 'two_factor_required' && typeof data.challenge_token === 'string' && Array.isArray(data.methods) && data.methods.length) {
          setChallenge({ challenge_token: data.challenge_token, methods: data.methods, email: email.toLowerCase() });
          setMethod(data.methods[0]); setCode(''); setPassword(''); setCodeStatus('');
          return;
        }
        if (code === 'invalid_two_factor_challenge') {
          setChallenge(null); setCode(''); setError('Your sign-in code expired. Sign in again.'); return;
        }
        const msg =
          data?.detail ||
          (Array.isArray(data?.email)
            ? data?.email[0]
            : data?.message) ||
          'Login failed. Please check your credentials.';
        setError(msg);

        if (
          code === "email_not_verified" ||
          (msg && msg.toLowerCase().includes("verify your email"))
        ) {
          if (data?.correction_token) rememberRegistrationCorrection(email, data.correction_token);
          navigate("/otp-verify", { state: { email: email.toLowerCase() } });
        }

      } else {
        setError('Login failed. Please check your credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PublicLogoTopBar />
      <AuthLayout title={challenge ? "Verify it's you" : "Welcome Back"}>
        {new URLSearchParams(location.search).get('sessionEnded') === '1' && (
          <Alert severity="info" sx={{ mb: 2 }}>{SESSION_ENDED_MESSAGE}</Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <form onSubmit={handleLogin}>
        {!challenge && <><TextField
          fullWidth
          margin="normal"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value.toLowerCase())}
          autoComplete="username"
        />

        <TextField
          fullWidth
          margin="normal"
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          InputProps={{
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((show) => !show)}
                  edge="end"
                >
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />

        <FormControlLabel
          control={
            <Checkbox
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              sx={{
                color: '#007f77',
                '&.Mui-checked': { color: '#007f77' },
              }}
            />
          }
          label="Keep me signed in"
          sx={{ mt: 1 }}
        />

        {locked && <TextField fullWidth margin="normal" label="Email recovery code" value={recoveryCode} onChange={e => setRecoveryCode(e.target.value)} autoComplete="one-time-code" helperText="Enter the code sent to your email, or wait until the temporary lock expires." />}
        {captchaRequired && (recaptchaSiteKey ? <ReCAPTCHA key={String(captchaToken === null)} sitekey={recaptchaSiteKey} onChange={setCaptchaToken} /> : <Alert severity="error">The verification check is unavailable. Please try again later.</Alert>)}
        </>}
        {challenge && <Box>
          <Typography>Confirm sign-in for {challenge.email}</Typography>
          {challenge.methods.map(option => <Button key={option} type="button" disabled={loading} aria-pressed={method === option} variant={method === option ? 'contained' : 'text'} onClick={() => { setMethod(option); setCode(''); setError(''); }}>{option === 'email' ? 'Email code' : option === 'authenticator' ? 'Authenticator' : 'Backup code'}</Button>)}
          {method === 'email' && <Box><Button type="button" disabled={loading} onClick={sendCode}>Send or resend email code</Button>{codeStatus && <Typography role="status">{codeStatus}</Typography>}</Box>}
          <TextField fullWidth margin="normal" inputRef={codeRef} label={method === 'email' ? 'Email code' : method === 'authenticator' ? 'Authenticator code' : 'Backup code'} helperText={method === 'email' ? 'Enter the 6-digit code we emailed you.' : method === 'authenticator' ? 'Enter the 6-digit code from your authenticator app.' : 'Enter one of your backup codes. Each code works once.'} inputProps={method === 'backup' ? undefined : { inputMode: 'numeric' }} value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" />
          <FormControlLabel control={<Checkbox checked={trustDevice} onChange={e => setTrustDevice(e.target.checked)} />} label="Trust this device for 30 days" />
          <Button type="button" disabled={loading} onClick={() => { setChallenge(null); setCode(''); setError(''); setCodeStatus(''); }}>Use a different account</Button>
        </Box>}
        <Box mt={3}>
          <Button
            fullWidth
            type="submit"
            variant="contained"
            disabled={loading || Boolean(challenge && !code.trim()) || (!challenge && captchaRequired && !captchaToken)}
            sx={{ 
              py: 1.5,
              backgroundColor: '#007f77', // Themed button color
              '&:hover': {
                  backgroundColor: '#006b64'
              }
            }}
          >
            {loading ? <CircularProgress size={24} color="inherit" /> : challenge ? 'Verify and sign in' : 'Login'}
          </Button>
        </Box>
        </form>

        {!challenge && <><Box mt={2} textAlign="center">
          <Link component={RouterLink} to={passwordHelp} color="#007f77">
            Forgot Password?
          </Link>
        </Box>

        <Typography variant="body2" mt={3} textAlign="center">
          Don&apos;t have an account?{' '}
          <Link component={RouterLink} to="/register" fontWeight="bold" color="#007f77">
            Register
          </Link>
        </Typography>

        </>}

        <Typography variant="caption" mt={2} display="block" textAlign="center" color="text.secondary">
          By using ChemistTasker, you agree to the{" "}
          <Link component={RouterLink} to="/terms-of-service" color="#007f77">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link component={RouterLink} to="/privacy-policy" color="#007f77">
            Privacy Policy
          </Link>
          .
        </Typography>
      </AuthLayout>
    </>
  );
}
