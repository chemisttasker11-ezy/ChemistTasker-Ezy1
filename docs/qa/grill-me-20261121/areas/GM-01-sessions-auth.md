# GM-01 — Sessions / Auth — Full Grill Documentation

> **Corrections against current code (21 Nov 2026 review).** 13 claims checked at `main` `8ccf8f77` and `pr257` `21add924`; 8 hold, 5 below need the correction shown. Where a question below says otherwise, this table wins. Full evidence: [`../followup/claim-check-2026-11-21.md`](../followup/claim-check-2026-11-21.md).

| Where | Claim in this file | Verdict | Correct statement | Evidence |
|---|---|---|---|---|
| Q07 | “original `exp` … never extends” | WRONG | Preservation of the original refresh expiry applies specifically to remembered sessions. Do not describe every refresh-token rotation as having a fixed original expiry. | `main:backend/users/serializers.py:539`; `pr257:backend/users/serializers.py:542` |
| Q09, Vite | “login never reads `?next=`” | STALE | Deployed main routes by role. pr257 honours a safe `next` destination after verification and owner-setup checks. | `main:frontend_web/src/pages/login.tsx:90`; `pr257:frontend_web/src/pages/login.tsx:81`; `pr257:frontend_web/src/pages/login.tsx:95` |
| Q09, Expo | “no return-to concept” | WRONG | Expo preserves selected internal destinations through sign-in. Its allow-list covers membership applications, admin invitations and Explore routes, rather than arbitrary protected pages. | `pr257:frontend_mobile/app/login.tsx:84`; `pr257:frontend_mobile/app/_layout.tsx:518`; `pr257:frontend_mobile/utils/authReturnRoute.ts:14` |
| Q13 | “reset link … valid until you change your password again” | WRONG | Reset links are checked with Django’s expiring password-reset token generator. Remove the claim that they have no expiry. | `main:backend/users/api_passwords.py:58`; `pr257:backend/users/api_passwords.py:58` |
| Q19 | “cannot be on in production via the default” | UNVERIFIABLE for production | Code restricts OTP display using the flag and `APP_ENV`, whose fallback is `local`. Confirm deployed environment values before claiming production cannot display codes. | `main:backend/core/settings.py:656`; `pr257:backend/core/settings.py:660` |

