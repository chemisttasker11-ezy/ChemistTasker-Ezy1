# Wave 34: personal completed-shift History recovery (Vite)
Route: `/dashboard/pharmacist/shifts/history?workspace=platform` under the PHARMACIST Platform workspace without a pharmacy selector. Exact candidate and parents: [source record](source.txt). This is targeted synthetic Vite proof, not full Phase 4, installed-device/staging/live evidence, or release acceptance.

## Finding / correction
The initial completed-shift GET returned 503. The older page announced a short message, then displayed **No past shifts yet** despite not having any verified data and provided no direct retry. The adjacent Booking outcomes GET succeeded. Four matched reproductions cover 390×960 and 1440×960, light and dark.

The route now distinguishes pending, failure, successful-empty, and successful-loaded. The scoped error says **Couldn’t load your past shifts** and offers the existing GET via **Retry past shifts** (minimum 44px). Only booked-history content changes; independently fetched outcomes continue to show their own statuses and case link. Retry uses the same principal, path and query; same account/route reads can never use an old response or handler after scope transitions or browser-session rotation. Keyboard Enter retries and hands focus to the stable Past shifts region without jumping to the page root. It never replays another action. Before pressing the button, no state change is attempted. Other Staff, manager, admin, Public/Community/Confirmed boards, pricing, permissions, dates, review writes, backend contracts and Phase 3 are not part of this change.

The existing DashboardContentState owns typography, placement, outlines and status tokens. The treatment intentionally preserves Shift Centre’s photographic/brand policy and all established page composition; there was no redesign and no decorative addition. Review the failure and its context next to a *real* verified empty screenshot, not just the transient notification. Full screenshot dimensions are 390×960 or 1440×960; figures use the same synthetic identity, route, fixed date, timezone, data, theme and fixture.

| Width and theme | Before, settled 503 | After, settled 503 |
| --- | --- | --- |
| 390 light | [Before](screens/baseline-390-light-outage.png) | [After](screens/candidate-390-light-outage.png) |
| 390 dark | [Before](screens/baseline-390-dark-outage.png) | [After](screens/candidate-390-dark-outage.png) |
| 1440 light | [Before](screens/baseline-1440-light-outage.png) | [After](screens/candidate-1440-light-outage.png) |
| 1440 dark | [Before](screens/baseline-1440-dark-outage.png) | [After](screens/candidate-1440-dark-outage.png) |

The same folder retains the transient snackbar, verified-empty, verified-populated, keyboard focus, in-flight retry and recovered states across all four viewport/theme combinations. Three of eight successful-empty / successful-populated pairs are pixel-identical. Of the others, no pair exceeds 29 differing pixels at a 1% tolerance; slight rasterization/focus-independent shell differences do not change the screens ([measurements](visual-comparison.txt)).

## Verification
- 13/13 scoped Chromium checks on candidate and 13/13 matched reproduction/healthy controls on old baseline. Four recovered cases: 503 → keyboard Enter → exactly one additional read to `/api/v1/my-history-shifts/?page=1` → existing card with 18 Nov 2026, 09:00–17:00 and unchanged invoice action. One `GET /api/v1/booking-history-outcomes/?side=worker` with no pharmacy locator, stable case link, and no extra call from the retry. Ordinary pharmacist History did not fetch Outcomes until its existing opt-in was used. No rendering exceptions, unexpected requests, external requests or test writes. Expected fixture-only auth transport may run, never real auth/providers.
- 16 scoped automated axe passes: normal and focused error, verified-empty and verified-populated at each matched viewport/theme; no violations. This is not production WCAG certification or screen-reader acceptance. Browser keyboard checked explicitly.
- 12/12 mounted History/Confirmed/Outcomes checks. Covers double activation, in-flight suppression, verified-empty, A→B→A route/read isolation, stale callbacks and browser-session rotation, and existing manager/admin and Other Staff Outcomes. Production Vite build and full Vite app TypeScript passed.
- Applied the existing design-system hierarchy and semantic tokens, Impeccable hardening/craft floor (truthful states, actionable copy, focus, responsive proof), and Senior Package Testing principles (exact source, isolated scenario, retained evidence). Synthetic payment, case and review actions were not executed against any service. No remote publication or remote gates were done within this lane. Independent design review is a separate gate; these notes are the implementing lane’s self-review.

## Replay
Check out both SHAs from `source.txt` in separate worktrees. Prepare exact checkout Shared Core and Vite deps following repository instructions; install the committed Playwright harness and Chromium. Run:
```bash
# App build in frontend_web of both worktrees; use /tmp/w34-history-before or /tmp/w34-history-after
VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w34-history-after
node node_modules/vite/bin/vite.js preview --outDir /tmp/w34-history-after --host 127.0.0.1 --port 46846 --strictPort
# Serve the other checkout's baseline build on port 46847.
# From candidate frontend_web/e2e, copy playwright.local.mjs alongside tests.
export CT_HISTORY_SCREENSHOTS=1
export CT_HISTORY_AXE_FILE=/absolute/path/to/existing/axe-core/axe.min.js
# Local runner requires each --grep test in a fresh Chromium process when using its single-process binary.
# Omit CT_CHROMIUM for standard Playwright-installed Chromium.
CT_HISTORY_PORT=46846 CT_HISTORY_RESULTS=/tmp/w34-after-result \
  node node_modules/@playwright/test/cli.js test --config playwright.local.mjs --grep 'recover using keyboard.*390px light'
CT_HISTORY_BEFORE=1 CT_HISTORY_PORT=46847 CT_HISTORY_RESULTS=/tmp/w34-before-result \
  node node_modules/@playwright/test/cli.js test --config playwright.local.mjs --grep 'recover using keyboard.*390px light'
# Repeat for 390px dark, 1440px light, 1440px dark, and 'verified empty' / 'verified populated'.
# Separate mode control: --grep 'keeps outcomes opt-in'
```
The fixture intercepts API responses, never starts a real backend, and blocks external origins. The baseline is the exact reproduced probe source; the only Vite/Shared Core source delta from it to the candidate's branch base is unrelated Roster coverage UI, listed in `source.txt`. No visual golden was overwritten.
