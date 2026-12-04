> **Current recovery continuation — 1 December 2026:** [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md) records the recovered implementation, subsequent corrections, exact-source evidence and remaining acceptance. The six owner policies are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier status and HOLD entries below describe their historical checkpoints.

> **Current Package C checkpoint07 — 30 November 2026:** preceding e4 hosted PostgreSQL cohort passed1,741tests; overall workflows remain4success/3failure/3skipped. Two independently reviewed fixture corrections require fresh hosted validation. Package C and final acceptance remain incomplete. See [checkpoint07](PACKAGE_C_CHECKPOINT_07_20261130.md) and [exact evidence](PACKAGE_C_CHECKPOINT_07_EVIDENCE_20261130.json). Earlier entries below remain historical.

> **Current Package C correction checkpoint — checkpoint06, 30 November 2026:** reviewed forward corrections close observed CI defects and current-audience gaps. Hosted execution of this new source remains required; Package C and release acceptance remain incomplete. [Current source, reviews and evidence](PACKAGE_C_CHECKPOINT_06_20261130.md) supersedes older current-status labels while preserving their history.

> **Current Package C integration — checkpoint05, 30 November 2026:** reviewed B e7 is now an ancestor of isolated C. The workflow directory-key defect is corrected; all implementation and final-acceptance limits remain open. [Current reconciliation and CI evidence](PACKAGE_C_CHECKPOINT_05_20261130.md) supersedes older current-status labels, which remain historical.

> **Current Package C status — checkpoint04, 30 November 2026:** isolated implementation is authorized; completion and release acceptance remain open. [Current source, evidence and recovery record](PACKAGE_C_CHECKPOINT_04_20261130.md) supersedes older progress/HOLD labels while retaining their history.

## Package C checkpoint 02 — 30 November 2026

## Package C checkpoint 03 — 30 November 2026

Published C implementation `1b51bba3ceff6f6adf9514117967cbd7e2c5b22f` exactly matches local `1af72f7c`; unchanged B `4196e8a8` is integrated. See [PACKAGE_C_CHECKPOINT_03_20261130.md](PACKAGE_C_CHECKPOINT_03_20261130.md) and publication map 02 for source-specific local tests, migration reconciliation, retained failed controls and open gates. Native calendar, actual admin OTP routing and current sharing are integrated. Lifecycle, canonical cancellations/support and final acceptance remain active. No release or A+B acceptance is claimed.

Draft PR #281 remains isolated. Integrated reviewed A+B `de785c8c`, Explorer consent/current-audience shares, private-calendar backend and support/kiosk safeguards. Exact local test cohorts, failed evidence, migration reconciliation, active dependencies and hosted observations are recorded in [PACKAGE_C_CHECKPOINT_02_20261130.md](PACKAGE_C_CHECKPOINT_02_20261130.md). Package C and cumulative release acceptance remain open; no production operations are authorized.

# CI evidence register — 29 November 2026

## Package C isolated development — 30 November 2026, owner authorization

The current owner instruction authorizes Package C implementation in a **new draft PR**, alongside the continuing A+B session. It supersedes the historical C HOLD below **for isolated development, tests and preparation only**. A+B acceptance is incomplete. No release approval, main merge, production operation or change to the A/B branches is authorized.

Read [PACKAGE_C_CHECKPOINT_01_20261130.md](PACKAGE_C_CHECKPOINT_01_20261130.md) for current scope, source, independent review, migration ownership and evidence. Historical records below remain unchanged and are not current release claims.

- No hosted exact-head Package C pass is claimed by this checkpoint. M13 local PostgreSQL evidence is recorded separately.
- Last observed B source `698f0f4c8aeda3bbe0d4200a2bb7aca8376dc5e7` remains draft; workflow `46377099344` was in progress at inspection. Earlier B `5202032c` backend/PG/client failures remain historical evidence until superseded by actual successful exact-head runs.

