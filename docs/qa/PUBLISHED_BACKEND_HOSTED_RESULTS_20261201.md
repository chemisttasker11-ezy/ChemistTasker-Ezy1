# Published backend and compiled-client gate observations

## Exact source and current boundary

Observed through 10:02 UTC on 1 December 2026. Published PR head:
`edb52d657308e2d64079cd9d819fa513f4a5bfe2`; tree:
`d9a3572e658815b6f22edcd29a9a3a534558468f`.

Shared Core jobs checked out PR merge
`b5fccda01725284377c518da9e7de6aeed44e14f`. Its parents are the PR base
`f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` and the published head above.
Independent GitHub commit metadata and local Git comparison prove that its
complete tree equals the published tree. This distinction is retained rather
than claiming every job directly checked out the head commit.

All results below belong to that published source. The later finance error
adapters, staging configuration, receipt validation, serializer job budget and
iOS setup follow-ups need their own affected verification and are not accepted
by these older-source results. Counts are separate test-command cohorts, not
one combined or deduplicated product total.

## Hosted backend gates

| Gate and source-linked job | Observed outcome |
| --- | --- |
| [Shared Core PostgreSQL, job 142502933806](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142502933806) | Main 211-label command: 2,488 tests passed, zero skips, 1,264.043s. Separate producer label: 9 passed, zero skips, 1.733s. Migration rehearsal passed. |
| [Shared Core backend, job 142502934346](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142502934346) | All 37 separately invoked test-command cohorts ended `OK`, retaining their declared skips. The complete workflow and release gate passed at 09:31 UTC; exact command/results are recorded below. |
| [Serializer SQLite, job 142502935982](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213776/job/142502935982) | Ran 2,034 tests with 245 existing skips, zero failures/errors, 203.904s. |
| [Serializer PostgreSQL, job 142502933744](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213776/job/142502933744) | Cancelled before a completion summary. 2,034 tests were discovered, not proven completed. See the separately reviewed [job-budget evidence](SERIALIZER_POSTGRES_JOB_BUDGET_20261201.md). |
| [Backend Finalization PostgreSQL, job 142502933501](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213683/job/142502933501) | 77 tests passed, zero skips, 25.347s. |
| [Backend Finalization SQLite, job 142502933922](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213683/job/142502933922) | Ran 77 tests with 9 existing skips and zero failures/errors, 3.281s. Separate unchanged adapter cohorts passed 3, 9 and 9 tests. Entire workflow passed. |
| [Full Isolated QA, job 142502934015](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213572/job/142502934015) | Completed successfully at 10:01:56 UTC. The 204-label PostgreSQL command passed 2,417 tests, zero skips, 2,014.594s. All twelve ordinary backend commands, compiled-client stages and Rust targets also completed successfully; separate counts are recorded below. |
| [Populated recovery, job 142502933148](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213739/job/142502933148) | 18 inventory comparison controls and 116 startup contracts passed; real Docker dump, upgrade, candidate restore and baseline rollback passed. Artifact independently checked below. |
| [Synthetic production security, job 142502933602](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213739/job/142502933602) | Production configuration checks passed; 7 composition tests passed. This is not an actual production deployment. Entire Recovery workflow passed. |
| [Backend Runtime Audit, run 46607213771](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213771) | All four jobs passed: resolved graph audit (5 controls); each production/development Docker image (4 runtime/PDF and 2 synthetic browser tests); live ClamAV protocol (1 test, zero skips). |

### Shared Core backend terminal result

The complete backend log identifies checkout `b5fccda0`, whose tree equality to
the published head is established above. All 37 unittest/Django command
summaries report `OK`; there are no failed/error summaries. The exact commands,
run counts, durations and skip-bearing summaries are retained in
[the backend execution receipt](PUBLISHED_SHARED_BACKEND_EXECUTION_20261201.json).
The `run` counts include skips where stated and are not summed across commands.

