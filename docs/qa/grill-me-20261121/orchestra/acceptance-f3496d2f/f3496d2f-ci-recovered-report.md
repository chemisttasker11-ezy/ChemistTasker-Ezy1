# Recovered CI evidence for f3496d2f

> Recovery note: this compact report was reconstructed from verified retained results after the workspace became unavailable. It is a new artifact, not a byte-for-byte restoration of the earlier frozen files. Historical original-file hashes are listed below. The complete original 158-ID map and 18 raw logs are not embedded here.

All **six assigned workflows and all 18 jobs succeeded** on application [f3496d2f0acd4ef89edf6661ce0cbeff53a5a982](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/f3496d2f0acd4ef89edf6661ce0cbeff53a5a982), tree `c2a8d494572cec1807bec6f3641fed7f70ef42e2`. Synthetic merge `080ba92afa8c5da86449c3b1f421cccdbd5fe6a6` has the exact base/head parents and the same product tree. The fixed base is `5caa191befb3c66bf08d99a98f4a941d1c735bb2`.

No shell calls, new tests, source discovery, workflow reruns or product changes were performed during this reconstruction. Other acceptance lanes are reported separately.

## Workflow receipts

| Workflow | Result | Actual job links |
| --- | --- | --- |
| [Shared Core Consolidation](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516) | SUCCESS | [architecture-audit](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979769882), [postgres-concurrency](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979770125), [boundary-audit](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979770223), [shared-core](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979770418), [kiosk](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979770460), [backend](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141979770463), [web-next](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141980478331), [mobile](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141980478707), [web-vite](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/141980478796), [release-gate](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553516/job/142002225456) |
| [Serializer Decomposition Contracts](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553489) | SUCCESS | [serializers-postgres](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553489/job/141977441844), [serializers-sqlite](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553489/job/141977442473) |
| [Grill M1 PostgreSQL Triage](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553474) | SUCCESS | [M1 PG integration-baseline](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553474/job/141980863780), [M1 PG candidate](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553474/job/141980864714) |
| [E2E Runner Smoke](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553851) | SUCCESS | [login-smoke](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553851/job/141977442442), [authenticated-web](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553851/job/141977442880) |
| [Public Repository Security](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455555004) | SUCCESS | [repository-secret-hygiene](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455555004/job/141977446372) |
| [Frontend Static and Mobile Lint](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553493) | SUCCESS | [lint](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553493/job/141977440593) |

Shared, security and static jobs use the identical-tree synthetic merge. Serializer, E2E and the M1 candidate check out f349 directly. The M1 baseline separately checks out `7dd48c6b75bf96a37f8c7efbea01db5a365ba32c`; its result is not candidate execution. The release job aggregates the nine Shared jobs without a test count.

## Actual executed cohorts

| Group | Passed / skipped |
| --- | --- |
| architecture-audit | 14 / 0; 5 / 0; 1 / 0 |
| postgres-concurrency | 9 / 0; 1,406 / 0 |
| boundary-audit | 6 / 0 |
| shared-core | 8 / 0; 791 / 0 |
| kiosk | 5 / 0; 0 / 0; 0 / 0 |
| web-next | 11 / 0; 14 / 0; 2 / 0; 33 / 0; 2 / 0 |
| mobile | 44 / 0; 468 / 0; 218 / 0; 36 / 0; 136 / 0; 119 / 0; 73 / 0 |
| web-vite | 49 / 0; 4 / 0; 1 / 0; 130 / 0; 14 / 0; 51 / 0; 110 / 0; 108 / 0 |
| serializers-postgres | 1,499 / 0 |
| serializers-sqlite | 1,384 / 115 |
| M1 PG integration-baseline (historical baseline) | 1,030 / 0 |
| M1 PG candidate | 171 / 0; 69 / 0; 312 / 0; 1,685 / 0 |
| login-smoke | 1 / 0 |
| authenticated-web | 3 / 0; 2 / 0 |

These cohorts overlap and are not added into a unique project total. The kiosk has five actual tests and two empty test/doc-test targets. Static lint reported **0 errors and 75 warnings**. Security and release aggregation have no unit-test count.

### Shared backend

The 23 stages contain **36 actual commands**, all successful. Stage totals group those commands without creating additional executions.

