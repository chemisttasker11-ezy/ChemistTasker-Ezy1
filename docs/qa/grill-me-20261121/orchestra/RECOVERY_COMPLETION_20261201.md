# Cumulative recovery and completion — 1 December 2026

## Current continuation after the published handover

The owner's pasted old-chat handover identifies the preserved public checkpoint; it is not a new instruction to stop. The continuation reconciled that checkpoint, `16dfed7d3b98104a84003f7517a8aa2661dd2a98`, without replacing the recovered implementation. Its original `WORK_PUBLICATION_HANDOVER_20261201.md` remains byte-identical. New corrections are currently local on `grill/recovered-completion-20261201`; the public draft PR remains #281, unmerged.

The final backend under review is tree `54c3ebac15baf288038eecf88891d2f5b80f216e`. It differs from the full-aggregate backend `af1564572c2777f4234823366b66cc6fe8cc3b1e` only by three lines supplying a missing rate in one positive test; all backend application code, migrations and recovery fixtures are identical. All six owner-approved implementations remain present. The continuation's material application changes are:

- Reuse the existing request-scoped edit-authority lookup for pharmacy management-policy projections while retaining the canonical broader permission check for scoped managers. The original query-growth assertion and authority controls remain.
- Preserve already-worked emergency cover when pricing is incomplete, keep ABN/TFN settlement intent, and require the worker's own separate invoice consent. Resolve the canonical assignment rate once for acceptance, validate it and its provider segments against the commercial floor, and retain that exact rate instead of reading a second mutable provider price.

Other corrections supply positive fixtures with current proprietor, ordinary-hours, opening-balance and booking-confirmation prerequisites; pin the approved serializer extensions and hourly leave task; bind actual client dependencies in isolated harnesses; and repair the five observed browser fixture/assertion failures. Existing rejection, concurrency, consent and financial assertions remain. A fixed-source desktop-reference preparation step accounts only for the approved Leave balances navigation row; the original 24-case comparator and all twelve phone references remain protected.

### Current source-bound evidence

| Check | Observed result and limit |
| --- | --- |
| Exact Auth and account workflow command | 766 tests, 60 skips, zero failures/errors; tested backend `af156457`, with application code identical to the final candidate. See `../../AUTH_ACCOUNT_HOSTED_GATE_RECHECK_20261201.md`. |
| Exact Serializer contracts and affected domain suites, SQLite | 2,034 tests: 1,789 passed, 245 skipped, zero failures/errors; tested backend `af156457`. The later three-line fixture change belongs to a PostgreSQL-only positive test. See `../../SERIALIZER_EXACT_COMMAND_REVIEW_20261201.md`. |
| Corrected emergency-cover/pricing/serializer/suspension cohort | 137 PostgreSQL tests passed, zero skips; separate offline-evidence migration also passed. See `../../RECOVERY_BACKEND_REMAINDER_20261201.md`. |
| Full workforce discovery | 564 tests: 467 passed, 97 PostgreSQL skips, zero failures/errors. See `WORKFORCE_FULL_DISCOVERY_REVIEW_20261201.md`. |
| Final client workflow commands | 1,115 shared-core tests plus eight scanner tests; 611 Vite, 62 Next and 1,449 mobile tests passed. All client typechecks and both web builds passed. Exact runtime/dependency limits remain in `../../FINAL_CLIENT_WORKFLOW_REVIEW_20261201.md`. |
| Original final PostgreSQL aggregate | 2,711 tests, nine failures and 672 errors. Four assertions were the subsequently corrected positive fixtures. Filesystem inode exhaustion caused 671 explicit disk-full error blocks; one other error and five later assertions followed failed database cleanup. This run remains failed. |
| Fresh complete PostgreSQL aggregate | 2,711 tests: 2,710 passed, one positive-fixture failure, zero errors/skips in 1,350.193 seconds. The same 227 labels ran on fresh PostgreSQL 16.14, with no storage errors. Its sole missing-rate fixture is closed by the separate follow-up below; this aggregate is not represented as all passing. `../../FINAL_BACKEND_AGGREGATE_20261201.json` retains both aggregate runs and the closure. |
| Final completed-cover fixture follow-up | 72 tests passed on actual PostgreSQL, zero failures/errors/skips. Adds only the missing `73.50` weekday rate to the priced-cover positive test; all original assertions and shared negative fixtures remain. Independent source/AST review found no blocker. The whole aggregate was not repeated. See `../../FINAL_COVER_FREEZE_FIXTURE_REVIEW_20261201.md`. |
| Supplementary populated recovery rehearsal | All 15 phases passed: baseline upgrade, real PostgreSQL archives, candidate restore, historical-code restore and original-data comparison. Canonical fixtures/comparators and application code match the final candidate. This local native transport supplement does not replace hosted Docker or authorized staging recovery. See `../../SUPPLEMENTARY_NATIVE_RECOVERY_REHEARSAL_20261201.md`. |
| Browser reference preparation | 27 source/report/image-boundary controls plus two original comparison controls passed on the integrated source. CRLF conversion preserves the exact normalized source hashes; thresholds and masks remain unchanged. No new browser capture or final appearance pass is claimed. See `../../HOSTED_FRONTEND_AND_FULL_QA_REVIEW_20261201.md`. |
| Native driver correction | 101 existing script controls passed; independent 216-file upstream archive comparison changed only the intended guard. Seven targeted package controls passed again after root integration. Actual installed acceptance remains pending. See `../../HOSTED_SHARED_NATIVE_RECHECK_20261201.md`. |
| Android signed-ledger selector correction | 102 Python controls passed, with independent source review and actual Maestro 2.11.0 matching-semantics validation against 29 relevant labels from the failed run's hierarchy. The two corrected selectors match exactly one signed receipt; installed rerun remains pending. See `../../ANDROID_LEAVE_HISTORY_ASSERTION_REVIEW_20261201.md`. |
| Final source checks | Twelve checks passed: Django, migration drift, offline calendar, strict import/runtime/boundary audits and the five existing repository-security commands. Exact commands and log digests are in `../../FINAL_SOURCE_CHECKS_20261201.json`. |

