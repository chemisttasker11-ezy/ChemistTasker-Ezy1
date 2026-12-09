import ReCAPTCHA from 'react-google-recaptcha';
import {useSession} from '../../shared/session-provider';
import {returnDestination, rememberDestination, finishDestination, announceSession} from '../../shared/browser-session';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link as RouterLink, useLocation } from '@/public/navigation';
import { authStepHref } from '@/public/auth-continuation';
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
import { ORG_ROLES } from '../constants/roles';
import { useAuth } from '../contexts/AuthContext';
import AuthLayout from '../layouts/AuthLayout';
import PublicLogoTopBar from '../components/PublicLogoTopBar';
import { resolveUserHomePath } from '../utils/dashboardPath';
import { getOwnerSetupStatus } from '../utils/ownerSetup';
import { setRobotsMeta } from '../utils/seo';

const PERSONA_KEY_PREFIX = 'ct-active-persona';
const REDIRECT_KEY = 'ct:last-login-redirect';
const REDIRECT_WINDOW_MS = 3000;

// A successful credential submission announces a session change that remounts
// this page. Keep its routing decision owned across that remount, not in a ref.
let routingCredentialSignIn = false;
let lastLoginRedirect = 0;

function markLoginRedirect() {
  lastLoginRedirect = Date.now();
  try { sessionStorage.setItem(REDIRECT_KEY, String(lastLoginRedirect)); } catch { /* The local guard still applies. */ }
}

