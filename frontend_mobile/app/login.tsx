import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, type TextInputInstance, View } from 'react-native';
import { GuardedModal } from '@/components/security/GuardedModal';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import { Fingerprint } from 'lucide-react-native';
import { useAuth, type User } from '../context/AuthContext';
import AuthLayout, { AuthLink, AuthNotice, AuthPrompt } from '../components/AuthLayout';
import { Button, TextField } from '@/components/ui';
import { FasterSignInSheet } from '@/features/auth/FasterSignInSheet';
import { colors, font, space, type } from '@/constants/tokens';
import { openWebPage } from '@/features/explore/webLinks';
import { sanitizeReturnTo } from '@/utils/authReturnRoute';
import { SESSION_ENDED_MESSAGE, rememberRegistrationCorrection, type TwoFactorMethod } from '@chemisttasker/shared-core';
import { nativeIdentityTransport } from '../utils/nativeIdentityTransport';
import { getOwnerSetupStatus } from '../utils/ownerSetup';
import { resolveInitialWorkspace } from '../utils/mobilePersona';
import { getExpiredPostingDestination, getSessionGeneration } from '../utils/authSession';
import {
  authenticateWithBiometrics,
  disableBiometricLogin,
  enableBiometricLogin,
  getBiometricAvailability,
  getSavedBiometricUser,
  type BiometricUser,
  type UnlockKind,
} from '../utils/biometricAuth';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    email?: string;
    reset?: string;
    verified?: string;
    referral_code?: string | string[];
    referral_event_id?: string | string[];
    referral_shift_id?: string | string[];
    returnTo?: string | string[];
    sessionEnded?: string;
  }>();

  const { expiredSession, loginWithCredentials, completeTwoFactor, loginWithStoredSession } = useAuth();
  const returnParam = Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo;
  const fromExpiredSession = params.sessionEnded === '1' || Boolean(expiredSession);
  const returnTo = sanitizeReturnTo(returnParam, fromExpiredSession ? 'session' : undefined) ?? expiredSession?.returnTo;
  const referralParams: Record<string, string> = {};
  const refCode = Array.isArray(params.referral_code) ? params.referral_code[0] : params.referral_code;
  const refEventId = Array.isArray(params.referral_event_id) ? params.referral_event_id[0] : params.referral_event_id;
  const refShiftId = Array.isArray(params.referral_shift_id) ? params.referral_shift_id[0] : params.referral_shift_id;
  if (refCode) referralParams.referral_code = refCode;
  if (refEventId) referralParams.referral_event_id = refEventId;
  if (refShiftId) referralParams.referral_shift_id = refShiftId;

  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<{ token: string; email: string; methods: TwoFactorMethod[] } | null>(null);
  const [method, setMethod] = useState<TwoFactorMethod>('email');
  const [securityCode, setSecurityCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const [codeStatus, setCodeStatus] = useState('');
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaOpen, setCaptchaOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const recaptchaSiteKey = process.env.EXPO_PUBLIC_RECAPTCHA_SITE_KEY?.trim() || '';
  const captchaHtml = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><script src="https://www.google.com/recaptcha/api.js" async defer></script></head><body><div class="g-recaptcha" data-sitekey="${recaptchaSiteKey}" data-callback="done"></div><script>function done(token){window.ReactNativeWebView.postMessage(JSON.stringify({token:token}))}</script></body></html>`;
  const [loading, setLoading] = useState(false);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [error, setError] = useState('');
  const [biometricLabel, setBiometricLabel] = useState('biometrics');
  const [biometricUser, setBiometricUser] = useState<BiometricUser | null>(null);
  const [enrollOffer, setEnrollOffer] = useState<{ account: string; kinds: UnlockKind[]; onEnable: () => void; onNotNow: () => void } | null>(null);
  const [enrollBusy, setEnrollBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const loadBiometricState = async () => {
      const [availability, savedUser] = await Promise.all([
        getBiometricAvailability(),
        getSavedBiometricUser(),
      ]);
      if (!active) return;
      setBiometricLabel(availability.label);
      setBiometricUser(availability.available ? savedUser : null);
    };
    void loadBiometricState();
    return () => {
      active = false;
    };
  }, []);

  const routeAfterLogin = async (userData: any, generation: number) => {
    const current = () => generation === getSessionGeneration();
    if (!current()) return;
    const destination = getExpiredPostingDestination(userData.id) ?? returnTo;
    if (!userData.is_mobile_verified && !userData.mobile_check_skipped) {
      router.replace({ pathname: '/mobile-verify', params: destination ? { returnTo: destination } : {} });
      return;
    }

    if (String(userData.role).toUpperCase() === 'OWNER') {
      const setup = await getOwnerSetupStatus(userData);
      if (!current()) return;
      if (setup.nextPath) { router.replace(setup.nextPath as never); return; }
    }
    if (destination) { router.replace(destination as never); return; }
    const workspaceRoute = await resolveInitialWorkspace(userData);
    if (current()) router.replace(workspaceRoute as never);
  };

  const promptForBiometricEnable = async (userData: User, generation: number) => {
    const isCurrent = () => generation === getSessionGeneration();
    if (!isCurrent()) return;
    const availability = await getBiometricAvailability();
    if (!isCurrent() || !availability.available) return;

    const userLabel = userData.email || userData.username || 'this account';
    await new Promise<void>((resolve) => {
      const finish = () => { setEnrollOffer(null); setEnrollBusy(false); resolve(); };
      setEnrollOffer({
        account: userLabel,
        kinds: availability.kinds ?? ['screenLock'],
        onNotNow: finish,
        onEnable: () => {
          void (async () => {
            if (!isCurrent()) return;
            setEnrollBusy(true);
            const passed = await authenticateWithBiometrics(availability.label);
            if (!passed || !isCurrent()) return;
            const nextBiometricUser = {
              id: userData.id ?? null,
              email: userData.email ?? null,
              name: userData.username || userData.email || null,
            };
            await enableBiometricLogin(nextBiometricUser);
            if (!isCurrent()) return;
            setBiometricLabel(availability.label);
            setBiometricUser(nextBiometricUser);
          })().catch(() => undefined).finally(finish);
        },
      });
    });
  };

  const handleLogin = async () => {
    // The keyboard's Go key can fire while a sign-in is already running.
    if (loading || biometricLoading) return;
    setError('');

    if (!challenge && (!email || !password)) {
      setError('Please enter both email and password');
      return;
    }

    if (!challenge && captchaRequired && !captchaToken) { setError('Complete the verification check first.'); return; }
    setLoading(true);
    try {
      const { user: userData, generation } = challenge
        ? await completeTwoFactor({ challenge_token: challenge.token, method, code: securityCode, remember_device: trustDevice }, challenge.email)
        : await loginWithCredentials(email, password, { ...(captchaToken ? { captcha_token: captchaToken } : {}), ...(recoveryCode ? { recovery_code: recoveryCode } : {}) });
      if (generation !== getSessionGeneration()) return;
      if (!userData.is_mobile_verified && !userData.mobile_check_skipped) {
        await routeAfterLogin(userData, generation);
        return;
      }
      await promptForBiometricEnable(userData, generation);
      await routeAfterLogin(userData, generation);
    } catch (err: any) {
      const problem = err?.payload ?? err?.response?.data;
      if (problem?.captcha_required) setCaptchaRequired(true);
      if (problem?.code === 'login_locked') { setLocked(true); setChallenge(null); setSecurityCode(''); }
      setCaptchaToken(null);
      if (problem?.code === 'two_factor_required' && typeof problem.challenge_token === 'string' && Array.isArray(problem.methods) && problem.methods.length) {
        setChallenge({ token: problem.challenge_token, email: email.toLowerCase(), methods: problem.methods });
        setMethod(problem.methods[0]); setPassword(''); setSecurityCode(''); setCodeStatus(''); return;
      }
      if (problem?.code === 'invalid_two_factor_challenge') {
        setChallenge(null); setSecurityCode(''); setError('Your sign-in code expired. Sign in again.'); return;
      }
      setError(problem?.detail || err.message || 'Sign in failed.');
      // Web parity (login.tsx): an unverified email goes to the code screen. AuthContext keeps only the
      // detail text, so match backend login_security.py's "email address is not verified" as well.
      if (/verify your email|email address is not verified/i.test(String(problem?.detail || err?.message || ''))) {
        if (problem?.correction_token) rememberRegistrationCorrection(email, problem.correction_token);
        router.push({ pathname: '/verify-otp', params: { email: email.toLowerCase(), ...referralParams, ...(returnTo ? { returnTo } : {}) } } as never);
      }
    } finally {
      setLoading(false);
    }
  };

  const sendSecurityCode = async () => {
    if (!challenge || loading) return;
    setLoading(true); setError('');
    try {
      const result = await nativeIdentityTransport.sendTwoFactorCode(challenge.token);
      setCodeStatus(`Code sent. You can request another in ${result.resend_after_seconds} seconds.`);
    } catch (err: any) { setError(err?.response?.data?.detail || err?.payload?.detail || 'Could not send a code. Please try again.'); }
    finally { setLoading(false); }
  };

  const handleBiometricLogin = async () => {
    setError('');
    setBiometricLoading(true);
    try {
      const passed = await authenticateWithBiometrics(biometricLabel);
      if (!passed) return;
      const userData = await loginWithStoredSession();
      await routeAfterLogin(userData, getSessionGeneration());
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('saved session')) {
        await disableBiometricLogin();
        setBiometricUser(null);
      }
      setError(err?.message || 'Biometric sign in failed. Please sign in with your password.');
    } finally {
      setBiometricLoading(false);
    }
  };

  const passwordRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (challenge) codeRef.current?.focus();
  }, [challenge, method]);
  const busy = loading || biometricLoading;
  const showError = error && !(fromExpiredSession && error.toLowerCase().includes('saved session'));

  return (
    <AuthLayout
      title={challenge ? "Verify it's you" : "Welcome back"}
      subtitle={challenge ? "Enter your security code to finish signing in." : "Sign in to manage shifts, people and your pharmacy work."}
      onBack={router.canGoBack() ? () => router.back() : undefined}
      backDisabled={busy}
      footer={
        <>
          {!challenge && <AuthPrompt
            text="New to ChemistTasker?"
            action={
              <AuthLink
                label="Create account"
                onPress={() =>
                  router.push(
                    (Object.keys(referralParams).length > 0 || returnTo)
                      ? ({ pathname: '/register', params: { ...referralParams, ...(returnTo ? { returnTo } : {}) } } as any)
                      : '/register',
                  )
                }
                disabled={busy}
              />
            }
          />}
          <Text style={styles.terms}>By using ChemistTasker, you agree to the</Text>
          {/* 44pt AuthLinks: inline Text links are too small to tap. */}
          <View style={styles.legalLinks}>
            <AuthLink label="Terms of Service" onPress={() => void openWebPage('/terms-of-service').catch(() => {})} disabled={busy} />
            <AuthLink label="Privacy Policy" onPress={() => void openWebPage('/privacy-policy').catch(() => {})} disabled={busy} />
          </View>
        </>
      }
    >
      {fromExpiredSession && <AuthNotice tone="info" message={SESSION_ENDED_MESSAGE} />}
      {showError ? (
        <AuthNotice tone="error" message={error} />
      ) : params.reset === '1' ? (
        <AuthNotice tone="success" message="Password updated. Sign in with your new password." />
      ) : params.verified === '1' ? (
        <AuthNotice tone="success" message="Email verified. Sign in with your password to continue." />
      ) : null}

      {!challenge && <><TextField
        label="Email"
        testID="login-email-input"
        focusedTestID="login-email-input-focused"
        value={email}
        onChangeText={(value) => setEmail(value.toLowerCase())}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
        disabled={busy}
      />

      <View style={styles.passwordBlock}>
        <TextField
          ref={passwordRef}
          label="Password"
          testID="login-password-input"
          focusedTestID="login-password-input-focused"
          value={password}
          onChangeText={setPassword}
          secure
          textContentType="password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => void handleLogin()}
          disabled={busy}
        />
        <AuthLink
          label="Forgot password?"
          onPress={() =>
            router.push(
              Object.keys(referralParams).length > 0
                ? ({ pathname: '/forgot-password', params: referralParams } as any)
                : '/forgot-password',
            )
          }
          disabled={busy}
          style={styles.forgot}
        />
      </View>


      {locked && <TextField label="Email recovery code" value={recoveryCode} onChangeText={setRecoveryCode} autoComplete="one-time-code" disabled={busy} />}
      {captchaRequired && (recaptchaSiteKey ? <AuthLink label={captchaToken ? 'Verification complete' : 'Complete verification check'} onPress={() => setCaptchaOpen(true)} disabled={busy} /> : <AuthNotice tone="error" message="The verification check is unavailable. Please try again later." />)}
      </>}
      {challenge && <>
        <Text>Confirm sign-in for {challenge.email}</Text>
        {challenge.methods.map(option => <Button key={option} selected={method === option} variant={method === option ? 'primary' : 'outlined'} label={option === 'email' ? 'Email code' : option === 'authenticator' ? 'Authenticator' : 'Backup code'} onPress={() => { setMethod(option); setSecurityCode(''); setError(''); }} disabled={busy} />)}
        {method === 'email' && <AuthLink label="Send or resend email code" onPress={() => void sendSecurityCode()} disabled={busy} />}
        {codeStatus ? <AuthNotice tone="info" message={codeStatus} /> : null}
        <TextField ref={codeRef} label={method === 'email' ? 'Email code' : method === 'authenticator' ? 'Authenticator code' : 'Backup code'} hint={method === 'email' ? 'Enter the 6-digit code we emailed you.' : method === 'authenticator' ? 'Enter the 6-digit code from your authenticator app.' : 'Enter one of your backup codes. Each code works once.'} keyboardType={method === 'backup' ? 'default' : 'number-pad'} value={securityCode} onChangeText={setSecurityCode} autoComplete="one-time-code" autoCapitalize="none" disabled={busy} />
        <AuthLink label={trustDevice ? 'Trusted device: on (30 days)' : 'Trust this device for 30 days'} onPress={() => setTrustDevice(!trustDevice)} disabled={busy} />
        <AuthLink label="Use a different account" onPress={() => { setChallenge(null); setSecurityCode(''); setError(''); setCodeStatus(''); }} disabled={busy} />
      </>}
      <Button
        label={challenge ? "Verify and sign in" : "Sign in"}
        busyLabel="Signing in"
        onPress={() => void handleLogin()}
        busy={loading}
        disabled={biometricLoading || Boolean(challenge && !securityCode.trim())}
        haptic="light"
      />

      <GuardedModal visible={captchaOpen} onRequestClose={() => setCaptchaOpen(false)} animationType="slide">
        <View style={{ flex: 1, padding: 20 }} accessibilityViewIsModal>
          <AuthLink label="Close verification" onPress={() => setCaptchaOpen(false)} />
          <WebView source={{ html: captchaHtml, baseUrl: 'https://www.chemisttasker.com.au' }} javaScriptEnabled originWhitelist={['*']} onMessage={event => {
            try { const result = JSON.parse(event.nativeEvent.data); if (typeof result.token === 'string' && result.token) { setCaptchaToken(result.token); setCaptchaOpen(false); } }
            catch { setError('Verification failed. Please try again.'); }
          }} />
        </View>
      </GuardedModal>
      {biometricUser && !challenge ? (
        <Button
          variant="outlined"
          icon={<Fingerprint />}
          label={`Sign in with ${biometricLabel}`}
          busyLabel="Checking"
          onPress={() => void handleBiometricLogin()}
          busy={biometricLoading}
          disabled={loading}
        />
      ) : null}
      <FasterSignInSheet
        open={Boolean(enrollOffer)}
        account={enrollOffer?.account ?? ''}
        kinds={enrollOffer?.kinds ?? ['screenLock']}
        busy={enrollBusy}
        onEnable={() => enrollOffer?.onEnable()}
        onNotNow={() => enrollOffer?.onNotNow()}
      />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  passwordBlock: {
    gap: space.xxs,
  },
  forgot: {
    alignSelf: 'flex-end',
  },
  terms: {
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: type.bodySmall.fontSize,
    lineHeight: type.bodySmall.lineHeight,
    textAlign: 'center',
  },
  legalLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, justifyContent: 'center' },
});
