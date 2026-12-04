# Phase 3 master execution register

## Owner scope update, 2 December 2026

Phase 3 is engineering closeout on the reviewed draft candidate, including local/hosted engineering tests, installed simulator/emulator tests, independent engineering review, exact-source evidence and the handoff. The owner named the separate [Phase 4: Staging Trial and Release Acceptance](../phase4/PHASE4_STAGING_TRIAL_AND_RELEASE_ACCEPTANCE.md). Phase 4 owns designated staging verification, the five-pharmacy seven-day trial, physical-device and real-provider acceptance, final operational senior sign-off, and separately authorized merge/deployment decisions. Nothing has been started in Phase 4 by recording this split. Existing dry plans and rehearsals below are handoff evidence, not Phase 4 passes.

## Combined Expo integration decision, 3 December 2026

The owner directed integration of [Expo Senior Remediation PR #286](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/286) into the existing [Phase 3 draft #283](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/283), not main. The normal Git integrations preserve receiving `10a1e296`, Expo `c61fca62`, current main `d763e02`, and the separately reviewed Phase 3 `a82612b` (Talent dates, calendar copy and Marketplace regression coverage). Expo is exactly 17 commits ahead of the receiving head. Expo and `a82612b` touch no common files. Main contributed ancestry and no source-tree delta relative to Expo because both already contain the same web export script. No recovery assertion or artifact requirement was altered.

The first ancestry-complete integrated checkpoint, `c0151bd732e230e33cc9dee7d990323db506637b` (tree `046781ac0df73cdb59d267adeded831d1c6fded2`), passed 167 focused Expo tests, 48 focused web tests, four strict Git comparison-base tests and 18 recovery inventory unit tests using local dependencies. The architecture ledger reports zero direct cyclic edges and 36 existing combined cyclic edges; architecture, shared-core package and strict boundary checks passed. These are checkpoint results, not fresh-install, rendered, hosted recovery or final accepted-head evidence. The historical recovery failure stopped before database work at the main ancestry check. The unchanged strict recipe passed on the local ancestry-complete checkpoint against disposable loopback PostgreSQL 16.2 (local PostgreSQL binaries instead of Docker transport): populated upgrade and original column comparison, verified restore of 281 application tables, and verified pre-upgrade rollback of 199 tables. No migration drift. Its artifacts are synthetic local evidence only. Repeat the unmodified hosted rehearsal on the published combined candidate with its own source identity and artifact. Keep one combined installed Android/iOS gate for the final stable, reviewed Phase 3 source.

See the [carry-forward parity evidence](PHASE3_CROSS_PLATFORM_PARITY.md#expo-senior-remediation-carry-forward) and [Expo handover](../../expo-senior-review-20261203/CONTINUATION_20261203.md). Fix actual usability, functional and authority defects as they are encountered. Human-centred copy is part of the existing review, not a new polishing round. Broader visual polish is Phase 4, with no authority to deploy, merge to main, run a live trial or use real provider data or money.

## Source and recovery boundary

- Package A / PR 279: `5caa191befb3c66bf08d99a98f4a941d1c735bb2`.
- Package B / PR 280: `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`.
- Package C / PR 281: `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c`.
- Baseline C source tree: `210efa199a0f3f61145d54d5a4181e404531a17e`.
- GitHub comparison identified A as the A/B merge base and B as the B/C merge base. Each successor is zero behind its predecessor.
- The prior engineering handover reports examining 63 worktrees and 79 branch tips, matching 5,640 tracked entries, and leaving no further ready implementation unpublished at that point. This is historical handover evidence. The original engineering workspace is not mounted in the present environment; post-handover local edits and retained historical worktrees cannot be independently inspected. This acceptance work starts from a separate clean clone.
- M14 queued booking reminder authorization and the accompanying tests are already present. Do not recreate the correction.

## Initial exact-source gate

At the baseline, 12 of 13 hosted PR workflows concluded successfully. Native Full QA failed on both installed platforms; the results do not certify changes made after the baseline. Evidence: [PR checks](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281/checks), [native run](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009).

| Lane | Initial scope | Evidence status |
|---|---|---|
| Decision authority | Owner precedence, catalogue and saved answer join, known prior audit errors | Pinned source census; card-by-card and live-answers comparison open |
| Booking and finance | Disclosure, checkout, refunds, trial and fees | Source/test inspection; real provider acceptance open |
| Workforce | Optional payroll, leave, roster, attendance | Source/test inspection; rendered multi-role and hardware acceptance open |
| Design architecture and web | Route inventory and actual screens | Source inventory does not count as rendered evidence |
| Expo and kiosk UX | Native behavior, Hub fallback, kiosk | Source inspection started; installed/native and physical device work open |
| Security and privacy | Server-side role boundaries, retention and isolation | Initial source/contract evaluation; claims must reference executed controls or be labelled unresolved |
| Marketplace, talent and communication | Eligibility, lifecycle, authority, cross-platform use | Initial source/decision reconciliation |
| Controlled multi-account trial | Five fictional pharmacies, 35 synthetic accounts | Design only until exact release, operator authorization, synthetic provenance and outbound sandboxes are verified |
| Native and release engineering | Installed Android/iOS, migrations, staging, rollback | Exact failure artifacts established; baseline native acceptance open |
| Independent review | Review diffs and evidence separate from authorship | Required for each candidate fix before publication |

## Decision order and release boundary

Apply latest explicit owner authorization, then complete saved answer notes, then earlier decided requirements, then non-binding engineering recommendations. Never classify a missing piece of evidence as a missing implementation. Keep source, hosted CI, rendered UX, physical devices, staging, providers, pilot and production verdicts separate. No merge, deployment, production interaction, or staging trial is authorized by this register.

## First implementation batch

Three independently reviewed corrections: iOS Maestro GPS permission materialization; marketplace enquiry replay binding to the requested listing; Expo accepted-shift invoice loads with independent recovery. No owner policy, deployment, notification recipient, migration, money or provider configuration changes. Preserve M14.

Local results for the changed source:
- 58 native harness Python controls passed.
- 30 Django marketplace and native fixture tests passed using hermetic SQLite.
- 12 PostgreSQL tests passed on a disposable loopback PostgreSQL server: marketplace replay and concurrency, plus native location server fixture.
- 45 Expo finance component/default tests and Expo TypeScript completed successfully, with no device behavior implied.
- Clean mobile dependency install passed after disabling host-global module resolution. The original attempt resolved unrelated preinstalled host modules, rather than copies from the app dependency tree. No project guard was removed or altered.

The successor must still run hosted CI and installed Android/iOS. Seeded browser testing, full 430-card source/test dispositions, complete viewport/role/platform states, staging/operator preflight and hardware/provider acceptance remain open. This is a reviewed first checkpoint, not full Phase 3 sign-off.

## Candidate reconciliation and targeted browser retest

The separate published Phase 3 candidate `1bf9cce3aa9f9887b24a0eba4b98fe512be8c373` added a bounded Android test-emulator invoice transport preflight. It does not certify an installed Android run. The local combined baseline `f5cd96c194901604ec52ed49080ee46f74847460` (tree `eef943cf533465cfcdab530198bb823b6d194f83`) preserves that candidate and merges the two subsequent Package C commits through `59685a8dc36acbcc31b11e03dbc820966ae92274` without file conflicts. The Package C changes preserve the original dates during pending reduced-date confirmation and clarify referee privacy. This integration baseline is local only; hosted results on either parent are not combined-source acceptance.

At published `1bf9cce`, the original seeded Chromium run was 8/10; ratings and the signed referee questionnaire failed after Chrome reported `Page crashed`. Both exact journeys passed on targeted rerun (2/2). This is not a clean 10/10 rerun or evidence for the later integration baseline. All 38 Expo active-shift component tests passed locally on the combined baseline, including the action to book original dates while reduced-date consent is pending.

The next booking decision verification separates the worker's non-reserving offer acceptance from the manager's final assignment. Confirmed assignment protection, internal roster semantics and actual payment boundaries must be verified independently before publishing that change.

## Published Phase 3 QA reference and browser limits

The owner approved a temporary **draft QA PR**. [PR #283](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/283) tracks the separate Phase 3 branch against Package C, not main. Published ref `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7`, tree `c5745f23a307e11cd40884ffd3d081b7cb3c619c`, adds the independently reviewed notification privacy correction. On this exact tree, 108 focused PostgreSQL shift-action and notification tests passed with no skips. The preceding combined tree passed 66 PostgreSQL posted-booking/safety/concurrency tests.

The native QA label has queued [installed Android/iOS run 46772231205](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772231205) on the published head. The native workflow cancels older runs on the same ref. Do not push partially reviewed work to this branch merely to refresh checks or conflate this run with the next candidate.

Local full seeded Chromium at exact tree `c5745f23` did not establish acceptance: all 10 cases were marked failed in a run with repeated page/renderer crashes and a final navigation abort. An earlier attempt at predecessor source also failed to start Next due to missing dependencies in the archived checkout; its retry had renderer crashes. Preserve the original 8/10 plus 2/2 targeted result on the older tree as historical, not as a claim for the current candidate. Three separate targeted rendered shift-board cases and seven targeted leave Chromium cases passed on the respective reviewed fixes. Hosted browser tests and actual states beyond those scopes remain open.

## Local exact review checkpoint `af9df72`

The consolidated candidate tree `7de259a29ace796897197dbc79e9da2b03bd44f5` passed all 360 focused PostgreSQL checks, all 158 mounted client checks, 26 shared tests, both normal typechecks, and six offline preflight cases. A previous test invocation contained an incorrect test module name and is not a pass. A verified fast-forward candidate for draft #283 is preserved locally. No GitHub ref changed for this batch while publishing access was unavailable; do not infer that local evidence appeared on the QA branch.

Local exact follow-up `aff9ac5` passed 257 focused PostgreSQL checks with no skips (including Talent eligibility, case reply, retained slot protections and Hub scope); the previous async test fixture inadvertently closed its PostgreSQL TestCase connection and is not counted. The product projection and all assertions were preserved. Draft #283 remains at published `6c8cec4` until authenticated GitHub publishing is available; do not reinterpret local evidence as hosted acceptance. The Android job also ended at installed smoke, but detailed log access was not available.

## Local consolidated backend and Hub checks

Frozen source `7e41fe111f79bcc025acbce76b7dbf5589059ef8`, tree `dd5f05bd069d61401dcb6b3126d5ff672df21be1`, passed a single 323-test PostgreSQL cohort without skips. Coverage included posting restrictions, early Talent reposting, role/discovery filters, existing Hub boundaries, cancellation/payment contracts, and PostgreSQL organization/cancellation concurrency. This used an isolated database and synthetic provider configuration. The subsequent Hub-only change at `2b710ce313af3d5fc44460cc90e3c91dff00dc43` passed its configured Expo Hub command, full shared-core tests, a Vite production build and typecheck, and five fixture-backed Chromium Hub journeys. No newer head was published; read-only remotes still showed #283 at `6c8cec4` and #280 untouched. All reviewed Phase 3 publication remains confined to the separate draft #283.

## Verified publish and next independent tranche

The reviewed cumulative files through clean local source `f6bf94e` were published on the separate draft #283 as `567ff2081726161590b4cc8e980d64bd5a6a3992`. A new independent Git fetch returned exact tree `1bd460eae088126b253370c231809df18655ae55`; the only changed remote ref was the #283 candidate. [Installed native run 46786141680](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46786141680) is distinct from the previously failed exact head. No merge, deployment or live provider was used.

While those hosted checks ran, frozen local successor `ee8c9b2` passed 105 combined PostgreSQL controls without skips across employment, rate reminders, optional payroll hours, leave pay classification, coverage acknowledgement, roster publication/republication and leave concurrency. The Android transport correction and Expo optional proof-of-sight copy were independently exercised in their targeted suites. This successor excludes the unstaged existing-listing photo work and has no installed or staging acceptance. The current published run cannot certify these local changes.

The exact isolated successor `825889a` additionally passed 72 PostgreSQL 16 tests without skips and no migration drift, covering marketplace receipt/replay, onboarding admin tax-number privacy, worker hours and retained leave. A production Vite build in genuine Chromium (synthetic HTTP fixtures only) tested My Hours loading, empty, first/append errors, older pages and retry, owner-scoped older links, foreign-manager denial and malformed-link refusal at 390px light and 1440px dark. It exposed a raw first-load transport error without in-place retry. The scoped Web follow-up adds a humane message and retry, preserves loaded rows on older-page failure, and improves dark warning-chip contrast. The regression failed on the prior source and all five scoped mounted tests pass. Rebuilt Chromium passed the same journeys plus first-page recovery, no horizontal overflow in the populated 390px view, and measured dark warning text contrast of 12.13:1 against its card. Screenshots were inspected. No staging, native installed runtime, real identities, or TFN-intake changes are represented by this evidence.

A separate local Expo My Hours follow-up normalizes first-page and earlier-page read errors, adds an explicit first-page retry, and explains that an invoice-track shift without a timesheet can still use its existing invoice review. The new mounted regression failed on the original raw 503 error; all eight tests then passed, including the prior stale-session pagination control. Expo TypeScript and independent scoped review passed. This does not create a contractor timesheet, infer a no-show from missing attendance, alter approval or payment, or establish installed-native acceptance.

## Shared-core bounded gate, 2 December follow-up

The full local Shared Core suite passed 129 files and 1,161 tests on the reviewed local successor after a test-only fix. The old delayed iOS/web profile hydration assertions discarded a promise whose correct stale sign-in cancellation produced two unhandled errors; an independent synthetic control reproduced both. The test now attaches and later awaits the exact cancellation alongside the unchanged current-account state/storage assertions. Production authentication is untouched. Seventeen targeted auth tests also passed. The prior unbounded fork process was killed and the pre-fix all-assertions run exited on unhandled errors; neither is counted as a gate pass. Hosted and installed acceptance remain separate.

The local cumulative `29ba0f0` Vite and Next production builds passed on clean archived source with installed dependencies and isolated configuration. Hosted evidence remains tied to published SHA. The exact hosted seeded rating case issued the pharmacy-filtered request and verified a 200 response with zero shift IDs, then failed on retired empty-state copy. The test now expects the actual filtered state, “No shifts match your filters,” without changing the privacy, response or count assertions. Fresh hosted seeded acceptance remains outstanding.

A separate exact 31-test PostgreSQL attendance follow-up verifies that the approved scoped Roster Manager's missing clock-out records the verified finish 17 minutes after scheduled time, including the actual stored session projection and attributed correction reason; wrong-site and raw evidence checks remain. This does not change employee payment or the separate closed unbooked-locum approval path.

Exact published Vite browser artifacts separately showed four Hub probes failing on the outdated catch-all JSON fixture, not on an observed deployed Hub failure. The real Hub API requires its structured context; the fixture now provides it only on the exact GET and preserves explicit error overrides and console assertions. The four original owner, organization, pharmacist and other staff Playwright probes passed in genuine local Chromium on the cumulative Vite production build.

The same published appearance job stopped before comparison because the candidate spec digest still matched the old readiness wording from the immutable approved source package. The candidate and immutable source digests are now distinct; the scoped source diff only updated Shift Centre readiness copy. All 27 existing reference controls passed with the original approved source, snapshots, zero-difference comparator and receipt integrity checks unchanged. No new screenshots were accepted and the hosted comparison remains outstanding.

## Reviewed draft `4d5fb7a` and controlled follow-up

Draft #283 advanced from `7ce461f` through `83abfa1` to `4d5fb7a0c446da2816b69cf21341165d8f41613a` (tree `7a632b673e599fcb31e1cd68177e5fffd1077038`). The four scoped Shift Centre visuals and narrow iOS quote-test targeting repair are included. The earlier exact 7ce strict run failed only those intended four views; the four actuals match the reviewed references under the unchanged comparator. A clean candidate archive passed all 240 tests in the hosted mobile regression command and all three calendar panel cases after fixture-only corrections. The exact new hosted Windows comparison and whole engineering suite remain separate from local evidence.

The next local tranche corrects the real-account mobile OTP display boundary and native Confirmed shifts read errors, plus restores missing bindings in two Web test fixtures. Read-only independent review cleared the security and UI changes. Disposable PostgreSQL ran 34 account/OTP/delivery checks with provider mocked, including pending-number resend routing; mounted Expo ran 21 assigned/confirmed board checks. A clean candidate archive ran all 131 M4 Web contract checks after the fixture repairs. This does not establish successful real SMS, installed Android/iOS, or staging.

The owner reserved one combined installed native gate for the reviewed final Phase 3 source and designated the actual staging trial, hardware/provider checks and operational acceptance as Phase 4. No merge, deployment, real contact or pilot execution occurred. Final disposition is not yet accepted; unresolved evidence remains in the decision and acceptance registers.

### ae7c517 architecture-check receipt follow-up

Shared Core architecture job 143281294364 failed only the source-derived runtime ledger comparison, after the no-cycle/no-growth check passed. Regenerated against the exact prepared backend source. An independent comparison confirmed 0 direct cyclic edges, the same 36 combined directed edges and three components, and unchanged 133 module and 68 delayed import pairs. The existing notifications-to-users dependency records the additional verified-session authentication import; two existing evidence line numbers moved. No graph/bloc policy, test assertion or backend import was changed by the ledger repair.

### Exact published draft ae7c517: browser and synthetic full-stack follow-up

Draft #283 advanced normally from `4d5fb7a` only once its exact PostgreSQL serializer check finished successfully. On `ae7c517`, the installed Android/iOS wrapper was intentionally skipped. The exact Windows artifact `15578444211` was digest-checked and records 24 expected views, with zero failed, flaky or skipped. The authenticated-web artifact `15578734873` was also digest-checked: hosted logs record 10 seeded journeys passed, including the previously unresolved availability save/reload persistence journey. These are not evidence for a later commit or a staging pilot.

The broader Vite run had two failures, 247 passes and 38 skips. Attendance successfully used the scoped operation but expected the superseded success sentence; the test now checks the exact new wording without removing endpoint, reason or pharmacy assertions. The purchase case inspected stored data before its intended synthetic lost response completed; its test now waits for that exact failed POST and checks the stored body and subsequent reauthorisation. Isolated real Chromium passed the two attendance cases and all 11 posting-purchase cases after those corrections. No payment or backend-interface behavior was changed by either test repair.

### Next reviewed tranche: kiosk setup, booking agreement email, and matching

Exact local source `9a56120` passed a fresh migrated PostgreSQL run of 70 attendance and agreement checks, a separate 13 SQLite manual-schema kiosk checks, and exact Web TypeScript. The initial combined selection used the wrong runner for the manual-schema classes; duplicate-table setup errors were not accepted as passes. Delivery is verified with synthetic or local capture only. Authorised pairing on-screen and registered-address email are separate from a generic nudge; no code/link in the new notification. Confirmed booking email timing, still-booked agreement version and amended-copy delivery are covered, without changing immutable evidence. Exact `6f3ce19` then passed 46 mounted Expo availability controls; independently examined Web and Expo helper wording avoids promising instant delivery without changing preferences or the approved Shift Centre wording.

The overnight availability correction is separate: the authorised synthetic posting returned HTTP 201 before the fix, but did not notify otherwise qualifying workers whose saved availability overlapped on the shift's start date. The corrected matching uses the next-day end for a strictly earlier advertised end clock without changing the existing start-date anchor, inclusive touch, equal-clock, date-off, confirmed conflict or separate roster rules. The isolated synthetic SQLite cohort had 20 passes and three PostgreSQL-only skips, and the separate real migrated disposable PostgreSQL cohort then passed all 83 posting, opportunity-delivery and dates-off checks without skips. The runtime cycle ledger comparison also passed. No actual messages, native installed tests, staging or production used.

### Cumulative Phase 3 source and first-disposition checkpoint

Published draft `565b89e2442ae9543ce44e7c12671584127f3821`, tree `b9d55f698fef75adffd4cfe3dd382d24c7829d74`. The prior draft's three remaining backend/transaction suites completed successfully before one fast-forward preserving the evidence, history, mobile and paid-window changes.

The [decision index](decision-disposition-index.csv) now has a first source-backed disposition for all 430 unique catalogue area/ID pairs. Each linked row was reinspected by exact saved answer line, area and ID against the pinned repository answer file (379 distinct ordered references, plus 51 catalogue decisions/actions with no saved answer by design). This is more than a record count, but not a live Space equality or a claim that every decision shipped, every role was exercised, or owner acceptance is complete. Partially implemented, operator, configured provider, installed, deferred and owner-clarification states are explicit.

On exact published `565b89e`: the [strict Windows appearance job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46902230991/job/143534678913) passed all 24 approved comparisons, and the [browser suite](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46902230991/job/143534679001) passed 257 with 38 skipped. Hosted Expo, Next and shared core passed their recorded scopes. Build/test fixtures for the new Expo website subscription path, the disabled-collection guard, and approved serializer deadline extension need the independently reviewed local repairs; do not label the published revision green. Hosted PostgreSQL acceptance and exact final installed Android/iOS remain open for a reviewed successor. No deployment or controlled trial has started. Phase 4 remains a separate operational gate.

The exact prior PostgreSQL concurrency job on `565b89e` completed 9 focused and 2,606 broader tests with no failures. Its PostgreSQL serializer run completed 2,190 tests with one known contract-reference failure, also seen on SQLite: the approved read-only paid deadline was not declared in the explicit extension check. That new extension is now pinned without changing the 27 historical serializers or their baseline digests. The disabled-collection test now uses persisted JSON shapes and checks both old and new attempts with no checkout side effects. The exact follow-up contract settings ran 821 auth/account tests (755 passed, 66 skipped), four serializer checks passed, and the Web-only subscription and invoice cohort passed 118/118. These are scoped test repairs, not a claim of full hosted success for the successor.

### GM15-47 opt-in engineering rehearsal

The consent rehearsal is a separate exact-source descendant of the professional-registration correction. Both people can review the same server policy for the precise dates before a new qualifying booking. Current Web and Expo clients reopen a fresh review when a stale accepted-offer list missed the requirement. That recovery never automatically repeats a booking or payment. Existing issued attempts use their existing recovery route.

The new collection stays off. The [GM15-47 readiness note](GM15_47_CANCELLATION_CONSENT_READINESS.md) separates the source result from rollout, cutover policy, older clients, rendered and installed acceptance. No new booking or provider activity was performed outside synthetic tests. This rehearsal is not a decision to activate the feature.

### 3 December scoped correction evidence

See [the correction evidence ledger](PHASE3_CORRECTION_EVIDENCE_20261203.md)
for exact source, regression proof and distinct implementation, verification and
owner-policy gaps in the six workstreams. The independent assessment baseline is
307 implemented, 57 partial and 430 initially assessed. The correction ledger is
not a new rollup or final acceptance.

CI does not stop the six existing workstreams. While a check runs, continue
independent corrections, review, synthetic regression or evidence collection.
Only work that depends on the result waits. Keep one integration and push owner,
and reserve the final installed Android/iOS run for the frozen candidate.