Cohorts overlap and must not be added into a unique project total. SQLite skips remain skips, and local passes do not change the conclusions of earlier hosted runs.

### Hosted failures on the preserved public source

The published `16dfed7d` workflows run older code than these new local corrections. The terminal snapshot at 17:54:36 Australia/Brisbane on 1 December records six successful and seven failed workflow groups, with none queued or running. Exact run links and native-step results are in `../../HOSTED_PUBLISHED_CHECKPOINT_20261201.json`. Their concrete failures have been reviewed:

| Hosted gate | Observed failure and continuation disposition |
| --- | --- |
| Shared Core backend | Public-link fixture and pharmacy permission-query growth; the exact corrected 766-test command now passes locally. |
| Shared Core PostgreSQL | 2,484 tests, 84 failures and three errors on the old published source. All 87 blocks map to reviewed cover-price, current-proprietor, paid-booking, leave-source and lock-barrier corrections. The later local aggregate and its bounded residual closure are recorded above; a new hosted run remains required. See `../../HOSTED_SHARED_NATIVE_RECHECK_20261201.md`. |
| Shared Core mobile / Full Isolated QA | Missing real shared-core/child dependency bindings in test harnesses; the complete corrected mobile workflow passes locally. Full Isolated QA did not reach downstream backend acceptance in that run. |
| Serializer contracts | Approved field/task and public/leave/booking fixture contracts; the exact corrected SQLite workflow command now passes locally. |
| Backend finalization | Uncaught missing-price validation prevented recording completed cover; the reviewed application correction and real PostgreSQL controls address it. |
| Fixed Candidate Recovery | Startup task-map expectation omitted the approved hourly leave-accrual task. The assertion now pins its exact task, schedule and registry binding. Hosted backup/restore/rollback was skipped after the old startup failure. The 15-phase native supplement now passes; the canonical hosted Docker gate remains separately required. |
| Functional browser | Four posting-purchase fixtures omitted the eligibility response; one leave-history expectation omitted its ledger ID. Both bounded corrections are integrated; actual browser reruns remain required. |
| Desktop appearance | Twelve desktop cases differ only in the approved navigation row/lower sidebar; all twelve phone cases passed. Independently sourced proposal capture and the unchanged full comparator remain pending. |
| Installed iOS driver probe | Native compile and driver installation passed, but visible Safari was omitted by the active-app guard. The screenshot shows the page while XCTest identifies the service as foreground. The independently reviewed correction is integrated as `6107a16f`: sample state once, admit foreground or active-accessibility membership, and retain the running-state predicate. Later business/PDF/GPS/QR journeys did not execute and remain open. |
| Installed Android leave history | The correct signed commitment row was visible with its ledger ID, but the old full-label selector omitted that prefix. Integrated `abfa625e` changes only the scroll and assertion selectors to a positive numeric ID plus exact kind, separators, sign, amount and unit. Main native and Package C phases passed on the old source. Its separate compiled preallocation-mitigation step also passed; later engine zero-balance, invoice/share, GPS and QR steps were not reached. See `../../ANDROID_LEAVE_HISTORY_ASSERTION_REVIEW_20261201.md`. |

### Completion and publication boundary