---

## Current status — 30 November 2026

**A+B acceptance remains incomplete. Package C remains on HOLD. No release is claimed.** Read [AB_COMPLETION_CHECKPOINT_20261130.md](AB_COMPLETION_CHECKPOINT_20261130.md) for the verified implementation source, test evidence, published ancestry and remaining gates. This implementation batch is frozen; its publication records and handover are documentation follow-ups.

The candidate branch was advanced without force from `48cffdb` to **`5b7dea5`**, publishing all **57 commits** through local source/documentation snapshot `c930903`, including the **20 recovered unpublished commits**. Independent public Git fetch confirmed identical file trees and zero content differences. The owner explicitly approved this public publication, the detailed handover and reviewed follow-ups. [PUBLICATION_MAP_20261130.json](PUBLICATION_MAP_20261130.json) maps original to published SHAs and preserves the original commit objects; use the published ancestry for new work.

Real isolated worktrees and subagents, local PostgreSQL, browser and client test lanes now exist. Earlier “no local tests/subagents” and connector-only environment statements are historical. A pass on an older source does not establish a pass on the current candidate.

The complete **379-answer inventory** now identifies every answer, its source/evidence and remaining criterion. Internal obligations include the part-time/full-time upfront-payment workflow, subscriber/day-schedule interaction, and unfinished implementation and acceptance criteria in that inventory. These are distinct from provider, hosted-environment and native-device acceptance gates.

Keep each result attached to its actual source snapshot, command, database and log. Historical hosted runs are not evidence for unpublished source; final cumulative source and test details belong in the checkpoint.

---

## Historical entries — retained unchanged

All entries below retain their original dates, heads and evidence for provenance. Their “current” or “latest” labels describe those earlier checkpoints; the 30 November notice and linked checkpoint govern current status. Approved business decisions remain authoritative unless explicitly superseded.



## Package B checkpoint — 29 November 2026
Current owner instruction supersedes the older hold on beginning B: continue implementation on isolated draft [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), stacked directly on Package A draft #279 at `15eb9431a761e7afede22b40fcf5bbd4f92403a5`. This is not permission to merge or deploy, skip A regression remediation, or mark a milestone accepted. Latest application/evidence source before this register commit: `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`. Read PACKAGE_B_COMPLETION.md for the exact remaining work. **Do not start Package C as a completed-B handover.**
### Current A exact head
- #279 15eb9431: 46231540236 PG triage PASS; 46231540274 serializer PASS; 46231540241 backend finalization PASS; 46231540358 manual E2E PASS; 46231540222 authenticated smoke PASS; 46231540237 static/mobile lint PASS; 46231540219 security PASS; 46231540261 shared core CANCELLED, not pass. Full/native/fixed candidate skipped. Earlier Vite and mobile regression failures addressed on B and await exact-head proof.
### Current B application head 9b164e63ea8b227dbb6f5f1af6da2f3ad9342221
- 46233031077 security PASS. 46233031115 lint IN PROGRESS; 46233031085 finalization PENDING; 46233031069 serializer QUEUED; 46233031070 manual E2E QUEUED; 46233031129 smoke QUEUED; 46233031161 shared core QUEUED; 46233031075 PG triage QUEUED. 46233031623 fixed candidate, 46233031192 native, 46233031060 full QA SKIPPED. Snapshot at inspection; a subsequent commit supersedes these runs. Refresh before accepting.
- Exact remote blob local verification: checkout_prices.py 372fe9b4bfb2b2be1c6ca3a5cefef6efac2fcd68; test_locum_fee_schedule.py ce23894e021e5de5eb2ae011971f89f67265fb82. Two pure unit tests PASS, no Django/Stripe claim. New targeted CI for B and native helper explicitly wired in this register commit.

---
## Historical Package A tracker record (superseded status text retained for provenance)

