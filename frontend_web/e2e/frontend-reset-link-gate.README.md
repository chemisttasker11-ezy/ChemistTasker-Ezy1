# Password reset link gate: local production verification

Both actual production Web builds render the form only after an explicit non-consuming check. The two-host Playwright fixture uses a disposable token and synthetic returns. Next forwards through its actual same-origin API proxy to a fixture on 127.0.0.1; Vite's same-origin API is intercepted in Playwright. No real email, user, session, or password is used.

1. Build Vite with `VITE_API_URL=/api/v1 VITE_PUBLIC_SITE_URL=http://127.0.0.1:5531` and serve it with `vite preview --host 127.0.0.1 --port 5532 --strictPort`.
2. Build Next with `DASHBOARD_INTERNAL_URL=http://127.0.0.1:5532`, `DASHBOARD_PUBLIC_URL=http://127.0.0.1:5531`, `PLATFORM_API_URL=http://127.0.0.1:5533`, `HUB_API_URL=http://127.0.0.1:5533`, `NEXT_PUBLIC_SITE_URL=http://127.0.0.1:5531`, and `NEXT_TELEMETRY_DISABLED=1`. Copy `.next/static` and `public` to the standalone app and start it on 127.0.0.1:5531 with the same environment.
3. In `frontend_web/e2e`, run `CT_RUN_RESET_LINK_GATE=1 npx playwright test frontend-reset-link-gate.spec.mjs --workers=1`. The suite supplies 127.0.0.1:5533 itself.
4. The Django `users.test_password_link_check` contract tests use a separate in-memory database and synthetic users to verify existing ordinary-vs-invitation expiry, non-mutating check, generic negatives, throttling, and authoritative one-time confirmation.

These checks do not represent live rollout or installed-device testing.
