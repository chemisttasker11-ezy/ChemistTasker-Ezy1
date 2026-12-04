# Approved leave correction and dated ordinary hours — 1 December 2026

## Outcome and source boundary

Both requested implementation follow-ups are complete on the preserved leave lane. The existing ledger, approval workflow, source cutovers, exact accrual engine, authority system and web/Expo command recovery remain authoritative. This increment follows recovery fixture/evidence commit `6e5efd92cd5f450fd86dc3fc6e1f2089cc035147`.

The reviewed source/test patch relative to that commit, excluding this document, has SHA-256 `3deb13fa2fd8b2f672632cf3e8561b566d6d9a22bc4f12e2ac2dfecf5a07984d`. It adds migration `0019_leave_corrections_dated_hours`; migration drift checking reports no ungenerated workforce changes. No billing, provider, payroll, GPS activation or legal-catalog expansion is included.

## Approved leave withdrawal and correction

`leave_corrections.py` coordinates the canonical request and its ledger in one transaction. Current standalone leave authority for `REVERSE_APPROVED_COMMITMENT` and current roster-management authority are both required. The service follows the existing leave-first, foundation, participant, membership, policy-gate and account lock ordering, then reviews current affected assignments and cover vacancies.

The review identifies the original approval, canonical UTC dates, frozen classification, staffing decisions, current assignment/cover state, active financial facts and account revisions. A changed review is refused before mutation. An exact request retry recovers its immutable correction receipt after current authority is rechecked; a changed identity or payload conflicts.

The original approval becomes cancelled. Its original approver, approval date, classification and staffing evidence remain recorded. Only active commitment or taken entries receive linked reversals. Historical approval without a recorded debit receives no invented credit. Existing original assignments, released-work markers, open or filled cover, booked workers and payroll history are retained explicitly in the reviewed outcome. A correction does not silently restore released work or cancel another worker's booking.

An optional corrected date/type request is created **pending** through the existing `create_leave` service. It must pass normal staffing, source, funding and approval checks; no second approval engine or automatic signed advance is created. The old request presents a `CORRECTED` balance outcome with no approval token. Previously credited unpaid/uncertain service cannot be silently rewritten by a withdrawal; its frozen source must receive its linked correction first.

The web and Expo administration screens share the new command, scoped recovery and receipt validation. Their confirmation is bound to the exact server review hash and clears whenever command fields change. Retained unknown outcomes retry the original command.

## Certified dates without invented repeating hours

`leave_dated_hours.py` records complete, explicitly certified 7, 14 or 28 day ordinary-hours periods. Every local calendar date must appear, including explicit nonworking dates. Each paid interval has actual local clock times and offsets; unpaid meal gaps and overtime are excluded. The certifier retains the accepted employee ordinary-hours agreement or dated variation and the source record.

The certificate remains inside one current certified employment basis and site time zone. Full-time Pharmacy Award evidence must retain an exact average of 38 ordinary hours per week for the complete period; all supported dated sources retain the existing ordinary-hours ceiling. Existing approved charges and credited service cannot be silently changed by later hours certification. Those facts require linked correction first. Current authority, exact expected version and immutable retry identity are enforced under the existing worker/account locks.

Full-time employment coverage can explicitly choose `DATED_ONLY`, so setup does not require a fabricated recurring cycle. This marker supplies no hours and no zero-work assumptions. The engine refuses any date lacking its separate dated certificate. The existing accepted written part-time pattern remains the initial part-time authority. Dated evidence and recurring evidence both feed the same `ordinary_segments`, charge, eligible-service, accrual-residual and future-funding functions.

The recurring fallback still abstains at DST transitions. It now additionally rejects clock endpoints with zero or multiple valid UTC interpretations, covering intervals wholly inside a spring gap or autumn fold. Explicit dated evidence can establish the precise offset-bearing intervals. New calculations cannot reuse dated evidence after its employment certification changes. An exact retry can still recover a previous dated receipt using its retained site zone after a later site change.

## Policy reconciliation retained

The existing `test_protected_unpaid_approval_remains_valid_and_changed_future_funding_is_reported` contract is intentional: protected/unpaid approval remains valid, earned accrual is retained, and changed future funding produces `REVIEW_REQUIRED`. An exploratory extra refusal hook would have changed that accepted behavior; it and its proposed refusal assertions were removed before final verification. It must not be reintroduced as an entitlement-funding fix. The final canonical approval service is unchanged by this increment.

National-system coverage, verified applicable instruments and separately evidenced higher terms remain explicit. No state-system or long-service rules are invented. The pre-existing custom-policy/authority adapter seam remains available for separately verified sources; this increment does not automatically certify an unsupported source. Official legal-source verification is retained in `STANDALONE_LEAVE_RECOVERY_REVIEW_20261201.md`.

## Independent review and final evidence

