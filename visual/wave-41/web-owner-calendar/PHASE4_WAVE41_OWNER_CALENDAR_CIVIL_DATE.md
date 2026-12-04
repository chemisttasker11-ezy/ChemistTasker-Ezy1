# Phase 4 Wave 41 · Owner Calendar civil date

**Exact candidate:** `4682139a5098e26bc0677563deca77c9c15ccdf8`; tree `6576e971bf39569ce84d20f7ac0501ea87b78143`  
**Exact baseline:** `13a178b9ca40ed162fba54d53c31f7767fedba00`  
**Surface:** authenticated Vite `/dashboard/owner/calendar`, existing owner pharmacy picker.

## User outcome

A link for **13 January 2027** now opens 13 January even if the browser's today is **4 December 2026**. Choosing another owned pharmacy keeps the January day. The month view and daily overview issue reads only for the selected month/day, instead of bouncing through today's date. Calendar keeps its existing branding and title, pharmacy picker, actions and layout.

The owner route now opts into the already-proven one-way link date handling used by the delegated Calendar. Explicit day/month/Today changes update the link; a valid link drives the rendered date and read scope. An invalid date falls back once to today using the existing canonical pharmacy policy, and unrelated query data is retained. An authorized work-note link still opens the exact note; deliberately choosing a different date no longer lets the old note steal the date back. The owner scope gate, role/permission policies, backend, note requests and delegated/organization/worker route ownership are not otherwise changed.

## Evidence

- **16 exact owner Chromium cases**, including 390/1440 light/dark direct, switch, and today controls; explicit month/day/Today, malformed date plus unknown site, note link, and browser Back. Every January link and switch used only its valid site's January feed and exact requested day/daily overview. Same-month day changes don't reload the monthly feed. All four settled Today controls are pixel-identical to the baseline above a 1% channel tolerance.
- **7 exact neighboring Chromium controls** retain delegated switch plus late network response fencing, Worker booked-day calendar, manager overview/history, stale-scope eviction, unchanged mapped write rejection for a work note, W39 assignee authority race. All genuine fixture reads were local, and the existing note-write check was intercepted by its synthetic receiver. No live writes or providers. Complete Vite production build and app TypeScript passed.
- The baseline reproduced wrong December reads and URL oscillation (direct), and loss of the selected January day (owner pharmacy switch). Baseline JSON captures the exact render/query churn. Candidate 390 dark switch retains the visual composition and changes only the painted date text in the comparison. See `screens/baseline-dark-390-owner-switch-after.png` → `screens/candidate-dark-390-owner-switch-after.png`; direct and true Today pairs are included. Selected January visual evidence shows a loaded date on both viewports, not merely a route string.
- This is exact synthetic Web evidence, not installed native, hosted CI, provider, screen reader, or whole-scope release acceptance.

## Replay

Use the exact source and pre-existing pinned tooling. Build from `frontend_web` with `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w41-candidate`, serve that build on localhost, and place `playwright.local.mjs` beside the e2e spec. From `frontend_web/e2e`, run `CT_OWNER_CALENDAR_PORT=46946 CT_OWNER_CALENDAR_SCREENSHOTS=1 CT_OWNER_CALENDAR_RESULTS=/tmp/w41-results CT_OWNER_CALENDAR_SOURCE=$(git rev-parse HEAD) node node_modules/@playwright/test/cli.js test --config playwright.local.mjs`. The restricted Chromium runner accepts `CT_CHROMIUM=/path/to/chromium`; run one `--grep` case per process in that environment. `baseline-probe.mjs` is the standalone pre-fix comparison. Verify the packet with `sha256sum -c SHA256SUMS`.