# CI evidence register — 29 November 2026
Workflow links are https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/<run ID>. Only returned runs associated with the queried head are recorded. PR workflows can test a synthetic merge commit: inspect job checkout SHA, base ref and run attempt before final certification. Skipped/queued are not pass.

| PR/head prefix | Workflow IDs and observed conclusions |
|---|---|
| #270 7dd48c6b | 45833856185 shared core FAIL; 45833856026 backend finalization PASS; 45833856309 serializer PASS; 45833856168 smoke PASS; 45833856201 manual frontend E2E PASS; 45833856051 static/lint PASS; 45833856436 security PASS; 45833856222 CodeQL PASS. Full/native/acceptance skipped. |
| #271 eddd590d | 46226898376 serializer FAIL; 46226898342 shared core FAIL; 46226898302 smoke FAIL; 46226898365 manual E2E FAIL; 46226898338 finalization PASS; 46226898306 security PASS; 46226898389 static/lint PASS. Full/native skipped. |
| #272 076c57ad | No associated workflow runs returned; PR mergeable=false/dirty. Earlier 3c6cb386 is same code, latest changed handover only. Historical run 46226734646: 1030 baseline / 1055 candidate, 13 errors, not current-head evidence. |
| #273 7a8f7cc7 | 46227492087 shared-core workflow FAIL overall; shared-core and boundary/Next/kiosk jobs passed, others failed; 46227492100 real authenticated E2E FAIL. |
| #273 29f0f10e | New logout fix pushed; no runs returned at first inspection. Raw PR mergeable true on recheck, base field reported 8f529acb despite base ref current eddd590d. Await actual checkout proof. |
| #274 a46e575d | 46228989077 manual E2E PASS; 46228989063 smoke FAIL; 46228989123 shared core FAIL; 46228989095 security PASS; 46228989231 static/lint PASS. Full/native skipped. PIN fixture change retained. |
| #275 7994c2f1 | 46227023767 finalization PASS; 46227023777 security PASS; 46227023825 smoke PASS; 46227023836 serializer FAIL; 46227023778 shared core FAIL; full/native skipped. |
| #276 54f7ee74 | 46228155102 finalization PASS; 46228155054 security PASS; 46228155056 smoke FAIL; 46228155064 serializer FAIL; 46228155051 shared core FAIL; full/native skipped. |
| #277 dcf21c95 | 46227433944 finalization PASS; 46227433976 security PASS; 46227434019 smoke FAIL; 46227433994 serializer FAIL; 46227433956 shared core FAIL; full/native skipped. |
| #278 b997e2c6 | 46227952795 finalization PASS; 46227952765 security PASS; 46227952750 smoke FAIL; 46227952848 serializer FAIL; 46227952767 shared core incomplete/failed jobs on inspection. |
| #278 c42bc3d8 | 46229455722 security PASS; 46229455742 serializer, 46229455754 shared core, 46229455712 smoke, 46229455750 finalization IN PROGRESS. Full/native/acceptance skipped. |

## Log-backed triage
- #271 PostgreSQL serializer job 141233882016: 1032 tests, 11 failures, 3 errors; operational-outages import, anonymity, payment notification isolation, booking safety and serializer pins. 141233881996 dependency audit reported new mutual app dependency. Shared core backend 141233881835: 399 tests, 2 failures, 9 skipped; PG 141233882094: 655 tests, 2 failures, 3 errors. Strict transport failure also observed. Do not use historical local 1044 green claim as exact-head hosted proof.
- #273 job 141235706891: actual owner login/refresh journey reached login redirect but waited in vain for logout POST response at session.e2e.ts:38; 1/3 failed. Source trace: logoutSession announces logout, tokenService clears tokens, AuthContext clears user, ProtectedRoute replaces document before revocation settles. Patch 29f0f10e preserves original real E2E assertion. Jobs 141236312888 and 141236312920 show Vite fixture missing getManagerWorkerPins/ManagerWorkerPins (12 failures) and Expo missing ReducedDatesReview/BookingChanges mocks (35 failures); route/auth change does not claim to repair these inherited areas.
- #278 old PG job 141237135809: 1044 tests, 3 errors all caused by retired shifts.tasks.async_task expectation after decision 51. Patch c42bc3d8 updates obsolete contracts and adds actual legacy no-op and frozen-occurrence tests. Await 46229455742 exact new run.
- Historical baselines from handover: earlier broad PostgreSQL 2796 same 27 failures as main; SQLite main attendance/notifications 31 failures, 18 errors; compare only like-for-like workflow/test selection. These numbers are historical, not rerun here.

