# M2 Sign-in first slice: status for the owner's integration decision

29 November 2026, Brisbane. Candidate: `m2/` (local source archive on `7dd48c6b`). Nothing integrated, committed or pushed.
**State: backend, web and Next verified; challenge-screen accessibility fixed on all three clients (13:45). Native Expo evidence
is still PENDING: blocked on memory, owner to run locally (steps under "Open").**

## Source
- Manifest `m2-source-manifest.tsv`: 20 changes (frozen copy `m2-source-manifest.frozen-20261129.tsv`: 16). Added 13:47 by the
  accessibility fix: `frontend_mobile/components/ui/Button.tsx` (new, optional `selected` prop); the three `login.tsx` files were re-edited.
  New since freeze:
  `backend/users/two_factor.py`, `backend/users/sign_in.py`, `backend/users/test_gm01_session_security.py` (single-use challenge),
  and `frontend_mobile/utils/nativeIdentityTransport.ts` + `frontend_mobile/context/AuthContext.tsx` were re-edited (trusted-device storage). `next-env.d.ts`, rewritten by `next dev`, was restored to the baseline.

## Gates (logs in this folder)
| Gate | Result | Log |
|---|---|---|
| Backend SQLite: `users core.test_public_error_surface core.test_settings chat.test_session_revocation notifications.test_session_revocation` | 207/208 | `m2-test.log` |
| Same labels on PostgreSQL 127.0.0.1:55433 (db `chemisttasker_m2`) | 207/208 | `m2-pg.log` |
| Migration drift | No changes detected | `m2-drift.log` |
| Shared-core full (one worker) | 572/572 | `m2-shared-core-test.log` |
| Shared-core / Vite / Next / Expo type checks | pass (empty logs = no errors) | `m2-shared-core-types.log`, `m2-web-types.log`, `m2-next-types.log`, `m2-expo-types.log` |
| Architecture boundaries / API v1 cutover | pass | `m2-audit-architecture-boundaries.log`, `m2-audit-api-v1-cutover.log` |
| Shared-core boundary audit | SKIPPED: archive has no git base; run it on the integration branch | `m2-audit-shared-core-boundary.log` |
| Signed-in API checks (native + browser) | 44/44 | `m2-api-checks.log` (script `m2-api-checks.py`) |
| **Rerun after the accessibility fix (13:45):** shared-core full, one worker | 572/572 (72 files) | `m2-a11y-shared-core-test.log` |
| Rerun: Vite (`tsconfig.app.json`) / Next / Expo `tsc --noEmit` | pass (empty logs) | `m2-a11y-web-types.log`, `m2-a11y-next-types.log`, `m2-a11y-expo-types.log` |
| Rerun: architecture boundaries / API v1 cutover | pass | `m2-a11y-audit-architecture-boundaries.log`, `m2-a11y-audit-api-v1-cutover.log` |

Backend gates were not rerun after the accessibility fix: it changed no backend file. `landing_next/next-env.d.ts` still matches `baseline.tar` (Next dev was not started).

The one backend error is `users.tests.BrowserTokenExposureTests.test_expo_origin_cannot_spoof_native_login_or_skip_cookie_csrf`
(`RawPostDataException` from the cookie CSRF check on `/users/ws-ticket/` in `users/authentication.py`). It is in the approved base:
the frozen M2 candidate changed no backend file and failed identically. Pre-existing; not M2 scope.

