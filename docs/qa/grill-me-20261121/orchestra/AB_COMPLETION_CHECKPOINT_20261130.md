# A+B continuation checkpoint — 30 November 2026

## Current disposition

**A+B acceptance remains incomplete. Package C remains on HOLD. This is a reviewed implementation and verification checkpoint, not a release certificate.**

The owner explicitly approved public publication of the completed code, documentation, detailed handover and reviewed follow-up commits to `chemisttasker11-ezy/ChemistTasker-Ezy1`, branch `grill/orchestra-package-b-candidate`, for draft [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280). The approval named the public repository and payload after automatic approval review rejected broader instructions. Publication is now proceeding through the GitHub connector. A successful blob/tree/commit creation is not a branch update; the publication journal and final handover must record the actual remote ref outcome.

This checkpoint supersedes older claims that no local checkout, PostgreSQL tests, browser work or independent agents were available. Historical records remain intact. Read `DETAILED_HANDOVER_20261130.md` for the full continuation narrative and publication mapping when that companion document is integrated.

## Immutable source anchors

| Anchor | Local commit / meaning |
| --- | --- |
| Last remote head verified before this publication | `48cffdb0693f4f501e44cb34ea1d85dfc9234d6b` |
| Recovered prior work | Twenty previously unpublished commits through `5d57e9ab0142107096ddaf67639b02e59a52bbc3`; preserved in the candidate ancestry |
| Final backend application source under integrated verification | `b092fce4670d992025fb4e11054093a5adbef8c4` |
| Fully checked client source | `40694688bce42a67a32db0b40791768c40562fa4` |
| Complete 379-answer inventory | `87d44765bd6edf42c37edb0c6d2d0993c8e867f0`; one documentation-only addition after `b092fce` |
| Package A base retained | `5caa191befb3c66bf08d99a98f4a941d1c735bb2`, draft PR #279 |

The `shared-core`, `frontend_web` (including Next) and `frontend_mobile` trees at `87d4476` are identical to the checked client source `4069468`. This permits reuse of those specific client results; it does not transfer backend or whole-package acceptance. GitHub Git-data replay may produce different commit IDs because commit metadata changes. Every recreated tree must equal its local tree, and the local-to-remote mapping must be retained. Never force-push the local original history over the mapped remote history.

## Implemented and reviewed work in this continuation

| Area | Concrete result and boundary |
| --- | --- |
| Private pharmacy/worker preferences | Current pharmacy management authority, private/no-store responses, worker-scoped persistence, discovery/admission checks and actual web/Expo controls. PostgreSQL worker/shift lock order is consistent. Accepted bookings and retained history remain accessible; a private preference does not cancel work. |
| Owner pharmacists and retained cover | Current owner pharmacists can receive their own outside offers without gaining management powers. Released cover history no longer grants new opportunity access. Historical assignments retain rates/provenance; current assignments alone consume availability. |
| Roster, leave and outside cover | Explicit staffing choices, canonical posted cover, active-assignment filtering, retention of original assignment history and booking integration. This does not complete the separate cancellation/refund milestone. |
| Talent and availability | Server filtering before pagination, private saves, anonymous projection and QR handoff; confirmed-work conflicts use frozen occurrence times and zones. New or moved past availability dates are refused; historical ownership and offline replay/versioning contracts are retained. |
| Subscription and purchase recovery | Explicit cancellation-at-renewal preview/confirmation, durable component retries, seven-day renewal grace, and purchase/cancellation exclusion. Independent repros fixed collectible checkout overlap, stale seat reconciliation and old checkout events replacing a newer subscription. |
| Fees and invoices | Canonical pre-post and pre-payment fee disclosures, per-worker/date estimates, invoice and purchase recovery, and exact client confirmation. Required issuer/tax/email configuration remains fail-closed. Existing charge timing and subscriber amounts were preserved; unresolved commercial workflows are listed below. |
| Opportunity notifications | Queued optional emails recheck the intended account/email, private preference, current audience, privacy/rate projection and open work. Filled, withdrawn, past or conflicting matches are suppressed. Mandatory existing-booking notices retain their path. Old unbound optional queue payloads are suppressed rather than assigned to a possibly recycled email. |
| Professional hubs | Pharmacist-hub list/detail/comment-list/poll reads require verified professional evidence and a valid canonical AHPRA number. Current adverse/review evidence overrides stale flags. Team/org/admin authority is preserved; failed provider rechecks do not revoke valid earlier evidence. Publishing keeps its separate stricter policy. |
| Community, chat and attachments | Public denials do not load onboarding registries; real application settings and revocation paths are tested. Chat keys and viewport controls are corrected. Durable private-attachment cleanup records a stable retry code and logs only the error class. Earlier scan/quarantine and moderation recovery evidence is retained with its own source anchors. |
| Optional proprietor confirmation | Nomination, contact verification and AHPRA evidence flow on existing pharmacy authority. Business phone projection and readonly admin evidence are explicitly pinned. Mandatory nomination was not invented while its owner-decision conflict remains open. |
| Ethical marketplace | Intake and mobile entry points remain disabled under the approved launch hold. No production flag was activated. |
| Client and CI integration | Complete shared API runtime ownership inventory, repaired real-component/real-hook harnesses, additional candidate PostgreSQL targets, and source-derived cycle ledger. No architecture threshold, old serializer fingerprint, visual baseline or business authorization was relaxed. |

