# Package A — incomplete engineering checkpoint

## Current status — 30 November 2026

**A+B acceptance remains incomplete. Package C remains on HOLD. No release is claimed.** Read [AB_COMPLETION_CHECKPOINT_20261130.md](AB_COMPLETION_CHECKPOINT_20261130.md) for the verified implementation source, test evidence, published ancestry and remaining gates. This implementation batch is frozen; its publication records and handover are documentation follow-ups.

The candidate branch was advanced without force from `48cffdb` to **`5b7dea5`**, publishing all **57 commits** through local source/documentation snapshot `c930903`, including the **20 recovered unpublished commits**. Independent public Git fetch confirmed identical file trees and zero content differences. The owner explicitly approved this public publication, the detailed handover and reviewed follow-ups. [PUBLICATION_MAP_20261130.json](PUBLICATION_MAP_20261130.json) maps original to published SHAs and preserves the original commit objects; use the published ancestry for new work.

Real isolated worktrees and subagents, local PostgreSQL, browser and client test lanes now exist. Earlier “no local tests/subagents” and connector-only environment statements are historical. A pass on an older source does not establish a pass on the current candidate.

The complete **379-answer inventory** now identifies every answer, its source/evidence and remaining criterion. Internal obligations include the part-time/full-time upfront-payment workflow, subscriber/day-schedule interaction, and unfinished implementation and acceptance criteria in that inventory. These are distinct from provider, hosted-environment and native-device acceptance gates.

Package A foundations remain in the cumulative A+B candidate and have received further local regression work. Neither the package title nor earlier integrated-source entries constitute A acceptance.

---

## Historical entries — retained unchanged

All entries below retain their original dates, heads and evidence for provenance. Their “current” or “latest” labels describe those earlier checkpoints; the 30 November notice and linked checkpoint govern current status. Approved business decisions remain authoritative unless explicitly superseded.



## Package B checkpoint — 29 November 2026
Current owner instruction supersedes the older hold on beginning B: continue implementation on isolated draft [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), stacked directly on Package A draft #279 at `15eb9431a761e7afede22b40fcf5bbd4f92403a5`. This is not permission to merge or deploy, skip A regression remediation, or mark a milestone accepted. Latest application/evidence source before this register commit: `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`. Read PACKAGE_B_COMPLETION.md for the exact remaining work. **Do not start Package C as a completed-B handover.**
The A exact-head PG triage, serializer, backend finalization, authenticated smoke, manual E2E, security and lint workflows now pass (run IDs in CI register). Shared Core Consolidation cancelled, so A is not signed off. Inherited fixture failures triaged and corrected on stacked #280 without changing actual auth assertions; verify B exact head. Preserve A outstanding implementation, scope and external device/agy gates. Owner instruction authorized starting B on A candidate in isolation, not accepting A.

---
## Historical Package A tracker record (superseded status text retained for provenance)

# Package A — incomplete engineering checkpoint
29 November 2026. This is a continuation record, not a release sign-off.

Actual new application commits:
- #273 29f0f10edae79715ea297c71c91b4ac1824a9c65 — fix Vite terminal logout route lifecycle; no endpoint or security policy change; added AST route placement and delayed-revocation regression; existing real E2E remains unchanged.
- #278 c42bc3d8d62b236cd06fe45473cc5fc5e2350913 — exact frozen occurrence start for reminders, missing-match fail closed; replace obsolete adapter expectation with legacy Celery no-op proof while maintaining live dispatch consumer tests.
Both have source-level review only; runtime gates pending. #274 original a46e575d retained and manual frontend E2E passed. See CI register for the other failures.

Still to deliver: M1 branch conflict resolution, broad PostgreSQL and parity incl agy findings; M2 full requirement trace, real authenticated logout test, challenge and native checks; M3 attendance/timesheet/manager/kiosk security trace and native acceptance; M4 membership/B62/durable deletion and migration safety; M9 public/ethical gating and receiving-manager flows; M10 approved leave disposition and M11 dependency; M14 delivery, preference/authorization/deep links and combined M1 booking event/reminder tests. For each, inspect owner answers and complete client parity and tests. All seven have substantial pre-existing implementation, but no milestone verified complete in this session.

Constraint: connected GitHub can edit commits and retrieve hosted CI, but the provided terminal cannot resolve GitHub, lacks authenticated checkout, gh, Docker, PostgreSQL, Rust and browser/native toolchain; actual merge/worktree/test environment unavailable. No independent agent execution. Mandatory source corpus only partly reviewed (both handbooks fully read; canonical handover/plan, ledger, status and relevant domain files retrieved; detailed 379-answer and area research trace remains). A cumulative candidate now exists (see latest checkpoint below); complete engineering acceptance remains outstanding. Reconcile exact-head results and resume Package A before Package B.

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

A latest 5caa191b fully included as parent of 2d6c596a on B, no A ref modified. Five inherited contract regression corrections in b4847d67 and shared-core auth harness correction in 80628819; exact cumulative backend/PG/full acceptance still outstanding. Preserve payment, amendment, reduced-date, attendance and shared API behavior. A is not independently marked engineering-complete.
