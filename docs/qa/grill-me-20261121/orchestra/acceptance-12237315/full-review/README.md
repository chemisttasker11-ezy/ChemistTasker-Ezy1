# Isolated QA, recovery and browser execution review

Reviewed intermediate source: `122373156634b4ba0ec309bf20a4166eef00022a`;
tree `8f92730f5f63d37a80501aabf275074606816727`.
The [machine receipt](review.json) records source identities, actual result
counts, artifact SHA256 checks, recovery inventories and skip companions.
This review changes evidence only. A separate exact-ledger architecture failure
prevents accepting this candidate; the completed results below remain evidence
for this source and must not be relabelled as a subsequent candidate's results.

These executions validate implemented candidate behavior. **The FT/PT upfront
posting purchase engine and the leave balance/accrual/enforcement engine remain
unfinished launch requirements**, with their existing proposals and unresolved
policy inputs preserved in [remaining acceptance](../REMAINING_ACCEPTANCE.md).
Workflow names and passing leave-pay-treatment controls do not close that work.

## Full Isolated QA — cancelled, partial evidence only

[Run 46502618910, job 142144375607](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618910/job/142144375607)
has the observed terminal result **cancelled**, after the next candidate's
publication superseded this intermediate run through the existing workflow
concurrency rule. The retained job log has **no `QA_SUITE=PASS`**. Its completed
strict shared-core audit and full PR-base resolution remain observed.

| Completed portion before cancellation | Actual result |
| --- | --- |
| Shared-core | 117 test files; 888 tests passed. |
| Vite | 598 passed; zero failed or skipped. |
| Next | 62 passed; zero failed or skipped. |
| Mobile | 1,204 passed; zero failed or skipped. |
| Twelve Django cohorts | 1,549 executions: 1,373 passed, 176 reported conditional skips, zero failures in completed cohorts. Per-command selections/counts are in the JSON. |

Cancellation occurred during the PostgreSQL migration/concurrency stage, which
has no terminal cohort summary in this log. The Rust stage was not reached.
Post-checkout cleanup and service-container/network removal completed. These
partial results do not establish a complete Full Isolated gate, and they cannot
be transferred to the newly published source. Repeated test executions are not
claimed as distinct coverage. Separate same-tree PostgreSQL and isolated-finance
receipts remain labelled as their own executions.

The script covers shared-core, Vite, Next, mobile, Django cohorts, real PostgreSQL
migrations/concurrency and Rust. It does not run browser tests. Browser results
below and in the [appearance review](../browser-review/REVIEW.md) are separate
executions, not inferred from this gate.

## Fixed Candidate Recovery — verified

[Run 46502619084, job 142144373165](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502619084/job/142144373165)
succeeded. The source receipt identifies the frozen candidate and baseline
`1f00f6b4c8e9f9d85f94110741211998b38c7465`. Artifact `15420225285`
(`candidate-recovery-evidence`) was downloaded and independently checked against
ZIP SHA256 `a35d855155bb3d25e07a5d5e1059e9bea67e66dd2c9fe6e6021da54fa91f102e`.
Its actual result file and job log both report
`CANDIDATE_RESTORE_AND_BASELINE_ROLLBACK=PASS`.

| Actual retained inventory | Tables | Populated tables | Columns | Constraints | Sequences |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 199 | 5 | 2,215 | 870 | 191 |
| Upgraded, before candidate-only seed | 254 | 5 | 2,818 | 1,157 | 233 |
| Candidate | 254 | 27 | 2,818 | 1,157 | 233 |
| Restored baseline | 199 | 5 | 2,215 | 870 | 191 |
| Restored candidate | 254 | 27 | 2,818 | 1,157 | 233 |

The three existing read-only inventory comparisons were independently rerun
against the artifact and passed. Both restores preserve every data fingerprint,
column definition, sequence and encrypted-identity fingerprint. Each has exactly
one constraint representation difference: the comparator's named
`provisional_decision_timestamp_matches_status` permits only its two explicit,
equivalent PostgreSQL text-array deparses. No constraint is omitted.

The upgrade projection includes all 199 baseline tables and preserves all 196
application-table fingerprints, allowing only the three explicitly named Django
metadata tables to gain migration records. The retained fixture is byte-identical
to the immutable candidate's `backend/core/test_recovery_fixture.py`. Populated
records include cancellation/original/replacement mappings and action history,
an open referee request, encrypted retained financial identity, foundation
history, calendar consent and busy intervals, and two immutable invoice
revisions. The successful fixture verification also requires the three immutable
history triggers to remain enabled. These direct seed records demonstrate
recovery preservation; they do not substitute for the actual business journeys.

