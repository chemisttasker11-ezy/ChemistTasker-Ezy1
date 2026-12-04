# Phase 3 local acceptance

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

Current candidate `09b091def80a212ccd3bda21c4d515ec5d200489` on `local/phase3-m14-occurrence-link`. Its parent `08212a752b00d3f2ff33fdd32631bdfbf7e8702b` has the same application code. The single changed path is the Expo-side test fixture. The earlier `a1e42c3f06d520bb2e8dd1e46d077fb403cf2935` passed Full Isolated QA after a serial retry and is the accepted GM-11-Q12 checkpoint. The worktree and Git index were verified clean after the current local commit. [Commit receipt](phase3-history-expo-fixture-commit.log) · [Runtime carry-forward](09b091de-acceptance-carry-forward.log) · [GM-11-Q12 acceptance](PHASE3_GM11_Q12_CONTINUATION.md)

## Tasks started before the pause

The full pre-pause wrapper on `018203da8f097f8b7ad946e09dc653db8ae425d7` returned `QA_SUITE=PASS` and exit 0. It passed 1,144 Shared Core, 625 Vite, 75 Next, 1,403 Expo-side, 2,475 PostgreSQL and five Rust tests in their respective suites. SQLite ran 1,929 tests with 1,711 passes, 218 skips and zero failures. The signed-in Chromium retry passed both repeat-posting paths, the Windows retry passed 24 appearance comparisons, and performance passed eight paired checks. [Wrapper counts](018203da-full-isolated-counts.txt) · [Signed-in Chromium](018203da-posting-patterns-retry-browser.log) · [Windows appearance](018203da-windows-appearance-retry.log) · [Performance](018203da-performance-paired.log)

The clean `a1e42c3f` wrapper passed 1,144 Shared Core, 626 Vite, 75 Next, 1,403 Expo-side, 2,476 PostgreSQL and five Rust tests, plus the same SQLite counts. The exact Windows and browser repeats passed. Disposable Docker containers and networks were confirmed removed. [Wrapper counts](a1e42c3f-full-isolated-counts.txt) · [Signed-in Chromium](a1e42c3f-posting-patterns-browser.log) · Cleanup receipt

## Invoice and whole-shift presentation

GM17-Q18's exact finance test passed. Draft preview is marked as draft, the emitted numbered Tax Invoice attachment and the delivered revision download omit the banner, and retry sends one email. The isolated finance suite ran 32 tests with 29 passes, three production-model skips and zero failures. GM-23-13 presents All dates required on the collapsed Vite and Next cards only for bundled multiday work. The exact component harness passed four tests with zero failures or skips. The unchanged backend still books the entire recurring block. Invoice test · Vite and Next cards

The OpenAPI schema is byte-identical to `a1e42c3f` with SHA-256 `5D84BC10B391CD955118AA641AEA0B9F5A82B433077135011CF6985EFD771F6D`. Validation returned 0 and retained 301 unique errors and 634 unique warnings. [OpenAPI diagnostics](88839311-openapi.log)

The `88839311` Windows production build passed all 24 approved desktop and phone appearance comparisons and all eight paired performance checks. A local signed-in Chromium rerun passed, with the separate exact predecessor receipt retained because the runner mounted the working backend while the later follow-up was in progress. The full wrapper uses an isolated clean clone and one Vitest worker with the original timeouts. [Full wrapper and command](88839311-full-isolated.log) · [Windows appearance](88839311-windows-appearance.log) · [Windows performance](88839311-performance-paired.log)

## Worker pay and History

The `cb85435e` worker and manager History views show the authorized reason and dated status for cancelled work and no-show reports, plus expired offers. They use existing case and offer routes. The signed-in Chromium archive passed the manager desktop and worker phone histories, a masked Talent offer, and both repeat-posting paths. agy reviewed the two History screenshots and recorded PASS with no release blockers. [Signed-in archive run](cb85435e-posting-patterns-browser.log) · [agy History review](cb85435e-agy-history-g2/final.txt)

The worker pay preview uses dated rates and planned unpaid breaks to present GST and the scheduled total separately from super. The exact backend run selected 112 tests and passed 106 with six PostgreSQL-only skips. The mounted Vite run passed 72 tests. Backend pay and History · Mounted pay and History

The first `cb85435e` full wrapper exposed a public Shared Core export mismatch. The fix reuses the existing offer-list operation and preserves its default single-page behavior. `08212a75` orders expired offers by update timestamp and ID for stable paging. The export and pagination cohort passed 48 tests on `bee5c529`, and the backend endpoint ordering test passed. Older duplicate wrappers for `88839311` and `bee5c529` were stopped after the current run started. [Initial failure](cb85435e-full-isolated.log) · [Shared Core contract](bee5c529-shared-contract.log) · Expired-offer ordering · [Superseded service cleanup](phase3-superseded-qa-cleanup.log)

## Open answers and owner decisions

The ledger retains all 379 original IDs. GM17-Q15, ownership of the flagged-payments queue, is the only row open after local verification. The final runtime Talent checks cover anonymity until worker acceptance, the accepted candidate shown before payment, tenancy and scoped roster authority, a credential change before checkout and a simulated card completion replay creating one booking. The five parked owner decisions are in the release handover. [Final reconciliation](09b091de-answer-reconciliation.md#reviewed-rows-that-still-need-evidence-or-a-decision) · [Talent checkout tests](08212a75-talent-checkout.log) · [Owner decisions](PHASE3_WEB_BACKEND_HANDOVER.md#owner-decisions)

## Exact current gates

The final application Windows run passed 24 appearance checks. Its performance retry passed all eight comparisons against the original budget. The first run timed out while waiting for the Invoices fixture. The signed-in archive passed all three Chromium tests without failures, skips or retries, covering both History roles, the masked Talent offer and repeat posting. The focused Vite run passed 72 tests with zero failures or skips. OpenAPI validation exited 0 and remains byte-identical to `a1e42c3f`, with 301 unique errors and 634 unique warnings and no additions or removals. [Appearance](08212a75-windows-appearance.log) · [Initial performance receipt](08212a75-performance-paired.log) · [Performance retry](08212a75-performance-paired-retry.log) · [Signed-in Chromium](08212a75-posting-patterns-browser.log) · [Focused Vite](08212a75-final-focused-web.log) · [OpenAPI diagnostics](08212a75-openapi.log) · [Diagnostic comparison](08212a75-openapi-diagnostic-delta.log)

The `08212a75` wrapper passed Shared Core, Vite and Next, then reported six Expo-side failures in the same web History VM fixture. The one-line `09b091de` change maps the new History component in that fixture, whose focused suite passed all 34 tests. The exact wrapper is running with the same scripts and timeouts. [Prior failure receipt](08212a75-full-isolated.log) · [Repaired fixture](phase3-history-expo-fixture-dev.log) · [Exact Full Isolated QA](09b091de-full-isolated.log)

Earlier accepted evidence remains available for GM15-47's signed-in card, Pills and fee-free agreement, preservation of M1's original dates before a reduction is accepted, restore of 277 PostgreSQL tables and the five expanded recovery fixtures. [Local booking and recovery evidence](PHASE3_CLOSEOUT.md)
