# Hosted acceptance continuation

## Continuation and source identity

This follow-up continues the reviewed publication
`edb52d657308e2d64079cd9d819fa513f4a5bfe2`, tree
`d9a3572e658815b6f22edcd29a9a3a534558468f`, on
[draft PR 281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281).
It preserves the recovered implementation and the six approved owner policies.
The [original handover](grill-me-20261121/orchestra/WORK_PUBLICATION_HANDOVER_20261201.md)
remains unchanged. Local recovery branches and the private history bundle are
preserved; their complete ancestry is not part of this publication.

The publication manifest must bind the final reviewed source tree, every changed
path/mode/blob and a sole parent of `edb52d65`. The remote object must be fetched
and compared before advancing the branch with its expected-head lease. Raw
logs, SARIF findings, database archives and local credentials are not newly added.
This is not a claim about every object in the inherited public history.

## Reviewed changes and their purpose

| Change | Reason and preserved boundary |
| --- | --- |
| Leave administration receipt parsing | Reject timestamp strings longer than 64 characters before parsing; replace the unbounded wildcard match with bounded checks. Preserve backend-aligned offsets, valid microsecond instants, unknown-command state and exact saved-request replay. |
| Finance error adapters | Use the established public error detail and suppress chained internal context in four serializers. Current called functions expose authored input errors; this is defensive contract consistency, not a demonstrated external exploit. |
| Staging configuration | Forward existing scanner/private-storage/location settings into Django. Add an app-owned private-file volume only for web and the cleanup worker, with explicit adoption and backup prerequisites. GPS remains disabled and its optional numeric limits remain unset unless supplied. No deployment was executed. |
| PostgreSQL serializer job | Allocate 45 minutes to the PostgreSQL matrix job while retaining SQLite's 25 minutes. All 27 module labels, services, settings and test commands are unchanged. The previous job was still advancing before cancellation and supplied no terminal result. |
| iOS setup | Give the existing simulator password preference write/read a shared bounded deadline, timeout-only retry and child cleanup. Require the same exact zero readback; retain the original two-minute outer setup limit and every later journey. |
| Android diagnostics | Preserve passive before/after host and existing ADB daemon evidence. Do not reconnect the device or replay a potentially mutating business journey. The original unexplained transport failure remains failed. |
| Marketplace enquiry callers | Remove the obsolete `terms.intent` object from the Next and Expo enquiry bodies. The strict backend rejects that object; omitting the optional terms asks the existing endpoint to freeze canonical listing terms. Pharmacy, message, request identity, eligibility and stock safeguards remain intact. |
| Marketplace enquiry retry | Serialize the Next form's writes and retain the exact saved request through lost responses, later authority refusals and temporary account unavailability. Preserve the existing account-remount boundary and backend preconditions. State lasts for the mounted form; no reload persistence is claimed. |
| Real backend browser coverage | Add eight cases to the existing disposable seeded stack: three marketplace journeys, saved availability/date-off/review, alert-preference persistence, first-pair ratings/private blocking, and two captured signed-referee responses. These are application journeys, distinct from API-intercepted browser cases. Their hosted execution is still required. |
| Owner trace and evidence index | Reconcile the six implementation states with their already-approved integrated policies while retaining open acceptance. Preserve approval text, source hashes, 379-answer mapping and historical evidence. Map actual executed backend, compiled-client and browser cases to M1–M18. |

The detailed reviews are linked below; their individual source commits and
hashes bind the evidence before integration. Counts overlap and are not a
deduplicated platform total.

## Focused verification

