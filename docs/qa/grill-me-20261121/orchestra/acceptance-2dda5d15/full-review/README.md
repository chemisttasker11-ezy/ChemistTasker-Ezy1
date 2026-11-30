# Candidate 2dda5d15 — isolated QA, recovery and browser evidence

Source `2dda5d155c578cf191db422968598e6308ef23d8`, tree
`038830417a93d107b3c5e063c14e0e1a8b9fe032`.
The [machine receipt](review.json) binds each observed result to the fresh source.
Earlier `12237315` evidence remains in its original directory, including its
cancelled Full Isolated run. It is not relabelled as current-source evidence.

These executions validate implemented behavior. **The FT/PT upfront posting
purchase engine and leave balance/accrual/enforcement engine remain unfinished
launch requirements.** Existing owner inputs, staging, configured-provider and
physical-device obligations remain as documented in
[remaining acceptance](../REMAINING_ACCEPTANCE.md).
Passing workflow names do not accept those unfinished engines.

## Full Isolated QA — completed for this source

[Run 46512037832, job 142177833740](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037832/job/142177833740)
completed successfully. The checkout and full-PR comparison log identify literal
`2dda5d15` against preserved Package B `f3496d2f`. The final log contains
`QA_SUITE=PASS` at **22:08:17 UTC on 30 November 2026**, followed by successful
service-container and network removal. All workflow steps completed successfully.

| Executed cohort | Actual result |
| --- | --- |
| Shared core | 117 files, **888 passed**, zero skipped/failed |
| Vite Node tests | **598 passed**, zero skipped/failed/cancelled |
| Next Node tests | **62 passed**, zero skipped/failed/cancelled |
| Mobile Node tests | **1,207 passed**, zero skipped/failed/cancelled |
| Twelve Django SQLite/settings cohorts | **1,549 reported executions: 1,373 passed, 176 conditional skips**, zero errors/failures |
| Full Isolated PostgreSQL | **2,055 passed**, zero skips/errors/failures, 1,152.820 seconds |
| Tauri/Rust | **5 passed**, zero failed/ignored; binary and documentation targets each contain zero tests |

The sequential typecheck, build, lint, migration-drift and boundary commands also
completed. This launcher contains no Playwright browser tests; the browser and
installed-device evidence belongs to its respective jobs. Overlapping commands
are not added into a project-wide unique test total.

### Every conditional skip is reconciled

The exact source discovery, reviewed predicates and actual per-cohort counts
agree. All **176 distinct conditional IDs** are mapped, with **zero unmatched**:

| Conditional group | Fresh executed companion |
| --- | --- |
| 138 PostgreSQL-only cases | This job's completed 2,055-case PostgreSQL command, with zero skips |
| One further PostgreSQL-only case | Shared Core job `142177658085`, run `46512039580`: 2,126 cases passed with zero skips |
| 29 isolated-finance cases | This job's dedicated finance cohort: 57 reported, 49 passed, eight complementary skips |
| Eight full-application finance cases | This job's workforce/finance cohort: 509 reported, 410 passed, 99 complementary skips |

The one external companion is
`memberships.test_explorer_upgrade_invites.ConcurrentExplorerAcceptanceTests.test_duplicate_requests_commit_one_role_transition_and_one_consent`.
It is outside Full Isolated's 2,055-case selection and inside the separate
2,126-case Shared Core selection. That companion actually checked out merge
`e1f3f638fe2389326a579c0f45a390e1ac5b83cd`; its independently verified tree is
identical to the candidate, with the expected B/candidate parents. Its separate
nine producer tests also passed. The [source identity](../backend-review/source-verification.json)
and [terminal PostgreSQL receipt](../backend-review/shared-postgres.json) preserve
that distinction.

The four skipping Full Isolated cohorts report 68, one, 99 and eight skips.
The three runtime membership predicates explicitly require PostgreSQL; the
remaining source predicates and settings companions were checked as well.
Default-verbosity logs expose cohort totals, so individual skipped-method
identities come from exact-source discovery and predicate review, reconciled
against those actual totals and completed companions. The
[backend identity map](../backend-review/skip-map.json) contains all 176 relevant
IDs; the machine receipt preserves Full Isolated's distinct counts/assignments
and the mapped-ID digest. Discovery is not represented as test execution.