function loginRedirectIsRecent() {
  let lastBounce = lastLoginRedirect;
  try { lastBounce = Math.max(lastBounce, Number(sessionStorage.getItem(REDIRECT_KEY)) || 0); } catch { /* Storage may be unavailable. */ }
  return lastBounce > 0 && Date.now() - lastBounce < REDIRECT_WINDOW_MS;
}

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const session = useSession();
  useEffect(() => {
    // A credential request still being routed owns its own verification and
    // setup gates; this observer handles only an otherwise warm session.
    if (routingCredentialSignIn) return;
    const target = returnDestination();
    if (session.status === 'authenticated') {
      // A browser-session handoff must not bypass a pending mobile check,
      // even if another route redirected shortly before this page opened.
      const verifiedUser = session.user as {is_mobile_verified?: boolean; mobile_check_skipped?: boolean} | null;
      if (verifiedUser?.is_mobile_verified === false && !verifiedUser.mobile_check_skipped) {
        if (target) rememberDestination(target);
        navigate('/mobile-verify');
        return;
      }
      // A remount must not cancel the first document navigation.
      if (loginRedirectIsRecent()) return;
      markLoginRedirect();
      finishDestination(target || '/dashboard');
      return;
    }
    // The observer also remounts Login in its loading state. Do not re-create
    // a destination that the credential path has already consumed.
    if (target && !loginRedirectIsRecent()) rememberDestination(target);
  }, [session.status]);

  useEffect(() => {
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
  const recaptchaSiteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY as string | undefined;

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

    if (routingCredentialSignIn) return;
    routingCredentialSignIn = true;
    setLoading(true);
    setError('');

    const resume = (path: string) => {
      markLoginRedirect();
      navigate(path);
    };
    const finish = (path: string) => {
      markLoginRedirect();
      finishDestination(path);
    };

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
      login(access, refresh || '', userInfo, rememberMe);
      announceSession('login');

      // Verify identity before resuming an externally supplied return path.
      // returnDestination invokes browser-session.safeNext (same-origin paths only).
      const destination = returnDestination();
      if (!userInfo?.is_mobile_verified && !userInfo?.mobile_check_skipped) {
        if (destination) rememberDestination(destination);
        resume('/mobile-verify');
        return;
      }
      // Preserve the existing owner setup gate before following its public QR.
      if (destination && userInfo.role !== 'OWNER') {
        rememberDestination(destination);
        finish(destination);
        return;
      }

      const isOrgMember = Array.isArray(userInfo?.memberships)
        ? userInfo.memberships.some((m: any) => {
            const membershipRole = String(m?.role || '').toUpperCase();
            return ORG_ROLES.includes(membershipRole as any);
          })
        : false;

      if (userInfo?.role === 'OWNER') {
        const ownerSetup = await getOwnerSetupStatus(userInfo);
        if (ownerSetup.nextPath) {
          resume(ownerSetup.nextPath);
          return;
        }
      }
      if (destination) {
        rememberDestination(destination);
        finish(destination);
        return;
      }
      if (isOrgMember || ORG_ROLES.includes(String(userInfo?.role || '').toUpperCase() as any)) {
        resume('/dashboard/organization/overview');
        return;
      }

      const personaKey =
        typeof userInfo?.id === 'number'
          ? `${PERSONA_KEY_PREFIX}:${userInfo.id}`
          : PERSONA_KEY_PREFIX;
      const storedPersona = personaKey ? localStorage.getItem(personaKey) : null;
      const adminAssignments = Array.isArray(userInfo?.admin_assignments)
        ? userInfo.admin_assignments
        : [];

      const findAssignmentById = (assignmentId: number) =>
        adminAssignments.find((assignment: any) => assignment?.id === assignmentId);

      let redirectPath: string | null = null;

      if (storedPersona?.startsWith('ADMIN:')) {
        const storedId = Number(storedPersona.split(':')[1]);
        const matchedAssignment = Number.isFinite(storedId) ? findAssignmentById(storedId) : null;
        const fallbackAssignment = adminAssignments.find(
          (assignment: any) => typeof assignment?.pharmacy_id === 'number'
        );
        const targetAssignment = matchedAssignment ?? fallbackAssignment ?? null;

        if (targetAssignment?.pharmacy_id != null) {
          redirectPath = `/dashboard/admin/${targetAssignment.pharmacy_id}/overview`;
        } else if (personaKey) {
          localStorage.removeItem(personaKey);
        }
      } else if (storedPersona?.startsWith('ROLE:')) {
        const storedRole = storedPersona.split(':')[1];
        if (storedRole === 'PHARMACIST' && userInfo.role === 'PHARMACIST') {
          redirectPath = '/dashboard/pharmacist/overview';
        } else if (storedRole === 'OTHER_STAFF' && userInfo.role === 'OTHER_STAFF') {
          redirectPath = '/dashboard/otherstaff/overview';
        } else if (storedRole === 'OWNER' && userInfo.role === 'OWNER') {
          redirectPath = '/dashboard/owner/overview';
        } else if (personaKey) {
          localStorage.removeItem(personaKey);
        }
      }

      if (!redirectPath) {
        redirectPath = resolveUserHomePath(userInfo);
      }

      resume(redirectPath);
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
          navigate(authStepHref("/otp-verify", location.search), { state: { email: email.toLowerCase() } });
        }

      } else {
        setError('Login failed. Please check your credentials.');
      }
    } finally {
      routingCredentialSignIn = false;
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
                color: '#5222B8',
                '&.Mui-checked': { color: '#5222B8' },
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
              backgroundColor: '#5222B8', // Themed button color
              '&:hover': {
                  backgroundColor: '#00877d'
              }
            }}
          >
            {loading ? <CircularProgress size={24} color="inherit" /> : challenge ? 'Verify and sign in' : 'Login'}
          </Button>
        </Box>
        </form>

        {!challenge && <><Box mt={2} textAlign="center">
          <Link component={RouterLink} to={authStepHref("/password-reset", location.search)} color="#5222B8">
            Forgot Password?
          </Link>
        </Box>

        <Typography variant="body2" mt={3} textAlign="center">
          Don&apos;t have an account?{' '}
          <Link component={RouterLink} to={authStepHref("/register", location.search)} fontWeight="bold" color="#5222B8">
            Register
          </Link>
        </Typography>

        </>}

        <Typography variant="caption" mt={2} display="block" textAlign="center" color="text.secondary">
          By using ChemistTasker, you agree to the{" "}
          <Link component={RouterLink} to="/terms-of-service" color="#5222B8">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link component={RouterLink} to="/privacy-policy" color="#5222B8">
            Privacy Policy
          </Link>
          .
        </Typography>
      </AuthLayout>
    </>
  );
}