No local execution of Django, TS, browser or native suites; no invented fail-before/pass-after. Retrieve jobs/logs and artifacts before classifying implementation as verified.

## Continuation checkpoint — 29 November 2026
M1 #272 head 28a6e65806b2786185920702a4dc3b092fd8bd6f is mergeable; PG triage 46230479618 running at inspection. M14 #278 now 8c89a190416e325560fd7ca14c43c7e25e01f29e, a two-parent merge of c42bc3d8 and M1 28a6e658. Common ancestor 3c6cb386; 11 M1 paths and 10 M14 paths, zero overlap. Preserved application blobs and both histories. Combined CI not yet certified. Prior M14 PG serializer job 141241783104 ran 1047 tests OK; SQLite also passed. M2 exact-head authenticated smoke job 141242279371 passed all 3 tests, including logout. Manual E2E job 141242279221 instead failed attendance fixtures (Clock times and Smoke Pharmacist), not logout. M3 already contains corresponding fixture and unit-test corrections; preserve them in cumulative integration rather than duplicating. Shared-core M2 failures include shifts/talent import cycle, billing tests (2 failures), PG (2 failures/3 errors), mobile and attendance fixture failures. No cumulative seven-milestone candidate yet. Terminal DNS still fails; no gh/Docker/psql/Rust. No local runtime tests or subagents. Package A remains incomplete; no protected merge or deployment.


