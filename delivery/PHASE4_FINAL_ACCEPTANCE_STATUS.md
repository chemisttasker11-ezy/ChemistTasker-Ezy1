# Phase 4 acceptance status

## Candidate

- Source `939174816c6860cf4253a4294ff4add470b6ca58`, tree `4bf1950dbc2b92cc5a631c12fc6e9a32065af4cc`. The source delta after the complete route-sweep checkpoint changes three test harnesses and two compact Expo label treatments with their focused tests. Web, backend, kiosk and Public Next product subtrees were unchanged for the corresponding checks.
- **546/546 inventoried client-route entries have a scoped check:** 304 Expo, 193 Vite, 48 Public Next, and one kiosk renderer route. Some entries have permission-denial, redirect, or browser-fallback evidence only. The count does not close the 15 cross-platform journeys or prove release readiness.

## Verified local candidate preflight

| Check | Result | Scope |
| --- | --- | --- |
| Shared Core | **1,259 passed across 135 files** | Repaired the team-cover test seam without weakening its required consent, scope or offline-write assertions. Native payroll harness exercises the actual locked-period guard, including wrong-period, open and busy controls. The TypeScript dependency source-map warning did not fail the run. |
| Vite Web connected browser cohort | **48 passed** | Locally built same-origin dashboard; synthetic browser fixtures for selected role/auth boundaries, chat, booking-to-invoice, team cover and attendance, leave, offers, and Talent Board. Not a real-backend sign-off. |
| Public Next production build and browser cohort | **10 passed** | Local signed-out navigation, hero and typography, imagery, keyboard controls, contrast and visual difference between the teal escalation section, mobile promo and navy footer, and selected public recovery. |
| Standalone kiosk renderer | **46 passed** | The isolated `/kiosk.html` renderer with synthetic bridge/backend: keyboard/PIN, QR and offline recovery, retry, manager access, and receipts. Not an MSI, Windows installation, WebView2 or actual device proof. |
| Expo scoped browser and type checking | **Passed** | Exact 8 worker-settings and 7 owner-profile browser checks re-ran after compact visual fixes. See the separate exact Android/iPhone bundle receipt below. Scope tests and bundles are not installed builds. |
| Targeted Django SQLite | **66 passed, 28 skipped** | 94 targeted cases discovered, with PostgreSQL-only and other explicit skips not accepted as passes. Exact unchanged backend scope: payroll, roster recovery and authority, cover terms, timesheet read audit, time zones and push preferences. |
| Targeted PostgreSQL 16.16 contracts | **111 passed** | Isolated loopback database: roster/attendance locking and publication, authority, team cover and payroll. Migration drift reported no changes. The broader serializer/domain suite is running separately. |
| Static routing, architecture and deployment preflight | **Passed; 11 audit tests passed** | Native route discovery, frontend static wiring, Shared Core package and transport boundaries, API v1 cutover, and static production routing; Django deployment-security configuration and invariants passed with synthetic values. No deployed instance or container was checked. |
| Expo lint | **0 errors; 97 warnings** | The repository lint command exits successfully. Warnings are recorded, not silently removed or described as a clean lint result. |
| Native acceptance host-test contracts | **70 passed** | Full local Python host-test suite. Updated a stale test expectation to assert the existing stricter appointment-save guard; no app code or runtime requirement changed. Not a device run. |
| Exact Expo Android and iPhone bundle preflight | **Both passed** | Clean source `b83ee1e2edb6f8a55db8f70d2c95eef5c62be0e9`; only the Python test harness changed on the current source. Local loopback test targets, Metro/Hermes exported both platforms. This is bytecode/assets rather than a signed APK, IPA or installed-device run. Android SHA-256 `dc71c3d6d5764ba311ab4a14efed6a5cab1089a71491d5bbf43dfd4280ad27ad`; iOS `685ba49400569c9aa3ad81183943c577481865d4bc75c76ce9942ce440ca7621`. |
| Real Django seeded browser, development-app run | **8 passed; 3 unresolved renderer crashes** | Fresh isolated SQLite and synthetic accounts/captured mail. The three interrupted tests did not supply product pass/fail evidence; no waiver. The first production-build retry used development-only separate-origin expectations, which are invalid under Next’s production single-origin rewrites. A corrected local production run is in progress; the failed preflight has not been counted as product evidence. |
| Independent browser design spot review | **Reviewed; two compact fixes verified** | Public photos and headline, pale teal escalation, lavender app promo and navy footer, and 320/1280 kiosk ready and recovery samples. At 320px/140%, the qualifications dropdown label now fits and owner Terms/Privacy can wrap. This is visual sample evidence, not native design sign-off. |

The initial mixed Web/Kiosk browser attempt used the wrong origin or entry for some fixtures. The displayed counts are from the corrected independent Web, Public and standalone kiosk runs. Failed attempts were not accepted as product evidence. The earlier Shared Core run found failing harness seams; the complete corrected suite was rerun, not selectively waived.

## What remains

- Complete or diagnose the three interrupted seeded-browser scenarios on production-built local apps, finish the full PostgreSQL serializer/domain cohort, and complete the remaining Senior Package cross-client/connected journeys and integrated acceptance. Keep client-fixture, seeded SQLite and PostgreSQL results separate.
- Android/iPhone bundles are verified separately from installed-device acceptance. Run test builds on approved real Android/iPhone devices (hosted physical devices can supply hardware) and the Windows kiosk MSI on a suitable licensed Windows VM or device. Keep real camera, notifications, entitlement-dependent checks and any required target device/peripheral behavior separate.
- Obtain explicit approval for any external device service use, build upload/signing change, merge or deployment. Controlled staging and operational launch acceptance have not been started or signed off.