| Selected completed command cohort | Tests run | Skips | Result |
| --- | ---: | ---: | --- |
| Auth and account (`users billing`) | 766 | 60 | OK |
| Kernel/domain apps, including notifications and offline evidence migrations | 983 | 61 | OK |
| Promoted domain/architecture and public error contracts | 1,813 | 179 | OK |
| Workforce and finance contracts | 631 | 69 | OK |
| Isolated finance API contracts | 57 | 8 | OK |
| Withdrawn-post producer contracts | 9 | 0 | OK |
| Signal registry/startup contracts | 5 | 0 | OK |

The [release gate, job 142537553427](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142537553427),
also completed successfully. GitHub reports the entire Shared Core run
`completed/success`, updated at `2026-12-01T09:31:23Z`. This closes that hosted
workflow for the published tree. Full Isolated QA subsequently completed as
recorded below; the cancelled Serializer PostgreSQL cohort and follow-up source
changes retain their separate acceptance boundaries.

### Full Isolated QA terminal result

The complete job log records a direct checkout of published `edb52d65`, with
tree `d9a3572e658815b6f22edcd29a9a3a534558468f`. The required command
`bash scripts/run-staging-qa.sh` ran from 08:28:46 to 10:01:54 UTC and reached
`QA_SUITE=PASS` at 10:01:50. GitHub reports the main shell step, job and workflow
`completed/success`. That establishes a zero exit from the required command;
the raw log does not separately print a numeric shell-exit line. The workflow
finished before the follow-up publication and is a completed result on this
source.

The [Full Isolated execution receipt](PUBLISHED_FULL_ISOLATED_EXECUTION_20261201.json)
binds all exact test commands and label lists, source hashes, terminal summaries,
skip counts and job timestamps. Its twelve ordinary backend cohorts were:

| Command cohort, in script order | Tests run | Skips | Result |
| --- | ---: | ---: | --- |
| Pricing, recruitment, users and posting lifecycle | 241 | 1 | OK |
| Dependency and task contracts | 80 | 0 | OK |
| Attachments, serialization and authority boundaries | 73 | 0 | OK |
| Organizations, memberships and profile characterization | 427 | 81 | OK |
| Newcomer/current-user and assigned-profile contracts | 7 | 0 | OK |
| Marketplace and ethical marketplace | 39 | 1 | OK |
| Public hub | 18 | 0 | OK |
| Invoice integrity, finance privacy and acceptance fixtures | 134 | 0 | OK |
| Commercial rates, recruitment terms and post lifecycle | 61 | 0 | OK |
| Booking, profile, notification, onboarding and availability | 93 | 0 | OK |
| Workforce and finance | 621 | 126 | OK |
| Isolated finance API | 57 | 8 | OK |

The separate 204-label PostgreSQL command completed **2,417 tests with zero
failures, errors or skips** in 2,014.594 seconds. The database migration command,
Django checks and migration-drift check also succeeded. This is a separate
execution from Shared Core's 211-label PostgreSQL cohort, with no claim that
their tests are disjoint.

Full Isolated's compiled stages passed 1,115 shared tests in 127 files, 608 web
tests, 62 Next tests and 1,401 mobile tests, each with zero skips. Its five Rust
tests and two additional zero-test targets succeeded. The required typechecks,
web/Next builds, mobile lint, shared package checks and architecture/boundary
audits all completed. These are this script's own command cohorts; they are not
substituted for or added to the separate Shared Core counts below. Containerized
QA does not establish deployed staging, installed native or provider acceptance.

## Compiled clients in Shared Core

The following complete job logs were inspected. Each job checked out the
verified tree-equivalent PR merge above. These are compiled/local contract
executions in hosted CI, distinct from browser journeys and installed-device
acceptance.

| Job | Observed result |
| --- | --- |
| [shared-core 142502934347](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142502934347) | 1,115 tests in 127 files passed; separate 8 scanner controls passed; build, typecheck and package checks passed. |
| [web-vite 142503333451](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142503333451) | 611 test executions passed; job completed successfully. |
| [web-next 142503333478](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142503333478) | Five cohorts passed 11, 14, 2, 33 and 2 tests; typecheck/build and job completed successfully. |
| [mobile 142503333635](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142503333635) | Twelve cohorts passed 48, 6, 57, 86, 61, 34, 538, 226, 36, 158, 126 and 73 tests; job completed successfully. |
| [kiosk 142502934144](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213707/job/142502934144) | 5 Rust tests passed; two additional zero-test targets completed successfully. |

