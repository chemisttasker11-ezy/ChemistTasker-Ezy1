# Public resource route checks

These checks use a production build on loopback. They cover the signed-out
learning page, the legacy Contact URL, and navigation in the clinical-tool
preview. No contact form submission, real account, provider call, patient
input, clinical calculation, dosing advice or clinical validation is tested.

1. Install the normal landing and e2e dependencies. In
   `frontend_web/landing_next` build and start the app with
   `HUB_API_URL=http://127.0.0.1:4994 PLATFORM_API_URL=http://127.0.0.1:4994 NEXT_TELEMETRY_DISABLED=1`
   and bind the local server to `127.0.0.1:4993`. For a standalone build,
   copy `.next/static` and `public` into the matching standalone app.
2. From `frontend_web/e2e`, run
   `CT_RUN_PUBLIC_RESOURCES=1 npx playwright test frontend-public-resources.spec.mjs --workers=1`.
3. Optionally set `CT_AXE_SCRIPT` to a local axe-core script and
   `CT_PUBLIC_RESOURCES_EVIDENCE` to a local screenshot directory.
   To use different loopback ports, set `CT_PUBLIC_RESOURCES_ORIGIN` and
   `CT_PUBLIC_RESOURCES_API_PORT` and match the server's fixture API origin.

The public editorial fixture accepts only reads, supplies one fictional article
and illustration, and leaves the browser's real routing and page render intact.
Outage and confirmed empty have distinct visible states; only outage can retry.