Implementation presence, local verification, hosted acceptance and release authorization remain separate. The already-delivered Interests redirect, privacy/referee/financial-identity wording and populated recovery/provider fixtures must not be reopened solely because an older M17 document described them as absent. Physical device acceptance, real configured-provider journeys, authorized staging/restore evidence and the final Senior Package review remain open. Unrelated partial bundled-money allocation, numerical no-show restriction mapping, financial retention start-clock and operational GPS thresholds remain explicit owner/operational inputs; none is invented by this continuation.

Automatic approval review previously rejected public disclosure of unpublished source even after its published baseline and absence of apparent secrets were demonstrated. No further remote write has been attempted. The next publication proposal must be the exact reviewed final tree on public parent `16dfed7d`, with a concrete file manifest, and requires the explicit public-disclosure approval requested by that review. The original local recovery ancestry contains excluded raw logs and an opaque archive, so it must not be pushed wholesale. A clean public-parent snapshot preserves all reviewed final files without publishing those historical blobs.

## Authority and actual starting point

The owner instructed this continuation to take engineering ownership through completion, with the first priority to find completed work that had not been pushed and continue from it. The six approved policies are recorded in `OWNER_APPROVED_POLICIES_20261201.md`. The original attached final implementation instruction and both Light Senior Review and Senior Package Testing handbooks were read. No main merge, deployment or real financial transaction is authorized by this continuation.

Live GitHub inspection and `git ls-remote` agreed that draft PR #281 was at `637a4c6ceaafce84d9c85e3313571ea998b0059c`, stacked on PR #280 at `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`. The local engineering source had advanced to `a8d1e55bf3e2b1e91e25c72cdcecfdf3ef7503d1` and contained nine unpublished commits. Another 21 source/test files had uncommitted recruitment corrections. Those exact changes were preserved in `b6ca58d4` before further implementation. They are an interrupted checkpoint, not a claim of passing acceptance.

The original worktree and all lane branches remain intact. Integration continues on `grill/recovered-completion-20261201`. The earlier Phase 1 GPS, profile QR, calendar and native work was compared with published content and is already represented; it was not rebuilt or reapplied.

## Recovered lane inventory

| Source | Disposition |
| --- | --- |
| Main nine commits `f4697f81` through `a8d1e55b` | Preserved as direct integration ancestors: recruitment purchase policy, explicit confirmations, leave authority, identity/region policy and locum pricing |
| Uncommitted 21-file recruitment delta | Preserved in `b6ca58d4`; includes three new HTTP regression modules and recruitment terms |
| Leave `27ce1ce4`, `aa84b399`, `9ab6621c` | Existing accrual, projection, runner and web/Expo administration recovered for independent review and integration |
| Dependency `de972fea`, `30d3892b` | Existing mobile dependency correction and evidence recovered |
| Native iOS `deb17e14` | Existing pinned-driver repair recovered; installed simulator proof remains required |
| GPS `897cba95` | Existing granted-permission/background transition correction recovered |
| Pricing evidence `ffebbd7e` | Existing implementation evidence recovered; equivalent pricing source commits are already in the main chain |
| Reviewed-authority branch `e0dc48c9` | Equivalent authority changes already present in the main chain; no duplicate application |
| Older Phase 1 lane branches | Patch-equivalent to published source; preserved without duplicate application |
| Four reflog-only amendments | Compared with successors; no separate lost feature identified |

The two older checkouts under the previous acceptance workspace have gitfile links to a missing historical checkout. They remain preserved as historical snapshots and are not treated as the active source.

## Current implementation and review work

The recovered policies preserve the fixed AUD50 locum pharmacist minimum, half-price marginal booked-day subscriber schedule, current proprietor gate before public pharmacist advertising, optional organization-controlled regional escalation, AUD80/40 per permanent vacancy, thirty days from first publication and payroll-independent leave authority.

The interrupted recruitment HTTP test identified an internal permanent vacancy being incorrectly routed through dated multi-slot selection. The correction recognizes only canonical internal staff recruitment or a purchased slotless advertisement. Ordinary dated work and roster containers retain their occurrence guards and vacancy capacity remains separately enforced.

Independent leave review found two material follow-ups: a canonical approved-leave correction/withdrawal workflow, and dated ordinary-time evidence beyond repeating certified patterns. Both are implemented and integrated. The recovered `2d8e2c96` checkpoint and its 139 PostgreSQL, 120 shared and 60 compiled-client controls are recorded in `STANDALONE_LEAVE_CORRECTIONS_DATED_HOURS_20261201.md`; subsequent source-specific acceptance remains separately identified.

Independent pricing/identity review found a web component harness missing the newly canonical commercial-rate import. Its dependency binding is corrected in `637837df` with unchanged business assertions.

## Historical 637a4c6c CI diagnosis