The twenty recovered commits also include offline queue/receipt recovery, invoice reminders and provenance, posted occurrence projections, explicit leave choices, renewal grace, authenticated billing return destinations, arrival evidence and organization billing authority. The detailed handover records those separately from work newly implemented in this session.

## Verification record

Results below are scoped observations. Overlapping suites must not be summed into a unique-test total.

| Check | Observed result | Source / limits |
| --- | --- | --- |
| Shared-core | **621 passed**, 78 files | `4069468`; `evidence/verified-shared-tests.log` |
| Vite contract groups | **299 passed**, no skips | `4069468`; `evidence/recovered-web-vite/results.json` |
| Expo/mobile contract groups | **819 passed**, no skips | `4069468`; `evidence/recovered-mobile/results.json`; executed source/components, not physical-device acceptance |
| Next contract groups | **37 passed**, no skips | `4069468`; `evidence/recovered-web-next/results.json` |
| Type/build gates | Web, Expo, kiosk and Next TypeScript passed; Vite and Next production builds passed | `verified-types-results.json` and `recovered-build-results.json`; the initial nonexistent web/native npm script commands were replaced by the actual compiler commands and are not counted as passes |
| Shared package/boundary/transport | Passed | Strict comparison to `48cffdb`; no new client bypasses |
| Backend import/cycle policy | Passed: 117 module edges, 60 delayed edges, zero mutual pairs; zero direct cyclic edges and the existing 37 combined cyclic edges | Baselines and allowances unchanged |
| Exact answer inventory | **379/379** source ordinals and IDs; no omissions or duplicates | `87d4476`; `evidence/owner-trace-coverage.json` |
| Integrated final PostgreSQL run | **Running; no pass claimed yet** | Immutable `b092fce`; 2,707 discovered tests; `evidence/final-combined-ab-pg.log` |

The integrated PostgreSQL command is:

```sh
python backend/manage.py test billing shifts workforce talent client_profile \
  organizations memberships ratings marketplace notifications public_hub \
  pharmacy_hub chat dashboards attendance worker_finance users core \
  --settings=core.postgres_test_settings --keepdb --noinput --verbosity=2
```

The local runner starts a fresh private PostgreSQL 17.12 cluster. Its clean schema seed and migration records were exported from a normally migrated synthetic test database; normal Django migration handling still runs, and migration-reversal tests execute real migrations. No production database or provider account is involved. Checkpoint interval is 30 seconds with a 0.1 completion target and 128 MB maximum WAL size to bound retained test relation files. PostgreSQL `fsync` and synchronous-commit defaults remain enabled.

### Failed runs and corrections remain part of the evidence

The earlier broad run at `3a9a9b3` discovered 2,634 tests and finished with **11 failures, 84 errors and 30 skips**. The workspace exhausted its available file count while PostgreSQL retained dropped/truncated relation files between checkpoints. Sixty-six reported errors directly contain disk-full failures; subsequent failed flushes also contaminated fixtures. The overlapping 245-test focused run was affected and is likewise **not a pass**. Raw logs remain under `evidence/combined-ab-pg.log` and `verified-integration-pg.log`.

Independent investigation also found genuine contract/test defects, which were fixed instead of being dismissed as infrastructure noise:

