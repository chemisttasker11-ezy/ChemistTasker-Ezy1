# Continuation checkpoint 05 — integrated A+B implementation closeout

This continues the existing Package A+B project and draft PR #280. Package A remains fixed at `5caa191befb3c66bf08d99a98f4a941d1c735bb2`; Package C M8/M13/M16/M17 remains HOLD. The historical handovers and all 379 original answer rows remain available. This record supersedes checkpoint 04's implementation-remainder list without rewriting its evidence.

**Latest acceptance-correction source:** local `a7716aaf8c4d1c6e700cad1146092df4bf563cf2` maps to GitHub `07be4058f8c7ea87e85642bf5623b2cc45bf5070`, with exact tree `7c16a4c7eeffb11bdac580e671d098c32c5281f9`. `CONTINUATION_PUBLICATION_09_20261130.json` records all 99 verified continuation mappings through this source. The enclosing mapping-document commit follows it. `CONTINUATION_ACCEPTANCE_FIXES_20261130.md` now records the complete two-case seeded browser proof, candidate matching correction, exact backend fixture corrections, eight-stage backend preflight, read-only Docker fixture mount and final two-case PostgreSQL coverage closure. Its source-specific proofs and 12 integrated boundary/architecture checks passed; the final published head still requires its own complete hosted acceptance. PR #280 records that exact head and actual outcomes after they exist.

The source identities below retain the earlier implementation and acceptance history; the latest mapping above supersedes them as the continuation point.

The last published source before this integration is `de785c8cf043197617a9a0458d481d1f75acb520`, exactly matching local `86d9c568d89119b77b18f82539287a88cad1ccce` and tree `a8d13d09d29aa722816926cc223183e94594f974`. `CONTINUATION_PUBLICATION_06_20261130.json` preserves all 66 verified continuation mappings through that head. Publication uses a non-force update with the expected previous head. The final integrated source and acceptance results must be recorded against their exact published SHA in PR #280 and its checks after those runs; this document does not claim future runs have passed.

Implementation source identity: local `8974c1b10ca2a6534945f0eaff30a9d8804bdec2` maps to GitHub commit `772d7518713ecee2f387a9b2f87f6471c53433b1`, both with tree `46258e2fbb7b2a334ed5fc1eedd6ede55f09dff0`. `CONTINUATION_PUBLICATION_07_20261130.json` records all 81 verified continuation tree pairs through that source. The enclosing documentation-only commit follows this map; PR #280 must identify the exact published head accepted by the hosted runs.

## Retained implementation completed

The subsequent cumulative acceptance corrections are recorded in `CONTINUATION_ACCEPTANCE_FIXES_20261130.md`. Their integrated source maps local `1397904d7958b1535be0c66ebce58f6f87e91ec0` to GitHub `62540f6cec2b1b89c3fba8dfc2a3c67538376bef`, with exact tree `cd92992fdcc3354d142b93ef9cb7a1ee22847d3f`. `CONTINUATION_PUBLICATION_08_20261130.json` preserves all 90 verified continuation mappings through that source; the enclosing mapping-document commit follows it. Publication and local source-specific evidence do not imply hosted acceptance has passed. PR #280 records the final head and actual outcomes.

The four implementation areas outstanding at checkpoint 03 are implemented: global exceptional unavailable dates; optional planned paid/unpaid breaks and explicit actual-break evidence; current deployed Award-source notices; and credential, Pills, platform/subscription/refund and invoice money notification producers. Their existing domain closeouts preserve the source-specific tests and boundaries.

The bounded owner-answer reconciliation also identified and completed these retained A+B requirements:

| Original rows | Integrated behavior | Evidence record |
| --- | --- | --- |
| 027 / 029 / 104 | Optional versioned per-offer requirements, worker review/decline, current evidence before confirmation, and both real client controls. | `OFFER_REQUIREMENTS_20261130.md`, `OFFER_REQUIREMENTS_CLIENT_CLOSEOUT_20261130.md` |
| 073 / 075 / 100 | Retained withdrawal/reopening of unconfirmed posts and application-withdrawal notices; confirmed work and payment-owned attempts remain protected. Public discovery, share and notification producers respect the retained lifecycle. | `POST_LIFECYCLE_CLOSEOUT_20261130.md`, `POST_LIFECYCLE_CLIENT_CLOSEOUT_20261130.md`, `POST_PRODUCER_CLOSEOUT_20261130.md` |
| 142 | Exact historical shift/session/event correction requests, with current manager responses and finite private receipt links. A request does not itself alter attendance or pay. | Context-bound correction closeout and `workforce/correction_context.py` |
| 171 | Organization invoice navigation reaches the existing authorized invoice workspace on both clients. | Organization-navigation continuation and actual navigation tests |
| 199 | Private informational notes on an exact confirmed booking. Current manager authority, immutable booking context, original-worker history, exact uncertain retries and current recipient checks are implemented on both clients. Notes do not amend accepted terms. | `BOOKING_NOTES_CLOSEOUT_20261130.md`, `BOOKING_NOTES_CLIENT_20261130.md` |
| 206 | Warning-only comparison of contracted and rostered hours for pharmacies using payroll, with reviewed evidence retained at publication. | `ROSTER_HOURS_WARNING_CLOSEOUT_20261130.md` |
| 207 | Paid/unpaid/mixed/unknown leave classification frozen from dated employee evidence in the existing approval. Both clients show the saved classification and historical unknowns. Worked/reviewed minutes and payroll-export amounts retain their existing meaning. | `LEAVE_PAY_CLASSIFICATION_CLOSEOUT_20261130.md` |

