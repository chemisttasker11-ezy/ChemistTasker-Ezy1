# Connected Next and Vite dashboard evidence

This fixture tests the actual built public dashboard bridge, canonical sign-in, and
authenticated pharmacist workspace behind the production-mode Next rewrite. It
uses a signed-out browser and a synthetic loopback identity endpoint; it is not
Django, staging, whole onboarding, a device test, or a live sign-in. The protected
document and Vite assets are never replaced by a stub.

Use the installed repository dependencies and a local Playwright Chromium.
Defaults are 4781 (Next), 4782 (Vite), and 4783 (the fixture, started by Playwright).

1. In `frontend_web`, build with
   `VITE_API_URL=/api/v1 VITE_PUBLIC_SITE_ENABLED=1 VITE_PUBLIC_SITE_URL=http://127.0.0.1:4781 npm run build`.
   Serve that build with `./node_modules/.bin/vite preview --host 127.0.0.1 --port 4782 --strictPort`.
2. In `frontend_web/landing_next`, build with
   `DASHBOARD_INTERNAL_URL=http://127.0.0.1:4782 DASHBOARD_PUBLIC_URL=http://127.0.0.1:4781 PLATFORM_API_URL=http://127.0.0.1:4783 NEXT_TELEMETRY_DISABLED=1 npm run build`.
   Copy `.next/static` and `public` into `.next/standalone/frontend_web/landing_next/.next/static`
   and `.next/standalone/frontend_web/landing_next/public`, respectively. From that
   standalone directory run
   `HOSTNAME=127.0.0.1 PORT=4781 PLATFORM_API_URL=http://127.0.0.1:4783 NEXT_TELEMETRY_DISABLED=1 node server.js`.
3. In `frontend_web/e2e`, run
   `CT_RUN_CONNECTED_DASHBOARD=1 npx playwright test frontend-connected-dashboard-handoff.spec.mjs --workers=1`.
   The suite validates loopback and blocks browser requests to other origins.
   Optionally set `CT_AXE_SCRIPT` to a local axe-core script and
   `CT_CONNECTED_EVIDENCE_DIR` to capture comparison plates. The workspace uses
   the same exact source on arrival and reload, not a before/after redesign.

The fixture accepts only its generated session cookie and checked synthetic login.
The route audit contains methods, endpoints and fixture-state booleans, never a
cookie, password, authorization token, or real user record. Third-party assets
and browser sockets are deliberately blocked. A synthetic posted slot proves the
actual workspace renders data scoped to the pharmacist role; no real records or
other user workflows are touched.
