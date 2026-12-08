# Phase 4 acceptance status

## Candidate

- Source `b83ee1e2edb6f8a55db8f70d2c95eef5c62be0e9`, tree `5fdcf52bb913d2fe816a5b429e150b1709e3dcb0`. The source delta after the complete route-sweep checkpoint changes two test harnesses and two compact Expo label treatments with their focused tests. Web, backend, kiosk and Public Next product subtrees were unchanged for the corresponding checks.
- **546/546 inventoried client-route entries have a scoped check:** 304 Expo, 193 Vite, 48 Public Next, and one kiosk renderer route. Some entries have permission-denial, redirect, or browser-fallback evidence only. The count does not close the 15 cross-platform journeys or prove release readiness.

## Verified local candidate preflight

| Check | Result | Scope |
| --- | --- | --- |
| Shared Core | **1,259 passed across 135 files** | Repaired the team-cover test seam without weakening its required consent, scope or offline-write assertions. Native payroll harness exercises the actual locked-period guard, including wrong-period, open and busy controls. The TypeScript dependency source-map warning did not fail the run. |
| Vite Web connected browser cohort | **48 passed** | Locally built same-origin dashboard; synthetic browser fixtures for selected role/auth boundaries, chat, booking-to-invoice, team cover and attendance, leave, offers, and Talent Board. Not a real-backend sign-off. |
| Public Next production build and browser cohort | **10 passed** | Local signed-out navigation, hero and typography, imagery, keyboard controls, contrast and visual difference between the teal escalation section, mobile promo and navy footer, and selected public recovery. |
| Standalone kiosk renderer | **46 passed** | The isolated `/kiosk.html` renderer with synthetic bridge/backend: keyboard/PIN, QR and offline recovery, retry, manager access, and receipts. Not an MSI, Windows installation, WebView2 or actual device proof. |
| Expo scoped browser and type checking | **Passed** | Exact 8 worker-settings and 7 owner-profile browser checks re-ran after compact visual fixes. Android and iOS JavaScript/Hermes bundling passed on the preceding candidate; the later copy-and-wrap-only exact candidate gets a separate bundle check. These are not installed builds. |
| Targeted Django SQLite | **66 passed, 28 skipped** | 94 targeted cases discovered, with PostgreSQL-only and other explicit skips not accepted as passes. Exact unchanged backend scope: payroll, roster recovery and authority, cover terms, timesheet read audit, time zones and push preferences. |
| Independent browser design spot review | **Reviewed; two compact fixes verified** | Public photos and headline, pale teal escalation, lavender app promo and navy footer, and 320/1280 kiosk ready and recovery samples. At 320px/140%, the qualifications dropdown label now fits and owner Terms/Privacy can wrap. This is visual sample evidence, not native design sign-off. |

The initial mixed Web/Kiosk browser attempt used the wrong origin or entry for some fixtures. The displayed counts are from the corrected independent Web, Public and standalone kiosk runs. Failed attempts were not accepted as product evidence. The earlier Shared Core run found failing harness seams; the complete corrected suite was rerun, not selectively waived.

## What remains

- A first genuine local SQLite-backed browser run completed one case; the browser crashed in subsequent flows and the local servers became unavailable, so no overall result was accepted. A fresh rerun is under way with Playwright’s matching Chrome, using isolated synthetic accounts and captured emails. A separate loopback PostgreSQL 16 contract run is also in progress. Complete the remaining Senior Package cross-client and connected journeys and independent integrated acceptance. Browser fixtures alone cannot substitute for either of those checks.
- Verify Android/iPhone bundles separately from installed-device acceptance. Run test builds on approved real Android/iPhone devices (hosted physical devices can supply hardware) and the Windows kiosk MSI on a suitable licensed Windows VM or device. Keep real camera, notifications, entitlement-dependent checks and any required target device/peripheral behavior separate.
- Obtain explicit approval for any external device service use, build upload/signing change, merge or deployment. Controlled staging and operational launch acceptance have not been started or signed off.