`OWNER_TRACE_DELTA_20261130.md` records the original audit findings, completed continuation and unresolved policy questions. The implementation uses the existing domain workflows and preserves the Package A boundary. There is no new cancellation adjudication, credit-note engine, entitlement/accrual ledger or external payroll integration.

## Integration and evidence

The post and notes migrations were authored in separate lanes. `client_profile.0110_merge_post_lifecycle_booking_notes` joins `0108_shift_post_lifecycle` and `0109_booking_information_notes` without rewriting either migration. Leave classification uses `workforce.0014_leave_pay_treatment_snapshot` after the existing correction-context migration.

Source-specific evidence remains distinct from cumulative acceptance:

| Source / cohort | Observed result |
| --- | --- |
| Integrated `e7f796e3`, shared-core | 791 tests in 110 files passed; shared build passed. |
| Integrated `e7f796e3`, real native controls and receipts | 134 passed, zero skips. |
| Integrated `e7f796e3`, full Vite and Expo applications | Both explicit application typechecks passed. |
| Integrated `e7f796e3`, migration drift | No changes detected on PostgreSQL; source unchanged. |
| Integrated `4621ca46`, combined backend behavior and concurrency | 331 PostgreSQL tests passed, zero failures/skips, source unchanged. Includes post/notes/requirements, accepted agreements, leave classification, corrections, payroll/timesheets, breaks, date/pricing, startup, serializer and exact signal gates. |
| Integrated `61fd612b`, real web/native controls, web inbox and cover terms | 156 passed, zero skips after correcting the isolated card host's sibling-component imports. |
| Settlement fixture `c517365a`, integrated as `8974c1b1` | Exact hosted invoice cohort plus offer requirements: 167 PostgreSQL tests passed, zero skips. The fixture now declares its unsaved offer identity; production code and all 29 routing test methods/assertions are unchanged. |
| Original notes backend `d81a5b83` | 118 PostgreSQL tests passed, zero skips, including the actual proposed/accepted amendment sequence and concurrent exact receipt recovery. |
| Original post backend `6cd1dc3a` | 203 PostgreSQL tests and 47 date/pricing/foundation tests passed, zero skips. |
| Original producer follow-up `341b6032`, integrated as `c3656a13` | 136 PostgreSQL contracts and nine SQLite producer tests passed; exact model-signal registry reconciled separately without weakening equality. |
| Original leave classification `b86510c9` | 92 PostgreSQL regressions and a final 14-test refinement passed; actual client cohort 21 and additional web regressions 2 passed. |

These cohorts overlap and are not added into a project total. Failed diagnostics remain evidence of the work performed, not successful acceptance: an initial integrated web card host omitted newly mounted sibling imports, and an initial PostgreSQL invocation included a nonexistent module name. Final acceptance uses validated module paths and repaired hosts, preserving the production behavior assertions.

The architecture and strict shared-core boundary checks passed without increasing cycle allowances or baselines. The exact runtime ledger remains zero direct cyclic edges and 36 combined cyclic edges. The offline holiday-source reconciliation passed with its existing explicit future unpublished dates; no future calendar dates or Award rates were invented.

## Required final acceptance

The final published candidate must run Shared Core Consolidation, backend finalization and serializer contracts, functional browser and Windows appearance checks, Full Isolated QA, Fixed Candidate Recovery Acceptance, and both native platform acceptance jobs. Use `full-qa` and `release-acceptance` on PR #280. Draft status does not block these label-triggered jobs.

The isolated runner now includes the current continuation's actual web/Next/native behavior cohorts and real PostgreSQL cases, and explicitly typechecks Vite's application configuration. Existing gates remain in place. The final browser skip audit also requires the two existing seeded-stack login/public-board cases to execute; cases exercised by a separate appearance or live-Next job must be identified as such rather than called untested or silently counted as passed. `BROWSER_SKIP_AUDIT_20261130.md` identifies all 30 cases. The E2E Runner Smoke job now invokes `npm run test:e2e:seeded` against a fresh guarded database and the exact checkout; the two retained cases preserve their role, privacy, session and reveal checks. The verified identity badge assertions were subsequently reconciled with the current accessible badge and strengthened with real API state checks; see `CONTINUATION_ACCEPTANCE_FIXES_20261130.md`. Actual hosted success is still required.

The recovery workflow proves its synthetic main-upgrade, restore/rollback and configuration contracts. Native builds exercise the candidate's embedded JavaScript and the existing device journeys. These results do not establish physical-device coverage of every new control, live-provider behavior, or operational recovery of production data. Record the exact head, any tested merge-tree equivalence, job conclusions, and material skip reasons in the final PR acceptance entry. A later application change requires corresponding new acceptance evidence.

## Decisions and launch obligations still explicit

Unresolved owner decisions remain the recorded admin/proprietor/contact, escalation, anonymous-field and minimum-pay questions; subscriber/per-worker-day pricing; FT/PT upfront-payment disposition; and row 208's launch leave balances versus an unconfirmed payroll-only deferral. This implementation does not silently choose those policies.

Real payment/refund/subscription objects and issuer/tax configuration, verifier/OCR retention, email/SMS/push delivery, scanner/private attachments, installed physical devices and operational production recovery remain named external acceptance obligations. Package C stays on hold. The branch remains draft and unmerged; no deployment, production migration, real-provider transaction or production-readiness approval is implied by publication or synthetic engineering acceptance.