## Recovery and scanner artifacts

Recovery artifact `15467201463` binds candidate `edb52d65` and baseline
`1f00f6b4c8e9f9d85f94110741211998b38c7465`. Both database archives have
actual PostgreSQL custom-dump headers. The captured inventory comparisons were
independently reapplied using the unchanged published comparator, including
only its existing two exact deparse equivalents. Candidate restore, baseline
restore and original-column upgrade comparisons all pass. The artifact's
fixture source is byte-identical to the published fixture. This closes the
hosted synthetic recovery obligation for this source; staging private-file
backup/restore remains a separate environment obligation.

Live ClamAV artifact `15467121009` binds exact source before and after the test.
Clean PDF was accepted; encrypted PDF and EICAR were refused; cleanup of the
owned scanner container was verified. The artifact explicitly warns that
definitions were older than seven days and makes no freshness claim. Its
passing protocol test does not establish current deployed signature freshness.

## Retained evidence

Complete raw logs and downloaded artifacts remain local. Only hashes and
source-linked summaries are recorded in this document.

| Evidence | SHA-256 |
| --- | --- |
| Shared Core PostgreSQL job log | `a4064b665df8dc8000e1a556c840efb4589f55e83049124517f0b32d865333fb` |
| Shared Core backend job log | `0013a34c665aa0d5b6c38cc91ac08bfa77f861b9a99a88490bb5d36ae1fb5d2e` |
| Shared Core release gate job log | `906d53adb9c7101f7a85f9e1fcc3312e2c01f5ae22f1a7e441e6ace2737d1009` |
| Full Isolated QA terminal job log | `819faa1ee25a4bdcf1c1b0a23c2cd09621622f03ca04039a89eab33478e5cf1c` |
| Full Isolated exact-command execution receipt | `96c58a727d39bc242b235b9b6ced175fa81821013fd94b0e1a713acc45a2a5df` |
| Serializer SQLite log | `191d80934f967701f82dedad715cc941a2eeaf3db78dc7995f86061395414e7d` |
| Serializer cancelled PostgreSQL log | `063438abc95a5076e3ca95681210f8a2075094a6f866cce19eaf634291303b1e` |
| Backend Finalization PostgreSQL log | `1e2e162137eb84ee15fb0bbfb2d7d0dcfc25ee293b3ef458fb268ec062efeb47` |
| Backend Finalization SQLite log | `58dc69cba05b36999753b0fa4334aa0ece56d4f9770a565d88779831c67a86e2` |
| shared-core compiled job log | `bd3911655070b44511b6ebbeb0e44d94bd0f73a5333d0829730b9a3e37d7c2d7` |
| web-vite compiled job log | `5e114292e74d0105585c6b68986589d43f23b47d672803b84dcdb5f24e29de76` |
| web-next compiled job log | `5d48aecf4b16586a9e09eee06c8f7ecdddbba2191ba680e9551d05a0485236ef` |
| mobile compiled job log | `9fee83c1f8fb6fbab664240c0a213cc2d0406c0536db86dad412882736330aa8` |
| kiosk compiled job log | `f6c88ec9457f9a7e1a483907ae93aaa3076c64450a2ca28fc975d37c9a745e12` |
| Recovery artifact ZIP | `cfb80d26095c7e347cad2d6300c6eb93d6178dd87f46dcab0259ce7241a5fe02` |
| Independent recovery validation receipt | `7a8abea425c9634e802d8693315a8a33eb77eedb897884ce2c0fac30b92b1017` |
| Live scanner artifact ZIP | `256f05e6c403744795e1e424ae080f705bb78c47e8c26df4395cf1652e382ca6` |

The local command inventory also retains the exact workflow source hashes,
module labels and complete commands. Full Isolated's immutable script hash is
`a474a998c651688581d27961514791d1ad8f12493678203db01d08722cfcc855`;
its workflow hash is
`b3db0550f8a1f2b949a7a56fce8b9e50eb90ab94f3a443dfdb9e5f347cd66c02`.
The terminal receipt connects that inventory to actual completed execution.
This workflow has no artifact-upload step; its complete job log remains local.
