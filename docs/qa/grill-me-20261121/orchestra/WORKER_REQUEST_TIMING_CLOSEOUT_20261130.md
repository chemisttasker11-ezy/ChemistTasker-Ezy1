# Worker cover/swap timing — 30 November 2026

Owner source: answer row 218, GM-07-Q08; the later `GRILL_FINAL_PLAN_2026-11-26.md` decision 29 resolves the original timing choice: requests still go through on the shift day with a contact-manager banner, and close 24 hours after the shift ends.

Baseline: integrated `55ba92506354ecaa5c78fbe9ad4e0073021ba449`, with the separately integrated unfilled-reminder and cover membership-lock fixes. Local prerequisite `4f70e395` repeats the latter fix only; do not integrate it separately from its reviewed `661cfd3e` source.

## Behavior

`workforce/roster/request_timing.py` is the canonical date/time policy. The warning starts at midnight of the booked occurrence in its pharmacy timezone. The cutoff is 24 elapsed UTC hours after the actual end, including overnight work and daylight-saving transitions. Existing accepted assignment occurrence and timezone snapshots take precedence over mutable posting templates.

The worker roster and legacy worker-request APIs expose the same `request_timing` metadata and recheck the window on writes. A same-day cover or direct swap request still succeeds and records the warning in its audit. A closed request cannot be created, edited, invited, accepted, approved for replacement, or used to release a worker into a new vacancy. The original assignment remains intact. Workers can still cancel their pending requests, and managers can reject them.

Changing payload dates cannot revive an expired assignment or request. A linked request keeps its original assignment and schedule; the requester may edit notes while the window remains open. The older unlinked approval path rechecks permission and timing after obtaining its request lock. Current cover-alert delivery also refuses an invitation after its request window closes.

Shared-core presents server-owned instants and refuses invalid deadline metadata. Vite and Expo use that helper in their actual roster request controls, show the same-day banner, refresh open dialogs every 30 seconds, and disable submission after cutoff. A late server response also shows the warning when the earlier client projection was still open. Team-cover boards display the same warning. Server permission and timing checks remain authoritative.

## Light Senior Review

- No request automatically changes an assignment, audience, leave record, payment, or payroll result.
- Permission checks precede timing disclosure for another worker's assignment.
- Exact midnight and cutoff boundaries, Sydney daylight saving, Perth timezone, overnight work, frozen booked terms, and forged future dates have positive and negative tests.
- The existing PostgreSQL unlinked-approval concurrency contract still proves one vacancy, one dispatch, and one successful approval. Its synchronization harness now waits only at each request's initial permission check; the new post-lock permission check must not wait for the opponent blocked on that same lock. Assertions were preserved.
- No migration, new scheduled task, legal calendar, award rate, golden fingerprint, provider call, or production data change.

## Verification

`/workspace/scratch/08e399605b90/evidence/workforce-deadline-04.log`: PostgreSQL 16, **121 passed**, opening and closing source unchanged, delta SHA-256 `a78bb2430332475e53fdd011b42d1f31ac46bd40e2cf393d1d1312de8a597a13`.

```text
workforce.tests.test_worker_request_timing
workforce.tests.test_team_cover
workforce.tests.test_pr201_roster
workforce.tests.test_assignment_protection
workforce.tests.test_sibling_posting_window
client_profile.test_request_validation
shifts.test_shift_actions_contract.CoverRequestScopeTests
shifts.test_shift_actions_contract.UnlinkedCoverApprovalTests
shifts.test_shift_actions_contract.UnlinkedCoverApprovalPostgresTests
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

`workforce-deadline-clients-04.log`: **28 shared/API/actual Vite component tests passed**. `workforce-deadline-clients-03.log` additionally covers the existing team-cover transport contracts, **18 passed**. `workforce-deadline-native-01.log`: **11 actual Expo parent/scope and source-parity tests passed**. These are component harness checks, not claims of hosted-browser or device acceptance.

`workforce-deadline-shared-02.log`, `workforce-deadline-web-types-01.log`, and `workforce-deadline-mobile-types-01.log`: shared build and full Vite/Expo type checks passed with `NODE_PATH` unset. `workforce-deadline-holidays-01.log`: offline holiday reconciliation passed with pending declarations unchanged. `git diff --check` passed.

Exploratory Vite failures were incomplete fixtures (missing assignment details and a CommonJS default import), repaired in the new harness. An intermediate PostgreSQL run identified the existing race harness's second barrier wait after permission revalidation; the final unchanged-source run above passes that full suite. No production workaround or weakened assertion was used.

The application-specific Vite compiler command `env -u NODE_PATH npx tsc --noEmit -p tsconfig.app.json` also passed on the resulting branch (`workforce-deadline-web-types-02.log`), explicitly checking the referenced application project.