The previously published `637a4c6c` has ten successful workflow groups and three failures. These are historical to that source and do not establish acceptance of this recovered batch.

| Failed group | Observed cause | Repair |
| --- | --- | --- |
| Shared Core | Mobile dependency advisory `GHSA-qxr8-q827-836c` | Recovered dependency correction and its security checks |
| Native Full QA | Android foreground/permission race; iOS inactive Safari snapshot stalled on an observed system prompt | Recovered GPS and pinned-driver corrections; actual installed acceptance still required |
| Full Isolated QA | Ten missing-file errors in a 2,247-test PostgreSQL cohort because native fixture templates were absent from backend Docker mounts | Add the existing templates as read-only mounts; retain original test assertions |

The current continuation also registers the new approved-policy tests in the established CI cohorts, including actual PostgreSQL concurrency companions. The final full package will use one integrated source checkpoint after implementation review.

## Evidence discipline and release boundary

Focused passing evidence is recorded by exact source in the lane reports and will be reconciled below after integration. Cohorts overlap and are not summed into a unique project total. Failed harness runs and subsequent corrections remain identified. A fresh tool environment may require explicit test environment variables and an unset global `NODE_PATH`; neither warrants weakening application guards or changing pinned dependency rules.

Physical optical QR scanning, actual device location conditions, real provider test-mode journeys, authorized staging/data recovery and production authorization remain distinct from synthetic tests and simulator checks. This record does not claim completion of those activities.

## Integrated recovery checkpoint

The recorded recruitment/payment/offer-condition PostgreSQL cohort passes 148 tests with zero skips, and the independent replay review passes eight PostgreSQL tests including simultaneous internal confirmation. Original failed cohorts remain preserved with their fixture and command-selection causes. Final local client commands now pass 1,115 shared-core tests in 127 files plus eight scanner tests, 611 Vite tests, 62 Next tests, and 1,449 mobile tests, with zero test failures/skips. Vite and Next production builds and all client typechecks pass. These are source-bound local results: five clean `npm ci` steps were not run, Node 24 was used instead of hosted Node 22, and mobile lint retains 80 warnings. `docs/qa/FINAL_CLIENT_WORKFLOW_REVIEW_20261201.md` and its command/hash manifest record exact sources and limits. The source-derived ledger remains zero direct and 36 combined cyclic edges, with no relaxed allowance.

## Integration and publication

The earlier published checkpoint's `WORK_PUBLICATION_HANDOVER_20261201.md` records failed broad acceptance: contract discovery ran 2,470 tests with 79 failures, 39 errors and 213 skips; workforce discovery ran 563 tests with five failures, six errors and 97 skips. Its separate 31-test editorial remainder passed, while its 1,180-test PostgreSQL remainder had no terminal summary. That handover is retained byte-for-byte as historical evidence, including its raw-evidence hashes and unresolved groups at publication time. Later reviewed source/fixture corrections and source-bound passing cohorts do not erase those failures. The final local PostgreSQL aggregate, its separately passing residual cohort and the old hosted terminal outcomes are reconciled above; fresh hosted acceptance remains open.

Live fetch confirmed published PR head `16dfed7d3b98104a84003f7517a8aa2661dd2a98`, whose commit records reviewed local counterpart `0d9c805748cb0bda3374d31f6d852481b8a38405` and source tree `c1583222fe8383d8a2d1d7d97bbf6e57f49f2541`. A normal two-parent merge preserves that published history and its handover alongside the later reviewed candidate. Relative to `18446b4ff29af475f6b8971b6700da028d8d06d7`, the reconciliation changes only this cumulative document and adds the historical handover; backend, clients, shared-core, scripts, workflows and the source-derived ledger remain identical. The draft PR is not represented as accepted or merged, and no deployment or live financial action is included.

## Publication boundary for original history

The original local branch refs and the exact Git history archive remain preserved locally. Automatic approval review rejected uploading the opaque history archive to the public repository. The public recovery checkpoint therefore excludes that binary archive and includes the reviewed source, readable regression evidence, and a hash/ref manifest. The native workflow upload was separately accepted after verifying that its credential-related lines are byte-identical to the already published public workflow and that the existing repository grants push access. This boundary does not remove or replace any product source.

Raw local execution traces are also excluded from public publication following a separate automatic approval rejection. The original bytes remain in the local recovery archive, with their paths, sizes and SHA-256 values recorded in `evidence/recovered-source-20261201/local-test-evidence.json`. Existing review summaries and result manifests remain available; a filename in those manifests identifies local evidence rather than a publicly downloadable trace. This preserves failed controls as well as passing runs without publishing internal runtime details. Hosted CI artifacts remain the route for final published-head execution evidence.
