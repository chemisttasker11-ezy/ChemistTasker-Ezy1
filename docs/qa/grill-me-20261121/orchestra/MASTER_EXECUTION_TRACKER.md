# Grill Me orchestration — master execution tracker
Date: 29 November 2026 (Brisbane). Mode: Light Senior Review while building; Full Senior Package at the final release candidate.

**Package A is not complete.** This branch is an evidence/coordination branch on PR #271, not an integrated candidate or approval. No protected ref, deployment, live data or feature flag may be changed.

## Current exact branch heads (latest observed; refresh before using)
| Milestone | Package | PR | Head | Classification at checkpoint |
|---|---|---|---|---|
| M1 Booking/payment | A | #272 | 076c57ad89d9f5f054fabe293d53e4623da40ed3 | BLOCKED — diverged from #271, not mergeable, no exact-head workflow runs returned; prior code needs triage |
| M2 Identity | A | #273 | 29f0f10edae79715ea297c71c91b4ac1824a9c65 | IMPLEMENTED — CI PENDING for logout lifecycle patch; broader milestone BLOCKED |
| M3 Attendance/kiosk | A | #274 | a46e575d6ecfc7ee206596a78abbb67a2d09799b | IMPLEMENTED AND VERIFIED for hosted manual E2E workflow (46228989077) only; milestone BLOCKED by smoke/shared gates and remaining scope |
| M4 Memberships | A | #276 | 54f7ee74b091f2e0e0e215105b8007730fa92932 | BLOCKED — broad gates failed; full scope unverified |
| M5 Posting/audience | B | — | — | NOT IMPLEMENTED as an independent completion candidate; existing baseline functionality retained |
| M6 Fees/invoices | B | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M7 Ratings/reliability | B | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M8 Cancellation/refunds | C | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M9 Marketplace | A | #275 | 7994c2f18292bc4462e502868f214c2852bc425a | BLOCKED — broad gates failed; scope unverified |
| M10 Employment/leave | A | #277 | dcf21c959551839b544cfc2c5f307037b2bfa0d9 | BLOCKED — broad gates failed; disposition and parity unverified |
| M11 Roster/cover/calendar | B | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M12 Talent/availability | B | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M13 Explorers/public/account | C | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M14 Notifications | A | #278 | c42bc3d8d62b236cd06fe45473cc5fc5e2350913 | IMPLEMENTED — CI PENDING for frozen occurrence and legacy task regression batch; broader milestone BLOCKED on M1 |
| M15 Chat/hubs | B | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M16 Personal calendar | C | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M17 Release readiness | C | — | — | NOT IMPLEMENTED as an independent completion candidate |
| M18 Phone-only | B | — | — | NOT IMPLEMENTED as an independent completion candidate |

## Source and environment
- #270 integration head `7dd48c6b75bf96a37f8c7efbea01db5a365ba32c`; #271 combined head `eddd590dce32d002a25767ea44edbc96e55a3619`. Both open. M1/M2/M3 originally forked at `8f529acb285888b8f91483dd67dbbb82b191b907`; M4/M9/M10 at current #271; M14 forked from M1 `3c6cb3868947e6ed3fd4aa7f5c94e7e96bee9865`.
- GitHub connector confirmed repository read/push permission. Terminal preflight: git 2.47.3, Node 22.16.0, Python 3.13.5; no gh, Docker, psql, Rust or cargo found; git ls-remote failed DNS resolution. No authenticated local checkout or worktrees available; no real subagents.
- Both Library senior handbooks retrieved in full. Canonical handover, decision sources and architecture references located; exhaustive per-requirement source/research trace still outstanding. Read relevant sources before any scoped modification and do not imply complete mandatory reading.
- See the canonical revised plan in `../codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md`, handover, ledger, backlog and post-Grill list; do not replace them with this tracker.

## Current session commits
- M14 `c42bc3d8d62b236cd06fe45473cc5fc5e2350913` (#278): frozen occurrence reminder scheduling; retire obsolete dispatcher contract while preserving Celery identity and no-op tests.
- M2 `29f0f10edae79715ea297c71c91b4ac1824a9c65` (#273): terminal standalone logout routes, no permission bypass, wait for revocation; structural and deferred-promise regressions.
- Neither patch is declared runtime-verified. See CI, integration and completion registers. Never start B as though A is complete.

## Continuation checkpoint — 29 November 2026
M1 #272 head 28a6e65806b2786185920702a4dc3b092fd8bd6f is mergeable; PG triage 46230479618 running at inspection. M14 #278 now 8c89a190416e325560fd7ca14c43c7e25e01f29e, a two-parent merge of c42bc3d8 and M1 28a6e658. Common ancestor 3c6cb386; 11 M1 paths and 10 M14 paths, zero overlap. Preserved application blobs and both histories. Combined CI not yet certified. Prior M14 PG serializer job 141241783104 ran 1047 tests OK; SQLite also passed. M2 exact-head authenticated smoke job 141242279371 passed all 3 tests, including logout. Manual E2E job 141242279221 instead failed attendance fixtures (Clock times and Smoke Pharmacist), not logout. M3 already contains corresponding fixture and unit-test corrections; preserve them in cumulative integration rather than duplicating. Shared-core M2 failures include shifts/talent import cycle, billing tests (2 failures), PG (2 failures/3 errors), mobile and attendance fixture failures. No cumulative seven-milestone candidate yet. Terminal DNS still fails; no gh/Docker/psql/Rust. No local runtime tests or subagents. Package A remains incomplete; no protected merge or deployment.
