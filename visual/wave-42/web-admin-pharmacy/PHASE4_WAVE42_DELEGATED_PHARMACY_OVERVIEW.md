# Phase 4 Wave 42 · Delegated Pharmacy Overview recovery

**Candidate:** `2538c3550b44c18aa3bfc7552bfb88267c0ad9c1`  
**Target:** `/dashboard/admin/101/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101` (and the existing exact alias).

A transient profile read failure had the same generic dead-end notice as a missing or denied pharmacy. It now shows a direct **Retry pharmacy details** control. One activation sends one existing GET for the same exact pharmacy assigned by the current Admin context. It does not refresh the whole page, rewrite the route, choose a fallback pharmacy, load team data before profile verification, or write anything.

Terminal 403 and 404 show a different unavailable state without offering a misleading retry or inferring why a site is missing. A 200 response with the wrong pharmacy or a missing name also cannot authorize Overview or team reads. A scope/session change clears the page and cancels stale profile reads. Existing server and role authority remain unchanged. An approved loaded Overview, its controls, and its styling remain unchanged.

Retry stays in the current dialog-free journey: keyboard focus moves to the busy region while checking, returns to Retry on another temporary failure, and moves to the pharmacy heading after success. The action uses the existing warning/brand tokens and a 44 px height; no component system or package was added.

## Verified

- **20 exact synthetic Chromium checks:** 390/1440 in light and dark across repeated 503→same-site recovery, initial healthy, terminal 403 and terminal 404; separate controls for wrong-site 200, incomplete matching 200, actual delegated assignment navigation while an old retry was held, and another tab establishing a different account while a retry was held. The old requests never triggered an old-team read. Two unchanged delegated assignment display/selection journeys also passed.
- **Complete Vite app TypeScript and production build** passed on the exact candidate. All domain calls were local fixtures; no writes, hosted checks, merge, deployment, or live provider/financial operations.
- **Eight scoped axe checks** found no violations. Painted Retry text **10.901:1 light / 15.339:1 dark**; top and left ring **9.923:1 light / 8.084:1 dark**. Busy focus ring **9.956–10.545:1 light / 8.130–8.206:1 dark** against the actual sampled surface. These scoped results are not blanket WCAG or assistive-technology acceptance.
- Four actual settled healthy Overview images are pixel-identical to the baseline above a 1% channel tolerance. Compare `baseline-dark-390-transient-blocked.png` with `candidate-dark-390-focused.png`, plus the pending/recovered pair. Light/dark 390/1440 receipts identify exact active URI and reads. The original baseline only recovered after manual whole-document reload, and it gave no possible in-page action.

## Replay

Build from `frontend_web` using the repository’s locked dependencies and `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w42-candidate`. Serve Vite Preview on localhost. Place `playwright.local.mjs` alongside the checked-in e2e specs and use `CT_ADMIN_PHARMACY_PORT=46956 CT_ADMIN_PHARMACY_SCREENSHOTS=1 CT_ADMIN_PHARMACY_RESULTS=/tmp/w42-results CT_ADMIN_PHARMACY_SOURCE=$(git rev-parse HEAD) CT_ADMIN_PHARMACY_AXE_FILE=/path/to/axe.min.js node node_modules/@playwright/test/cli.js test --config playwright.local.mjs`. The restricted Chromium runner supports `CT_CHROMIUM=/path/to/chromium` with one test per process via `--grep`. Derive actual PNG ratios with `python3 sample-overview-focus.py screens`; recheck the packet with `sha256sum -c SHA256SUMS`.
