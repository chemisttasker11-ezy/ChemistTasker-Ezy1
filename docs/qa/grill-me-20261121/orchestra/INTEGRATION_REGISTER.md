# Integration register
This branch grill/orchestra-package-a-tracker is documentation only, based on #271 eddd590dce32d002a25767ea44edbc96e55a3619. No cumulative Package A integration candidate has been assembled. No merge, rebase, retarget, deploy or protected-ref changes occurred.

#270 integration/grill-20261124 = 7dd48c6b75bf96a37f8c7efbea01db5a365ba32c; #271 = eddd590dce32d002a25767ea44edbc96e55a3619. M1 diverged from #271 (merge base 8f529acb285888b8f91483dd67dbbb82b191b907; M1 16 ahead, #271 2 ahead). #271's two commits c0e75d8c and eddd590d touch 13 paths, 8 overlap M1:
- backend/billing/fulfillment.py, backend/billing/tests.py
- backend/shifts/assignment.py, engagement.py, test_assignment_protection.py, test_rate_visibility.py, test_shift_actions_contract.py
- CODEX_HANDOVER.md

Do not choose either side wholesale. M1 has stronger exact approved attendance-backfill check, explicit stale occurrence handling, public staff tests and refresh-from-DB after refusal; current #271 has a reusable open_posted_occurrences filter excluding already-started dates. Preserve both semantics, all regression assertions, and provenance. Review complete test diffs. Nonoverlap #271 docs: README, M1_STATUS, M1_AGY_WEB_FINDINGS, visual report, source manifest. Preserve historical artifact provenance and distinguish branch-specific status from final integrated evidence. M2 and M3 compare disjoint with the 13 latest #271 paths; however they still need actual merge checkout and full relevant tests, not a tree copy masquerading as a merge. M14 based on old M1 code head 3c6cb386, and must be reconciled after M1. M4/M9/M10 based on #271 eddd590d.

No milestone is approved for integration yet. After source review, real merge conflict resolution, migration graph and focused test gates, create isolated cumulative candidate and preserve all draft milestone PRs. No merge to main or protected integration branch without owner approval.