Actual preceding test cohorts were **12/12** strict inventory controls and
**94/94** historical identity/startup contracts, with no skipped or failed tests.
The log confirms service-container and network removal. Member hashes are retained
in the JSON; database dump contents and row fingerprints are not republished.
This is an isolated synthetic rehearsal, not a deployed staging backup exercise.
The companion job named “Production deployment and security” does not itself
perform a production deployment.

## E2E Runner Smoke — verified

[Run 46502618794](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618794)
completed successfully. Both artifact ZIP hashes were independently verified.

| Actual cohort | Result | Evidence |
| --- | --- | --- |
| Login runner smoke | **1 passed**, zero skipped/failed/flaky | Job `142144372229`, artifact `15419971904`; report declares clean exact `12237315` source. |
| Docker authenticated web | **3 passed** across two files, zero skipped/failed/flaky | Job `142144372427`, artifact `15421055037`; report declares clean exact source and completed cleanup for all three single attempts. |
| Seeded Next and Vite | **2 passed**, zero skipped/unexpected/flaky | Same job/artifact; both Playwright cases ran once. Actual report `gitCommit` and checkout are `12237315`; CI-event merge metadata is separately labelled in the JSON. |

The authenticated cases exercise real owner login/session/logout and pharmacy
scope, delegated-manager scope, and invoice preview/save/revisions/PDF/captured
delivery. The two seeded cases exercise Next login's return destination and real
candidate work profiles, plus public-board ranking and organisation/search/role/
urgency filters. These use disposable synthetic data. Captured delivery does not
establish a real email, payment or other external-provider integration.

## Exact browser skip reconciliation

The previously reviewed Vite suite selected 251 cases: 221 passed and 30 skipped.
All 30 now have observed same-source companion execution:

| Vite skip group | Count | Observed companion |
| --- | ---: | --- |
| Windows appearance | 24 | Windows job `142144372106`: 24 passed. |
| Next hub account/draft/capability checks | 3 | Live-Next job `142144371634`: all three exact titles appear in the successful 22-pass login selection. |
| Seeded Next/Vite cases | 2 | Authenticated-web job `142144372427`: both passed as above. |
| Live Vite → Next navigation | 1 | Job `142144371634`: separate navigation case passed. |

The one reverse skip in the Next login selection is the Vite-only account-change
broadcast case; its actual Vite report marks it passed. Counts are not summed
across overlapping jobs.

Separately, `real Next login hands off to Vite and preserves the canonical Django
session` is **grep-excluded**, outside both the 251 selected and 30 skipped Vite
counts. The standalone F07 real-stack slice was not launched on this frozen
source for the bounded correction. Historical evidence retains its original
source: this review neither claims a new pass nor adds a new mandatory gate.
The open desktop dark-theme finding and unapproved proposed artwork remain
documented in the appearance review.

## Four downstream backend steps — local execution

The intermediate source's hosted backend job `142144372587` stopped at the
standalone Attendance fixture and skipped its four later steps. Each of those
four literal workflow command argument lists was therefore executed locally in
a separate detached checkout of exact `12237315`, using the original settings,
Python 3.12.14 from the established requirements environment, in-memory SQLite
and disposable media. [downstream-local.json](downstream-local.json) retains the
commands, source/tree before and after, exact counts, log hashes and companion
mapping. No tracked source changed.

| Local cohort | Tests run | Passed | Expected skips | Failures/errors |
| --- | ---: | ---: | ---: | ---: |
| Workforce and finance | 547 | 478 | 69 | 0 |
| Isolated finance API | 57 | 49 | 8 | 0 |
| Withdrawn-post sharing/producers | 9 | 9 | 0 | 0 |
| Signal/startup | 5 | 5 | 0 | 0 |

The 69 Workforce/finance skips comprise 29 cases requiring the isolated finance
settings and 40 requiring PostgreSQL. The isolated run executes those 29;
its own eight skips are three `MarkPaidReceiptTests` and five
`StaleInvoiceRecordContentTypeTests` requiring the full application models,
which execute in the Workforce/finance cohort. All 40 PostgreSQL case IDs match
the existing hosted PostgreSQL command. Actual job `142144372404` passed its
9 producer tests and 2,124 concurrency tests with zero skips. Its default
PR-merge checkout `5d4cc896da3f37e528e4620438426c4d35aab9e6` has the exact
candidate tree `8f92730f…`, independently verified from the Git commit object.

These results close the specific local downstream execution gap. The hosted
backend result remains failed; the prepared fixture correction still requires
the full backend job on the next published candidate. Repeated cases across
settings are not counted as additional unique coverage. The unfinished posting
purchase and leave engines remain outside these passing implementations.