**Area:** GM-01 Sessions/auth (Issue #250, area 1 of 26)
**Method:** Issue #250 interview rules + PR #184 format; Web (Vite + Next) and Expo traced together in every question, side by side, including parity gaps.
**Status:** TRACED + VALIDATED. Decision status per question in Part C. Owner answers recorded 24 Nov 2026 (Grill Me); Q16 and Q17 are asked in GM-18. No code changed in this phase — documentation and decisions only.

## Web and Expo today, side by side (pr257 `21add924`)

Source for both web and Expo is `origin/agent/pr257-int` `21add924` (what merges to main). Read-only code check by agy, 21 Nov 2026; every cited file:line was checked to exist at that commit. "Parity question" = a choice for the owner, asked in this area's rounds. "Possible defect (to verify)" = drift that looks unintended; it is confirmed in code before it goes to the engineering backlog, never asked as a question. The Platforms table says which platforms each question applies to.

| Flow | Web (Vite + Next) | Expo | Same? | If different |
|---|---|---|---|---|
| Sign up (create account) | Visitor submits registration form with role selection and reCAPTCHA (`frontend_web/src/pages/register.tsx:96`). | Visitor submits registration with role picker and captcha verification (`frontend_mobile/app/register.tsx:241`). | Yes | — |
| Verify email OTP | User inputs 6-digit email code sent upon registration (`frontend_web/src/pages/OTPVerify.tsx:35`). | User enters 6-digit OTP with auto-advancing text inputs (`frontend_mobile/app/verify-otp.tsx:57`). | Yes | — |
| Log in (email & password) | User enters credentials with "Keep me signed in" checkbox (`frontend_web/src/pages/login.tsx:61`). | User enters credentials without "Keep me signed in" checkbox (`frontend_mobile/app/login.tsx:143`). | No | Parity question: web exposes "Keep me signed in" checkbox altering refresh token lifetime (`frontend_web/src/pages/login.tsx:189`), while mobile omits it. |
| Biometric fast login | Web client does not implement biometric or WebAuthn passkey authentication (`frontend_web/src/pages/login.tsx`). | Mobile client prompts for biometric enrolment and allows Face ID/fingerprint sign-in (`frontend_mobile/app/login.tsx:162`). | Expo only | Intended: mobile-only native device hardware capability. |
| Mobile OTP verification | Unverified worker is gated to mobile OTP verification screen (`frontend_web/src/pages/MobileOTPVerify.tsx:67`). | Mobile app gates unverified workers to mobile-verify screen before accessing tabs (`frontend_mobile/app/_layout.tsx:362`). | Yes | — |
| Password reset request | Visitor submits email to request password reset link (`frontend_web/src/pages/PasswordResetRequestPage.tsx:26`). | Visitor inputs email on forgot-password screen to trigger reset code (`frontend_mobile/app/forgot-password.tsx:25`). | Yes | — |
| Session token refresh | Browser refreshes access token via HttpOnly cookies and session storage sync (`frontend_web/src/contexts/AuthContext.tsx:191`). | Native app exchanges stored refresh token via bearer payload (`frontend_mobile/context/AuthContext.tsx:127`). | Same (different storage) | Intended (orchestrator review 22 Nov): each platform keeps the sign-in where it is safest (web HttpOnly cookie, phone secure storage). Not an owner question. |
| Log out | User logs out, clearing browser storage and session cookies (`frontend_web/src/contexts/AuthContext.tsx:453`). | User logs out, clearing SecureStore and resetting root navigation (`frontend_mobile/context/AuthContext.tsx:518`). | Yes | — |

### Platforms per question
| Question id | Platforms |
|---|---|
| GM01-Q01 | Web + Expo |
| GM01-Q02 | Web + Expo |
| GM01-Q03 | Web + Expo |
| GM01-Q04 | Web + Expo (also covers GM25-C02) |
| GM01-Q05 | Web + Expo |
| GM01-Q06 | Web + Expo |
| GM01-Q07 | Web only |
| GM01-Q08 | Web + Expo |
| GM01-Q09 | Web only |
| GM01-Q10 | Expo only (also covers ON-Q15, GM-03-Q05, Q-16, GM25-C01, GM26-Q48) |
| GM01-Q11 | Expo only |
| GM01-Q12 | Expo only |
| GM01-Q13 | Web + Expo |
| GM01-Q14 | Web + Expo |
| GM01-Q15 | Web + Expo |
| GM01-Q16 | Web + Expo (asked in GM-18: GM-18-Q13) |
| GM01-Q17 | Web + Expo (asked in GM-18: GM-18-Q14) |
| GM01-Q18 | Web + Expo |
| GM01-Q19 | Web + Expo |

## Bases (exact SHAs verified 2026-11-21)

| Source | Ref | SHA / head |
|---|---|---|
| `main` (traced) | `main` | `8ccf8f7` (merge PR #247, 2026-11-03) |
| Active PR #249 (revalidation target) | `refs/pull/249/head` | `97c4543e051b43fe30ec7e2e61ad3d69957a918e`, branch `fix/pr248-expo-production-waves-20261104`, open draft, unchanged since first verified 2026-11-21 |
| Old grill PR #184 | `refs/pull/184/head` | `c786a4b8182ebf9b505d47cd81980eb3b9851ce3`, branch `docs/launch-grill-20261020` |
| Project-wide grill PR #204 | `refs/pull/204/head` | `a7f7b403733e92af4665cacad4e0fe199b5687f5`, branch `docs/grill-me-project-wide-on-pr203-20261026` |
| Shift-lifecycle decisions | `refs/pull/184/head`, `docs/qa/shift-lifecycle/OWNER_DECISION_REGISTER.md` | base PR #182 stacked on #181 head `9d1c6b760fcb3bb4e43215d03e37e0aacf047af3` |

**Revalidation result (PR #249 head vs `main`):** byte-identical — `backend/users/api_auth.py`, `sessions.py`, `authentication.py`, `models.py`, `serializers.py`, `api_otp.py`, `api_passwords.py`, `login_security.py`, `tokens.py`, `urls.py`, `shared-core/src/transport/client.ts`, `frontend_mobile/utils/authSession.ts`, `frontend_web/src/utils/tokenService.ts`, `frontend_web/landing_next/shared/browser-session.ts`. Talent files differ only by additions on the PR #249 branch (QR `reference_code` lookup in `backend/talent/views/explorer.py`, `SavedProfessionalContact` model in `backend/talent/models.py`); `backend/talent/serializers/explorer.py` identical. So every GM-01 behaviour traced on `main` holds at the PR #249 head, except where a difference is noted.

**Senior-review correction (applied 2026-11-21, verified at head `97c4543e`):** the "byte-identical" claim above is **spot-checked for one file only, not a full audit** — the worker compared the listed files' SHAs, but no exhaustive diff of the two trees was run. Treat it as "the GM-01 files checked match", not as proof that nothing anywhere in the repo changed. The other corrections in this pass: (a) CG-05/GM01-Q19 downgraded — `MOBILE_OTP_DISPLAY_IN_APP` is code-gated (see Q19); (b) OTP lockout constants live in `backend/users/otp.py`, not `api_otp.py`. TO-CONFIRM flags in this document are kept as-is.

**Review note (self-review, 2026-11-21):** every "current behaviour" claim below was re-read against the cited file. Items marked UNKNOWN were not inspected and are not claimed. Next SSR: no `getServerSideProps` / `cookies()` / `ct_access` server-side auth was found in `frontend_web/landing_next` — the Next login is the migrated client copy; whether the live Next site serves that copy, and whether any server component reads the cookie, was not verified. Backend session test coverage (tests for cookie/refresh/RevokedSession flows) was not verified — `shared-core` has `browserOperations.test.ts`, `transport/client.test.ts`, `transport/convergence.test.ts`; no `backend/users/tests` hits for `remember_me`/`RevokedSession` were found. Kiosk session mechanics are deferred to GM-08.

---

## Part A — Current-flow matrix

Columns: Trigger → Actor → Backend / API → Vite web → Next web → Expo mobile → Persisted state → Event / side effect → Recovery / denial path.

### F01 — Sign up (create account)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Submit register form | Unauthenticated visitor | `POST /api/v1/users/register/` → `RegisterView` (`backend/users/api_auth.py`); reCAPTCHA enforced server-side (400 `captcha: reCAPTCHA validation failed` if missing/invalid); `UserRegistrationSerializer` (`backend/users/serializers.py`): email lower-cased, `validate_password`, `confirm_password`, role must be in `SELF_REGISTRATION_ROLES = (OWNER, PHARMACIST, OTHER_STAFF, EXPLORER)` (`backend/users/models.py`), `accepted_terms` required, Explorer needs `newcomer_type` + DOB min age 15; duplicate email → "An account already exists…"; creates user with `is_otp_verified=False`, 6-digit email OTP hashed with `make_password`; sends "Your ChemistTasker Verification Code" email; **does not auto-login, returns no tokens** | `frontend_web/src/pages/register.tsx`: role tracks pharmacist / other staff / Explorer (+ Owner), reCAPTCHA token sent as `captcha_token`, on success alert + navigate `/otp-verify` with email in state | Same form in migrated copy `frontend_web/landing_next/migrated/pages/register.tsx` (same `browserRegisterAccount` shared-core call) — behaviour mirrors Vite; role-specific fields (AHPRA for interns, year of study, award classification) are NOT in either register form, they are collected later in onboarding (`frontend_web/src/pages/onboarding/onboarding_staff/RegulatoryV2.tsx`) | `frontend_mobile/app/register.tsx`: same roles + `captcha_token` (`EXPO_PUBLIC_RECAPTCHA_SITE_KEY`), Explorer `newcomer_type` + `date_of_birth`, referral fields; on success routes to verify-otp | No session persisted. OTP hash + `otp_created_at` on the user row | Welcome email is NOT sent here — only the OTP email. Referral claimed at create (`claims signup referral`) | Duplicate email → friendly "already registered, log in or reset password" message (does not reveal whether the email exists beyond that). Weak password / bad captcha → field errors. No account created until OTP verified? No — account row IS created, but login is blocked until OTP verified (F05) |

### F02 — Verify email OTP

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Enter 6-digit code | Newly registered, unauthenticated | `POST /api/v1/users/verify-otp/` → `VerifyOTPView` (`backend/users/api_otp.py`): 10-min expiry (`OTP_EXPIRY_MINUTES = 10`), throttle `otp_verify` 10/min, `otp_resend` 5/min, 5 failed attempts → 15-min lockout (`OTP_MAX_FAILED_ATTEMPTS = 5`, `OTP_LOCKOUT_MINUTES = 15` — constants defined in `backend/users/otp.py:14,17`, not in `api_otp.py`); wrong/expired/locked/inactive → generic 400 "Invalid or expired verification code." (no reason given); success sets `is_otp_verified=True`, clears code, sends welcome email ("🎉 Welcome to ChemistTasker!…", event `email_otp_verified`); **web clients get `{detail: "Email verified successfully."}` only; non-web clients get refresh + access tokens + full user payload** (`_is_web_client`: Origin/Referer or `X-Client-Platform: mobile/app/expo`) | `frontend_web/src/pages/OTPVerify.tsx`: `browserVerifyEmailOtp` (shared-core `domains/auth/browserOperations.ts`); on success waits 800 ms then navigates `/login` with email in state — **user must log in again, no auto-login**; resend via `browserResendEmailOtp` | Same as Vite (migrated copy) | `frontend_mobile/context/AuthContext.tsx` `verifyOTP`: `nativeIdentityTransport.verifyEmailOtp` (`frontend_mobile/utils/nativeIdentityTransport.ts`); backend returns tokens, so **Expo auto-logs in** (`login(newAccess, newRefresh, userData)`) and continues to mobile verification. Resend via `resendOTP` | Web: nothing persisted (no session). Expo: tokens + user written to SecureStore/AsyncStorage (F06) | Welcome email sent on success (both). Web: no session created | Wrong code 5× → 15-min lockout, same generic message. Expired (>10 min) → resend a new code. Resend only allowed while not yet verified; response always "If this email is eligible, a verification code has been sent." |

### F03 — Log in

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Submit email + password (+ Remember me on web) | Any registered user | `POST /api/v1/users/login/` → `CustomLoginView` (`backend/users/api_auth.py`, `CustomTokenObtainPairSerializer` in `serializers.py`): email lower-cased, CSRF enforced for browsers (`enforce_browser_csrf`, `backend/users/authentication.py`), Axes lockout checked first (5 failures, 1h cooloff, reset on success, by username+IP — `backend/core/settings.py`); **blocked unless `is_otp_verified`** (401 `email_not_verified`, "Please verify your email address…"); wrong credentials → 401 `invalid_credentials` with attempts remaining, without disclosing whether the email exists or the account is disabled; locked → 429 `login_locked` ("Too many failed login attempts. Try again in X minutes, or reset your password."); success mints access (30 min) + refresh (90 days, or 7 days when `remember_me is True` — see GM01-Q07), `sid` claim = `jti` on first mint and survives rotation (`backend/users/tokens.py`), password fingerprint `REVOKE_TOKEN_CLAIM` = md5(password hash) stamped on refresh; sets HttpOnly cookies `ct_access` / `ct_refresh` (`_set_auth_cookies` in `backend/users/sessions.py`); **for web clients the refresh token is popped from the JSON body** (cookie only) | `frontend_web/src/pages/login.tsx`: `browserLoginSession` (shared-core); "Keep me signed in" checkbox, default **unchecked** (`rememberMe = useState(false)`); email lower-cased client-side; on success `login(access, refresh, userInfo, rememberMe)` (`frontend_web/src/contexts/AuthContext.tsx`); unverified email → navigate `/otp-verify`; not mobile-verified → `/mobile-verify`; org-role (non OWNER/PHARMACIST/OTHER_STAFF/EXPLORER with org access) → `/dashboard/organization/overview`; OWNER → owner-setup next path; else role dashboard (`resolveDashboardPath`); **ignores `?next=` / return path**; 5xx → "Service is temporarily unavailable" | `frontend_web/landing_next/migrated/pages/login.tsx`: same `browserLoginSession`, same checkbox default, same routing — **except it honours a return destination** (`returnDestination()` / `rememberDestination` / `finishDestination`) before the role routing; also restores stored admin persona (`ADMIN:<id>`) to `/dashboard/admin/<pharmacy_id>` | `frontend_mobile/app/login.tsx` + `context/AuthContext.tsx` `loginWithCredentials`: `nativeIdentityTransport.login(email, password)` (`{email, password}`, `withCredentials: true`, **no `remember_me` sent** — so backend treats it as not-False → persistent cookies/tokens, see GM01-Q07); requires access + refresh in response or throws "Login did not return API tokens."; on 400/401/403/429 surfaces backend message; other errors fall back to shared-core `login` shape; on success offers biometric enrolment (F05) then routes: not mobile-verified → `/mobile-verify`; org → `/organization/dashboard`; OWNER → owner setup; else `resolveInitialWorkspace` | Web: access token in JS module memory only (`frontend_web/src/utils/tokenService.ts` — `setTokens` removes `ct_access`/`ct_refresh` from localStorage/sessionStorage); refresh stays in HttpOnly cookie; only the `ct_auth_storage` mode key goes to localStorage (`rememberMe`) vs sessionStorage. Expo: access + refresh in SecureStore (`ACCESS_KEY`/`REFRESH_KEY`), user payload in AsyncStorage `AUTH_USER`; legacy `user` key migrated once. **No "remember me" choice on Expo — always persisted** | Login announces `announceSession('login')` (web, cross-tab); Expo registers push device token after login (`registerForPushNotificationsAsync` → `registerDeviceTokenWithBackend`); `notify_auth_changed` broadcast on auth change | Locked (429) → wait or reset password. Unverified → OTP screen. 5xx → generic retry message. Expo: biometric prompt only after a successful password login |

### F04 — Log in with biometrics (Expo only)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Tap "Sign in with Face ID / fingerprint" on login screen, or app start with saved biometric user | Returning Expo user | No backend call for the biometric itself. After device auth passes, `loginWithStoredSession()` → `getValidAccessToken` (refreshes if needed, F11) → `GET /users/me/` (`nativeIdentityTransport.currentUser`) | No equivalent — web has no biometric/passkey login | No equivalent | `frontend_mobile/utils/biometricAuth.ts`: `getBiometricAvailability` (hardware + enrolled), `authenticateWithBiometrics` (device prompt, fallback to device passcode allowed); enrolment offered after password login (`promptForBiometricEnable` in `app/login.tsx`): device auth → `enableBiometricLogin({id, email, name})`. At startup `AuthContext` bootstrap: if biometric available + saved user matches stored session → device prompt; fail → session cleared from memory (not from SecureStore? — `primeInMemorySession(null)`, `setAccess/setRefresh/setUser(null)`), user stays signed out. If saved biometric user does NOT match stored user → `disableBiometricLogin()` | Biometric flag + user `{id, email, name}` in **AsyncStorage** (`BIOMETRIC_LOGIN_ENABLED`, `BIOMETRIC_LOGIN_USER`) — **not SecureStore** (code gap, GM01-Q11). Tokens stay in SecureStore regardless | None server-side | Biometric fail/cancel → stay on login screen, password login still available. "Saved session has expired" → `disableBiometricLogin()` + error "Your saved session has expired. Please sign in again." |

### F05 — Mobile OTP (Australian number) + overseas skip

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| User reaches `/mobile-verify` after login (or from onboarding) | Authenticated user, `is_mobile_verified=False`, `mobile_check_skipped=False` | `POST /api/v1/users/mobile/request-otp/` (auth required, AU number only, normalised to `61…`, 10-min expiry, 60-s resend cooldown; verified number is **locked and cannot be changed**); `POST /api/v1/users/mobile/verify-otp/` (throttles `mobile_otp_request`/`verify` 10/min, `mobile_otp_resend` 5/min); success sets `is_mobile_verified=True`. `POST /api/v1/users/mobile/skip-overseas/` → `SkipMobileOverseasView`: EXPLORER with `OVERSEAS` role_type only; sets `mobile_check_skipped=True`; verified photo ID stands in for mobile. Test mode: `MOBILE_OTP_DISPLAY_IN_APP` returns `debug_otp` in-app instead of SMS. Senior-review correction (verified at head `97c4543e`, `backend/core/settings.py:654-658`): the flag is **code-gated** — `env.bool("MOBILE_OTP_DISPLAY_IN_APP", default=DEBUG) and (APP_ENV in {local, dev, development, test, staging})` — so it **cannot be on in production via the default**; the residual risk is a staging/local misconfiguration (staging is in the allowed set, and staging holds copied production users), not a production default. Downgraded from "must be off in production" to "confirm staging/local handling" (GM01-Q19, CG-05). All in `backend/users/api_otp.py` | `frontend_web/src/pages/MobileOTPVerify.tsx`: request/verify/resend via shared-core browser ops; `ProtectedRoute` (`frontend_web/src/components/ProtectedRoute.tsx`) forces PHARMACIST / OTHER_STAFF / EXPLORER without mobile verification to `/mobile-verify` on every dashboard route (invitations exempt from the AHPRA freeze, not from this gate) | Same gate via migrated `ProtectedRoute` equivalent — behaviour mirrors Vite (not separately re-traced line-by-line; parity assumed from shared `browser-session` + same route table — mark as TO-CONFIRM in review) | `frontend_mobile/app/mobile-verify.tsx` (public route in `_layout.tsx`): same backend endpoints via `nativeIdentityTransport` / AuthContext `markMobileVerified` / `markMobileCheckSkipped`; login routing also forces `/mobile-verify` first | `is_mobile_verified`, `mobile_check_skipped`, `mobile_number` on user row; client user payload refreshed after verify | Push/device state unchanged | Wrong/expired code → generic failure, retry after cooldown. Non-AU number → rejected. Already-verified number cannot be changed (no change-number flow exists). Overseas skip only for Explorer/overseas — a non-Explorer without an AU number has no path (decision gap, GM01-Q18) |

### F06 — Password reset (request + confirm)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| "Forgot Password?" → submit email; then open emailed link and submit new password | Unauthenticated (request) / anyone with the link (confirm) | `POST /api/v1/users/password-reset/` → `PasswordResetRequestAPIView` (`backend/users/api_passwords.py`): AllowAny, throttle `password_reset` 5/hour, **always returns "If this email exists, a reset link has been sent."** (no enumeration); link `{FRONTEND_BASE_URL}/reset-password/{uid}/{token}/`. `POST /api/v1/users/password-reset-confirm/` → `PasswordResetConfirmAPIView` (JSON uid/token/new_password1/new_password2, Django `default_token_generator`, validates new password, sets password, sets `is_otp_verified=True`, resets Axes lockout, **revokes ALL user tokens and sessions** via `_revoke_user_tokens` / `_revoke_user_sessions` in `backend/users/account_deletion.py`: blacklists all `OutstandingToken`s, deletes WebSocket tickets, notifies auth change, deletes Django sessions). `RevokingPasswordResetConfirmView` (Django form view) same revocation | Request page `frontend_web/src/pages/password-reset.tsx` (route `/password-reset`); confirm page `frontend_web/src/pages/ResetPasswordPage.tsx` (route `/reset-password/:uid/:token`); on success navigates `/login` | Same routes in migrated copy | `frontend_mobile/app/forgot-password.tsx` → request; `app/reset-password.tsx` (public route) → confirm; same backend endpoints | New password hash; all outstanding/refresh tokens blacklisted; `RevokedSession` rows for the user's sessions; Django sessions deleted | All other devices/sessions are signed out by the reset (side effect — owner should know, GM01-Q13). Email OTP flag set true as a side effect (a reset also verifies the email) | Unknown email → same success message (by design). Bad/used token → error, must request again. No stated link expiry in code — Django default tokens have no time limit until the password changes (decision gap, GM01-Q13) |

### F07 — Access-token refresh (web cookie flow)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Access token expired (30 min) or a request gets 401 | Signed-in web user | `POST /api/v1/users/token/refresh/` → `CustomTokenRefreshView` (`backend/users/api_auth.py`, `CustomTokenRefreshSerializer`): CSRF enforced for browsers; refresh from body or `ct_refresh` cookie; invalid/expired/rotated/blacklisted → 401 "Token is invalid or expired." **and clears cookies**; `RevokedSession` checked by `sid`/`jti`; inactive account → "Account is inactive."; pre-fingerprint tokens upgraded in place; `remember_me=True` preserved and **original refresh `exp` kept** (does not extend); rotation blacklists only the rotated token (`ROTATE_REFRESH_TOKENS True`, `BLACKLIST_AFTER_ROTATION True`); new cookies set; web body has refresh popped | `frontend_web/src/utils/tokenService.ts` `refreshCookieSession(force)`: returns in-memory access if not expired (30 s leeway); otherwise a single deduplicated `refreshPromise` calls `refreshBrowserSession`; on 401 clears tokens, returns null; non-401 rethrows. `frontend_web/landing_next/shared/browser-session.ts` `refreshBrowserSession`: POST `{}` with `credentials: 'include'`, CSRF, `X-Client-Platform: web`, 20 s timeout; cross-tab coordination via Web Locks (`chemisttasker-refresh`) with `ct:refresh-lease` localStorage fallback (35 s deadline, 30 s lease); if logout in progress, waits then throws 401 "You have signed out."; `browserRequest` retries once after 401 (except login/refresh URLs) | Same `browser-session.ts` helpers (shared file). **Parity gap (code gap): migrated `frontend_web/landing_next/migrated/config/api.ts` passes `getToken` but NO `refreshToken` callback to `configureApi`** — shared-core `createApiClient` therefore cannot refresh on 401 for Next API calls made through that client; `browserRequest` refresh applies only to calls made through it. Whether the live Next app hits this path was not verified | Not used — Expo uses bearer refresh (F08). On Expo **web** (`Platform.OS === 'web'`), `refreshAccessToken` sends `X-Client-Platform: web` with CSRF + `credentials: 'include'` and normalises the refresh token to null (cookie flow) | New `ct_access` cookie (+ rotated `ct_refresh`); in-memory access replaced; `sid` unchanged across rotation | `auth:tokens-cleared` / `auth:tokens-updated` events; cross-tab `ct:session-event` propagation | Refresh 401 → tokens cleared → user must log in again (Vite `AuthContext` focus re-check clears state; no global redirect — per-screen failure, GM01-Q08). Concurrent refreshes deduplicated per app instance; cross-tab via Web Locks |

### F08 — Access-token refresh (Expo bearer flow)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Access token expired or a request gets 401 | Signed-in Expo user | Same `POST /api/v1/users/token/refresh/` as F07 (refresh from JSON body `{refresh}`; header `X-Client-Platform: mobile` → treated as non-web, so tokens returned in body) | Not used | Not used | `frontend_mobile/utils/authSession.ts` `refreshAccessToken(baseURL)`: deduplicated concurrent refreshes; POST `/users/token/refresh/` with JSON `{refresh}`; on 400/401 **clears the whole stored session**; other failures return null (keeps session, next call retries). `getValidAccessToken` returns stored access if not expired (30 s leeway), else refreshes. `shared-core/src/transport/client.ts` `createApiClient`: on 401 with `retryAuth`, one deduplicated in-flight refresh, retry once, second 401 → `onAuthFailure` — **but neither Vite nor Expo passes `onAuthFailure` to `configureApi` / `createChemistTaskerApi`** (`frontend_web/src/config/api.ts`, `frontend_mobile/config/api.ts`), so a final 401 just throws to the calling screen | SecureStore access/refresh rewritten on success; cleared on 400/401 | `sessionGeneration` invalidation on clear; push token unaffected (device token is deleted only by logout, F10) | Refresh failure → signed out at next bootstrap (`loginWithStoredSession` throws "Your saved session has expired. Please sign in again." and disables biometrics). Transient network failure → session kept, retried later |

### F09 — Log out

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Tap sign out | Signed-in user | `POST /api/v1/users/logout/` → `LogoutView` (`backend/users/api_auth.py`): AllowAny, **no auth classes** so expired access cookies do not prevent logout; refresh from body or cookie; creates `RevokedSession` for `sid` (or `jti`); deletes WebSocket tickets for that `sid`; deletes matching DeviceToken; blacklists the refresh token; clears cookies; notifies auth change (`notify_auth_changed`, `backend/users/tokens.py` → `notifications.services._broadcast` + Channels group `USER_GROUP_FMT`) | `frontend_web/src/contexts/AuthContext.tsx` `logout()`: `logoutSession(API_BASE_URL)` (`browser-session.ts`: POST `/users/logout/` with CSRF, waits for pending refresh, holds refresh lock, then `announceSession('logout')`), then `clearLocalAuthState()` + `clearTokens()` + remove persona key | Same `logoutSession` helper | `frontend_mobile/context/AuthContext.tsx` `logout()`: invalidates session generation, awaits pending push registration, `sharedLogoutSession({isBrowser, refreshToken, deviceToken, csrfToken})`; **on failure: Expo web keeps the session visible and alerts "Could not sign out. Please check your connection and try again." (HttpOnly cookie cannot be removed by JS); native signs out locally anyway and alerts "Signed out on this device, but the server session could not be revoked."**; then clears access/refresh/user, `clearStoredSession()` | `RevokedSession` row; refresh token blacklisted; cookies cleared (web); SecureStore cleared (Expo); persona key removed (web); `ct:storage-owner` handling: `claimUserBrowserStorage` wipes storage owned by another account on login | Sockets for that `sid` closed via `auth.changed` broadcast; other devices/sessions **stay signed in** (logout is per-session, GM01-Q06); push device token deleted so no more push to that device | If the logout request fails (offline): web — behaviour on failure was not fully traced in `AuthContext.logout` (catch path not read — UNKNOWN, re-check before implementation); Expo web — stays signed in (safe); Expo native — signed out locally but server session survives until refresh expiry (up to 90 days) — decision gap GM01-Q12 |

### F10 — Expired / invalid token, denied role, wrong tenant

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| API returns 401 / 403; user opens a route for another role/tenant; another tab signs in as someone else | Signed-in user | Default auth `users.authentication.CookieJWTAuthentication` only; default permission `IsAuthenticated` (fail closed, `backend/core/settings.py`); `CookieJWTAuthentication.get_user` rejects if `sid` in `RevokedSession`, `user.deleted_at` set, or password fingerprint mismatches (pre-fingerprint tokens pass until expiry); Bearer header takes precedence over cookie; CSRF enforced when Origin/Referer present or cookies present. **No backend per-request tenant check in the auth layer** — tenant/role enforcement lives in each view/permission (GM-05) | `AuthContext` focus/visibility re-check (`synchronizeSession`): if `/me/` fails → clear tokens + local state; if identity changed (`user.id` differs, e.g. another tab logged in as someone else) → **full `window.location.reload()`** so no account-scoped chat/form/dialog state survives; `watchSession` hides private screens while identity is unknown (`identityPending` → "Unable to connect to your account. Please retry."). `ProtectedRoute`: not signed in → `window.location.replace(loginHref(...))` (with `?next=`); wrong role / missing capability / no admin assignment → **silent `<Navigate to={resolveDashboardPath(user.role)} replace />`** (no message, no 403 page); AHPRA-frozen pharmacist/other-staff → "Account Access Paused" screen with recovery link (GM-02) | Same `ProtectedRoute` pattern in migrated copy; return-destination honoured on login (F03) | `_layout.tsx` root guard: public routes = `login, register, welcome, verify-otp, forgot-password, reset-password, mobile-verify, index, contact`; if `!user && !isPublic` → `router.replace('/login')`; workspace/persona resolution (`mobilePersona`: `getRoleHome`, `resolveInitialWorkspace`, `readPersonaSelection`) redirects to the role home; no 403 page — wrong-role deep links resolve to the user's own workspace | Persona selection in localStorage (web, per-user key `ct-active-persona:<id>`); Expo persona in AsyncStorage via `selectRolePersona` | Cross-tab logout propagates via `ct:session-event` localStorage key; `clearUserBrowserStorage` wipes all local/session keys except DEVICE_KEY allowlist (auth mode, theme, kiosk activation, return path, per-user keys) | Silent redirect is the current denial UX on both clients (decision gap GM01-Q15). Stale Bearer of a previous user is discarded when the cookie identity differs (`bearerBelongsToDifferentUser` → `clearTokens()`) |

### F11 — Session expiry / stale session (summary)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| 30 min without refresh; refresh expired/blacklisted/revoked; password changed; account deleted/deactivated | Signed-in user | Access 30 min (`JWT_ACCESS_TOKEN_MINUTES`, default 30); refresh 90 days default, 7 days when `remember_me is True`; rotation + blacklist; `RevokedSession` by `sid`; password change stamps a new fingerprint — old tokens rejected at next `get_user` (`REVOKE_TOKEN_CLAIM` mismatch); `deleted_at` → rejected; inactive account → refresh rejected ("Account is inactive.") | In-memory access gone on page reload — bootstrap restores from cookie via `restoreTokensFromStorage` (preserves a still-valid access token for that page load only) then `fetchSessionUser` (cookie-first, Bearer second); failure → signed-out state | Same bootstrap via shared helpers | Bootstrap (`AuthContext` load): read SecureStore → `getValidAccessToken` (refresh if needed) → `GET /me/` → write session; unreadable SecureStore (e.g. Keychain locked) → treated as signed out (comment cites B52), session cleared, never stuck on loading screen | See F07/F08 | None | User lands on login; no "your session expired" message is shown anywhere on web (Expo shows it only for biometric saved-session expiry) — decision gap GM01-Q08 |

### F12 — Login lockout + OTP lockouts (summary)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| 5 failed logins; 5 failed email OTPs; repeated mobile OTP failures | Anyone | Axes: 5 failures, 1h cooloff, reset on success, lockout by username+IP (`backend/core/settings.py`, `backend/users/login_security.py`: `locked_until` / `retry_after_seconds`); email OTP: 5 fails → 15-min lockout, 10-min code expiry; mobile OTP: throttles per F05; password-reset request throttled 5/hour. **No CAPTCHA on login** (only on register). No TOTP 2FA enforcement at login although `django-otp` + `two_factor` are installed with `OTPMiddleware` | Shows backend message verbatim (`detail`/`message`/`code`); lockout 429 message includes minutes remaining | Same | Same (surfaced via `getLoginErrorMessage`); network diagnostics appended when enabled | Axes attempt counters (cache/DB per django-axes); `otp_failed_attempts`, `otp_locked_until`, `mobile_otp_failed_attempts`, `mobile_otp_locked_until` on user row | None | Wait out the cooloff, or reset the password (reset also clears the Axes lockout). No "unlock via email" flow |

### F13 — WebSocket ticket + push device token (session-adjacent)

| Trigger | Actor | Backend / API | Vite | Next | Expo | Persisted state | Event / side effect | Recovery / denial |
|---|---|---|---|---|---|---|---|---|
| Open a live socket; sign in on a phone | Signed-in user | `POST /api/v1/users/ws-ticket/` → `WsTicketView`: single-use 64-char ticket, `session_id` from token `sid`, expiry from access token. `DeviceToken` created on push registration, deleted on logout for that `sid` | Socket auth via ticket (not re-traced in the client — UNKNOWN which screens open sockets) | Same as Vite (not re-traced) | Push token registered once per session (`registeredPush` flag, `pushRegistrationRef`); deleted on logout | `DeviceToken` row per device; ticket is single-use, not stored | Logout / password reset / account deletion close only that `sid`'s sockets (`notify_auth_changed`) | Stale tickets are single-use and short-lived by construction (expiry = access-token expiry) |

---

## Part B — Old questions re-validated (PR #184 / #204 / shift-lifecycle)

Method: every question in `questions.json` (142) was scanned for session/auth mechanics (login, logout, token, OTP, password, reset, remember-me, expiry, 2FA, cookie, device, concurrent sessions). AHPRA/Verified *credential* questions were excluded as GM-02. Verdicts below were re-checked against `main` `8ccf8f7` and PR #249 head `97c4543e`.

| Old ID | Old question | Verdict | Evidence (current code) |
|---|---|---|---|
| ON-Q01 | Which sign-up tracks should workers get at launch? | **STILL VALID** (with corrected `current` note) | Three tracks exist on both clients: `frontend_web/src/pages/register.tsx` and `frontend_mobile/app/register.tsx` both offer PHARMACIST / OTHER_STAFF / EXPLORER (+ OWNER); both send `captcha_token`; backend `SELF_REGISTRATION_ROLES` (`backend/users/models.py`, SAME on PR #249 head). **Correction:** the role-specific fields the old `current` claims ("AHPRA for interns, year of study for students, award classification") are NOT in the signup form — they are collected later in onboarding (`frontend_web/src/pages/onboarding/onboarding_staff/RegulatoryV2.tsx`, "Year of study" for STUDENT). Carried forward as GM01-Q02 in Part C. |
| ON-Q02 | What can a worker do before they are Verified? | **CHANGED / UPDATED — must be re-asked** | Old `current`: "Login needs an email code. Signed-in workers browse every board." The email-code half is still true (`CustomTokenObtainPairSerializer` blocks login unless `is_otp_verified`). The browse half **does not match current code**: `ProtectedRoute` (`frontend_web/src/components/ProtectedRoute.tsx`) forces PHARMACIST / OTHER_STAFF / EXPLORER without mobile verification to `/mobile-verify` on every dashboard route, and both login screens route there first. Current code therefore already implements option **B** ("Browse after email and mobile") for the dashboard — while anonymous public boards stay open to anyone. The gate already existed at the #184 head (6 mentions of `mobile-verify` / `needsMobileVerification` in `ProtectedRoute.tsx` at `refs/pull/184/head`), so the old `current` was incomplete when written, not changed since. Re-asked as GM01-Q04 (the FIRST question, Part D). |
| ON-Q03 | Where must role-appropriate verification be enforced? | **NOT GM-01 — route to GM-02** | About AHPRA/Verified gates on apply/accept/counter-offer (GM-02 worker credentials + GM-12). The only GM-01 fact it cites — login needs an email code — is still true and is covered by GM01-Q03. No GM-01 decision is carried from it. |
| ON-P01 | Who is exempt from AHPRA gates on public shifts? | **NOT GM-01 — route to GM-02** | AHPRA exemption for members/favourites. No session mechanics. |
| ON-Q05 | What can Explorers (new to pharmacy) do with shifts? | **NOT GM-01 — route to GM-24** | Explorer shift access / upgrade path. Session fact (Explorers can log in and browse) is covered by GM01-Q04. |
| ON-Q15 | Must every onboarding step work on mobile at launch? | **PARTLY GM-01 — split** | GM-01 slice: the auth screens DO exist on Expo — `verify-otp`, `mobile-verify`, `forgot-password`, `reset-password` are all public routes in `frontend_mobile/app/_layout.tsx`, and `OTPVerify.tsx` / `MobileOTPVerify.tsx` exist on web. **Still valid** as a parity question for the auth steps (carried as GM01-Q10/Q11). The "add personal profile is broken" claim is a GM-02/GM-25 code gap (LA-Q02), not GM-01. |
| LA-Q12 | Fix before launch? Anonymous talent posts expose full names to any signed-in account. | **STILL VALID — unchanged since Oct 2026, true at PR #249 head** | Authenticated `list` / `retrieve` / `feed` / `by_profile` all use unmasked `ExplorerPostReadSerializer` (`backend/talent/views/explorer.py: get_serializer_class`; `backend/talent/serializers/explorer.py`: `author_user_id`, `explorer_user_id`, `explorer_name` exposed). Only `public_feed` (AllowAny) uses masked `PublicExplorerPostReadSerializer`. `backend/talent/serializers/explorer.py` is byte-identical on the PR #249 head; the views diff there only adds `reference_code` QR filtering. Carried forward as GM01-Q16. |
| LA-Q13 | Fix before launch? Hidden, stale and lapsed-credential posts can still be read. | **CHANGED / UPDATED — split in two** | At the #184 head there was NO `get_queryset` override — `_visible_posts` ran only inside `feed` / `public_feed` / `by_profile`, so default `list`/`retrieve` really did bypass the filter (old claim true in Oct 2026). On `main` and PR #249 head, `get_queryset` filters every non-write action through `_visible_posts` → `post.is_talent_board_visible(today)` (`backend/talent/models.py`: `hidden_at` → invisible; past latest-availability date → invisible). **Hidden/stale part is now fixed.** The lapsed-credential part is still open: `is_talent_board_visible` checks nothing about Verified/AHPRA status, so a post whose author lost Verified / lapsed AHPRA stays readable. Carried forward as GM01-Q17 (lapsed-credential half only). |
| LA-Q17 | Fix before launch? Match emails miss escalated shifts and reach unverified workers. | **NOT GM-01 — route to GM-22** | Notification targeting by Verified status. No session mechanics. |
| Carried D01–D03, R01–R04D, E01–E03, P02–P12, FEES, F01, F04, NOPEN (30, `docs/qa/project-grill/DECISION_LEDGER.md`) | — | **NONE is GM-01** | All 30 are booking / roster / cancellation / fees / moderation. No session/auth decision was ever carried. GM-01 starts with zero carried decisions. |
| Shift-lifecycle register boundary (`docs/qa/shift-lifecycle/OWNER_DECISION_REGISTER.md`) | "Do not switch `is_active=False` as a shortcut: that would disable login/other roles rather than just applications." | **CARRIED GM-01 CONSTRAINT — still valid** | `users.User` has account identity and deletion status but no application-only suspension-until record (as reviewed Oct 2026). Any future suspension must not use `is_active=False` because that kills login and every role. This constrains GM01-Q06/Q15 and any future "suspend account" work. Must be re-verified against current `backend/users/models.py` when GM-05/GM-15 is done (not re-checked in this pass beyond the register text). |
| #184 `AUDIT.md` (35 gaps: 18 code, 17 decision) | — | **No session-mechanics gap recorded** | Keyword scan for session/login/logout/token/OTP/password/reset/remember/2FA/cookie/biometric found no session gap — only AHPRA expiry (ON-02), reservation/offer expiry, availability expiry. Session mechanics were never audited in #184. GM-01 is new ground. |

**Old questions NOT carried forward unvalidated:** none — every candidate above was re-checked; the three routed away (ON-Q03, ON-P01, ON-Q05, LA-Q17) are recorded here with their GM destination so they are not lost.

---

## Part C — GM-01 question queue (new + carried, #184 format)

Per-question format: plain-English explanation first, then ACTUAL TODAY with **Web** and **Expo** side by side, RECOMMENDED, ALTERNATIVE A (keep), ALTERNATIVE B/C, Other/defer. Normal case, edge case, retry/concurrency, denied role/wrong tenant, payment/notification side effects, and Web/Expo difference are shown inside each question. Sources are file/function at `main` `8ccf8f7` unless noted; all hold at PR #249 head `97c4543e` except where stated. Decision status: **OPEN** for all — no owner answer recorded.

### GM01-Q01 — How long should a sign-in last, and should "Keep me signed in" exist on mobile too?

**Plain English:** today a web sign-in lasts a different length depending on a checkbox, and the phone app never asks — it always stays signed in. The odd part: ticking "keep me signed in" on the web actually gives you a *shorter* refresh token (7 days) than not ticking it (90 days). The owner needs to choose one clear rule for how long each sign-in lasts on each device.

**ACTUAL TODAY — Web:** login screen has "Keep me signed in", default off (`frontend_web/src/pages/login.tsx`, `rememberMe = useState(false)`). Backend (`backend/users/sessions.py` `_set_auth_cookies`): `persistent = remember_me is not False`, so ticked → cookies persist; unticked → session cookie (browser close ends it). Refresh lifetime (`backend/users/serializers.py`): `remember_me is True` → 7 days (`JWT_REMEMBER_ME_REFRESH_TOKEN_LIFETIME`); `remember_me is False` → session cookie but the token itself still carries the 90-day lifetime; `remember_me` not sent at all → persistent + 90 days. Access token 30 min everywhere. **ACTUAL TODAY — Expo:** no checkbox anywhere; `loginWithCredentials` sends no `remember_me` (`frontend_mobile/utils/nativeIdentityTransport.ts`), so the backend treats it as persistent + 90-day refresh, and tokens live in SecureStore indefinitely until logout/refresh failure (`frontend_mobile/utils/authSession.ts`). **Parity gap:** web defaults to "forget me when the browser closes", mobile defaults to "remember me for 90 days" — opposite defaults, never chosen by the owner.
**Normal case:** worker signs in daily on a shared pharmacy computer vs their own phone. **Edge case:** refresh token stolen — 90 days of access vs 7. **Retry/concurrency:** refresh rotation blacklists only the rotated token; a stolen refresh can be used until expiry. **Denied role:** none. **Payment/notification:** none directly; a stale session can still receive push until logout deletes the device token.
**RECOMMENDED:** Keep the web checkbox, fix the inversion (ticked = 90 days, unticked = session cookie + short refresh, e.g. 24 h), and add the same choice on Expo (default off for shared devices, on for personal phones). Severity: medium — security + convenience. Benefit: one predictable rule, shorter exposure if a token leaks. Risk: workers on shared computers stay signed in if they tick the box.
**ALTERNATIVE A — Keep current logic:** web checkbox as-is (including the 7-day inversion), Expo always persistent. Trade-off: no work, but the inversion stays a trap and the two clients keep opposite defaults.
**ALTERNATIVE B — Short sessions everywhere:** access 30 min, refresh 24 h max on all clients, no remember-me. Trade-off: safest, but locums sign in several times a day; biometric on Expo softens it.
**ALTERNATIVE C — Long sessions everywhere:** 90-day refresh on web and Expo, no checkbox. Trade-off: most convenient, weakest if a device is lost — needs "sign out everywhere" (GM01-Q06) to be safe.
**Other (describe) / Defer:** owner may defer, but this blocks GM01-Q06/Q07 wording.
**Sources:** `backend/users/sessions.py` (`_set_auth_cookies`), `backend/users/serializers.py` (`CustomTokenObtainPairSerializer`), `backend/core/settings.py` (`SIMPLE_JWT`, `JWT_REMEMBER_ME_REFRESH_TOKEN_LIFETIME`), `frontend_web/src/pages/login.tsx`, `frontend_mobile/utils/nativeIdentityTransport.ts`, `frontend_mobile/utils/authSession.ts`.
**Decision status:** Answered: the recommended choice (D, the same sign-in choice on both web and phone: up to 90 days when ticked, a short sign-in when unticked), with one owner detail: when the "keep me signed in" box is unticked, the session lasts 2 hours. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-1. **Owner refinement (24 Nov 2026):** "exclude expo from this rule if you want". Orchestrator's call: the 2-hour / "keep me signed in" rule applies to the websites only. The Expo phone app keeps today's long session (sliding 90 days), unchanged, with no box; the phone is protected by device unlock and biometrics (GM01-Q11). The server picks the lifetime from the client type it already detects (a browser Origin/Referer always counts as web), never from a client flag a browser could fake.

### GM01-Q02 — Which sign-up tracks should workers get at launch? (carried ON-Q01, corrected)

**Plain English:** people can sign up as a pharmacist, other staff (intern, technician, assistant or student), Explorer, or owner on web and phone. Role-specific questions come later in onboarding.

**ACTUAL TODAY — Web:** `frontend_web/src/pages/register.tsx` — four role choices, reCAPTCHA, terms required; role-specific fields NOT on this screen. **ACTUAL TODAY — Expo:** `frontend_mobile/app/register.tsx` — same four roles, same reCAPTCHA (`EXPO_PUBLIC_RECAPTCHA_SITE_KEY`), Explorer asks `newcomer_type` + date of birth (min age 15). **Backend:** role must be in `SELF_REGISTRATION_ROLES` (`backend/users/models.py`); duplicate email rejected; no auto-login — email OTP first (F02).
**Sources:** `backend/users/models.py` (`SELF_REGISTRATION_ROLES`), `backend/users/serializers.py` (`UserRegistrationSerializer`), `frontend_web/src/pages/register.tsx`, `frontend_mobile/app/register.tsx`, `frontend_web/src/pages/onboarding/onboarding_staff/RegulatoryV2.tsx`.
**Decision status:** Answered: KEEP the existing sign-up tracks, launch grill, 23 Oct 2026 - see ON-Q01.
**Owner re-confirmation (24 Nov 2026):** ON-Q01 is KEEP again (pharmacist, other staff, Explorer, owner). ON-Q02 is KEEP as today: Sara browses everything and only applying to public shifts needs Verified. Refinement: until verified she cannot take part in the pharmacist hub (comment etc.), and the pharmacist hub is not browsable until she is verified as a pharmacist, at least with an AHPRA number. See BL-GM01-3.

### GM01-Q03 — Should an unverified email block sign-in entirely, or let the worker in to finish verifying?

**Plain English:** today if you signed up but never entered the email code, you cannot sign in at all — the app sends you back to the code screen. That is strict and safe, but a worker who lost the email is stuck outside until they find it.

**ACTUAL TODAY — Web:** login blocked unless `is_otp_verified` (401 `email_not_verified`, `backend/users/serializers.py`); `frontend_web/src/pages/login.tsx` routes to `/otp-verify` on that code. **ACTUAL TODAY — Expo:** identical backend block; `frontend_mobile/app/login.tsx` surfaces the backend message; same OTP screen. No difference between clients.
**Normal case:** new worker signs up, code arrives, verifies, signs in. **Edge case:** email went to spam / wrong inbox — worker cannot sign in to fix anything; resend is only on the OTP screen. **Retry/concurrency:** 5 wrong codes → 15-min lockout; resend throttled 5/min. **Payment/notification:** welcome email only sent after successful verification.
**RECOMMENDED:** KEEP the block — email is the account's identity and password-reset route; letting unverified accounts browse would let bots harvest the boards. Add one softening: on the OTP screen, show "wrong email? change it and resend" (needs a change-email flow — new work, GM-02-adjacent).
**ALTERNATIVE A — Keep current logic:** block + OTP screen, no change-email path. Trade-off: simplest, some workers get stuck and contact support.
**ALTERNATIVE B — Limited shell:** let unverified users sign in but only to the verification screen and account settings (no boards, no applying). Trade-off: friendlier recovery, more code, and a half-signed-in state to maintain on both clients.
**Other (describe) / Defer.**
**Sources:** `backend/users/serializers.py` (`CustomTokenObtainPairSerializer`), `backend/users/api_otp.py` (`VerifyOTPView`), `frontend_web/src/pages/login.tsx`, `frontend_mobile/context/AuthContext.tsx` (`verifyOTP`).
**Decision status:** Answered: C, require email confirmation and let Sara correct her email on the code screen and ask for a new code. Owner clarification: this is first-time sign-up. Email confirmation is the first step, so if she cannot get the code she is not signed up yet; she enters the right email, and the wrong address is never connected to her. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-2.

### GM01-Q04 — Must a worker verify their mobile before they can browse anything? (carried ON-Q02, re-asked — FIRST QUESTION, see Part D)

> **Also covers (22 Nov):** GM25-C02 (GM-25). Asked once, here.

**Previous answer:** KEEP (launch grill, 23 Oct 2026). Re-confirm here once using the corrected dashboard baseline.

**Plain English:** today, after email + password, a pharmacist, assistant, technician or Explorer must also verify an Australian mobile number (or, for overseas Explorers, a photo ID) before they can see *any* dashboard page — the app bounces them to the mobile-check screen. The old grill said workers could "browse everything after email login". That is not what the code does. The owner needs to confirm the strict rule or relax it.

**ACTUAL TODAY — Web:** `ProtectedRoute` forces PHARMACIST / OTHER_STAFF / EXPLORER with `!is_mobile_verified && !mobile_check_skipped` to `/mobile-verify` (`frontend_web/src/components/ProtectedRoute.tsx`); login also routes there first. **ACTUAL TODAY — Expo:** identical — `frontend_mobile/app/login.tsx` routes there first; `_layout.tsx` guard keeps unverified users out of protected routes. **Anonymous public boards** (no sign-in) stay open to anyone on both clients — the gate only bites once signed in. **Backend:** `POST /mobile/request-otp/` + `/mobile/verify-otp/` (AU numbers only, `backend/users/api_otp.py`); overseas Explorer skip via `POST /mobile/skip-overseas/` (photo ID stands in).
**Normal case:** locum verifies mobile once, never sees the gate again. **Edge case:** worker with no AU number who is not an overseas Explorer has no path at all. Verified number is locked and can never be changed. **Retry/concurrency:** 60-s resend cooldown; throttles 10/min verify, 5/min resend. **Denied role:** OWNER and ORG_STAFF are not gated by this check. **Payment/notification:** none — but a worker who cannot pass the gate can never apply, so pharmacies never see them.
**RECOMMENDED:** KEEP the current strict rule (option B of the old question: browse after email + mobile). It blocks bots and fake sign-ups before they can reach pharmacies, and it is already built on both clients.
**ALTERNATIVE A — Keep the old grill's recommendation (browse after email, gate applying):** let workers browse all boards after email login; only applying / accepting / booking needs mobile + Verified. Trade-off: friendlier first look, more fake accounts browsing; needs the gate moved from `ProtectedRoute` to the apply/accept actions on both clients.
**ALTERNATIVE B — Nothing until Verified:** also require full Verified status (AHPRA etc.) before browsing. Trade-off: strictest; many workers leave before finishing (GM-02 owns the Verified definition).
**Other (describe) / Defer.**
**Sources:** `frontend_web/src/components/ProtectedRoute.tsx`, `frontend_web/src/pages/login.tsx`, `frontend_mobile/app/login.tsx`, `frontend_mobile/app/_layout.tsx`, `backend/users/api_otp.py`.
**Decision status:** Answered: KEEP as today (recommended), re-confirming ON-Q02. Owner, Grill Me, 24 Nov 2026. Refinement recorded under ON-Q02: until verified as a pharmacist (at least an AHPRA number) Sara cannot browse or take part in the pharmacist hub. Engineering: BL-GM01-3.

### GM01-Q05 — Should sign-in get a second factor (authenticator app), or is email code + mobile check enough?

**Plain English:** today there is no authenticator-app (TOTP) second factor at sign-in. You prove email with a code once at signup, and your mobile once — after that, password alone signs you in. The code even has the 2FA library installed, but nothing uses it at login.

**ACTUAL TODAY — Web and Expo (same):** `django-otp` + `two_factor` installed with `OTPMiddleware` (`backend/core/settings.py`), but no TOTP enforcement was found in the login flow; the only second proofs are the one-time email OTP at signup and the one-time mobile OTP after first login. No "remember this device", no backup codes, no 2FA settings screen on either client.
**Normal case:** password-only sign-in after the one-time checks. **Edge case:** password leaked → account fully open (until a password reset revokes sessions). **Retry/concurrency:** Axes lockout (5 fails / 1 h) is the only brute-force defence; no CAPTCHA on login. **Payment/notification:** a compromised owner account could confirm bookings and trigger payments (GM-13/GM-16 own the money rules).
**RECOMMENDED:** Add optional authenticator-app 2FA for OWNER and ORG_STAFF first (the accounts that move money), later for workers — with backup codes and a "remember device 30 days" option. Severity: medium-high for owners, low for workers.
**ALTERNATIVE A — Keep current logic:** email OTP at signup + mobile check once, password only after that. Trade-off: no work; weakest account security, and the installed-but-unused `django-otp` stays misleading.
**ALTERNATIVE B — SMS code at every sign-in:** reuse the mobile OTP on every login. Trade-off: strong, but SMS costs, delays, and overseas workers without AU numbers cannot sign in.
**ALTERNATIVE C — 2FA mandatory for everyone:** Trade-off: safest, highest drop-off for locums signing in on shift.
**Other (describe) / Defer.**
**Sources:** `backend/core/settings.py` (`django-otp`, `two_factor`, `OTPMiddleware`), `backend/users/api_auth.py` (`CustomLoginView` — no 2FA step), `backend/users/login_security.py`.
**Decision status:** Answered: D, offer extra protection to owners and organisation admins first. It is 2FA like the ChemistTasker admin board: code by email, WhatsApp later, authenticator app; backup codes; remember a device for 30 days; workers later. Owner, Grill Me, 24 Nov 2026. WhatsApp delivery is on the post-grill list. Engineering: BL-GM01-4.

### GM01-Q06 — How many devices can stay signed in, and should there be a "sign out everywhere" button?

**Plain English:** today there is no limit — every sign-in on every device mints a new session, and signing out on one device leaves all the others signed in. There is no list of your devices and no "sign out everywhere".

**ACTUAL TODAY — Web and Expo (same backend):** each login mints a new refresh token (`sid` = new `jti` each time, `backend/users/tokens.py`); rotation blacklists only the rotated token; logout revokes only its own `sid` (`LogoutView`, `backend/users/api_auth.py`); password reset is the ONLY thing that revokes all sessions (`_revoke_user_tokens`, `backend/users/account_deletion.py`). No session list API, no device list, no per-user session cap was found. **Clients:** neither shows active sessions.
**Normal case:** worker signed in on phone + pharmacy computer; signs out on the computer, phone stays in. **Edge case:** phone lost/stolen — owner cannot kill that session except by resetting the password (which also signs *them* out everywhere). **Retry/concurrency:** two devices refreshing at once is safe (deduplicated per instance; `sid` survives rotation). **Payment/notification:** a stolen session keeps receiving push until its refresh expires (up to 90 days).
**RECOMMENDED:** Add "sign out everywhere" (reuse the password-reset revocation path behind a confirm screen) + a simple session list (device, last active, current device marked) on web and Expo. Cap: no hard cap at launch; revisit if abuse appears.
**ALTERNATIVE A — Keep current logic:** no limit, no list, password reset is the only global kill-switch. Trade-off: no work; lost-device recovery is painful and surprising.
**ALTERNATIVE B — One session only:** new login kills all older sessions. Trade-off: simplest to reason about, but breaks the normal phone + computer pattern.
**ALTERNATIVE C — Cap of 5 sessions, oldest evicted:** Trade-off: middle ground, needs eviction rules and messaging.
**Other (describe) / Defer.**
**Sources:** `backend/users/tokens.py`, `backend/users/api_auth.py` (`LogoutView`), `backend/users/account_deletion.py` (`_revoke_user_tokens`, `_revoke_user_sessions`).
**Decision status:** Answered: D, show signed-in devices and offer sign-out everywhere. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-5.

### GM01-Q07 — Fix the "Keep me signed in" inversion? (ticked = 7 days, unticked = 90 days)

**Plain English:** this is the bug-shaped part of GM01-Q01, split out so it can be decided on its own. On the web, ticking "Keep me signed in" gives a 7-day refresh token; leaving it unticked gives a 90-day one. That is backwards from what the words promise, and the phone app never sends the flag at all so it always gets 90 days.

**ACTUAL TODAY — Web:** `CustomTokenObtainPairSerializer` stamps `remember_me=True` → refresh expiry shortened to `JWT_REMEMBER_ME_REFRESH_TOKEN_DAYS` (7); `remember_me=False` → session cookie but token keeps the 90-day lifetime; refresh preserves `remember_me` and the *original* `exp` (never extends). **ACTUAL TODAY — Expo:** no `remember_me` sent → treated as not-False → persistent + 90 days. **Backend:** `backend/users/serializers.py`, `backend/users/sessions.py`, `backend/core/settings.py`.
**RECOMMENDED:** Fix the inversion in the same change as GM01-Q01 (ticked = long, unticked = short). If the owner defers GM01-Q01, at minimum make Expo send `remember_me: false` explicitly so its lifetime is a deliberate choice, not an accident of an omitted field.
**ALTERNATIVE A — Keep current logic:** leave the inversion; document it. Trade-off: zero work, permanent trap for anyone reading the code or the UI.
**ALTERNATIVE B — Remove `remember_me` entirely:** one lifetime for everyone (decide the number in GM01-Q01). Trade-off: simplest code, removes the checkbox users expect.
**Other (describe) / Defer.**
**Sources:** `backend/users/serializers.py`, `backend/users/sessions.py`, `backend/core/settings.py`.
**Decision status:** Answered: C, ticking the box extends the sign-in. Owner, Grill Me, 24 Nov 2026. Lengths: see GM01-Q01 (unticked = 2 hours). Engineering: BL-GM01-1. Websites only; see the owner refinement under GM01-Q01.

### GM01-Q08 — When a session expires mid-use, what should the worker see?

**Plain English:** today there is no single "your session expired, sign in again" moment. Each screen fails on its own; the web app quietly clears your session when you click back into the tab, and the phone app clears it when it restarts. A worker can be mid-form when their session dies.

**ACTUAL TODAY — Web:** no `onAuthFailure` is wired anywhere (`frontend_web/src/config/api.ts` passes no `onAuthFailure` to `configureApi`); a final 401 just throws to the calling screen. `AuthContext` focus/visibility re-check clears tokens if `/me/` fails, and reloads the page if the identity changed. No "session expired" message exists. **ACTUAL TODAY — Expo:** same — no `onAuthFailure` in `frontend_mobile/config/api.ts`; `refreshAccessToken` clears the whole stored session on 400/401; bootstrap treats an unreadable/expired session as signed out. Only the biometric path shows "Your saved session has expired. Please sign in again." **Shared-core** (`shared-core/src/transport/client.ts`) supports `onAuthFailure` — it is simply never passed.
**Normal case:** token expires after 30 min idle; next tap fails. **Edge case:** worker mid-way through a long application form — unsaved input may be lost on the reload (web reloads the whole page on identity change). **Retry/concurrency:** one deduplicated refresh + one retry, then failure.
**RECOMMENDED:** Wire one central handler on both clients: on final 401, save the current route/form state, clear the session, show "Your session expired — sign in again", and return the user to where they were after login. Severity: medium — UX + data-loss.
**ALTERNATIVE A — Keep current logic:** per-screen failures, silent clears, page reload on identity change. Trade-off: no work; workers lose context and get no explanation.
**ALTERNATIVE B — Silent background re-login only:** keep retrying refresh forever. Trade-off: worse — masks revoked sessions and hammers the backend.
**Other (describe) / Defer.**
**Sources:** `shared-core/src/transport/client.ts` (`createApiClient`, `onAuthFailure`), `frontend_web/src/config/api.ts`, `frontend_mobile/config/api.ts`, `frontend_web/src/contexts/AuthContext.tsx` (`synchronizeSession`), `frontend_mobile/context/AuthContext.tsx`.
**Decision status:** Answered: C, explain the expiry and save her place. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-6 (builds on BL-14).

### GM01-Q09 — After sign-in, should the worker return to the page that sent them there? (Web parity)

**Plain English:** today if you tap a link to a specific page while signed out, the web app sends you to sign in — and then dumps you on your dashboard, not the page you wanted. The Next site remembers where you were going; the Vite dashboard does not.

**ACTUAL TODAY — Vite:** `frontend_web/src/pages/login.tsx` always routes by role (mobile-verify → org → owner-setup → role dashboard); `ProtectedRoute` sends logged-out users to `loginHref(path)` (`/login?next=…`) but login never reads `?next=` or `location.state.from`. **ACTUAL TODAY — Next:** `frontend_web/landing_next/migrated/pages/login.tsx` honours the return destination first (`returnDestination()` / `rememberDestination` / `finishDestination`), then role routing. **ACTUAL TODAY — Expo:** no return-to concept — login always routes by role/workspace; deep links are not preserved across sign-in (not verified whether Expo deep links carry a return route — UNKNOWN).
**Normal case:** manager emails a link to a shift; worker taps it signed out; after sign-in they land on the dashboard and must find the shift again. **Edge case:** `?next=` pointing outside the allowlist — `safeNext` in `browser-session.ts` already restricts to `/dashboard|/onboarding|/setup|/kiosk|/hubs|/blog|/news|/content|/calculator|/shifts|/talent|/marketplace|/learning|/how-it-works|/membership|/referee|/organization`, never logout URLs.
**RECOMMENDED:** Make Vite honour `?next=` through the existing `safeNext` allowlist (small change, shared helper already exists). Keep Expo role-routing (phones rarely carry web deep links into sign-in).
**ALTERNATIVE A — Keep current logic:** Vite always lands on the dashboard; Next keeps its return-to. Trade-off: no work; invitation and shift links keep dropping workers on the dashboard.
**ALTERNATIVE B — Return-to on all three clients:** including Expo deep links. Trade-off: most consistent, more work, deep-link handling on Expo was not traced.
**Other (describe) / Defer.**
**Sources:** `frontend_web/src/pages/login.tsx`, `frontend_web/landing_next/migrated/pages/login.tsx`, `frontend_web/landing_next/shared/browser-session.ts` (`safeNext`, `loginHref`, `returnDestination`), `frontend_web/src/components/ProtectedRoute.tsx`.
**Decision status:** Answered: C, take Sara to her linked page on the website (not on the phone app). Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-7.

### GM01-Q10 — Should every onboarding/auth step work on mobile, including the password and OTP screens?

> **Also covers (22 Nov):** ON-Q15 (GM-02), GM-03-Q05 (GM-03), Q-16 (GM-05), GM25-C01 (GM-25), GM26-Q48 (GM-26). Asked once, here.

**Plain English:** the auth screens themselves (sign in, sign up, email code, mobile check, forgot password, reset password) all exist on the phone app — but the Next web app's shared API setup is missing its token-refresh callback, so it is not proven that a signed-in Next session refreshes cleanly. And the old grill's complaint about the mobile "add personal profile" flow belongs to onboarding, not to sessions.

**ACTUAL TODAY — Expo:** public routes in `frontend_mobile/app/_layout.tsx` include `login, register, welcome, verify-otp, forgot-password, reset-password, mobile-verify` — all auth screens exist. **ACTUAL TODAY — Vite:** all equivalent pages exist (`login.tsx`, `register.tsx`, `OTPVerify.tsx`, `MobileOTPVerify.tsx`, `password-reset.tsx`, `ResetPasswordPage.tsx`). **ACTUAL TODAY — Next:** login/register migrated copies exist and mirror Vite, BUT `frontend_web/landing_next/migrated/config/api.ts` passes `getToken` and **no `refreshToken` callback** to `configureApi` — so shared-core API calls from Next cannot refresh on 401; only calls through `browserRequest` (`browser-session.ts`) refresh. Whether the live Next app hits the broken path was not verified.
**RECOMMENDED:** A — full parity for the auth steps (already true for screens) + verify/fix the Next refresh callback before launch (code gap, GM01-Q10a below).
**ALTERNATIVE A — Keep current logic:** screens as-is; Next refresh path unverified. Trade-off: no work; risk of signed-in Next users being dropped to login mid-task.
**ALTERNATIVE B — Mobile basics, rest links to web:** auth on mobile, the rest of onboarding on the web. Trade-off: less to build, phone users switch devices mid-onboarding (the old ON-Q15 option B).
**Other (describe) / Defer.**
**Sources:** `frontend_mobile/app/_layout.tsx`, `frontend_web/landing_next/migrated/config/api.ts`, `frontend_web/src/config/api.ts`, `frontend_web/landing_next/shared/browser-session.ts` (`browserRequest`).
**Decision status:** Answered: A, keep all sign-in steps and check the website (verify the Next refresh path before launch). Owner, Grill Me, 24 Nov 2026. Engineering: BL-14.

### GM01-Q11 — Biometrics on the phone: keep it, and should the web get passkeys? (Expo-only feature)

**Plain English:** on the phone you can unlock your saved session with Face ID or fingerprint instead of typing your password. The web has nothing like it. One detail to fix: the "biometrics on" flag is stored in plain app storage, not in the secure store where the tokens live.

**ACTUAL TODAY — Expo:** enrolment offered after password login (`frontend_mobile/app/login.tsx` `promptForBiometricEnable`); device prompt at startup if a saved biometric user matches the stored session (`frontend_mobile/context/AuthContext.tsx`); flag + `{id, email, name}` in AsyncStorage (`BIOMETRIC_LOGIN_ENABLED`, `BIOMETRIC_LOGIN_USER` in `frontend_mobile/utils/biometricAuth.ts`) — **not SecureStore**; tokens themselves are in SecureStore. Fallback to device passcode is allowed; cancel/fail → password login. **ACTUAL TODAY — Web/Next:** no biometric or passkey login of any kind.
**Normal case:** locum opens the app, Face ID, straight in. **Edge case:** someone adds a new fingerprint to the device — the saved session is still unlocked by the device, which is the platform's own guarantee. **Retry/concurrency:** none (device-local). **Payment/notification:** none.
**RECOMMENDED:** Keep Expo biometrics; move the flag/user record into SecureStore (small fix); do NOT add web passkeys before launch — revisit after GM-01 decisions land.
**ALTERNATIVE A — Keep current logic:** biometrics as-is, flag in AsyncStorage. Trade-off: no work; the flag only records *who* may use biometrics, not a secret — low risk, but inconsistent with the token storage rule.
**ALTERNATIVE B — Remove biometrics:** password only on Expo. Trade-off: simplest, worst daily experience for locums.
**ALTERNATIVE C — Add web passkeys now:** Trade-off: best long-term, large work across all three clients before launch.
**Other (describe) / Defer.**
**Sources:** `frontend_mobile/utils/biometricAuth.ts`, `frontend_mobile/app/login.tsx`, `frontend_mobile/context/AuthContext.tsx`, `frontend_mobile/utils/secureStorage.ts`.
**Decision status:** Answered: OTHER, based on D: keep phone unlock and better protect Sara's details (unlock preference and account details get the same protection as her saved sign-in); websites wait until after launch. Owner addition: support all phone biometrics, i.e. face, fingerprint and PIN code options. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-8.

### GM01-Q12 — If sign-out fails (offline), should the app sign you out anyway or stay signed in?

**Plain English:** today the phone app and the web disagree when the sign-out request fails. On the web (Expo web) it keeps you signed in and tells you to retry. On the phone it signs you out locally but warns the server session may still be alive. The Vite dashboard's failure path was not fully read.

**ACTUAL TODAY — Expo web:** logout failure → alert "Could not sign out. Please check your connection and try again." and the session stays visible (`frontend_mobile/context/AuthContext.tsx` `logout`). **ACTUAL TODAY — Expo native:** logout failure → local sign-out anyway + alert "Signed out on this device, but the server session could not be revoked." — the server session survives until its refresh expires (up to 90 days). **ACTUAL TODAY — Vite:** `logout()` calls `logoutSession` then clears local state; the failure path in `frontend_web/src/contexts/AuthContext.tsx` was not fully read (UNKNOWN — re-check before implementation). **Backend:** logout revokes only its own `sid`; a failed request revokes nothing.
**Normal case:** online sign-out works everywhere. **Edge case:** sign out on a train with no signal — native says you're out but the server disagrees. **Retry/concurrency:** `logoutSession` waits for a pending refresh and holds the refresh lock (web). **Payment/notification:** device push token is deleted only on a *successful* logout call — a failed native logout may keep push arriving after the user thinks they signed out.
**RECOMMENDED:** One rule everywhere: always clear the local session, and queue a "revoke my session" retry for when the connection returns; show "signed out on this device — we'll finish signing out when you're back online" instead of two different alerts. Needs a small outbox (new work).
**ALTERNATIVE A — Keep current logic:** Expo web stays signed in on failure, native signs out locally, Vite as-is. Trade-off: no work; inconsistent and confusing, and the native path leaves a live server session behind.
**ALTERNATIVE B — Never clear locally until the server confirms:** safest server state, worst UX offline (user stuck signed in on a shared device).
**Other (describe) / Defer.**
**Sources:** `frontend_mobile/context/AuthContext.tsx` (`logout`), `frontend_web/src/contexts/AuthContext.tsx` (`logout`), `frontend_web/landing_next/shared/browser-session.ts` (`logoutSession`), `backend/users/api_auth.py` (`LogoutView`).
**Decision status:** Answered: C, sign out now and finish when back online. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-9.

### GM01-Q13 — Password reset signs every device out — keep that, and should the reset link expire?

**Plain English:** today resetting your password kills every session on every device (the only "sign out everywhere" that exists) and also marks your email as verified. The reset link itself has no stated expiry — Django's default token stays valid until you change your password again.

**ACTUAL TODAY — All clients (same backend):** `PasswordResetConfirmAPIView` (`backend/users/api_passwords.py`) sets the new password, sets `is_otp_verified=True`, resets the Axes lockout, and revokes ALL tokens/sessions (`_revoke_user_tokens` / `_revoke_user_sessions`, `backend/users/account_deletion.py`). Request endpoint always answers "If this email exists, a reset link has been sent." (no enumeration), throttled 5/hour. **Clients:** all three show the reset form and return to login on success (`ResetPasswordPage.tsx`, `app/reset-password.tsx`, migrated copy).
**Normal case:** worker forgets password, resets, signs in on their phone — their old laptop session dies too. **Edge case:** reset link forwarded or leaked — usable until the password changes again (no time limit found in code). **Retry/concurrency:** a reset racing an in-flight refresh — revocation wins (refresh rejected, `RevokedSession` checked). **Payment/notification:** none, but a hijacked reset is a full account takeover.
**RECOMMENDED:** Keep the global revocation (it is the safety net for a stolen password). Add a 1-hour link expiry and a "reset requested" email notice so the owner sees unexpected resets.
**ALTERNATIVE A — Keep current logic:** global revocation, no link expiry. Trade-off: no work; leaked links stay usable indefinitely.
**ALTERNATIVE B — Revoke only the current device:** Trade-off: friendlier, but a stolen password stays usable on the attacker's device.
**Other (describe) / Defer.**
**Sources:** `backend/users/api_passwords.py`, `backend/users/account_deletion.py`, `frontend_web/src/pages/ResetPasswordPage.tsx`, `frontend_mobile/app/reset-password.tsx`.
**Decision status:** Answered: C, expire the link and sign out every device. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-10.

### GM01-Q14 — Login defences: keep 5-fails / 1-hour lockout, and should sign-in get a CAPTCHA?

**Plain English:** today five wrong passwords lock the account for an hour (per username + IP), and there is no CAPTCHA on the sign-in screen — only on signup. A bot can try passwords against any email address until the lockout trips.

**ACTUAL TODAY — All clients (same backend):** Axes 5 failures, 1 h cooloff, reset on success (`backend/core/settings.py`, `backend/users/login_security.py`); locked login returns 429 `login_locked` with minutes remaining; wrong credentials return 401 `invalid_credentials` without saying whether the email exists (except correct-password + unverified email reveals `email_not_verified`). Clients show the backend message verbatim. **No CAPTCHA on login** on any client; reCAPTCHA is enforced only on register (`RegisterView`).
**Normal case:** worker mistypes 5 times → locked out for an hour, must reset password. **Edge case:** attacker locks a victim's account by failing 5 times on purpose (username+IP lockout can be abused for denial of service). **Retry/concurrency:** lockout is checked before password verification, so a locked account cannot be brute-forced further.
**RECOMMENDED:** Keep 5/1 h, add CAPTCHA after 3 failed attempts (not on first try — keep honest workers fast), and consider per-IP throttling so one attacker cannot lock many accounts. Severity: medium.
**ALTERNATIVE A — Keep current logic:** 5/1 h, no CAPTCHA anywhere on login. Trade-off: no work; credential-stuffing and lockout-abuse stay possible.
**ALTERNATIVE B — Softer lockout (10 fails / 15 min):** Trade-off: fewer support calls, weaker brute-force defence.
**Other (describe) / Defer.**
**Sources:** `backend/core/settings.py` (Axes), `backend/users/login_security.py`, `backend/users/api_auth.py` (`CustomLoginView`), `frontend_web/src/pages/login.tsx`, `frontend_mobile/app/login.tsx`.
**Decision status:** Answered: OTHER, based on C: a captcha after three wrong passwords; after five wrong attempts a code is sent to the person's email to confirm and retry, or a 1-hour wait. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-11.

### GM01-Q15 — When a worker opens a page they are not allowed to see, should the app say so or silently send them home?

**Plain English:** today if you open a page for another role (or another pharmacy's admin page), the app silently drops you on your own dashboard with no message. You never learn the page exists, and you cannot ask for access.

**ACTUAL TODAY — Web:** `ProtectedRoute` (`frontend_web/src/components/ProtectedRoute.tsx`): wrong role / missing capability / no admin assignment → silent `<Navigate to={resolveDashboardPath(user.role)} replace />`. Not signed in → login with `?next=`. AHPRA-frozen accounts DO get a message ("Account Access Paused" + recovery link). **ACTUAL TODAY — Expo:** `_layout.tsx` root guard redirects to the role home; no 403 page, no message. **Backend:** default permission `IsAuthenticated` (fail closed); per-view permissions decide the rest (GM-05 owns the role model).
**Normal case:** locum pastes an owner's admin link → lands on their own dashboard, confused. **Edge case:** a manager who *should* have access but whose assignment was removed — silent redirect hides the real problem. **Retry/concurrency:** none. **Payment/notification:** none.
**RECOMMENDED:** Show a short "You don't have access to this page" notice with the page name and a "request access" link, then send them home — same on all three clients. Keeps the fail-closed backend, fixes the confusion.
**ALTERNATIVE A — Keep current logic:** silent redirect everywhere. Trade-off: no work; workers cannot tell a bad link from a missing permission, and support gets "the page disappeared" reports.
**ALTERNATIVE B — Show a full 403 page with the reason:** Trade-off: clearest, but reveals which pages exist to users who should not know (minor information leak; keep the message generic).
**Other (describe) / Defer.**
**Sources:** `frontend_web/src/components/ProtectedRoute.tsx`, `frontend_mobile/app/_layout.tsx`, `backend/core/settings.py` (default `IsAuthenticated`).
**Decision status:** Answered: C, explain briefly and let people ask for access. Owner, Grill Me, 24 Nov 2026. Engineering: BL-13 (already listed).

### GM01-Q16 — Should a signed-in worker be able to see an anonymous talent poster's real name? (carried LA-Q12)

> **Merged 22 Nov: asked once, as GM-18-Q13 in GM-18.** Answer it there; this copy stays for its own evidence and is not asked again.

**Plain English:** today anyone who is signed in can read the real name and user ID behind an "anonymous" talent post — only people who are *not* signed in get the masked version. The anonymity promise is broken for every logged-in user.

**ACTUAL TODAY — Web and Expo (same backend):** authenticated `list` / `retrieve` / `feed` / `by_profile` return `author_user_id`, `explorer_user_id`, `explorer_name` via unmasked `ExplorerPostReadSerializer`; only `public_feed` (AllowAny) uses `PublicExplorerPostReadSerializer`, which nulls those fields and shows "Anonymous candidate" when `is_anonymous` (`backend/talent/serializers/explorer.py`, `backend/talent/views/explorer.py`). Both apps consume the leaking authenticated API (old `current`, still true — re-verified).
**Normal case:** owner browses talent board, sees "Anonymous candidate" on the public feed but the real name in the app. **Edge case:** a worker's anonymous post is readable by every other signed-in worker, not just pharmacies. **Payment/notification:** none. **Web/Expo difference:** none — same API, same leak.
**RECOMMENDED:** A — fix before launch: mask identity server-side for all readers except the post owner and (after consent/reveal) the pharmacy the worker chooses; add a consent-based reveal. Severity: high — privacy promise.
**ALTERNATIVE A — Keep current logic:** Trade-off: no work; anonymous posting stays effectively public to signed-in users.
**ALTERNATIVE B — Soon after launch:** fix within the first month. Trade-off: ships the leak to real users.
**ALTERNATIVE C — Not needed:** drop anonymous posting instead. Trade-off: removes the feature rather than fixing it.
**Other (describe) / Defer.**
**Sources:** `backend/talent/serializers/explorer.py` (`ExplorerPostReadSerializer`, `PublicExplorerPostReadSerializer`), `backend/talent/views/explorer.py` (`get_serializer_class`, `feed`, `public_feed`, `by_profile`).
**Decision status:** OPEN (carried from LA-Q12, re-verified at `main` and PR #249 head).

### GM01-Q17 — Should a talent post disappear when its author loses Verified status or their AHPRA lapses? (carried LA-Q13, lapsed-credential half)

> **Merged 22 Nov: asked once, as GM-18-Q14 in GM-18.** Answer it there; this copy stays for its own evidence and is not asked again.

**Plain English:** hidden posts and past-dated posts are now hidden everywhere (fixed since the old grill). But if a worker's verification is revoked or their AHPRA registration lapses, their talent post stays up and readable. Should it hide automatically?

**ACTUAL TODAY — Web and Expo (same backend):** `get_queryset` filters all non-write reads through `_visible_posts` → `is_talent_board_visible` (`backend/talent/models.py`): `hidden_at` → hidden; past latest-availability date → hidden; `FULL_TIME_APPLICATION` always visible; no availability dates → visible. **No check** on Verified status or AHPRA anywhere in visibility. Old `current` also said "paused workers' posts stay listed" — still true on this evidence (not re-verified against the AHPRA pause code — GM-02).
**Normal case:** pharmacist's registration lapses; their post still appears to pharmacies. **Edge case:** `FULL_TIME_APPLICATION` posts bypass even the date check. **Payment/notification:** a pharmacy could book a lapsed worker from a stale post (booking-time gates in GM-12/GM-02 are the backstop).
**RECOMMENDED:** A — fix before launch: hide posts when Verified is revoked or AHPRA lapses (same visibility function, one extra condition); Nursa removes ineligible clinicians from visibility.
**ALTERNATIVE A — Keep current logic:** hide only hidden/past-dated posts. Trade-off: no work; stale-credential posts stay bookable-looking.
**ALTERNATIVE B — Soon after launch:** Trade-off: ships the gap to real users.
**ALTERNATIVE C — Not needed:** rely on booking-time checks only. Trade-off: pharmacies waste time on workers they cannot book.
**Other (describe) / Defer.**
**Sources:** `backend/talent/views/explorer.py` (`get_queryset`, `_visible_posts`), `backend/talent/models.py` (`is_talent_board_visible`).
**Decision status:** OPEN (carried from LA-Q13; hidden/stale half is FIXED and not re-asked).

### GM01-Q18 — Mobile numbers: Australian only, locked forever once verified — keep that?

**Plain English:** today the mobile check only accepts Australian numbers, and once a number is verified you can never change it. An overseas worker without an Australian number can only get in as an Explorer with a photo ID.

**ACTUAL TODAY — Web and Expo (same backend):** `POST /mobile/request-otp/` requires an Australian number (normalised to `61…`); verified number is locked, no change-number flow exists; `POST /mobile/skip-overseas/` is EXPLORER + `OVERSEAS` only, sets `mobile_check_skipped=True`, photo ID stands in (`backend/users/api_otp.py`). Clients show the same screens on both platforms.
**Normal case:** locum verifies their AU mobile once. **Edge case:** worker changes number, or arrives from overseas as a pharmacist (not Explorer) — no path; they are stuck at `/mobile-verify`. **Retry/concurrency:** 60-s resend cooldown. **Payment/notification:** none.
**RECOMMENDED:** Keep AU-only at launch (the product is Australian), but add a change-number flow (re-verify the new number, keep the old one until the new one verifies) and an overseas path for non-Explorer roles via photo ID. Severity: medium — blocks real workers.
**ALTERNATIVE A — Keep current logic:** AU only, locked forever, overseas skip for Explorers only. Trade-off: no work; number changes and overseas pharmacists are support cases.
**ALTERNATIVE B — Accept international numbers:** Trade-off: widest access; SMS costs and fraud risk rise, and the "Australian mobile" identity signal weakens.
**Other (describe) / Defer.**
**Sources:** `backend/users/api_otp.py` (`RequestMobileOTPView`, `VerifyMobileOTPView`, `SkipMobileOverseasView`), `frontend_web/src/pages/MobileOTPVerify.tsx`, `frontend_mobile/app/mobile-verify.tsx`.
**Decision status:** PARTLY ANSWERED: C. Omar keeps his old number until he confirms a new Australian number; overseas workers like Sara can show photo ID if they have no Australian number. Overseas mobile numbers via WhatsApp only: WhatsApp connection is moved to a next stage, see `../POST_GRILL_LIST.md`. Owner, Grill Me, 24 Nov 2026. Engineering: BL-GM01-12.
**Owner resolution (24 Nov 2026, conflict with GM02-Q24 KEEP), owner's words "Overseas Explorers only":** only overseas Explorers may show photo ID instead of the Australian mobile check, as today. No photo-ID path for other roles. BL-GM01-12 builds only the change-number flow: the old number stays until the new Australian number is confirmed.

### GM01-Q19 — Email/mobile codes: keep 6 digits / 10 minutes / 5 tries, and is the test-mode code display safely off in production?

**Plain English:** the codes are 6 digits, live 10 minutes, and 5 wrong tries lock you out for 15 minutes. Separately, there is a test setting that returns the mobile code inside the app response instead of sending an SMS — the code itself gates it so it cannot be on in production by default; the remaining risk is a staging/local misconfiguration.

**ACTUAL TODAY — All clients (same backend):** email OTP: 6 digits, hashed, 10-min expiry, 5 fails → 15-min lockout (`VerifyOTPView`, `backend/users/api_otp.py`; constants `OTP_MAX_FAILED_ATTEMPTS = 5`, `OTP_LOCKOUT_MINUTES = 15` defined in `backend/users/otp.py:14,17`); mobile OTP: 10-min expiry, 60-s resend cooldown, throttles 10/min verify / 5/min resend. `MOBILE_OTP_DISPLAY_IN_APP` (`backend/core/settings.py:654-658`, verified at head `97c4543e`) returns `debug_otp` in the response when on — "Test environments show the code in the app instead of sending SMS". **Senior-review correction (downgraded):** the flag is code-gated — `env.bool("MOBILE_OTP_DISPLAY_IN_APP", default=DEBUG) and (APP_ENV in {local, dev, development, test, staging})` — so it cannot be on in production via the default. The residual risk is staging/local misconfiguration (staging is in the allowed set and staging holds copied production users), not a production default. Resend always answers generically ("If this email is eligible…").
**Normal case:** code arrives by email/SMS, entered within 10 minutes. **Edge case:** slow email delivery (>10 min) → code dead on arrival; worker must resend. **Retry/concurrency:** resend while a code is live — does it invalidate the old code? Not traced (UNKNOWN — check `RequestMobileOTPView`/`ResendOTPView` before implementation). **Payment/notification:** SMS costs per send.
**RECOMMENDED:** Keep 6 digits / 10 min / 5 tries. Confirm the staging deploy does not enable `MOBILE_OTP_DISPLAY_IN_APP` with production-like data, and add a startup check that refuses to boot with it on outside test settings (code gap, downgraded from a production risk to a staging/local misconfiguration risk). Consider 15-min email codes if delivery is slow in testing.
**ALTERNATIVE A — Keep current logic:** same timings, test-mode setting as code-gated. Trade-off: no work; a misconfigured staging deploy could still leak codes.
**ALTERNATIVE B — Longer codes / authenticator instead:** 8 digits or TOTP (see GM01-Q05). Trade-off: more secure, more friction.
**Other (describe) / Defer.**
**Sources:** `backend/users/api_otp.py`, `backend/users/otp.py:14,17`, `backend/core/settings.py:654-658` (`MOBILE_OTP_DISPLAY_IN_APP`).
**Decision status:** Answered: C, keep the code rules (6 digits, 10 minutes, 5 tries) and protect real accounts (test-mode code display never with real account data). Owner, Grill Me, 24 Nov 2026. Engineering: BL-17 (existing).

---

## Part D — The SINGLE first decision question

**Ask GM01-Q04 first** — "Must a worker verify their mobile before they can browse anything?"

Why first: it is the live behaviour that contradicts the old grill (ON-Q02), it gates the entire worker journey on both clients, and every later GM-01/GM-02 answer (what "Verified" unlocks, what the boards show) depends on it. It is also the only carried old question whose KEEP option is factually wrong about current code.

**Question as asked to the owner (one question, plain English first):**

> Today, after you sign in with email and password, a pharmacist, assistant, technician or Explorer must verify an Australian mobile number (or, for overseas Explorers, a photo ID) before you can see *any* dashboard page — the app sends you to the mobile-check screen first. The old grill said workers could "browse everything after email login". That is not what the app does. Should we keep the strict mobile check before browsing, or let workers look around after email and only check their mobile when they apply?

**Options:**

- **A — Keep current logic (RECOMMENDED): Browse after email + mobile.** What the code does today on web and Expo. Blocks bots and fake sign-ups before they reach pharmacies; already built on both clients. Downside: a worker with no Australian number who is not an overseas Explorer has no way in, and a verified number can never be changed (see GM01-Q18).
- **B — Browse after email, gate applying (the old grill's recommendation).** Workers see all boards after email login; the apply button asks them to finish mobile + verification checks. Friendlier first look; more fake accounts browsing; needs the gate moved from `ProtectedRoute` to the apply/accept actions on both clients.
- **C — Nothing until Verified.** Strictest: also require full Verified status (AHPRA etc.) before browsing. Many workers leave before finishing. (GM-02 owns what "Verified" means.)
- **Other (describe) / Defer.**

**Evidence:** `frontend_web/src/components/ProtectedRoute.tsx`, `frontend_web/src/pages/login.tsx`, `frontend_mobile/app/login.tsx`, `frontend_mobile/app/_layout.tsx`, `backend/users/api_otp.py`. Anonymous public boards stay open to anyone under every option.

**Second question after this one:** GM01-Q01 (session lifetimes / remember-me inversion).

---

## Part E — Gaps: code gaps vs decision gaps

### Code gaps (no owner decision needed — build/fix once confirmed; still NO code in this phase)

| # | Gap | Code to touch | Notes |
|---|---|---|---|
| CG-01 | Next migrated API client has no `refreshToken` callback | `frontend_web/landing_next/migrated/config/api.ts` | Verify whether the live Next app hits this path; `browserRequest` refresh covers only calls made through it (GM01-Q10) |
| CG-02 | No central `onAuthFailure` on Vite or Expo | `frontend_web/src/config/api.ts`, `frontend_mobile/config/api.ts`, `shared-core/src/transport/client.ts` (supports it, never passed) | Final 401 throws per-screen; no "session expired" UX (GM01-Q08) |
| CG-03 | Vite login ignores `?next=` / return path | `frontend_web/src/pages/login.tsx` | `safeNext` + `returnDestination` helpers already exist in `browser-session.ts` (GM01-Q09) |
| CG-04 | Expo biometric flag + user stored in AsyncStorage, not SecureStore | `frontend_mobile/utils/biometricAuth.ts` | Tokens are in SecureStore; the flag should match (GM01-Q11) |
| CG-05 (DOWNGRADED on senior review, verified at head `97c4543e`) | `MOBILE_OTP_DISPLAY_IN_APP` staging/local handling | `backend/core/settings.py:654-658`, deploy settings | Code-gated: `default=DEBUG` AND `APP_ENV` in {local, dev, development, test, staging} — cannot be on in production via default. Residual risk is staging/local misconfiguration (staging is in the allowed set); confirm the staging deploy does not enable it with production-like data (GM01-Q19) |
| CG-06 | Vite logout failure path not fully traced | `frontend_web/src/contexts/AuthContext.tsx` (`logout`) | Re-read the catch path before implementation (GM01-Q12) |
| CG-07 | Resend-while-live: does a new OTP invalidate the old one? | `backend/users/api_otp.py` (`ResendOTPView`, `RequestMobileOTPView`) | Not traced (GM01-Q19) |
| CG-08 | Next `ProtectedRoute` parity assumed, not line-checked | `frontend_web/landing_next/migrated/` route guards | Vite's was read in full; Next's was not (F05) |
| CG-09 | Which screens open WebSocket tickets (socket auth UX on expiry) | Clients' socket usage, `WsTicketView` | `ws-ticket` traced backend-only (F13) |

### Decision gaps (owner must choose first — the Part C questions)

GM01-Q01 (session lifetimes), Q03 (unverified-email block), Q04 (mobile gate — FIRST), Q05 (TOTP 2FA), Q06 (concurrent sessions / sign-out everywhere), Q07 (remember-me inversion), Q08 (expired-session UX), Q09 (return-to), Q10 (mobile parity + Next refresh), Q11 (biometrics/passkeys), Q12 (offline logout), Q13 (reset link expiry), Q14 (login CAPTCHA/lockout), Q15 (denial UX), Q16 (anonymous talent masking), Q17 (lapsed-credential visibility), Q18 (mobile numbers), Q19 (OTP timings/test mode). Plus carried constraints: no `is_active=False` as a suspension shortcut (Part B).

---

## Part F — Implementation backlog (SEPARATE — FROZEN until the owner answers)

**Do not start any item below until its owner decision is recorded in Part C.** This backlog exists so that, once decisions land, implementation starts from a clear spec with exact files. No branch, no PR, no code change was made in this phase.

| Backlog item | Depends on (owner decision) | Files / functions to touch | Tests to add / update |
|---|---|---|---|
| BL-01 Session lifetimes + remember-me fix | GM01-Q01, GM01-Q07 | `backend/users/serializers.py`, `backend/users/sessions.py`, `backend/core/settings.py`, `frontend_web/src/pages/login.tsx`, `frontend_mobile/utils/nativeIdentityTransport.ts`, `frontend_mobile/app/login.tsx` | Login lifetime matrix (web ticked/unticked, Expo), refresh-expiry cases |
| BL-02 Mobile gate: keep / move / tighten | GM01-Q04 | `frontend_web/src/components/ProtectedRoute.tsx`, `frontend_web/src/pages/login.tsx`, `frontend_mobile/app/login.tsx`, `frontend_mobile/app/_layout.tsx`, apply/accept actions if moved | Gate matrix per role (all 6 roles × verified/unverified × client) |
| BL-03 Email-verification UX (incl. change-email if chosen) | GM01-Q03 | `frontend_web/src/pages/OTPVerify.tsx`, `frontend_mobile/app/verify-otp.tsx`, `backend/users/api_otp.py` | Unverified-login, resend, lockout cases |
| BL-04 TOTP 2FA (owners first, if chosen) | GM01-Q05 | `backend/users/api_auth.py` (`CustomLoginView`), new 2FA enrolment/verify endpoints, both login screens, settings screen | Enrol/verify/backup-code/recovery cases |
| BL-05 Session list + "sign out everywhere" | GM01-Q06 | New `GET /users/sessions/` + `POST /users/sessions/revoke-all/` (reuse `_revoke_user_tokens`), web + Expo settings screens | Multi-device login/logout/revoke cases |
| BL-06 Central expired-session handler | GM01-Q08 | `frontend_web/src/config/api.ts`, `frontend_mobile/config/api.ts` (pass `onAuthFailure`), both `AuthContext`s | Expired mid-form, identity-change reload cases |
| BL-07 Vite return-to (`?next=`) | GM01-Q09 | `frontend_web/src/pages/login.tsx` (use `safeNext`/`returnDestination`) | Deep-link → login → return cases |
| BL-08 Next refresh callback | GM01-Q10 (code gap CG-01) | `frontend_web/landing_next/migrated/config/api.ts` | Next 401 → refresh → retry case |
| BL-09 Biometric flag → SecureStore; web passkeys (if chosen) | GM01-Q11 | `frontend_mobile/utils/biometricAuth.ts`, `frontend_mobile/utils/secureStorage.ts` | Biometric enrol/unlock/mismatch cases |
| BL-10 Offline-logout rule + revoke retry | GM01-Q12 | `frontend_mobile/context/AuthContext.tsx`, `frontend_web/src/contexts/AuthContext.tsx`, `browser-session.ts` (`logoutSession`) | Offline logout on web/native cases |
| BL-11 Reset-link expiry (1 h if chosen) + reset notice email | GM01-Q13 | `backend/users/api_passwords.py`, email templates | Expired-link, global-revocation cases |
| BL-12 Login CAPTCHA after N failures | GM01-Q14 | `backend/users/api_auth.py`, `backend/users/login_security.py`, both login screens | Lockout + CAPTCHA cases |
| BL-13 Denial notice + request-access | GM01-Q15 | `frontend_web/src/components/ProtectedRoute.tsx`, `frontend_mobile/app/_layout.tsx` | Wrong-role navigation cases |
| BL-14 Talent identity masking for signed-in readers | GM01-Q16 | `backend/talent/serializers/explorer.py`, `backend/talent/views/explorer.py` (`get_serializer_class`) | Anonymous post read as owner / other worker / public |
| BL-15 Hide posts on lapsed Verified/AHPRA | GM01-Q17 | `backend/talent/models.py` (`is_talent_board_visible`), `backend/talent/views/explorer.py` | Lapsed-credential visibility cases |
| BL-16 Change-number flow + overseas path for non-Explorers | GM01-Q18 | `backend/users/api_otp.py`, `MobileOTPVerify` screens (web + Expo) | Number-change, overseas pharmacist cases |
| BL-17 OTP timings + test-mode guard | GM01-Q19 (partly code gap CG-05, downgraded on senior review) | `backend/users/api_otp.py`, `backend/users/otp.py`, `backend/core/settings.py:654-658`, startup check | Code expiry/lockout, `debug_otp` not enabled on staging with production-like data |

**Ordering note:** BL-02 (mobile gate) first after the first decision, then BL-01/BL-07/BL-08 (session plumbing), then BL-14/BL-15 (privacy fixes flagged "before launch" in the old grill), then the rest in owner-priority order. GM-02 (worker onboarding/credentials) owns the "Verified" definition that GM01-Q04/Q17 depend on — sequence GM-02's Verified decision before implementing BL-15.

---

## Appendix — Evidence index (per-question source links)

- Backend auth: `backend/users/api_auth.py` (`RegisterView`, `CustomLoginView`, `CustomTokenRefreshView`, `LogoutView`, `CurrentUserView`, `WsTicketView`), `backend/users/sessions.py` (`_is_web_client`, `_cookie_kwargs`, `_set_auth_cookies`, `_clear_auth_cookies`, `_build_authenticated_user_payload`), `backend/users/authentication.py` (`CookieJWTAuthentication`, `enforce_browser_csrf`, `EmailBackend`), `backend/users/serializers.py` (`CustomTokenObtainPairSerializer`, `CustomTokenRefreshSerializer`, `UserRegistrationSerializer`), `backend/users/api_otp.py` (`VerifyOTPView`, `ResendOTPView`, mobile OTP views, `SkipMobileOverseasView`), `backend/users/api_passwords.py`, `backend/users/login_security.py`, `backend/users/tokens.py` (`RefreshToken`, `notify_auth_changed`), `backend/users/models.py` (`User`, `RevokedSession`, `SELF_REGISTRATION_ROLES`), `backend/users/urls.py`, `backend/users/account_deletion.py` (`_revoke_user_tokens`, `_revoke_user_sessions`), `backend/core/settings.py` (`SIMPLE_JWT`, Axes, throttles).
- Shared-core: `shared-core/src/transport/client.ts` (`createApiClient`, 401 → refresh → retry → `onAuthFailure`), `shared-core/src/transport/application.ts` (`configureApi`), `shared-core/src/domains/auth/browserOperations.ts` (`browserLoginSession`, `browserVerifyEmailOtp`, `browserResendEmailOtp`, `browserRegisterAccount`, `browserRequestPasswordReset`).
- Web: `frontend_web/src/pages/login.tsx`, `register.tsx`, `OTPVerify.tsx`, `MobileOTPVerify.tsx`, `password-reset.tsx`, `ResetPasswordPage.tsx`; `frontend_web/src/contexts/AuthContext.tsx`; `frontend_web/src/components/ProtectedRoute.tsx`; `frontend_web/src/utils/tokenService.ts`; `frontend_web/src/config/api.ts`; `frontend_web/landing_next/shared/browser-session.ts` (`refreshBrowserSession`, `browserRequest`, `logoutSession`, `watchSession`, `claimUserBrowserStorage`, `safeNext`, `loginHref`); `frontend_web/landing_next/migrated/pages/login.tsx`, `migrated/config/api.ts`.
- Expo: `frontend_mobile/app/login.tsx`, `register.tsx`, `verify-otp.tsx`, `mobile-verify.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `_layout.tsx`; `frontend_mobile/context/AuthContext.tsx`; `frontend_mobile/utils/authSession.ts`, `secureStorage.ts`, `biometricAuth.ts`, `nativeIdentityTransport.ts`, `apiClient.ts`; `frontend_mobile/config/api.ts`.
- Talent (GM-01-adjacent): `backend/talent/views/explorer.py` (`ExplorerPostViewSet`, `get_queryset`, `_visible_posts`, `feed`, `public_feed`, `by_profile`), `backend/talent/serializers/explorer.py` (`ExplorerPostReadSerializer`, `PublicExplorerPostReadSerializer`), `backend/talent/models.py` (`ExplorerPost.is_talent_board_visible`, `is_anonymous` default True).
- Old sources: PR #184 `docs/qa/launch-grill/questions.json` (142 Qs), `docs/qa/launch-grill/AUDIT.md` (35 gaps), `docs/qa/shift-lifecycle/OWNER_DECISION_REGISTER.md`; PR #204 `docs/qa/project-grill/AREA_MAP.md`, `QUESTION_INVENTORY.md`, `DECISION_LEDGER.md` (30 carried), `BASELINE_AND_GAPS.md`, `INTERVIEW_PLAYBOOK.md`, `PROGRESS.md`, `README.md`; Issue #250.

*End of GM-01 documentation. No code was changed. No branch or PR was created — the parent agent will assemble and raise the PR after all areas are done and reviewed.*


---

## Added 2026-11-21: waiting owner decisions (review of PR #267)

Evidence refs: `pr257:` = `origin/agent/pr257-int` at `21add924` (Expo app + newest backend), `main:` = `origin/main` at `8ccf8f77` (web as deployed). Each question is asked once, recommendation first. Source: the orchestrator's waiting-decision list of 21 Nov (items W-01 to W-17, mapped in [`../OWNER_GRILL.md`](../OWNER_GRILL.md) section 3).

### GM01-Q04: earlier owner answer (added 2026-11-21)
The owner answered the old ON-Q02 on 23 Oct 2026 with **KEEP**. The "today" text shown then said signed-in workers browse every board, but the code already sent PHARMACIST / OTHER_STAFF / EXPLORER to the mobile check first (Part B above). Because that answer was given against a wrong description, GM01-Q04 is asked once more, with this note shown first. If the owner confirms KEEP of the real behaviour (browse after email + mobile), close it with no code change.