| Stage | Commands | Passed | Failed/errors | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Staging deployment safety contracts | 1 | 60 | 0 | 0 |
| Staging runtime resource and log contracts | 1 | 6 | 0 | 0 |
| Staging asset proxy compression | 1 | 2 | 0 | 0 |
| Staging refresh gateway preflight contracts | 1 | 1 | 0 | 0 |
| Auth and account contracts | 1 | 545 | 0 | 23 |
| Bounded notification outage contracts | 1 | 3 | 0 | 0 |
| Versioned legal agreement contracts | 1 | 14 | 0 | 0 |
| Notification preference isolation and quiet-hours contracts | 1 | 65 | 0 | 3 |
| Saved availability and professional QR contact isolation contracts | 1 | 14 | 0 | 3 |
| Marketplace contracts | 1 | 164 | 0 | 21 |
| Large-module ratchet | 1 | 5 | 0 | 0 |
| Public content contracts | 1 | 24 | 0 | 0 |
| Membership, engagement and invoice contracts | 1 | 140 | 0 | 2 |
| Real PDF rendering contract | 1 | 2 | 0 | 0 |
| Kernel and domain app tests | 1 | 877 | 0 | 51 |
| Pharmacy authorization and multipart preservation contracts | 1 | 20 | 0 | 0 |
| Promoted domain app and architecture contracts | 1 | 1,230 | 0 | 46 |
| Public hub editorial and community contracts | 1 | 31 | 0 | 0 |
| Attendance and kiosk contracts | 14 | 160 | 0 | 0 |
| Workforce and finance contracts | 1 | 477 | 0 | 69 |
| Isolated finance API contracts | 1 | 49 | 0 | 8 |
| Withdrawn-post sharing and producer contracts | 1 | 9 | 0 | 0 |
| Signal and startup contracts | 1 | 5 | 0 | 0 |

## Row085: canonical anonymous context

The following four profile/API cases are selected by the actual `organizations` and `shifts` labels in Shared's promoted-domain cohort (**1,230 passed + 46 skips**) and the PostgreSQL serializer cohort (**1,499 passed, zero skips**). Immutable definitions and the absence of skip guards were checked. Those default-verbosity logs do not print every method name.

- `organizations.test_pharmacy_profile_contract.PharmacyProfileContractTests.test_anonymous_context_keeps_only_canonical_service_and_software_codes`
- `organizations.test_pharmacy_profile_contract.PharmacyProfileContractTests.test_anonymous_context_safely_discards_malformed_and_free_text_values`
- `organizations.test_pharmacy_profile_contract.PharmacyProfileContractTests.test_anonymous_context_normalizes_legacy_json_arrays_without_adding_absent_fields`
- `shifts.test_shift_actions_contract.PharmacyAnonymityTests.test_unbooked_offer_api_retains_canonical_context_without_pharmacy_identity`

The unbooked-offer case additionally has an actual M1 named pass at raw line 8558.

The following two cases are separately selected by `billing` in Shared's Auth and account cohort (**545 passed + 23 skips**) and have actual named M1 passes. The serializer's four added cases are not used as a substitute for these billing cases.

- `billing.test_posted_booking_policy.PostedBookingPolicyTests.test_anonymous_context_stays_visible_while_identity_waits_for_verified_payment` — M1 raw lines 982 and 4784.
- `billing.test_posted_booking_policy.PostedBookingPolicyTests.test_anonymous_context_stays_visible_while_identity_waits_for_explicit_trial_confirmation` — M1 raw lines 981 and 4783.

The strengthened existing case `shifts.test_shift_actions_contract.PharmacyAnonymityTests.test_terms_and_snapshot_stay_masked_until_the_worker_is_booked` also passed by name in M1 at raw line 8557.

Six distinct registered web/Expo component cases passed by name in the [existing component file](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/f3496d2f0acd4ef89edf6661ce0cbeff53a5a982/frontend_mobile/scripts/m5-post-shift-components.test.cjs). They cover anonymous software display, canonical labels/malformed-value suppression, and services retained without software or identity on both clients. The current mobile log contains their six named passes at lines 2481, 2487, 2493, 2499, 2505 and 2511; an overlapping cohort repeats them at 7319, 7325, 7331, 7337, 7343 and 7349. These are **six unique cases, not twelve**. This compact recovery preserves descriptions and line references, rather than claiming to restore the original long literal component test names.

## Declared skips and successful companions

All original skips remain skips. Companion execution closes coverage without changing the original outcomes.

| Shared stage | Declared skips | Current-source companion |
| --- | ---: | --- |
| Auth and account contracts | 23 | 21 selected in Shared PostgreSQL; two named M1 subscription-cancellation passes |
| Notification preference isolation and quiet-hours contracts | 3 | Three selected in Shared PostgreSQL |
| Saved availability and professional QR contact isolation contracts | 3 | Three selected in Shared PostgreSQL |
| Marketplace contracts | 21 | 21 selected in Shared PostgreSQL |
| Membership, engagement and invoice contracts | 2 | Two selected in Shared PostgreSQL |
| Promoted domain app and architecture contracts | 46 | 44 selected in Shared PostgreSQL; two named M1 proprietor passes |
| Workforce and finance contracts | 69 | 40 selected in Shared PostgreSQL; 29 active isolated-finance cases |

These seven groups contain **167 skip occurrences across 158 distinct IDs**. Their primary companions are **125** explicit selections in the current Shared PostgreSQL **1,406/0** cohort, **four** actual named M1 passes, and **29** active isolated-finance cases. Nine occurrences repeat IDs. The existing 110-ID inventory overlapped 66 of these IDs; the other 92 were independently reconciled. **No uncovered case remained in the reviewed set.**

The [recovered coverage summary](f3496d2f-shared-skip-coverage-summary.json) preserves the stage counts, four named exception IDs, exact cohort links, original map identity and independent review conclusions. It is **not the complete original 158-ID body**. The original map was independently checked against 49 immutable source hashes, 50 guards and all 158 case/guard/label bindings before the workspace loss.

