# Phase 4 acceptance status

## Candidate

- Source `f4d7f832ee9de8142eb31ce070967a87b32e8268`, tree `08b526ee2f4064f7fd18beffcad699ccd0731bd8`. The source delta after the complete route-sweep checkpoint changes only two test harnesses. Web, kiosk and Public Next product subtrees were unchanged from their preflight builds.
- **546/546 inventoried client-route entries have a scoped check:** 304 Expo, 193 Vite, 48 Public Next, and one kiosk renderer route. Some entries have permission-denial, redirect, or browser-fallback evidence only. The count does not close the 15 cross-platform journeys or prove release readiness.

## Verified local candidate preflight

| Check | Result | Scope |
| --- | --- | --- |
| Shared Core | **1,259 passed across 135 files** | Repaired the team-cover test seam without weakening its required consent, scope or offline-write assertions. Native payroll harness exercises the actual locked-period guard, including wrong-period, open and busy controls. The TypeScript dependency source-map warning did not fail the run. |
| Vite Web connected browser cohort | **48 passed** | Locally built same-origin dashboard; synthetic browser fixtures for selected role/auth boundaries, chat, booking-to-invoice, team cover and attendance, leave, offers, and Talent Board. Not a real-backend sign-off. |
| Public Next production build and browser cohort | **10 passed** | Local signed-out navigation, hero and typography, imagery, keyboard controls, contrast and visual difference between the teal escalation section, mobile promo and navy footer, and selected public recovery. |
| Standalone kiosk renderer | **46 passed** | The isolated `/kiosk.html` renderer with synthetic bridge/backend: keyboard/PIN, QR and offline recovery, retry, manager access, and receipts. Not an MSI, Windows installation, WebView2 or actual device proof. |
| Expo scoped browser and type checking | **Passed for the final focused route wave** | See exact Expo route evidence. Android/iOS bundle preflight was started separately; no install claim. |

The initial mixed Web/Kiosk browser attempt used the wrong origin or entry for some fixtures. The displayed counts are from the corrected independent Web, Public and standalone kiosk runs. Failed attempts were not accepted as product evidence. The earlier Shared Core run found failing harness seams; the complete corrected suite was rerun, not selectively waived.

## What remains

- Complete the exact-candidate seeded real-Django browser cohort (fresh isolated SQLite and synthetic accounts) and the remaining Senior Package backend, cross-client and connected journeys, including the planned role/pharmacy variants and independent integrated visual approval. The browser fixture cohort does not substitute for PostgreSQL checks or this complete package.
- Verify Android/iPhone bundles separately from installed-device acceptance. Run test builds on approved real Android/iPhone devices (hosted physical devices can supply hardware) and the Windows kiosk MSI on a suitable licensed Windows VM or device. Keep real camera, notifications, entitlement-dependent checks and any required target device/peripheral behavior separate.
- Obtain explicit approval for any external device service use, build upload/signing change, merge or deployment. Controlled staging and operational launch acceptance have not been started or signed off.
