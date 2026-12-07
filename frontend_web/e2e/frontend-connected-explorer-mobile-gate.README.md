# Connected Next and Vite Explorer mobile-verification evidence

This loopback fixture tests the real production-mode dashboard bridge,
canonical sign-in, Next mobile verification, and actual Vite Explorer
overview. No Django data, provider, message, real phone/email/account, staging
or installed-device evidence. The runner controls a disposable local API
and serves the actual dashboard document and assets, never a stub page.

1. Build Vite from `frontend_web` with `VITE_API_URL=/api/v1`,
   `VITE_PUBLIC_SITE_ENABLED=1` and
   `VITE_PUBLIC_SITE_URL=http://127.0.0.1:5471`. Serve its production build
   on `127.0.0.1:5472` with strict port selection.
2. Build Next from `frontend_web/landing_next` with
   `DASHBOARD_INTERNAL_URL=http://127.0.0.1:5472`,
   `DASHBOARD_PUBLIC_URL=http://127.0.0.1:5471`,
   `PLATFORM_API_URL=http://127.0.0.1:5473` and `NEXT_TELEMETRY_DISABLED=1`.
   Follow the [existing handoff procedure](frontend-connected-dashboard-handoff.README.md)
   to copy static assets and serve the standalone build on `127.0.0.1:5471`.
   Keep all origins fixed to loopback; don't substitute staging or production.
3. From `frontend_web/e2e`, use local Playwright Chromium:
   `CT_RUN_CONNECTED_EXPLORER=1 npx playwright test frontend-connected-explorer-mobile-gate.spec.mjs --workers=1`.
   Optionally set `CT_CONNECTED_EXPLORER_EVIDENCE_DIR` to capture frames.
   Playwright owns the API server on `127.0.0.1:5473`.

The fixture returns an unverified Explorer through login; the real browser
must show mobile verification before requesting an Explorer workspace.
A real form submission gets a seeded synthetic invalid response, and the
input stays visible. The valid response is held until the test verifies
that no dashboard read or duplicate submit occurred. After release,
the real Next dashboard chooses the Explorer persona and Vite renders the
authenticated overview with fixture content from the exact role endpoint.
Reload reuses the synthetic HttpOnly cookie, not another sign-in or code
request. Network receipts contain method/path and boolean state only,
never credentials or code digits.
