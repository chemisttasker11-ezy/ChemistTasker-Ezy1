# Final acceptance preparation: scoped Web regression batches
Date: 4 December 2026 UTC. These Web Vite batches ran Chromium against exact W56 Vite production output, product a85f36499395461b8377fffcc99678e248ff0181, tree 6f75411e02077a76c36cda8432928655e5c4eeca. Existing fixture contracts were unchanged and served locally. These are aggregate regression runs for the [acceptance map](PHASE4_W57_FINAL_ACCEPTANCE_READINESS.md), not new end-to-end coverage claims and not the later final/reconciled P4-F source.

| Batch | Result | Existing browser specs covered |
|---|---:|---|
| J03–J05/J09 posting, booking, cancellation | 31/31; 1.4 minutes | Posting wizard, private draft date recovery, posting purchases, dated worker offers, original-date booking during pending reduction, and cancellations. |
| J06/J07 roster and attendance | 71/71; 3.1 minutes | Attendance authority and recovery, roster cover, Day/Staff/Coverage planning, delegated calendar scopes and assignees, and manager leave. |

Local Playwright used an external configuration only to set the available Chromium executable and disable video; the initial default executable was unavailable and ran no tests. One worker, loopback app, role/site fixtures, no provider access. Synthetic purchase/checkout routes were intercepted. No source, app data, signing, deployment or hosted gate changed.

The first connected Web NA01 result is independently scoped in the [W57 receipt](PHASE4_W57_NA01_EXACT_BROWSER_RECEIPT.md). Still required: connected multi-role operational evidence, applicability rerun on P4-F, source reconciliation, and separate installed/runtime/provider proof where approved and required. These 102 Vite checks do not certify a release.

## J15 public Next cohort
**31/31 passed** in 56.1 seconds on exact W56 production Next output, same product SHA/tree as above. Seven existing local suites covered landing hero at 320/390/960/1440, role signup choices and manager invitation guidance, OTP view recovery, public vacancy/organisation recovery with keyboard and scoped accessibility, filters/pagination and safe anonymous sign-in handoff, and public Talent scope/status. The first running attempt omitted required axe-core configuration for three organisation checks; all three passed with the expected local axe script in the full rerun. No product, test, or frozen design changes. Existing Playwright source was mirrored exactly and all app calls were local test fixtures. No live OTP or provider, authenticated installed handoff, public design freeze exception, or final J15 completion inferred. The local Next server reported its known standalone tracing limitation; this run tests the pages, not production deployment packaging.