## Blocker remediation checkpoint — 29 November 2026 (supersedes earlier head/status statements)
**Package A remains in progress.** The cumulative draft [PR #279](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/279) on `grill/orchestra-package-a-candidate` is now the shared integration candidate, latest observed head `15eb9431a761e7afede22b40fcf5bbd4f92403a5`, mergeable against #271 eddd590d. Do not merge/deploy or begin Package B. Original PRs #272–278 remain open.
- `fa08a7739011dcc313003a21bb3dad95f7514115`: six-parent integration commit (M1 through M14 ancestry plus M2/M3/M4/M9/M10). Reviewed disjoint deltas; only cross-lane overlap core/settings.py, both M4 deletion retry and M14 reminder schedules preserved. M4 migration 0098 follows 0097; no competing lane migration. No protected refs changed.
- `5d4194c46de757f907e2e3956d20a91342b8a68b`: regenerate source-derived architecture ledger from hosted scanner; zero direct cyclic edges, unchanged 37 combined cyclic edges, unchanged 115 module and 53 delayed edges. No allowlist/threshold changes. Add cumulative branch to existing PostgreSQL triage workflow; targeted onboarding deletion, marketplace, timesheets, reminders and migration drift checks.
- M14 source #278 `f4943a428aa5f61bd77bfb18277e3ce8c7404c6c`: roster container exclusion even if outside-worker engagement appears in legacy data; malformed/empty modern occurrence snapshots fail closed, absent legacy snapshot alone can use prior fallback. Negative tests added.
- M10 source #277 `e39bccc61bf76e87926fca9ed5345b2ecd5c9b78`: staffing coverage subtracts approved leave within the exact time window, without mutating the original assignment/payroll; pending and adjacent leave do not reduce coverage. Regression tests added. Explicit manager disposition and cover adaptation still open.
- `cb51249f544dec94eaf7289280bdc1e22994757c`: integrates those two source commits with actual merge parents, all six changed paths matched their parent blobs before integration; adds roster revision tests to the combined targeted CI workflow.
- `15eb9431a761e7afede22b40fcf5bbd4f92403a5`: fixes five failing mobile regression expectations in m5-active-shifts.test.cjs for current accepted-offer wording, explicit choice for overlapping accepted occurrences, exact occurrence IDs, rapid-tap card/pills single flight and checkout conflict recovery. No application permission or business logic loosened. Exact-head results pending.

### Verified prior-head evidence
- M1 #272 head 28a6e658: run 46230479618 job 141244949408, 160 focused and 1058 broad PostgreSQL tests OK; job 141244949562 baseline 1030 broad tests OK (both completed success). Same broad labels; no failures on either head. These are M1 results, not final combined results.
- M2 #273 29f0f10e: job 141242279371, 3 authenticated smoke tests including logout PASS.
- Candidate #279 at 5d4194c: run 46231142741 jobs 141247133554 architecture PASS, 141247133514 boundary PASS, 141247133564 shared-core 577/577 (72 files) PASS, 141247133574 kiosk PASS. Run 46231142718 backend finalization PASS; 46231142699 static/mobile lint PASS; 46231142727 security PASS. Login smoke job 141246983107 PASS; authenticated-web cancelled by subsequent head. Manual E2E jobs 141247034277 snapshot capture, 141247034296 Vite-to-Next live, 141247034419 wiring diff evidence PASS; appearance and full browser tests cancelled. Snapshot capture is not visual sign-off.
- Candidate mobile job 141247414560: 353/358 passed; five outdated booking assertions (status labels, auto-selection, card/pills payload and conflict selector); test corrections in 15eb9431a. Other in-flight jobs on old head cancelled/superseded; do not count as passes.
- Latest head workflows: 46231540261 Shared Core Consolidation, 46231540236 PostgreSQL triage, 46231540274 serializers, 46231540222 E2E smoke, 46231540358 manual frontend E2E, 46231540237 lint, 46231540241 finalization, 46231540219 security pending/queued at inspection. Full/native/release acceptance skipped intentionally. Refresh exact-head logs; never infer current passes from previous-head evidence.

### Remaining work / constraints
- Investigate new combined results; resolve actual failures without relaxing gates or rerunning unchanged defects. Confirm final-head migration drift, serializer, targeted and broad PG, full client parity, authenticated workflows. M1 remaining agy findings include no-fee explicit confirmation UX, checkout return truth, pending proposal visibility, browse masking, accessible controls; M4/M9 full feature/release-gating trace; M10 manager disposition/cover; M14 remaining recipient/preferences/deep-link checks. Complete requirement/owner answer trace and external acceptance before declaring any full milestone done.
- Real GitHub connector commits + hosted CI only. Terminal git DNS failure; no authenticated checkout, gh, Docker, psql or Rust; no local runtime/native verification or subagent execution. No protected integration/main merge, deployments, live data changes, historical deletion, or flag changes. Do not run Full Senior Package until final candidate stage.

## 29 November 2026 — Package B implementation continuation (latest checkpoint)

Source checkpoint [490f177c7593530876111dc0cc42429bbcd65e47](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/490f177c7593530876111dc0cc42429bbcd65e47) on [draft PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280). This supersedes earlier checkpoint statuses, not the approved business decisions. **Engineering implementation is materially advanced but A/B acceptance is not complete. Package C remains on HOLD.** No main merge, deploy, protected ref write, production data mutation or unapproved flag activation.

### CI evidence (job success is not whole-workflow or release success)

- A head 5caa191b: PG triage 46233159197 passed. Shared Core 46233159154 backend job 141253350490 had 3 failures, 2 errors, 12 skips in 1022 tests; architecture, web and mobile failures also observed. Fixed Recovery and Full Isolated QA task registration failures identified. Corrections committed on B, not A; fresh cumulative runtime proof required.
- Merge head 2d6c596a: Shared Core run 46234513745 passed shared-core, kiosk, boundary, Vite, Next, mobile jobs. Architecture ledger drift failed; remaining backend/PG superseded. Security 46234513729, lint 46234513739, finalization 46234513755, manual E2E 46234513715 and smoke 46234513763 passed at that head.
- 80628819: [46235629796](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46235629796) shared-core 141260982416, boundary 141260982457, architecture 141260982534, mobile 141261141003, Vite 141261141010, Next 141261141015 passed. Backend/PG/kiosk cancelled; aggregate release-gate not passed.
- 9a5e0e95: [46235930753](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46235930753) shared-core, boundary, Next passed; architecture failed due ledger drift, corrected d3c8573e from actual hosted scanner output. Remaining canceled jobs not passes.
- d3c8573e exact-head [46236118608](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118608): shared-core 141262494866, architecture 141262495016, boundary 141262495120, Vite 141262632045 and Next 141262632118 passed when inspected. Security [46236118598](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118598) and lint [46236118555](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118555) passed. Backend, PG, mobile, serializer, finalization, browser E2E and kiosk still pending/running at inspection; subsequent source changes supersede that head. Full/native/recovery workflows intentionally skipped on B, not passes.

Latest source head run discovery at checkpoint (refresh independently):
- Frontend Static and Mobile Lint: [46236435312](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435312) — in_progress
- Grill M1 PostgreSQL Triage: [46236435307](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435307) — pending
- Backend Finalization Contracts: [46236435392](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435392) — in_progress
- Full Isolated QA: [46236435321](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435321) — skipped
- Architecture Mainline Native Full QA: [46236435364](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435364) — skipped
- Fixed Candidate Recovery Acceptance: [46236435354](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435354) — skipped
- Public Repository Security: [46236435371](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435371) — success
- Frontend E2E Manual Verification: [46236435309](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435309) — in_progress
- Serializer Decomposition Contracts: [46236435306](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435306) — in_progress
- E2E Runner Smoke: [46236435313](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435313) — in_progress
- Shared Core Consolidation: [46236435395](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435395) — in_progress

No exact-head final cumulative pass or release acceptance. Do not transfer earlier passes onto new M7 code or the later docs-only commit. Avoid cancelling more CI unnecessarily; use targeted tests while developing, Full Senior Package only on the final cumulative C candidate.


## 29 November 2026 — cumulative M15 checkpoint (supersedes earlier M15 status)

Source: [`38a7e6bc9563b89e5ab93c0776501aebfb45b9ca`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/38a7e6bc9563b89e5ab93c0776501aebfb45b9ca), draft [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), stacked on unchanged A head `5caa191befb3c66bf08d99a98f4a941d1c735bb2`. The branch was verified at this source head before the documentation update; fast-forward only. **A+B is not accepted; C remains on HOLD.**

### Earlier exact-head evidence — 3ed72d48129171de512d4749d0e3be16d8c9b2a2 only

- Shared Core Consolidation [46268183506](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46268183506): PG concurrency 141362924290 success, kiosk 141362924514 success, shared-core 141362924551 success, boundary 141362924650 success, architecture 141362924913 success, mobile 141363080448 success, Next 141363080463 success, Vite 141363080473 success. Backend 141362924462 was still in progress at last inspection.
- Serializer decomposition [46268183484](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46268183484): PostgreSQL 141362895098 and SQLite 141362895368 success.
- M1 PostgreSQL triage [46268183502](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46268183502): integration baseline 141364213428 success; candidate 141364213191 in progress at inspection.
- Frontend manual E2E [46268183609](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46268183609): wiring 141362816938, Shift Centre snapshot capture 141362817145, Playwright 141362817166, Vite-to-Next live 141362817204 success. Appearance 141362817121 failed on four chat screenshot comparisons (390/1440 widths, light/dark). The UI changed; inspect actual images before accepting any replacement baselines. No visual threshold relaxation.
- Backend finalization 46268183515, static/mobile lint 46268183560, public security 46268183447 and E2E smoke 46268183473 success. Runtime dependency audit 46268183476 failed; review advisories, do not waive.

The source head 38a7e6bc9563b89e5ab93c0776501aebfb45b9ca was independently verified on draft PR #280. Its checks had not appeared at the first query; exact-head acceptance remains pending. Older run results are not evidence that the new report/block/reaction code passes. Superseded/cancelled runs are not passes or product failures.


## 29 November 2026 — next M15 source batch (supersedes earlier implementation-gap descriptions)

Candidate source head: `8e023112fce9ad1ed2ea9dde46f4aa77b95fb881`, draft PR #280 on `grill/orchestra-package-b-candidate`; prior head `bae1b390cfc0f5433506ca4a659802ba0319de08`; Package A remains unchanged. Eight source commits prepared, compared ahead 8 / behind 0. No acceptance, merge, deployment, production migration, flag activation, or Package C start.

Prior head `bae1b390cfc0f5433506ca4a659802ba0319de08` (not the new source): [Shared Core 46269452490](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452490): architecture, shared-core, kiosk, boundary, Next and mobile passed; Vite failed at job 141367109602, ReferenceError chatDomain not defined in cached-activation test harness, addressed in 94942d66. Backend 141366917068 and PG concurrency 141366916958 in progress at inspection. [Serializer 46269452378](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452378) PostgreSQL and SQLite both passed. [Finalization 46269452374](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452374) both database jobs passed. [Manual E2E 46269452528](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452528) wiring, snapshot capture, Playwright and Vite-to-Next passed; appearance job 141366911673 failed. Do not replace visual baselines without inspection and approval. [Runtime audit 46269452472](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452472) failed, 66 entries across nine dependencies; candidate upgrades committed separately. M1 PG triage 46269452575 still running. None of these results demonstrates acceptance of the new commits. No local test execution or native device acceptance in this session.

Remaining: new-head CI/migration drift/concurrency/security/visual review; genuine scanner and private Azure/legacy storage provider configuration and isolated validation per CHAT_ATTACHMENT_OPERATIONS.md; verify rejected/migrated files, cleanup retries and provider error behavior; full auth and UI journeys including report entry without existing message, read-only Vite reporting, named moderation ownership, cross-account and stale-session cases; Vite/Next/native parity, physical browser launch and session continuity; complete other A+B milestones, full 379-answer trace and release gates. The configured scanner is required for attachment uploads, otherwise they fail closed. No historical data has been changed. Decisions not explicitly specified: bounded scan batch 10 files / 45 MiB / 20 seconds by default, explicit inventory/apply legacy migration, generic tag email without post body, browser sign-in independent of app tokens, default tag email enabled (existing behavior). These require review where appropriate.


## 30 November 2026 — Package C checkpoint 04 (current controlling status)

Isolated Package C development and draft PR #281 are authorized by the owner's latest instruction. Older HOLD and checkpoint status statements below/above are historical; A+B and final release acceptance are still incomplete. Captured local application source `a3418018d6f7184fe1481a7210a7687d0f251667` maps to published source `8ca0b771ddeb5020bf67ede64d5565fe767d2a0a`, identical tree `32aee7434652ee60ce53d609f64712be55430497`. See [checkpoint04](PACKAGE_C_CHECKPOINT_04_20261130.md), [publication03](PACKAGE_C_PUBLICATION_03_20261130.json), [source-specific evidence](PACKAGE_C_ACCEPTANCE_A341_20261130.json) and [interrupted-work recovery](PACKAGE_C_WORKSPACE_RECOVERY_20261130.md). The enclosing documentation commit is not the tested application SHA. Latest B e7eb89ebb is separate and not integrated.

Previous C d0ceaf has failed Shared46385805494, Serializer46385805372, FrontendE2E46385805376 and Smoke46385805369; successful Security46385805479, Static/Lint46385805458 and BackendFinalization46385805401; skipped Native46385805422, FullIsolated46385805425 and FixedRecovery46385805405. These are historical workflow conclusions, not a341 or new documentation-head acceptance and not a diagnosis of each cause. New-head runs must be inspected after publication. B e7 Android141772641809 failed its deep-link smoke; iOS was still running at20:51AEST. B exact/equivalent-source PostgreSQL successes remain B evidence. Empty combined status is not a pass.


## 30 November 2026 — Package C checkpoint 05: reviewed B integration and CI repair

Source `6763275cbdbff7af150bf72f75110eec83b81d7c`, tree `5dec3ac75fd1bcd7592e33506c2fcba6f5d00ec2`, preserves ordered parents C repair `24e912fb37cb9a8b64cc13c9540f50cdd29c8a2f` and original B `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3`. See [checkpoint05](PACKAGE_C_CHECKPOINT_05_20261130.md) and [exact integration evidence](PACKAGE_C_INTEGRATION_E7_20261130.json). B e7 is now included; its acceptance and final C acceptance remain open. Original checkpoint04/mapping03/evidence files remain unchanged historical records.

C a35 run46404465828 failed immediately before creating jobs. Actual source inspection found duplicate step keys; repair24 moves two directory keys without changing any of97 run definitions. The merged PG cohort retains all141 C labels in order and adds exactlyone upstream attendance label (142 total). Final-head hosted validation is required; earlier source passes and skipped workflows cannot be relabelled. The failed run is retained. Workflow source review is not a parser run or test pass.


## 30 November 2026 — Package C checkpoint 06: reviewed corrections and completed prior-head CI

Reviewed source `ae6240872d1c430ea9c113ff503c187dcfa00f0f`, tree `6c02b73f63a3e1dd6f96b957d2c84f23f700e7ff`, contains ten forward correction commits above C `7d55188e403352503bd6c29575d8f96c6d06c98b`. All ten have closed independent source review; new-head hosted execution remains required. See [checkpoint06](PACKAGE_C_CHECKPOINT_06_20261130.md), [exact corrections and run evidence](PACKAGE_C_CI_REPAIRS_20261130.json), and [379-answer reconciliation](PACKAGE_C_OWNER_ANSWER_RECONCILIATION_20261130.md). Earlier evidence and unpublished work are not silently relabelled.

Prior head 7d55188e completed ten workflows. Shared checkout c4827462 is explicitly source-equivalent (one synthetic merge commit, zero changed files); its cumulative PostgreSQL cohort ran 1,732 tests with two failing inactive-account subtests. Serializer SQLite ran 1,649 with seven failures/one error/139 skips; PostgreSQL ran 1,649 with seven failures and no reported skips. Shared-core 852/115 files, security/static lint, architecture/boundary, browser smoke and relevant wiring jobs passed on that preceding source. Windows appearance remained 10 failed/14 passed; the 113,666,324-byte artifact is retained. Full native/recovery/isolated workflows skipped. No overlapping cohorts are summed. The new bounded PNG diagnostic has source review only; actual pixels and new-head runs remain required.


## Package C checkpoint07 — 30 November 2026

Preserve e4's ten completed workflows:4success/3failure/3skipped. Shared actual checkout468eda02 is source-equivalent by zero-file comparison. Record1741PG/692.204seconds and separate9/1.007 producer cohort; no aggregation. Backend and both serializer failures are one legacy fixture; Vite/mobile fixture bindings are corrected in the new source and require rerun. Appearance remains unreviewed.

See [checkpoint07](PACKAGE_C_CHECKPOINT_07_20261130.md) and its [immutable evidence inventory](PACKAGE_C_CHECKPOINT_07_EVIDENCE_20261130.json).
