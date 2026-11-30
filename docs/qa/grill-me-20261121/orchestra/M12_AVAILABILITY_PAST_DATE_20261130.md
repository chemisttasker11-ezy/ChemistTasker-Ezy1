# M12 availability past-date correction — 30 November 2026

## Scope and authority

This is a bounded Package B correction to the local A+B candidate, based on
`40694688bce42a67a32db0b40791768c40562fa4`. It does not declare M12, A+B acceptance,
or release readiness complete.

The exact owner answer is row **246**, **GM-19-Q10 (NEW)**, in
`../codex-handover/research/answers-all-379.txt`: **B (Prevent mistakes and block
past dates)**. Section Q of the revised
`../codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md` also says that past dates
and invalid entries are blocked. The earlier research recommendation's
backdating question is therefore answered. The broader row trace remains
`ANSWER_TRACE_131_260_20261130.md`; this correction is evidence after its frozen
`38982f8` reference.

The real online API accepted past creates and moves at the base commit. The
offline endpoint already refused newly submitted past dates. The new regression
suite reproduced **nine failing subcases across 17 test methods** before the
source correction, including both worker roles, PATCH/PUT, a recurring start,
and the Sydney/UTC date boundary.

## Resulting behavior

- `UserAvailabilitySerializer.validate_date` rejects new dates before the
  active Django local day on create and when an existing date changes. The
  ordinary API returns a field-specific 400 response. This uses the existing
  `timezone.localdate()` convention; the configured default remains
  `Australia/Sydney`.
- Today and future dates are valid, including hours earlier today. An existing
  historical date may be retained while its owner reviews metadata. Owners can
  move old rows forward or delete them. Foreign reads and mutations remain 404.
- Offline sync uses the same validation and preserves the existing 409
  `AVAILABILITY_DATE_PASSED` response. Matching saved receipts are returned
  before revalidation, even after their original date or replay window passes.
  A rejected new operation writes neither a row change nor a receipt. Existing
  owner/version locks and exact replay fingerprints are unchanged.
- The availability API's exact response-field assertion now explicitly includes
  `updated_at`, the intentional offline update/delete version. Tests compare its
  aware timestamp to the stored row and prove clients cannot forge it on create
  or update. No response assertion was reduced to a subset check.
- Existing positive ordering/range fixtures use future dates relative to the
  current local day. Their ordering, ties, range errors, and ownership assertions
  remain intact. Past dates have explicit negative coverage instead of a date
  validation bypass.

## Reproducible local evidence

All logs below are under
`/workspace/scratch/54e19c3ff692/availability-evidence/`.

| Evidence | Result | Boundary exercised |
| --- | --- | --- |
| `date-before.log` | 17 methods; nine failing subcases | New date regressions fail on unchanged base source; existing offline controls run alongside them. |
| `date-after.log` | 49/49 passed, no skips | Actual Django API, exact projection, recurrence/time validation, pagination, account ownership, historical rows, public-slot boundary, and offline replay. |
| `date-postgres.log` | 51/51 passed, no skips | Same 49 tests plus real concurrent duplicate availability creation and a queued update blocked by a newer committed edit. |
| `client-contracts.log` | 74/74 passed, no skips | Actual Expo availability screen harnesses, unsaved/delete controls, session fencing, transport behavior, and availability model. |

Backend labels:

```text
talent.test_availability_date_validation
talent.test_availability_api
talent.test_worker_availability_contract
talent.test_offline_availability
talent.test_m4_availability_ownership
talent.test_public_slot_contract
attendance.test_offline_evidence_postgres.OfflineEvidenceConcurrencyTests.test_parallel_availability_create_has_one_mutation_and_one_immutable_receipt
attendance.test_offline_evidence_postgres.OfflineEvidenceConcurrencyTests.test_offline_update_waits_for_newer_committed_edit_then_returns_conflict
```

The first six labels run through the dedicated `run_sqlite.py` evidence runner.
All eight run through the finance lane's PostgreSQL 17.12 runner with
`FINANCE_PG_CLUSTER=/workspace/scratch/54e19c3ff692/finance-evidence/postgres-contract-cn4vpf8g`.
It uses an isolated ephemeral port, real migrations, `--keepdb`, and synthetic
records. Direct Stripe HTTP is forbidden by the runner. Updated schema-only and
migration-record dumps remain in that private cluster directory.

The client command, from `frontend_mobile/`, is:

```sh
node --test scripts/availability-unsaved-guard.test.cjs scripts/availability-delete-confirmation.test.cjs scripts/transport-session.test.cjs roles/shared/availability/availabilityModel.test.mjs
```

These are local runtime and client harness results. They do not constitute a
hosted deployment or native-device acceptance session. This change closes the
past-date criterion; it does not claim all broader GM-19-Q10 validation criteria
or other M12 requirements are complete. No payroll, fee, swap, publication, or
Package C rule changed.
