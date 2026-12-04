# Phase 4 Wave 40 · Delegated Calendar pharmacy selection

**Candidate:** `8e9c504c5782a4c658732ca9711c03fb81d627f7`, tree `15fd81b05d6633f8c293eb2ab4e348354170224c`  
**Surface:** Delegated manager at `/dashboard/admin/{pharmacyId}/calendar`.

## What changed

The Calendar picker used to change only the query pharmacy while the fixed delegated path restored its own pharmacy, repeatedly remounting the Calendar and loading the other site's data on the wrong pathname. The date could also revert to today's date during that remount. The picker now navigates once to the selected pharmacy's genuine delegated route and carries the validated civil date plus internal workspace. A site-bound note deep link is not carried to the destination. Direct links and browser Back continue to use the exact authorized route. Calendar maintains its current look and direct controls.

The mounted scope comes from the existing authorized and active `AdminScopeProvider`, never the pharmacy query. The picker offers only the intersection of backend Calendar scopes and active delegated assignments. A directory-only, owner-only, inactive or Calendar-ineligible site cannot become a delegated picker target. The check does not grant access or impersonate an assignment: the existing parent route/active persona guard and all backend authority still apply. Mismatched incoming query values normalize under the existing layout without issuing reads for the mismatched site. A missing routed server scope shows the existing unavailable view instead of selecting another pharmacy. The owner Calendar still uses its original query-based selector.

## Verified browser evidence

- **13 candidate journeys:** four 390/1440 light/dark delegated switches preserve 13 December with browser clock frozen at 4 December; four matched owner stable-date controls remain on the Owner path. Five added controls cover non-assignment rows/mismatched query, direct Beta and browser Back, delayed Alpha feed/daily/directory and actual distinct staff, missing routed scope, and an invalid date plus deliberate day selection. All tested delegated animation-frame receipts paired the correct route and view; all scoped request starts matched the pathname's pharmacy ID. Each main switch recorded one navigation and one destination feed/daily/directory read each.
- **7 neighboring browser controls:** existing booked-locum read-only calendar, manager overview/history, scope revocation with delayed data, Wave 39 authority fence, scoped staff retry, an explicit general note and existing backend 400 note behavior. Full application TypeScript and Vite build passed. All network requests were local synthetic fixtures, with writes intercepted only in those existing validations; no live provider or staging calls.
- The four settled Owner target captures are pixel-identical to baseline above a 1% raster channel tolerance at matched widths/themes. This work changes authority, routing and state, not palette, branding or components; candidate typography, spacing, and picker layout use existing styles.
- No Playwright result is native, deployment, full accessibility, or release acceptance.

## Visuals and replay

See `screens/baseline-dark-390-admin-switch-off-current-date-after.png` and its sidecar versus `screens/candidate-dark-390-admin-switch-after.png` and `screens/candidate-dark-390-admin-switch.json`. The original fixture's final frames varied because it was oscillating; the JSON captures the transitions and incorrect scoped reads, not just the eventual display. In the candidate, route changes, calendar frame states and request-start scope are recorded before and after. Before/after visuals are also included at 390/1440 light/dark for the candidate. The standalone baseline fixture lives in `baseline-probe.mjs`; set `CT_TODAY=2026-12-04` to reproduce the non-today case.

With existing locked dependencies, build Vite from `frontend_web` using `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w40-candidate`, then serve preview on loopback. Place `playwright.local.mjs` beside the checkout's e2e spec. Run from `frontend_web/e2e`: `CT_CALENDAR_SWITCH_PORT=46934 CT_CALENDAR_SWITCH_SCREENSHOTS=1 CT_CALENDAR_SWITCH_RESULTS=/tmp/w40-results CT_CALENDAR_SWITCH_SOURCE=$(git rev-parse HEAD) node node_modules/@playwright/test/cli.js test --config playwright.local.mjs`. Restricted single-process Chromium accepts `CT_CHROMIUM=/path/to/chromium`; run one test per process with `--grep` in that environment. Confirm the evidence download with `sha256sum -c SHA256SUMS`.

## Separate known owner-path issue

The unchanged owner-only route still uses its original two-way date mirroring. With browser clock at 4 December and an explicit non-current 13 December link, the original owner probe records repeated date query replacements between those dates before eventual instability/settling. See `screens/baseline-dark-390-owner-switch-off-current-date.json`. The stable owner picker control aligns clock and selected date to test the unchanged pharmacy selector without masking the pre-existing date risk. No owner non-current-date acceptance is claimed; track it as a separate owner-only date-state correction.