| Reviewed source | Completed local evidence |
| --- | --- |
| Leave receipt correction | 111 tests across three files passed; shared-core typecheck passed. The first invocation could not start because the continuation checkout lacked dependencies; the successful retry used preserved dependencies with the identical package lock. |
| [Finance adapters](FINANCE_SERIALIZER_ERROR_CONTRACT_20261201.md) | 14 API tests passed, zero failures/errors/skips. Six new methods reproduce public-body/log privacy and no-write guarantees; the eight prior methods remain AST-identical. Before correction, the fault injections produced eight expected failing subtests. |
| [Staging wiring](STAGING_PRIVATE_STORAGE_LOCATION_CONFIGURATION_20261201.md) | Seven actual Compose-to-Django configuration checks passed. A wrong initial expectation about empty float settings was corrected to the installed parser's actual `None` behavior; the initial failure remains recorded. |
| [iOS helper](IOS_SIMULATOR_PREFERENCE_TIMEOUT_REVIEW_20261201.md) | The frozen complete Python cohort passed 107 tests, zero failures/errors/skips. Real process fixtures establish cleanup/reaping and timeout-only retry; deterministic-clock controls separately establish the shared deadline. No installed simulator pass is inferred. |
| [Android diagnostics](ANDROID_ADB_TRANSPORT_FAILURE_REVIEW_20261201.md) | The frozen existing configuration cohort passed 36 tests, zero skips. Independent review established unchanged main flow and all 17 journey/verifier/collector commands. Actual diagnostic execution preserved exit status 29 with available and unavailable observations. |
| Integrated native workflow | After the iOS and Android changes were combined at local `89810c9a23723ddbccdcac5e13654b8d3deb4c02`, the affected configuration module passed 41 tests, zero failures/errors/skips, in 8.086 seconds. This is a configuration result, not installed acceptance. |
| [Serializer job budget](SERIALIZER_POSTGRES_JOB_BUDGET_20261201.md) | Parsed and textual comparison verifies the matrix-specific budget is the only behavioral change. A fresh PostgreSQL terminal result is still required. |
| [Marketplace caller/fixture correction](MARKETPLACE_ENQUIRY_AND_SEEDED_ACCEPTANCE_20261201.md) | Five Django API/fixture controls and 20 compiled Next/Expo controls passed, zero skips. Next and mobile typechecks exited zero. The two caller failures before correction and initial fixture-draft errors are retained. The three new browser cases have discovery evidence only before publication. |
| [Next enquiry retry](MARKETPLACE_ENQUIRY_RETRY_REVIEW_20261201.md) | Final affected Next/Expo/parity cohort passed 27 controls, zero skips; Next typecheck exited zero. Original overlap/retry failures and the intermediate later-refusal failure remain recorded. The 27-control cohort overlaps the earlier 20-control result. |
| Availability and alert preferences | Source review, JavaScript syntax and discovery passed for one case each. Availability uses the existing worker, checks invalid-time refusal, real slot creation, date-off save/removal without replacing hours, saved review/reminder, reload and deletion. Preferences uses the existing owner, checks both offers channels, unchanged mandatory/hub constraints, reload persistence and restoration of the original defaults. No local browser pass is claimed. |
| [Ratings and private blocking](RATINGS_FIRST_PAIR_SEEDED_ACCEPTANCE_20261201.md) | Five focused API/fixture controls passed, zero skips; one browser case was discovered. Dedicated synthetic accounts and a frozen completed posted-booking prerequisite leave both ratings and block decisions to the UI. This preparation is not a booking/payment execution claim. |
| [Captured signed referee mail](REFEREE_SIGNED_MAIL_BROWSER_ACCEPTANCE_20261201.md) | Final seven fixture/context controls and 28 existing compiled controls passed, zero skips; two browser cases were discovered. The canonical local-mail links use an exclusive private manifest. Review corrected file ownership and Vite file-serving access; actual cross-UID Docker access and browser journeys remain for hosted execution. |

Leave receipt verification JSON SHA256:
`8aa050fa8d4545db5d9c5c596fabaa17cce2ead292a7594b712c8dea50bca86d`.
Integrated native configuration log SHA256:
`109fdcac4dc4dfef4401fb6a00ec9a463f0457b7e7d86f6a85148029a0c96c34`.
The leave receipt source/test hashes are respectively
`b009dfe41cc84bb4e7edb53365b96661bd33c391e1253a24a26c046938a43cb9`
and `e87b1c872150f9a254a1b9a71b5f867b25c584254b8e8247efd8af79624bac3c`.
The frozen availability spec SHA256 is
`f96f43a04a27856a376fa06e765757784b9a5e2465521fd7c2e75ff82aeb47dd`;
the final alert-preference spec SHA256 is
`730f76565da736f2fad8c66fc01017f3e50c67182cef7e6d54895c27615d0907`.
Their discovery log hashes are respectively
`25567f3f03f69754c26177e76f10e1e2fe819dd38ca997c22d07612b0359ac66`
and `c52275ad7c3f438df07d85815d8de77000cb0f9056fbbc91d2e86a78b9bc9f42`.
The availability case aborts only the unrelated external Google Maps request;
its local application API responses are never mocked. No new account or
availability/preference fixture is introduced for these two cases.

