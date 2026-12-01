# Hosted owner-policy backend failure review — 1 December 2026

## Inspected source and scope

The GitHub connector's actual job logs were inspected for published candidate
`16dfed7d3b98104a84003f7517a8aa2661dd2a98`. The three failed jobs below all
executed that source. Their first causal failures were compared read-only with
the integrated local candidate
`54dc10aa54ceb28166a841e14af99f98fc04ba05`; both corrections are already present
there. This review ran no additional tests, changed no application or test
source, and made no remote changes.

## Recorded hosted results

| Workflow / job | Run ID | Job ID | Discovered | Passed | Failed | Errors | Skipped | Test time |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed Candidate Recovery Acceptance / startup contracts | `46594301731` | `142459487766` | 116 | 115 | 1 | 0 | 0 | 53.342 s |
| Backend Finalization Contracts / SQLite | `46594301743` | `142459487177` | 77 | 66 | 0 | 2 | 9 | 4.078 s |
| Backend Finalization Contracts / PostgreSQL | `46594301743` | `142459487517` | 77 | 75 | 0 | 2 | 0 | 34.644 s |

These counts describe the failed published-source runs, not passing acceptance
of the corrected local candidate. The SQLite and PostgreSQL cohorts overlap.

## Recovery startup abort

[Recovery job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301731/job/142459487766)
first passed all 18 strict inventory comparison controls. Its next stage failed
only
`core.test_task_contracts.TaskIdentityContractTests.test_beat_entries_preserve_legacy_and_include_pitch_receipt_cleanup`.
The exact expected Celery beat map omitted the newly registered
`completed-standalone-leave-service` entry.

Integrated correction `4d5223c4` (reviewed lane commit `0cf0a5ce`) adds the exact
mapping to `workforce.tasks.post_due_standalone_leave_accruals`, checks its hourly
`3600.0` schedule and verifies the task exists in the Celery registry. The full
map equality and all existing task checks remain intact. The correction is in
`backend/core/test_task_contracts.py`; no scheduler behavior is changed by it.

The startup failure aborted the job before **Rehearse main upgrade, candidate
restore and pre-upgrade rollback**. That step was skipped, so this run provides
no completed restore or rollback evidence. The always-run artifact upload then
failed because `.qa-artifacts/candidate-recovery` did not exist. This was a
consequence of the aborted rehearsal. No test assertion or artifact-presence
rule needs relaxation to address this failure.

## Completed-cover settlement boundary

The [SQLite job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301743/job/142459487177)
and [PostgreSQL job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301743/job/142459487517)
both errored only in these `attendance.test_favourite_cover.FavouriteCoverTests`
controls:

- `test_approval_settles_by_the_workers_invoice_preference`
- `test_tfn_preference_is_preserved_when_payroll_terms_need_follow_up`

Both reached `approve_provisional_attendance`, then `_apply_worker_payment_terms`
and `build_shift_engagement_terms`. The new commercial-occurrence validator
raised a DRF `ValidationError` for an unconfigured weekday pharmacy rate. The
approval boundary caught only Django `ValidationError`, so it failed to preserve
completed work for settlement follow-up.

Integrated correction `d22f6daf` (reviewed lane commit `7fe78d99`) catches both
validation types in `backend/attendance/approvals.py`, preserving actual
completed attendance and the worker's explicit TFN/ABN preference. Unusable
settlement terms remain timesheet-only pending follow-up; manager approval does
not supply worker invoice consent. The positive invoice fixture in
`backend/attendance/test_favourite_cover.py` supplies explicit AUD75 hourly rates
for each relevant band. Existing missing-price and TFN follow-up controls remain.
The accompanying reviewed cover-terms correction validates the exact agreed
assignment rate and provider bands without a second pricing read.

Migration-drift steps passed in both hosted matrix jobs. The SQLite transitional
roster-adapter stage was skipped after the earlier failure and cannot be claimed
as executed by that run.

## Required acceptance after integration

Fresh execution must identify the final published source and retain the full
recovery startup cohort, actual populated upgrade/restore/rollback rehearsal,
artifact-presence requirement, and both backend-finalization database jobs.
The SQLite job must also reach its transitional-adapter stage. The integrated
227-label PostgreSQL run includes task-contract and favourite-cover controls,
but its result belongs to the separate final-source evidence record and does
not replace these hosted acceptance steps. Retrying unchanged `16dfed7d` does
not test the corrections.

## Local log integrity

UTF-8 decoded connector log captures are retained outside the repository at
`/workspace/scratch/329b5223d4bc/hosted-backend-policy-16dfed7d/`. Raw contents are
not included in this commit. These hashes identify the retained captures, not
an uninspected workflow artifact or a claim of successful recovery output.

| Local filename | SHA-256 |
| --- | --- |
| `job-142459487766.log` | `7401cbcdb4996ca616e70e426309b315e1b56d7715bb6fa0529c7ecd9ab34228` |
| `job-142459487177.log` | `ef878d610a98c410991a2fb34e7edd7a16d7a65c7567f13ef4a90da87096f9b7` |
| `job-142459487517.log` | `fa09770d3ddc12c06fd827b36eab454f43626249857e95db45f1fc8bcfb71642` |