- The new server-owned availability version is now part of the exact response-field assertion, with an aware database-timestamp and client-forgery check.
- Attendance tests now persist the real `cover_released_at` field. A class-level patch no longer changed hydrated rows after that field became real; real persisted-release controls return 409 and create no evidence.
- The optional business-phone field is asserted as an exact nested extension, after which all original serializer fingerprints must still match. The proprietor admin addition stays readonly; the four new recurring tasks have exact identities, queues and schedules pinned.
- A stale hub tag mock now observes the canonical durable alert producer and privacy-safe notice while checking the stored real author and recipient/action destination.
- The leave/counter-offer race now synchronizes before the contended Shift SQL lock. A deliberate worker-before-Shift inversion caused a real PostgreSQL deadlock, proving the corrected test still detects the original problem.
- Concurrent cover tests have one parent-owned patch scope across both real database threads, preventing leaked global mocks. They still require one success, one refusal, exactly one notification and restoration of the canonical adapters.

Focused evidence includes **52/52 PostgreSQL replay/leave/adapter tests**, **51/51 PostgreSQL availability/date/replay tests**, **123/123 pharmacist-hub tests**, **117/117 opportunity/conflict tests**, and the earlier **73/73 integrated private-preference/proprietor/marketplace PostgreSQL tests**. Their precise source anchors, before/after controls and intentional skips are in the area notes. These are not substitutes for the final integrated run or real provider/device acceptance.

## Complete decision inventory and unfinished work

The inventory is complete; implementation and acceptance of every requirement are not.

| Answer rows | Trace |
| --- | --- |
| 001–130 | [ANSWER_TRACE_001_130_20261130.md](ANSWER_TRACE_001_130_20261130.md) |
| 131–260 | [ANSWER_TRACE_131_260_20261130.md](ANSWER_TRACE_131_260_20261130.md) |
| 261–379 | [OWNER_ANSWER_TRACE_261_379_20261130.md](OWNER_ANSWER_TRACE_261_379_20261130.md) |

Each trace states its immutable reference, evidence vocabulary and post-reference corrections. A located test file is not described as an executed pass. Source discrepancies are not automatically treated as new owner decisions: many are already-authorized implementation work. Current bounded corrections include pharmacist-hub reads, past-date availability and confirmed-booking opportunity matching.

### Remaining internal implementation and acceptance criteria

The detailed traces identify, among others: durable private shift drafts; the general forbidden/access-request journey; agreed-terms download/email delivery; payroll spreadsheet export; clock-out notes and some native correction parity; withdrawal reasons, applicant ordering and time filters; unfilled-work reminders; M9 immediate listing/photo publication, pre-acceptance price edits and receiving-manager authority; complete marketplace/rating notification producers; M11 booked-locum communication-calendar scope, daily overview and event/work-note change history; and versioned legal acceptance in M2. These are source findings or unproved criteria as explicitly classified in their rows, not fabricated runtime failures.

The duplicate mobile Pills/rewards menu was identified as an existing approved UI requirement. A bounded follow-up is being investigated separately; this checkpoint does not count it as complete until its source and checks are integrated.

### Genuine decision/configuration boundaries

- GM16-Q06 requires PT/FT payment ahead. The present accepted-offer workflow and later worker/day pricing decisions do not settle how that payment maps to later bookings, failed publication or no hire. The new disclosure does not implement upfront charging.
- The relationship between existing subscriber prices and the newer bulk-day schedule remains unresolved; the existing charged amounts were preserved.
- Mandatory proprietor nomination/contact policy remains unsettled between the original answer and proposed decision 18. The implemented flow is optional.
- Proposed rate-floor decisions marked “My call” or requiring discussion are not converted into confirmed pricing rules.

Separate external/acceptance gates include approved invoice issuer/tax configuration and actual Stripe invoice/PDF/email acceptance; SMS/AHPRA and push/GPS/browser-return behavior; private cloud/legacy attachment storage operations; hosted checks on the published source; strict Windows appearance review; and complete client/persona/accessibility/ten-state and physical device/kiosk acceptance. Existing local browser evidence and synthetic provider tests retain their narrower scope.

## Scope and continuation safeguards

Package A is M1/M2/M3/M4/M9/M10/M14. Package B is M5/M6/M7/M11/M12/M15/M18. **M11 communication-calendar requirements remain in B; only personal two-way calendar integration belongs to M16/C.** M8 cancellation/refunds/disputes and its dependent behavior, M13, M16 and M17 remain C work on HOLD.

Continue on the published candidate and its mapped ancestry after fetching the remote. Preserve this evidence, the original local commits and the publication map. Reproduce actual failures before editing, retain source ownership and current authorization, and keep original serializer/architecture/visual gates intact. Use Light Senior Review during A+B implementation; reserve the Full Senior Package for the final cumulative release candidate. No main merge, deployment, production mutation, real payment or feature-flag activation was performed by this continuation.