Gate-runner note: `run-local-backend.ps1` under Windows PowerShell 5.1 (no PowerShell 7 here) stops at the first stderr line
("Creating test database") and still exits 0, so its `test`/`pg` logs are empty and the exit code is meaningless. I ran the same
environment through a bash wrapper. The shared script needs `$ErrorActionPreference = 'Continue'` around the native call (owner's call; I did not edit it).

## Fixes made
1. **Expo regression (mine, small):** M2's `AuthContext.tsx` imported `expo-secure-store` directly, which broke 3 shared-core
   mobile-lifecycle tests. Trusted-device read and write now both live in `nativeIdentityTransport.ts` (`rememberTrustedDevice`).
2. **Single-use sign-in challenge (Codex B, gpt-6.2-sol; reviewed):** a completed challenge could be completed again with another
   valid factor for up to 10 minutes. Now a used challenge is refused (`invalid_two_factor_challenge`) for completion and for email
   resend, checked before any code is verified; the marker is an atomic add in the `security` cache keyed by a SHA-256 of the token;
   wrong codes do not burn the challenge. 3 new tests.
3. **Challenge nonce (mine, one line):** two challenges issued for the same user within one second were byte-identical, so a
   fresh challenge could be refused as used. Challenges now carry a random nonce (not compared). The old backup-code test now uses
   fresh challenges.
4. **Challenge-screen accessibility, agy findings 1, 2, 3 and 8 (Codex B, gpt-6.1-terra medium; reviewed and accepted).** Brief
   `m2-review-tools/brief-m2-challenge-a11y.md`, run `m2-review-tools/codex-m2-a11y/result.json`, pre-edit copies in
   `m2-review-tools/pre-a11y/`. On Vite `src/pages/login.tsx`, Next `landing_next/migrated/pages/login.tsx` and Expo `app/login.tsx`:
   - method buttons: `aria-pressed` (web); Expo `Button` gets an optional `selected` prop merged into `accessibilityState`, and the
     selected method uses the primary style. The redundant "Selected method: ..." text is gone.
   - during the challenge: heading "Verify it's you" (Expo subtitle "Enter your security code to finish signing in."), submit
     "Verify and sign in"; Forgot Password and Register hidden on web; Expo hides "New to ChemistTasker? Create account" (Forgot was
     already hidden). Terms and Privacy links stay.
   - focus moves to the code field when the challenge appears and when the method changes (`inputRef`/`ref` + effect).
   - method label and hint: "Email code" / "Enter the 6-digit code we emailed you."; "Authenticator code" / "Enter the 6-digit
     code from your authenticator app."; "Backup code" / "Enter one of your backup codes. Each code works once." Numeric keypad
     (`inputMode`/`number-pad`) for email and authenticator only. No validation, logic or API change.
   Live check, Vite on 5194 (persona `tfa-bothr4`, password step only, challenge not completed): heading and button text right,
   `aria-pressed` true on the selected method only, focus on the "Email code" field (numeric), after switching to Backup the focus
   and hint followed and the keypad went to text; Forgot/Register links absent. Next has the same code and passes its type check;
   it was not opened in a browser (memory). Expo is source + type check only (see native evidence below). Tab title unchanged.

## Enrolment stays off
`APP_TWO_FACTOR_ENROLLMENT_ENABLED` is env-only (default False). Verified live: owner `/users/2fa/` reports `eligible: false`;
`2fa/email/start/` and `2fa/authenticator/start/` return 403, also with client-supplied flag fields. No client calls an enrolment
operation. The staff admin TOTP (`/account/two_factor/`) is separate and does not touch API devices.

## Signed-in checks (disposable M2 preview: API 18094, Vite 5194, Next 3094)
API (`m2-api-checks.log`): email / authenticator / backup challenge; wrong code; resend wait 60 s and throttle; used challenge +
same code refused; used challenge + different factor refused; expired (11 min) and tampered challenge refused; native challenge
refused in a browser; native trusted device skips the challenge, does not carry to another account, is refused as a browser cookie;
browser trusted device = HttpOnly 30-day cookie, never in the body; other browser challenged; unticked "keep me signed in" = 2-hour
refresh, session cookie; captcha after 3 wrong passwords; refused without captcha; 5th failure locks for 1 hour and emails a
recovery code; right password alone stays locked; password + recovery code signs in; signup correction moves the account, the new
address gets a code, the old address + token cannot correct again, cannot sign in, and is free to register again.

Browser (Claude preview): Vite email-code challenge -> landed on `?next` (`/dashboard/owner/invoice`); same browser later skipped the
challenge and kept `?next`; no JWT, challenge or correction value in storage or URL; trusted cookie invisible to page script.
Next public login: backup-code challenge + trust -> kept `?next` (`/dashboard/pharmacist/shifts/community`).
Dev-only artefact: Next (3094) and Vite (5194) are different origins in local dev, so Vite's per-origin sign-in marker is missing
right after a Next sign-in (cookie valid, `/users/me` 200). Production serves both on one origin; not an M2 defect.

Preview-only adjustments (candidate unchanged): file inbox (`m2_review_settings`), and the server captcha check stubbed to accept one
local token because Google's test secret no longer passes arbitrary tokens. The Google widget round-trip itself was not exercised
(agy's screenshots show "Invalid site key" for the test key on 127.0.0.1).

## agy evidence
- **Web-viewport evidence (not native):** 32 PNGs in `m2-visual-web/` (Vite and Next: sign-in, challenge, backup method, code sent,
  use different account, captcha, locked; Vite OTP correction closed/open; desktop 1440x900 and phone 390x844). Report:
  `m2-visual-web-run/result.json` (agy g2, visual lane). No token or code in any URL; no horizontal overflow at 390 px. No blockers.
- **Native Expo evidence: PENDING, owner to run locally.** Not collected: memory. No emulator, Metro or agy native run was
  started, and `m2-visual-expo/` does not exist yet. Steps under Open.

agy findings (should-fix unless marked):
1. Method buttons show the active method only visually (no `aria-pressed`). New M2 UI. **FIXED (fix 4).**
2. During the challenge the heading, tab title and button still read "Welcome Back" / "LOGIN", and Forgot Password / Register stay. New M2 UI. **FIXED (fix 4), apart from the browser tab title, which is left as is.**
3. Focus is not moved to the challenge/code field after the password step. New M2 UI. **FIXED (fix 4).**
4. Vite buttons have no visible keyboard focus ring (pre-existing).
5. Phone targets under 44 px on both clients (mostly pre-existing; the new method buttons on Vite are 37 px).
6. Vite OTP page teal (#00a99d) fails 4.5:1 contrast (pre-existing).
7. Vite auth pages have no semantic headings (pre-existing).
8. Polish: one "Security code" label for all methods; no format or single-use hint. New M2 UI. **FIXED (fix 4).**
9. Polish: long emails wrap or clip at 390 px; "Use a different account" keeps the email (acceptable).

## Open
1. **Native Expo evidence: PENDING, owner to run locally.** Needed: challenge, trusted device in secure storage, account swap,
   locked state and native return on the SDK 58 dev client (`com.chemisttasker.expolocal`, emulator CT_PR165).
   **Blocker, with numbers (29 Nov):** free RAM of 15.6 GB was 1.1 GB (93% used) at 13:40, 0.8 GB (95%) during the gates, 3.1 GB
   (80%) at 13:47 and 2.0 GB (87%) at 13:49. Most of it was other Claude sessions (~4.7 GB) and m3's Rust build. The emulator
   (`-memory 2048` guest plus host overhead, about 2.5 GB) and Metro (about 1-1.5 GB) need about 4 GB, which would breach the
   playbook's 90% ceiling (14.0 GB). The orchestrator rule is no emulator below about 4 GB free. Not started.
   **Owner steps (Git Bash, from `playground/grill-m1-m14-approved-20261129`; each long-running step in its own terminal):**
   1. Check memory first: at least 4 GB free.
   2. API: if nothing listens on 18094, `bash m2-review-tools/m2preview.sh serve` (at 13:49 it was still running, PID 35852, left
      by the earlier M2 session).
   3. `bash m2-review-tools/m2-expo.sh emulator` and wait for the Android home screen.
   4. `bash m2-review-tools/m2-expo.sh metro` (Metro 8094 from `m2/frontend_mobile`, API `http://127.0.0.1:18094/api/v1`).
   5. `bash m2-review-tools/m2-expo.sh reverse` (needs both 18094 and 8094 in the list), then open the dev client and load
      `http://localhost:8094`.
   6. Personas: unused set **r5** (seeded 13:50): `.e2e/authenticated/m2/m2-personasr5.json` (backup codes; local only, never
      paste them). Password = `E2E_TEST_PASSWORD` in `m2-review-tools/m2preview.sh`. Codes sent by email land in `.e2e/authenticated/m2/mail`.
   7. Capture into `m2-visual-expo/` and label it NATIVE: sign-in; challenge (`tfa-bothr5`: the selected method button
      reads "selected" in TalkBack, the field is focused, the hint changes per method); backup code + "Trust this device" -> signed in;
      sign out and sign in again -> no challenge (trusted device); "Use a different account" -> back to email/password; locked
      state (`tfa-emailr5`, 5 wrong passwords); native return (open a deep link with `returnTo`, sign in, land on that route).
      No code or token visible in any screenshot, route or report.
   8. Stop Metro and the emulator afterwards, and the API if you started it.
   Or, when memory allows, a Claude session can dispatch this to agy (g2 or g3, `--no-sandbox --lane visual`, no model/effort
   override) with these steps.
2. Owner decisions: see below.

## Questions for the owner (my calls; confirm or change)
- Single-use challenge depends on the shared `security` cache (Redis in production). If that cache is down, two-factor sign-in fails
  closed with a server error. My call: keep fail-closed.
- The 2-hour browser session applies to the unticked box on Vite and Next; trusted devices are 30 days. No change made.
- Pre-existing items 4-7 above: fix in M2 or leave to a design pass? My call: leave them, fix only the new challenge UI.

## Before new enrolment is switched on (`m2/M2_TWO_FACTOR_ROLLOUT.md` reviewed)
The plan is sound. What must be true first:
1. Vite, Next and Expo challenge + recovery verified on one server, including native secure storage and native return (Expo still open).
2. Single-use challenge (done here) and the base `ws-ticket` CSRF test error understood.
3. A trusted-device list with per-device revoke. Today trusted devices can only be revoked all at once (sign out everywhere or
   password change bump the version); there is no per-device revoke and no list.
4. Setup, backup-code regeneration, disable and device-management screens on all three clients (no client has them yet).
5. Account and security events (new device, factor added/removed, lockout, recovery code) routed through M14's mandatory app + email
   delivery with retries and dedup; today the codes go by direct email only.
6. Production config checked: `APP_TWO_FACTOR_ENROLLMENT_ENABLED` unset/false, `security` cache on Redis, real reCAPTCHA site/secret
   pair per domain, cookie Secure/SameSite on the real origin.
7. Rollback: switching the flag off keeps existing enrolled users signing in (tested: `test_enrollment_gate_keeps_existing_factor_login_working`).
8. Accessibility findings 1-3 fixed on all three clients: done in source 29 Nov (fix 4); Vite checked live; Expo on device still pending (Open 1).