A separate reviewer inspected the correction, dated-hours service, ordinary-time reader, models/migration, APIs and shared/client flows. Three substantive findings were corrected before final verification: a reader/write-service import cycle, incomplete recurring gap/fold detection, and a nonstandard ISO input escaping as a parser exception. The reviewer rechecked those fixes and the `DATED_ONLY` refinement and reported no remaining blocker in this bounded scope. The protected-leave policy reconciliation above was agreed separately.

| Final check | Observed result |
|---|---|
| Real PostgreSQL 16.14, fsync enabled, complete leave cohort | **139 passed**, zero skips, **137.652 seconds** |
| Shared-core scoped commands, receipts, recovery and balance presentation | **120 passed**, four files |
| Compiled actual web/Expo controls, native/browser recovery and balance presentation | **60 passed**, zero skips |
| Shared-core TypeScript | Passed |
| Workforce migration drift | No changes detected |
| Backend import graph and reviewed cycle baseline | Passed: 132 module-level edges, 66 delayed edges, zero unapproved mutual pairs |
| Strict shared-core boundary against `9ab6621c` | Passed: no new client bypasses |
| Patch whitespace check | Passed |

PostgreSQL used the existing `core.postgres_test_settings`, explicit `DEBUG=true USE_REDIS_CHANNEL_LAYER=false`, synthetic provider settings and the disposable leave database. Its four new independent-connection controls cover duplicate correction, correction versus taken settlement, duplicate dated certification, and dated certification versus approval. Existing authority, revocation, source, financial, staffing and leave-versus-roster races also executed. The final cohort was run after the source was frozen; earlier exploratory failures are not passing evidence.

Reproducible labels for the PostgreSQL cohort:

```text
python manage.py test
  workforce.tests.test_standalone_leave workforce.tests.test_standalone_leave_postgres
  workforce.tests.test_leave_accrual_jobs workforce.tests.test_leave_administration
  workforce.tests.test_leave_administration_postgres workforce.tests.test_leave_receipt_identity
  workforce.tests.test_leave_balances workforce.tests.test_leave_balances_postgres
  workforce.tests.test_leave_pay_treatment workforce.tests.test_leave_pay_treatment_postgres
  workforce.tests.test_leave_staffing workforce.tests.test_leave_roster_concurrency
  workforce.tests.test_leave_corrections workforce.tests.test_leave_corrections_postgres
  workforce.tests.test_leave_dated_hours --keepdb --noinput
```

Shared/client and architecture commands:

```text
# shared-core
env -u NODE_PATH npm run typecheck
env -u NODE_PATH npm run test:ci -- src/domains/workforce/leaveAdministration.test.ts src/domains/workforce/leaveAdministrationReceipts.test.ts src/domains/workforce/leavePendingStorage.test.ts src/domains/workforce/leaveBalance.test.ts
# frontend_mobile
env -u NODE_PATH node --test scripts/standalone-leave-administration.test.cjs scripts/leave-pending-native.test.cjs scripts/leave-pending-web.test.cjs scripts/leave-balance-presentation.test.cjs
# repository root
python scripts/module_import_graph.py --check --check-baseline
SHARED_CORE_AUDIT_BASE=9ab6621c node scripts/audit-shared-core-boundary.mjs --strict
# configured Django test environment
python manage.py makemigrations workforce --check --dry-run
```

Raw runtime logs remain local for review. Their content is not included in this public source commit. These hashes identify the exact evidence:

| Local evidence filename | SHA-256 |
|---|---|
| `leave-followup-pg-verified.log` | `71a189f5954243e2e18c0da4e2c8503145b6d12530e18edbe28eaebe3a1424a7` |
| `leave-followup-shared-verified.log` | `f257d44b476dfacc6abb878dcce429f17e900a41c6d05de34f300fff35f8bbdb` |
| `leave-followup-clients-verified.log` | `1418b5cf9ee52c9ea0c8e034e1ed60f5792165d05deb673499cc11343721c181` |
| `leave-followup-shared-typecheck-verified.log` | `1ff875b4d0304af7478a9cfa75c5e5a4c8c5d7cae3716d0c3052170cbf41d3ad` |
| `leave-followup-import-graph-verified.log` | `05de111d886e3f1663347f1f8bb5903ebbdf12987b8deb1dc90232c1afac0faf` |
| `leave-followup-shared-boundary-verified.log` | `a460702833846c08a0e9dd8b65edfc07a0ce5850f31f70778109bc148a8940bb` |
| `leave-followup-migration-check.log` | `65054f23075410326a0959969e5549db825df392f91ee74fa2a040649e90cae0` |

## Acceptance boundary

The two identified implementation gaps are closed with local automated and independent review evidence. Root integration, cumulative release checks and publication are owned by the orchestration lane. Production source certification still requires the actual employer/employee records and current designated authority. Installed-device acceptance and provider/staging acceptance remain separate from these compiled client checks. This document does not claim full D6 production acceptance or completion of the broader Phase 3 checklist.