The combined seeded registration contains ten cases across six files: the two
original cases and eight additions. It retains one worker, zero retries, fresh
server creation and the existing isolated backend. Discovery and syntax checks
do not establish that these ten journeys passed. Ordinary browser discovery
also imports the referee spec without reading its private manifest; that read
occurs only inside an opted-in executing case.
The integrated registration SHA256 is
`bb3d0b8922fa9636a4c77b0e3d2e9402a7541e4598c0e628492e3707d410e34b`;
its ten-case discovery log SHA256 is
`ac232909e2bd3d44909e75873c79a080fbdd746c077afe17c3bcea55898fd808`.

## Published-source evidence remains source-specific

The [backend and compiled-client snapshot](PUBLISHED_BACKEND_HOSTED_RESULTS_20261201.md),
[acceptance closure matrix](PUBLISHED_ACCEPTANCE_CLOSURE_MATRIX_20261201.md) and
[execution index](MILESTONE_EXECUTION_EVIDENCE_INDEX_20261201.md) retain their
explicit observation times. Passing `edb52d65` results do not automatically
accept this later source. The PostgreSQL main cohort passed 2,488 tests with
zero skips, and a separate producer cohort passed nine. Populated Docker
upgrade, candidate restore and baseline rollback passed. These are synthetic
hosted results, distinct from a staging or production upgrade.
The remaining Shared Core backend job subsequently completed all 37 separately
invoked cohorts, retaining declared skips, and its release gate passed. The
[exact command/result receipt](PUBLISHED_SHARED_BACKEND_EXECUTION_20261201.json)
records those cohorts without adding overlapping counts together.
The original Full Isolated QA job subsequently completed successfully before
the next publication. Its success belongs to `edb52d65`; it does not accept the
later source. The original thirteen workflows therefore ended with eleven
successes, one native failure and one cancelled serializer run.
Its [exact command/result receipt](PUBLISHED_FULL_ISOLATED_EXECUTION_20261201.json)
retains twelve ordinary backend cohorts and the separate PostgreSQL cohort of
2,417 passing tests with zero skips. Those commands overlap other recorded runs.

The published browser run passed 240 ordinary Vite cases with 30 intentional
companion skips, 24 Windows comparisons, 22 Next cases with one intentional
skip, and a separate cross-origin case. The existing two seeded cases include
one real-backend login/candidate journey and one public-board case with
intercepted responses. Three separate authenticated Docker journeys passed.
Counts of browser executions do not mean every case used a real backend.

The old native run remains failed: iOS stopped at simulator setup before app
compilation; Android lost ADB transport during its first workspace observation.
The Android backend returned HTTP 200 for all 38 recorded requests, but Package
C, engine/leave, invoice/PDF, GPS and profile-QR journeys were unexecuted. The
independent compiled Android preallocation mitigation passed. The PostgreSQL
serializer run was cancelled without a terminal test result. None of these
incomplete gates is converted to a pass by local controls or a time-budget edit.

## Remaining acceptance and operational inputs

The next publication must execute the affected hosted gates on its exact source,
including the original complete Android/iOS journeys, the PostgreSQL serializer
cohort and the changed staging configuration/production Docker image. Fresh
results must retain the original failures and distinguish a head checkout from
a verified tree-equivalent PR merge checkout.

Designated staging access/configuration, authorized provider test identities,
private-byte adoption/backup evidence, current deployed scanner signatures and
physical Android/iPhone/Windows kiosk observations remain external prerequisites.
The closure matrix identifies the specific provider, hardware, calendar,
notification and owner-policy inputs. Their absence does not reopen the six
approved decisions or justify invented limits. No main merge, deployment,
production migration, real charge/refund or app-store release was performed.
