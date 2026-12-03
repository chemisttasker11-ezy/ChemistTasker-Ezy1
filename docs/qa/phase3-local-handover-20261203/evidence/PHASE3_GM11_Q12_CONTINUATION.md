# Phase 3 GM-11-Q12 continuation

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

Clean local candidate a1e42c3f06d520bb2e8dd1e46d077fb403cf2935 descends from 018203da8f097f8b7ad946e09dc653db8ae425d7 on local/phase3-m14-occurrence-link. The canonical origin was checked against the local configuration. The commit was written directly to the local branch. Git index and worktree are clean. All new data is disposable.

[Current Phase 3 candidate and ledger](PHASE3_CURRENT_LOCAL_ACCEPTANCE.md)

## GM-11-Q12

New shift posts persist the three existing owner notice switches. An authorized explicit edit changes only the supplied choices. A change to another pharmacy clears choices inherited from the previous site. Older rows have an empty choice map. The Vite form can retain choices for groups that become reachable later. The original request fields remain compatible with existing Vite and Expo clients.

The shared backend reevaluates saved choices when a current post widens, including the existing due-widening paths. Notices reach newly included eligible pharmacy, favourite or chain and scoped region recipients using the existing email and in-app delivery path. The posting pharmacy’s own groups follow their own choices on widening. The organisation audience has discovery without an organisation-wide broadcast. Public availability notices remain worker opt-in. Membership removal, changed manager choices and private blocks are rechecked when queued mail is delivered. Choosing no notices does not alter discovery.

Focused local acceptance passed 90 SQLite tests, 90 PostgreSQL tests and 20 Vite tests with zero failures or skips. The disposable PostgreSQL service and network stopped after the focused run. Migration drift and the three boundary audits passed.

[Backend-focused SQLite](a1e42c3f-gm11-q12-backend.log) · [Backend-focused PostgreSQL](a1e42c3f-gm11-q12-postgres.log) · [Mounted Vite controls](a1e42c3f-gm11-q12-web.log) · All original answers

## Gates from before the pause

- The serial Windows repeat on 018203da passed all 24 appearance comparisons. The first attempt passed 23 and timed out waiting for a fixture message on chat light at 390 CSS px. Paired performance passed eight comparisons.
- The 018203da full wrapper returned `QA_SUITE=PASS` and `QA_WRAPPER_EXIT=0`. It passed 1,144 Shared Core, 625 Vite, 75 Next, 1,403 Expo-side, 2,475 PostgreSQL and five Rust tests without failures or skips in those suites. Its 13 SQLite suites ran 1,929 tests, with 1,711 passes, 218 skips and zero failures. [Exact pre-pause counts](018203da-full-isolated-counts.txt)
- The exact 018203da signed-in Chromium retry passed both repeat-posting paths and the phone keyboard and touch checks. The first live run timed out before login. The archive required the correct Next workspace root and a Shared Core build from the same snapshot. The earlier 66703c5a agy result remains the visual review.

[Pre-pause Full Isolated QA](018203da-full-isolated.log) · [Appearance rerun](018203da-windows-appearance-retry.log) · [Performance](018203da-performance-paired.log) · [Signed-in retry](018203da-posting-patterns-retry-browser.log) · [GM-23-15 handover](PHASE3_GM23_15_CONTINUATION.md)

## Exact current candidate gates

The final Full Isolated QA runner checks a clean clone on the exact SHA. Windows appearance passed all 24 comparisons and performance passed all eight. The current OpenAPI schema is byte-identical to 018203da and keeps 301 unique errors and 634 unique warnings. The three incremental warnings versus 925a0d3c still belong to the existing cookie authenticator on the new GM-23-15 endpoints.

The exact final candidate also passed the signed-in Chromium retest of posting from History and reusing named patterns. It covered the narrow phone controls and keyboard focus with one pass, zero failures, zero retries and zero skips. The disposable browser listeners stopped at completion. [Final signed-in Chromium](a1e42c3f-posting-patterns-browser.log)

