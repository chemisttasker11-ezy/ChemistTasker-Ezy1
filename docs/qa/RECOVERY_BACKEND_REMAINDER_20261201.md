# Remaining backend integration review — 2026-12-01

The scoped reviewer checks are complete. The corrected emergency-cover, pricing,
serializer and suspension-race cohort passed **137 PostgreSQL tests with zero
skips**. The separate offline-evidence migration rehearsal passed on PostgreSQL.
The clean remaining-app regression cohort passed **258 tests with zero skips**.
Root owns the final combined candidate, incoming remote work and publication.

The adjacent `RECOVERY_BACKEND_REMAINDER_20261201.json` records every exact label,
source snapshot, result, duration and SHA-256 of the retained local logs. Raw logs
are retained locally and are not included in this evidence commit.

## Source and corrections

The historical baseline was `990adfceb4a9c935133748131497f79fa517899b`: root
`89ef8d90` plus the independently reviewed billing/shift/approval fixture and
vacancy-extraction commits `42730add`, `6f8032c0`, `570d8294`, `13624fe5` and
`402400db`. The baseline stayed unchanged throughout its two large discovery
runs. Corrections were implemented and tested in isolated worktrees.

| Commit | Change |
| --- | --- |
| `1cb97ce0` | Pin the three approved recruitment/regional serializer fields and the exact added REGION visibility choice. All historical field lists, metadata hashes and baseline JSON remain checked. |
| `0cf0a5ce` | Give existing positive public fixtures current proprietor evidence, declare the routing fixture's LOCUM employment type, and pin the approved hourly standalone-leave task. Existing assertions remain unchanged. |
| `7fe78d99` | Preserve completed emergency-cover attendance when price validation is incomplete; validate the exact canonical assignment rate and provider segments before worker invoice consent. |
| `7be7c96c` | Add only the public-pharmacy prerequisite to the original suspension/acceptance race. |
| `ff6c6e01` | Supply the existing historical invoice fixture's AUD73.50 weekday rate and the booked-public positive fixture's proprietor prerequisite. |

Root and the independent leave reviewer reviewed the production correction and
the final two fixture commits. The separately owned organization projection
correction `82cea5fd` also received an independent read-only review here; its
owner recorded 49 passing tests, including the unchanged query-growth check.

## Material findings

New commercial-rate validation raises DRF `ValidationError`. Existing completed
attendance approval and cover-preview boundaries caught only Django's validation
type. Missing pharmacy pricing therefore prevented managers from recording
already-worked cover and prevented the expected pricing-required preview.

The correction catches only those two validation types at the existing
boundaries. Approval retains worked evidence, the worker's ABN/TFN preference and
pending settlement information. Worker invoice consent still refuses missing,
zero and under-floor prices. Authorization, lock order, staff/TFN precedence and
separate worker consent remain intact.

Cover terms use the server-owned assignment occurrence and rate. Independent
review identified that resolving a provider price twice could validate one price
and return another. The final correction resolves once, validates that exact rate
and its retained segment evidence, and preserves an explicit manager rate. Four
added controls prove:

- a manager rate of AUD49.99 cannot be accepted;
- an average rate cannot conceal a provider segment below AUD50;
- a competing second pricing lookup cannot replace the validated AUD68.25 rate;
- an explicit manager rate of AUD73.50 remains authoritative after provider
  defaults change to AUD49.99.

The stale-price consent control now changes from AUD68.25 to another eligible
rate, AUD55. Its original version-mismatch, fresh-consent and replay assertions
remain. Dedicated under-floor controls retain the rejection requirement.

Positive publication fixtures now reach the policy they intend to exercise.
Proprietor setup is confined to those fixtures; it does not replace the production
publication gate or overwrite existing rejected/pending evidence. The suspension
race retains its profile row lock, event coordination, thread waits, exact 403
response, zero assignment, pending-offer and two-AHPRA-check assertions.

## Executed verification

| Cohort | Tested source | Result |
| --- | --- | --- |
| Final corrected PostgreSQL cohort, exact 12 labels below | `ff6c6e01` | 137 tests, zero failures/errors/skips, 46.314s |
| Offline-evidence migration, separate PostgreSQL process | `ff6c6e01` | 1 test, zero failures/errors/skips, 100.331s |
| Clean remaining-app contract regressions, exact 16 labels in JSON | `7fe78d99` | 258 tests, zero failures/errors/skips, 32.257s |
| Core preservation/composition diagnostic | `1cb97ce0` | 28 tests, zero failures/errors/skips, 15.407s |
| Isolated worker-finance settings | `990adfce` | 57 tests, 8 skips, 1.141s |
| Isolated public content | `990adfce` | 24 tests, zero skips, 3.510s |
| Enabled public editorial/community contracts | `990adfce` | 31 tests, zero skips, 3.729s |
| Fourteen separate attendance unittest commands | `990adfce` | 160 tests, zero failures/errors/skips |
| Offline holiday reconciliation | `7fe78d99` | Exit 0; source calendars and pending declarations retained |

PostgreSQL was disposable version 16.14 with `fsync=on`; test environment selection
explicitly set `APP_ENV=test` and `DEBUG=true`. No production database or deployment
was involved.

The final corrected PostgreSQL invocation used
`manage.py test --settings=core.postgres_test_settings --keepdb --noinput` with:

```text
attendance.test_cover_terms_acceptance
attendance.test_cover_terms_review
attendance.test_cover_terms_concurrency
attendance.test_favourite_cover
attendance.test_approval_locking
core.test_serializer_decomposition
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
client_profile.test_postgres_concurrency.AhpraSuspensionAcceptRacePostgresTests
```

`attendance.test_offline_evidence_migrations` then executed separately with the
same PostgreSQL settings and source. Its forward migration preserved existing
availability and assignments and created the new receipt/private-evidence tables.

## Preserved failure evidence and scope

The historical canonical PostgreSQL baseline executed **1,180 tests in
1,572.537s**, with **50 failures, zero errors and zero skips**. Classifying every
trace gives **46 missing-price exception failures and four missing-proprietor
positive fixtures**. The exact module totals and original log hash are in JSON.
After the production correction, the first 136-test run exposed three remaining
positive-fixture failures; `ff6c6e01` repairs those prerequisites and the final
137-test run passes.

The exploratory whole-app SQLite sweep discovered 2,632 tests and executed 2,470,
with 79 failures, 39 errors and 213 skips. Some older PostgreSQL-only classes reject
SQLite after superclass setup, leaving open test transactions and contaminating
later commit callbacks, migration and socket tests. A clean 255-test baseline
localized the actual residual failures. Invoice delivery, chat deletion, socket
revocation and verifier delivery all passed in that clean baseline at `990adfce`.
No PostgreSQL precondition or production assertion was relaxed to
make exploratory SQLite discovery pass.

These are bounded reviewer results at the recorded snapshots. Root's cumulative
candidate also includes the later leave corrections and regenerated runtime
metadata; its final aggregate and any incoming remote-head integration have their
own evidence. This lane performed no remote publication.