The remaining groups were also reconciled:

- **Kernel 51 skips:** 50 PostgreSQL-only cases have the current Shared PostgreSQL companion; the unconfigured live-scanner case has the separate exact-source live result below.
- **Isolated finance eight skips:** three production invoice/pharmacy cases and five full-app content-type cases have the successful normal full-app selection. The inverse 29 settings cases run among the isolated cohort's 49 passes, with eight reciprocal skips retained.
- **Serializer SQLite 115 skips:** the same labels passed on PostgreSQL, **1,499/0**; database settings are the command difference.
- The M1 baseline's three candidate-only skipped workflow steps are actions, not skipped test cases.

Together, the seven groups' 167 occurrences, kernel's 51 and isolated finance's eight account for **all 226 declared Shared backend skip occurrences**. This is not a unique project test total.

## Exact-source real ClamAV companion

[Run 46458593995, job 141988345217](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46458593995/job/141988345217) checked out application f349 under separate wrapper `8027bcb179c58ff8dcd7b9a0df9eb872ce117b1c`. The unchanged `chat.test_attachment_security.ClamdProtocolTests.test_live_scanner_when_explicitly_configured` passed **one test, zero failures, zero skips** in 0.014 seconds, retaining its original five-second deadline and using no database.

Actual daemon outcomes were clean `OK`, `Heuristics.Encrypted.PDF FOUND`, and `Eicar-Test-Signature FOUND`. Readiness, all three signed CVDs, all 19 artifact-manifest entries, eight canonical source inputs, loopback-only binding, source-before/after equality and successful cleanup were verified and independently reviewed.

[Artifact 15397602634](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46458593995/artifacts/15397602634) is 19,522 bytes, SHA-256 `9ec7b0848535dd2a11d15ec52cb873d8f2b94d220bfd538b7f35ab35f3922148`. ClamAV 1.4.6 used main 63, daily 28184 and bytecode 339. The daily snapshot is dated **15 November 2026**, and its actual older-than-seven-days warning is retained. This proves integration against that pinned snapshot, not production definition freshness or deployed scanner operations.

## Related Full QA consistency review

The independently retained Full QA receipt was also checked read-only: **13 successful Django cohorts**, PostgreSQL **1,415/0** with 113 labels, full-app workforce/finance **508 = 409 passed + 99 skips**, and isolated finance **57 = 49 passed + 8 skips**. Actual `QA_SUITE=PASS` appeared at **16:54:37 UTC**. JavaScript groups recorded 791 shared-core, 464 Vite, 62 Next and 1,050 Expo passes. Its 110 skipped IDs have 71 same-run PostgreSQL, two actual named M1 and 29/8 reciprocal-settings companions.

The full runner does not echo every backend argv or emit a separate final source digest. Receipt binding uses the immutable runner's order and actual completed results; it does not invent named methods or command echoes. This related review does not merge overlapping Full QA and Shared totals.

## Original frozen artifact identities

These hashes identify the earlier files verified while the workspace was available. They **do not identify the bytes of this compact reconstruction**.

| Original filename | Bytes | Original SHA-256 |
| --- | ---: | --- |
| f3496d2f-final-ci-report.md | 14,545 | `5ed39c97192ceb8ae236116dfd3ddc4c022cebbe4552d703ae3f437b2b49e03c` |
| f3496d2f-final-ci-report.json | 69,686 | `f26df90cf7aad7d5c2d7aa507bf456cfa5776f700d5b6ab37dd492a926fbbb60` |
| f3496d2f-shared-skip-coverage.json | 117,879 | `67d6d21645d9d1e5f57b27388d2457d353fe879ab3cf9e9f533fbd975ea9abc9` |
| f3496d2f-ci-summary.json | 171,427 | `caab76c8623054d5181001de2f2d648da1f040098520d08a4fbd2d8f68fa71ec` |
| f3496d2f-log-manifest.json | 4,461 | `4898d6ae26654d24f79b7fa583edd34a54b0bcee1255645a179b51258abff673` |

All 18 raw job logs, totaling **7,572,951 bytes**, were rehashed successfully against the original manifest before the outage. The recovered JSON preserves their immutable job links and the raw hashes retained in the conversation. It does not claim the raw log bodies or complete original manifest are embedded.

The original skip-map independent review hash is `20d0436ec84cae1d4f3c21f10eebcb02892c7444093bd3d0cfa5b39cf2727374`. The original scanner independent review hash is `86e80970101c0820e5667ccb99456fca0683bbb761b115aa8ee5667cb63b3dba`.

## Release boundary

No predecessor pass is promoted to this source. Component tests do not replace native device acceptance. Native, recovery, Frontend Manual and other backend workflow evidence remains in the other reports.

The already-approved leave balance/accrual/enforcement engine and FT/PT upfront posting-purchase engine remain unbuilt with their recorded inputs unresolved. This evidence does not change those product decisions. Package C remains on hold, and engineering test results do not establish production readiness.
