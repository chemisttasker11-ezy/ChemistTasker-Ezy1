# Connected public email-verification recovery

This production-mode test mounts real Next email verification, its canonical
sign-in and the scoped public shifts board. Browser identity requests go through
the actual Next BFF to a synthetic loopback server. No email is sent, no real
credential is used, and no account or application is created.

1. In `frontend_web/landing_next`, build with
   `HUB_API_URL=http://127.0.0.1:5114 PLATFORM_API_URL=http://127.0.0.1:5114 NEXT_TELEMETRY_DISABLED=1 npm run build`.
2. Copy `.next/static` and `public` to the corresponding standalone directories.
   From `.next/standalone/frontend_web/landing_next`, run with
   `HOSTNAME=127.0.0.1 PORT=5113 HUB_API_URL=http://127.0.0.1:5114 PLATFORM_API_URL=http://127.0.0.1:5114 NEXT_TELEMETRY_DISABLED=1 node server.js`.
3. In `frontend_web/e2e`, run
   `CT_RUN_OTP_RECOVERY=1 npx playwright test frontend-connected-otp-recovery.spec.mjs --workers=1`.

The browser blocks traffic to other origins. The synthetic API allows only the
expected verification and login requests, plus the normal refresh bootstrap,
and checks the explicit CSRF and origin contract for verification and login.
The test keeps invalid-code and ambiguous service-unavailability states
distinct, checks that a held or accepted verification cannot submit again, and
keeps the explicit board scope and hash through the successful sign-in.
`CT_OTP_ORIGIN` and `CT_OTP_API_PORT` can replace the loopback ports.
Optionally set `CT_OTP_EVIDENCE` for screenshots or `CT_AXE_SCRIPT` for a scoped
accessibility check. Use `CT_OTP_BASELINE=1` with the original source only.