The initial combined wrapper stopped when a five-second attendance test timed out. The clean candidate was rerun with one Vitest worker and the original timeout. It returned `QA_SUITE=PASS` and `QA_WRAPPER_EXIT=0`. It passed 1,144 Shared Core, 626 Vite, 75 Next, 1,403 Expo-side, 2,476 PostgreSQL and five Rust tests without failures or skips in those suites. Its 13 SQLite suites ran 1,929 tests, with 1,711 passes, 218 skips and zero failures. The recorded Expo result covers the local automated suite. [Exact final counts](a1e42c3f-full-isolated-counts.txt) · [Initial wrapper](a1e42c3f-full-isolated.log) · [Current full serial rerun](a1e42c3f-full-isolated-serial.log) · [OpenAPI](a1e42c3f-openapi.log) · [Windows appearance](a1e42c3f-windows-appearance.log) · [Windows performance](a1e42c3f-performance-paired.log)

## Original-answer reconciliation

All 379 IDs remain in the ledger. GM-14-W01 is closed by the exact mounted Vite test for stale cover terms and fresh consent. GM25-Q11 is closed for local web/backend acceptance by an exact two-session read receipt, local email and simulated Expo transport. GM15-48 is closed for local web/backend acceptance by five exact checks covering distinct owner-chain and organisation membership, including rechecks at checkout. GM-24-Q25 is closed by the mounted anonymous Vite card and the existing backend redaction proof. ON-Q10 is closed by mounted tests of the ABN and super disclosure and the worker offer review. GM-05-OD-04 is closed by the authenticated capability comparison and the real Vite menu builder. Sixteen rows remained open at this checkpoint.

Current ledger · [Ledger count and open IDs](a1e42c3f-answer-reconciliation-audit.log) · Two-session notification receipt · Owner-chain and organisation checkout · Anonymous Vite card · ABN and super disclosures

## Preserved local acceptance

The earlier signed-in GM15-47 receipts cover manager acknowledgement of the exact cancellation table for card, Pills and fee-free booking, including retry and M1's original dates while reduced dates are pending. The populated PostgreSQL restore covers 277 tables. Recovery receipts cover cancellation replacement, referee requests, encrypted financial identity, append-only support history and personal-calendar consent and busy intervals. [Booking, restore and recovery evidence](PHASE3_CLOSEOUT.md)

## Reproduction commands

Run from the sibling evidence folder with the candidate checked out. The PostgreSQL receipt records the isolated runtime, and the browser receipt records the disposable signed-in fixture.

- `pwsh -NoProfile -File ./closeout-python.ps1 a1e42c3f-gm11-q12-backend.log manage.py test shifts.test_shift_posting_contract shifts.test_access_escalation_contract shifts.test_opportunity_delivery shifts.test_shift_posting_commit --settings=core.contract_test_settings --verbosity=2`
- `pwsh -NoProfile -File ./closeout-performance-windows.ps1 a1e42c3f06d520bb2e8dd1e46d077fb403cf2935`
- Git Bash runs `./a1e42c3f-full-isolated-serial-runner.sh ../phase3-web-33d32617 a1e42c3f06d520bb2e8dd1e46d077fb403cf2935 33d32617158f32a70077b20515c13c83b8244cea` with its wrapper checksum in the log.
- `python -X utf8 ./reconcile-gm11-q12.py` rebuilds the ledger while preserving the exact baseline and current result files.

## Owner questions

The five parked release policies are partial bundled card and Pills refunds, automatic no-show classification signals and threshold, reliability restrictions beyond the warning, the start of the seven-year financial retention period and private dispute evidence retention. GM17-Q15 separately asks who owns the flagged-payment reconciliation queue. No replacement decision was made locally.

[Owner decision register](PHASE3_WEB_BACKEND_HANDOVER.md#owner-decisions) · Open-answer list
