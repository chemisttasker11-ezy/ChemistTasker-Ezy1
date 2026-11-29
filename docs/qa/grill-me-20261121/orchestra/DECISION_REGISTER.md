# Decision register
Source of truth: OWNER_DECISION_LEDGER.md, revised final plan and original owner answers. This is not a replacement or blanket approval.

| ID / source | Checkpoint handling |
|---|---|
| 51 / M14 plan, M14_REMINDER_SLICE | Legacy 12h reminder intentionally retired; keep Celery task registration but no dispatch. 24h/2h reminders are for booked outside occurrences only. Regression maintains real dispatcher consumer contracts. |
| M14 frozen occurrence / approved booking model | My call — confirm or change: when a modern accepted occurrence list exists, use its exact slot/date time; if no matching valid occurrence, fail closed instead of guessing. Preserve existing legacy fallback when there is no snapshot list. Agreed amendments take precedence. |
| M2 logout / account security | My call — confirm or change: existing six Vite logout URLs are terminal session-only routes outside dashboard guards. Clear private state immediately, wait for canonical revocation or existing durable retry before redirect. Remove suffix-based guard exemption. No change to API, cookies, lock, offline queue or rollout flags. |
| 70 / own staff public offers | Preserve manager confirmation and no-fee/no-external-rate semantics; M1 branch stricter attendance backfill exception must not be widened on reconciliation. |
| Two-factor rollout | Keep enrolment disabled; no owner-local flag enablement. |
| B62 / M4 | No historical record deletion or destructive migrations without approval and recovery evidence. |
| M9 ethical market | Preserve release restrictions/disabled entry points. |

Full decision-by-requirement trace is unfinished. No unresolved business policy has been approved or replaced in this session.


- Decision 51: roster containers excluded from posted reminders, even for inconsistent legacy engagement data; modern malformed/empty occurrence snapshots fail closed; only absent legacy snapshots retain fallback.
- Decision 52: approved leave subtracts worker availability for coverage only; retained assignment and payroll preserved. Explicit manager disposition/cover implementation remains outstanding.
- M1 booking selection: no automatic choice between competing offers; updated mobile regressions preserve explicit selection, exact occurrence IDs, single-flight and conflict recovery.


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


## Independent Package A continuation — 29 November 2026 (latest status)
See [PACKAGE_A_SYNC.md](./PACKAGE_A_SYNC.md) for authoritative current checkpoint, exact commits, changed paths, evidence, B overlap checks, API impact and open gates. Candidate #279 head `5caa191befb3c66bf08d99a98f4a941d1c735bb2` is IMPLEMENTED — CI PENDING for the new batch, not approved or engineering-complete. The owner permits independent B development; B alone integrates upstream A, and only verified stable checkpoint evidence authorizes that dependency. Prior `15eb9431a761e7afede22b40fcf5bbd4f92403a5` combined PG triage, both serializer contracts, smoke/manual E2E passed; shared-core group still had fixture/concurrency failures. New commits preserve credential gates and implement explicit no-fee confirmation, exact checkout-return reconciliation, reduced-date pending UI and proposal deadlines. No B writes, protected merge, deploy, flag or data change. Full requirement trace and external acceptance still outstanding. Do not represent historical tables as current-head evidence.