No artifact archive is uploaded by this workflow. Its retained evidence is the
completed Actions job log; exact retrieved UTF-8 text has SHA256
`0b0df57fb2ac154c2cd12173d969b8f4555b573b2bff60d7ba3b0dfe864df3dd`.
This repository receipt contains sanitized summaries and hashes, with no raw
logs, Docker inspection, database payloads or binary artifacts.

This Full Isolated pass does **not** close the failed iOS native gate or final
release acceptance; see the [candidate disposition](../README.md). All results
remain bound to `2dda5d15` if a later candidate is prepared.

## Recovery — fresh artifact verified

[Run 46512037898, job 142177652878](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037898/job/142177652878)
passed. Actual preceding controls were **12/12** strict comparison controls and
**94/94** historical identity/startup tests, with zero skips. The fresh source
receipt names `2dda5d15` and baseline
`1f00f6b4c8e9f9d85f94110741211998b38c7465`. Both the job log and retained result
file contain `CANDIDATE_RESTORE_AND_BASELINE_ROLLBACK=PASS`.

Artifact `15422004827` was independently verified against ZIP SHA256
`2e80892630b8be3eda32287a9fadd118548297d600182e63d201fb5ab476e9c5`.
All three existing read-only comparisons were rerun against its actual inventories:
candidate restore, baseline restore and pre-existing data through upgrade passed.

| Retained inventory | Tables | Populated tables | Columns | Constraints | Sequences |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 199 | 5 | 2,215 | 870 | 191 |
| Upgraded, before candidate seed | 254 | 5 | 2,818 | 1,157 | 233 |
| Candidate | 254 | 27 | 2,818 | 1,157 | 233 |
| Restored baseline | 199 | 5 | 2,215 | 870 | 191 |
| Restored candidate | 254 | 27 | 2,818 | 1,157 | 233 |

Both restores preserve data/column/sequence and encrypted-identity fingerprints.
Each has exactly one permitted constraint deparse difference, restricted to the
existing comparator's named `provisional_decision_timestamp_matches_status` and
its two explicit equivalent PostgreSQL predicates. No constraint is omitted.
All 199 baseline tables are projected through upgrade, preserving all 196
application-table fingerprints; only the three named Django metadata tables may
gain migration records.

The retained recovery fixture is byte-identical to this immutable candidate.
Populated records preserve cancellation/original/replacement mappings and action
history, referee identity, encrypted retained financial identity, foundation
history, calendar consent/busy intervals and immutable invoice revisions. The
successful verifier also checks the history triggers. These direct synthetic
seed rows establish preservation, with the business journeys evidenced separately.
Container and network removal completed. Dump payloads and row fingerprints are
not republished; member hashes are recorded in the JSON. This isolated rehearsal
does not establish a deployed staging backup exercise. The companion job named
“Production deployment and security” is a configuration/contract check.

## E2E Runner Smoke — fresh results verified

[Run 46512039502](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039502):
the login-smoke job `142177657299` passed **1/1**, with zero failures, skips or
flaky results. Artifact `15423477872` has independently verified ZIP SHA256
`a0c1a9b56b24b997cb3b8f305eec3bd0dd1ab740303f54cda105cb3f6ddc3730`.
Its retained report declares clean exact `2dda5d15` source, one attempt and
completed cleanup.

Authenticated-web job `142177657994` also completed successfully. Its actual
report records **3/3** authenticated cases across two files, with zero failed,
skipped or flaky results, one attempt each and completed cleanup. These cover
owner login/session/logout and pharmacy scope, delegated-manager scope, and
invoice preview/save/revisions/PDF/captured delivery. Its clean VCS receipt names
the exact candidate.

Both seeded Next/Vite cases also passed, with **2/2**, zero skipped/unexpected/
flaky results and one attempt each. They exercise the login return destination
and candidate work profiles, and public-board ranking with organisation/search/
role/urgency filters. The retained Playwright report's actual `gitCommit` is the
candidate; event-merge metadata is labelled separately in the JSON. Artifact
`15423404835` was verified against ZIP SHA256
`8715f21dd57636493516a2f2486d096d15705bb8fe3cc2cc50f03b20127a2b3f`.
All 30 Vite conditional skips now have observed fresh companion execution.

The [fresh browser review](../browser-review/README.md) records the completed
appearance/Vite/live-Next results, conditional skip groups and the open existing
desktop dark-theme finding. Captured/synthetic provider activity does not close
real external-provider integration obligations.
