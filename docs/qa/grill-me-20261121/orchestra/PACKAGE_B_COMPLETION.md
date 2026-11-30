# Package B engineering checkpoint — 29 November 2026

## Current status — 30 November 2026

**A+B acceptance remains incomplete. Package C remains on HOLD. No release is claimed.** Read [AB_COMPLETION_CHECKPOINT_20261130.md](AB_COMPLETION_CHECKPOINT_20261130.md) for the verified implementation source, test evidence, published ancestry and remaining gates. This implementation batch is frozen; its publication records and handover are documentation follow-ups.

The candidate branch was advanced without force from `48cffdb` to **`5b7dea5`**, publishing all **57 commits** through local source/documentation snapshot `c930903`, including the **20 recovered unpublished commits**. Independent public Git fetch confirmed identical file trees and zero content differences. The owner explicitly approved this public publication, the detailed handover and reviewed follow-ups. [PUBLICATION_MAP_20261130.json](PUBLICATION_MAP_20261130.json) maps original to published SHAs and preserves the original commit objects; use the published ancestry for new work.

Real isolated worktrees and subagents, local PostgreSQL, browser and client test lanes now exist. Earlier “no local tests/subagents” and connector-only environment statements are historical. A pass on an older source does not establish a pass on the current candidate.

The complete **379-answer inventory** now identifies every answer, its source/evidence and remaining criterion. Internal obligations include the part-time/full-time upfront-payment workflow, subscriber/day-schedule interaction, and unfinished implementation and acceptance criteria in that inventory. These are distinct from provider, hosted-environment and native-device acceptance gates.

Recovered and reviewed finance, workforce, client and shared-contract changes advance Package B. Their scoped implementation and test results do not close every B requirement or the cumulative A regressions.

---

## Historical entries — retained unchanged

All entries below retain their original dates, heads and evidence for provenance. Their “current” or “latest” labels describe those earlier checkpoints; the 30 November notice and linked checkpoint govern current status. Approved business decisions remain authoritative unless explicitly superseded.


## Branch and exact source evidence
- Candidate: [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), `grill/orchestra-package-b-candidate`. Package A ancestor `15eb9431a761e7afede22b40fcf5bbd4f92403a5` (#279); at `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`, 9 commits ahead, zero behind, 34 changed source/workflow files, mergeable draft. No protected merges, deploys, feature flag changes, historical deletion, or production access.
- This is partial implementation, not completion of any of the seven milestones. Test results apply only to their actual tested source; the documentation/targeted workflow commit adds no product acceptance evidence.

| Milestone | Exact commit and delivered scope | Classification |
|---|---|---|
| M5 | `e1c72b9a48a61a479b75a6114e55103c37e52860`, `796e718d6ce68d0a80f34f71f538fb2d466a3153`: canonical open posted occurrence guards; interest and pending payments no longer stop escalation; filled/expired/unpublished/private/moderated and roster guards; partial posted bookings retain escalation; lock and recheck; regressions. | IMPLEMENTED — CI PENDING (slice) |
| M6 | `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: canonical integer-cent fee function and invalid day count rejection; existing M1 worker/day grouping retained, new unit tests. | IMPLEMENTED AND VERIFIED (2 isolated unit tests only); remainder not verified |
| M7 | `ee18baecfa98598ad8103ee6899b3e868782dc74`: frozen posted booking provenance and accepted assignment required for rating eligibility; actual overnight end; staff/unpaid/unknown rejected; public reliability source classifier for M8. | IMPLEMENTED — CI PENDING (slice) |
| M11 | `af7744eccfcdaf404193887b6573ead751fe7849`: cross-midnight/week coverage, unique workers, neighbouring occurrences only for coverage, retained leave assignments and payroll; targeted regression cases. | IMPLEMENTED — CI PENDING (slice) |
| M12 | `888c449acfc7e192bd22b1d0b77fd02ba2a80b8d`, `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: launch anonymous projection and creation, author-only profile lookup, common contact text masking, one live listing gate, explicit 30-day expiry/renewal, additive nullable migration and authorization tests. | IMPLEMENTED — CI PENDING (slice) |
| M15 | `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: common chat email masking for text writes, historical message reads, original body, room previews, identity, attachment filenames, WebSocket typing and message notifications; no destructive history migration. | IMPLEMENTED — CI PENDING (slice) |
| M18 | `9d2675197e6d5b8e3a4a6d4a5bf2b26b4d9f4e2e`: Calendar/Maps require current confirmed booking and same account before external handoff, deny offline/cancelled/changed-date/invalid responses; tests. | IMPLEMENTED — CI PENDING (slice); actual native acceptance required |

## Requirement-by-requirement remaining work
The list below means **NOT IMPLEMENTED or not yet traced/verified in this checkpoint**, not that the existing baseline necessarily has no implementation. Inspect and preserve working baseline behaviour; do not reimplement it. Complete original detailed owner-answer and area-research trace before modifying each remaining requirement.

### M5 Posting and audience
- Award/pharmacist minimum floor, pharmacy-local date/timezone/holiday, private drafts and amendment notices, six-month recurrence, copy history patterns, auto-publication settings: complete trace and implement missing pieces.
- Escalation trigger slice implemented; verify actual scheduler, locking, tiers, notifications for each newly eligible audience, 24h start and 48h unfilled owner notice, public posts, worker availability excluding other confirmed bookings, restricted/public share/sitemap links, B65 and owner/org-admin scope. No regional widening without owner approval.
- Test Vite, Next-owned, Expo parity and all states, including partial and reopened work.

### M6 Fees/invoices/subscriptions
- Decision 14: AUD 30 first day, 50 two days, +20 per later day; one worker per post, two workers separate. Existing M1 canonical checkout groups distinct dates by user in one payment selection. Pure fee contract verified locally; verify independent later checkouts, partial/repeated/reduced-date cases, server-side preview, pricing before posting, trial and remaining quota, idempotency under concurrency. Do not change settled historical amounts or charge twice.
- GST platform tax invoice, worker vs pharmacy invoice, four days after sending reminder, manual reminder with optional note, organisation invoice menu, seven-day subscription grace/warnings, website seat purchase, Pills reserve/consume/return, scope and all clients: trace existing baseline and implement missing pieces.
- Cancellation-payment invoice line without super depends on M8. Keep financial distinctions and canonical cancellation service; no invented duplicate refund flow.

### M7 Ratings/reliability
- Eligibility now needs completed posted occurrence, not unpaid offer, roster flag or mutable membership. Verify frozen amendment/date parsing, historical legacy compatibility, timezone and concurrent rating creation.
- First completed posted shift between a pair only; later asks would-work-again; review visibility, private block, appeal/incident statistics, rating and reliability UI, all personas: outstanding.
- M8 owns actual cancellation/dispute/incident evidence. Public source classifier available at ratings.policy.qualifies_public_reliability; no synthetic reliability incidents or historical rewrite.

### M11 Roster/cover/calendar
- Coverage calculation slice: preserve original assignments/payroll and cross-week coverage; verify real PG regression. The roster flag is not itself proof of internal origin: accepted outside bookings can appear in roster display. Outside cover must preserve posted booking provenance.
- Planning, agreement and contracted-hour limits, day/week views, copy/publish/unpublish, overlap and break rules, publication permission, explicit leave manager disposition, internal staff swaps/coverage versus R06 outside posted cover, offer/time/fee and cancellation boundaries, own-team notifications, client calendar scope and accessibility: complete trace/implementation. M16 device calendar remains separate.

### M12 Talent/availability
- Anonymous listing/owner renew slice: verify public/feed/QR/detail/lookup/create/update/renew, receipt races and exact migration graph; legacy duplicates are not deleted; no implicit renew by editing. Confirm expiry boundary and masked profile/phone/email/link behaviour, search/filter restrictions.
- Add 30-day renewal reminder, one-tap client renewal, clear expiry states; verify owner/admin/manager server roster authority, filters for distance/pay/dates, exclusion of already booked users, independent undated availability two-month confirmation plus seven-day expiry, staff favourites/listing bookmarks, privacy including cached/deep-link/notification routes, Vite/Next/Expo parity and low-risk writer warnings.
- Do not create a second booking engine; use canonical M1.

### M15 Chat/hubs
- Email masking slice committed: test REST, WebSocket payloads, push/notification previews and filenames. Already-persisted notification records are not rewritten. Contact exception for connected Explorer CV requires separate authorized scope; preserve legitimate team communications.
- **Priority security gap**: current DM creation can create an inactive CONTACT membership for arbitrary user; implement own-team/favourite and canonical M1 confirmed booking authorization, not interest/offer, booking chat expires 7 days after last booked occurrence, read-only history, participant verification and server-side checks for every REST/WS mutation, revoked access, suspended registration exception for team, admin-only group creation, report/block/mute, admin moderation, all emoji, quarantine/scan-result and attachment security, hub poster/visibility, three approved Expo fixes and public-hub browser. M14 notification authority remains canonical.
- Existing file validation does not prove malware scan. Do not enable unverified uploads or provision staging infrastructure without authorization.

### M18 Phone-only
- Live Calendar/Maps verification implemented; device proof still required.
- 14-day saved shifts with reliable expiry and logout cleanup, private invitation expiry/logout cleanup, cache ownership and in-flight account switch race guards, approved offline queue for notes/availability/authorized clock-in location, replay/idempotency/feedback, deny offline applications/offers/payments/booking decisions, all 10 UI states. Preserve M2 session and secure-storage contracts.

## Inherited Package A regression work
- `af7744e`: replace truncated JSX regex in useCounterOffers replay regression with AST and missing-guard coverage.
- `b5c1af7`: add B to existing PG triage exact-head workflow.
- `5818d5587532c4aa2b9f3f525a5eab8719dd49bd`: Vite VM fixture missing Event, ManagerWorkerPins, AwaitingBookingReview, TalentOfferDialog and reCAPTCHA mocks, actual root route selection and test-only environment handling. No real auth assertion weakened. Must verify hosted results.
- #279 exact-head seven workflow passes recorded in CI register; Shared Core Consolidation cancelled, and earlier Vite/mobile fixture failures require B-head verification. Native/full gates skipped, not pass. Preserve previous local acceptance obligations.

## Actual tests
- Isolated local Python unit run: source and test files copied verbatim, git hash-object matched checkout_prices.py `372fe9b4bfb2b2be1c6ca3a5cefef6efac2fcd68` and test_locum_fee_schedule.py `ce23894e021e5de5eb2ae011971f89f67265fb82`; `python -m unittest -v billing.test_locum_fee_schedule` 2 tests OK (four valid day cases and six invalid inputs). This is not integrated Django/payment verification.
- Hosted B-head CI pending except security pass at checkpoint; intermediate heads superseded. New exact-head targeted CI steps cover ratings/chat/talent/M5/M6/M11 and native regression. Do not claim pending tests pass.
- No full authenticated local checkout, PostgreSQL/browser/device tests or independent subagents executed in this session. CI and external gates are explicitly outstanding.

**Engineering acceptance:** not complete. Continue Package B on #280, inspect its exact latest run IDs and failures; correct and verify all remaining requirements above. Do not start C until B and outstanding A gates meet the owner definition of done.

## 29 November 2026 — Package B implementation continuation (latest checkpoint)

Source checkpoint [490f177c7593530876111dc0cc42429bbcd65e47](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/490f177c7593530876111dc0cc42429bbcd65e47) on [draft PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280). This supersedes earlier checkpoint statuses, not the approved business decisions. **Engineering implementation is materially advanced but A/B acceptance is not complete. Package C remains on HOLD.** No main merge, deploy, protected ref write, production data mutation or unapproved flag activation.

### Actual new source changes

- `2d6c596a2b717a824eca8aa33c2a7d9357a0708f`: genuine two-parent A/B reconciliation; A `5caa191befb3c66bf08d99a98f4a941d1c735bb2`, original B `c0d75c429d05e985f295b21cdbabcef8cfe3cbba`, common ancestor `15eb9431a761e7afede22b40fcf5bbd4f92403a5`. Exact changed blobs preserved (19 A and 46 B), no overlapping paths. Behavioral dependencies remain under cumulative tests.
- `071e264f2e7d42d84a1b30beff2edf00b0f8828a`: M15 shared server DM policy, live booking and team/favourite eligibility, seven-day closure, REST/WS mutation protection, regression tests.
- `b4847d67c82cb24af4e599fee5799a6f564e8414`: M18 14-day confirmed-shift offline snapshot, logout/purge fencing, tests; five inherited A contract regression corrections (task identity, AHPRA team/public fixture, pharmacy-time cancellation, two canonical notification event/recipient/dedup assertions).
- `aca1167b8d4435ac71685bee98a45d0c0edcfc2f`: M18 private QR invitation server expiry, secure storage, migration/fail-closed cleanup and account fences; M15 shared can_write contract.
- `8744838b9a8f9a24e911428bcbc5f8dbb6af611b`: M15 read-only Vite and Expo UI, scoped permissions and eligible contact discovery.
- `80628819eff29cbc698540ac78a5bb02a81cc152`: shared auth VM fixture and hosted-generated architecture ledger; zero new direct or combined cycles.
- `a3e05301a7e6475ad1d6dac65550d5cc3fc44bc1`: M12 separate two-calendar-month confirmation and seven-day expiry, 30-day renewal, owner-only confirmation, canonical idempotent reminders, additive migration talent/0009; secure purge fallback; tests.
- `9a5e0e952bc30b500ef3b48805c7c5c266c7ba8e`: M12 one-tap renewal/confirmation controls Vite/Next/Expo, scoped async and action states.
- `d3c8573ed3ff5d718a8f72c0f54c8b7267a572b4`: M12 authenticated app/email renewal links, alert action_url preserved with optout, notifications/0007 additive migration, tests; refreshed hosted architecture ledger (115 module, 56 delayed edges, zero direct cycles, 37 combined cyclic edges unchanged).
- `6f8a87ed0ebe19aae3b17d4b312e57e32ee9f248`: M7 private repeat-occurrence would-work-again service, canonical eligibility, no repeat stars overwrite, idempotent responses and aggregate yes/no counts, ratings/0004 additive migration, API tests.
- `490f177c7593530876111dc0cc42429bbcd65e47`: M7 Vite/Expo first-review and repeat feedback dialogs, generation fences, single-flight saves, shared export/types and fixture changes. Direct Next history surface ownership/parity requires confirmation. No real incidents generated.

### Requirement completion matrix — evidence classification

| Milestone | Implemented source slices | Still required for DONE |
|---|---|---|
| M5 | Prior escalation and open occurrence/partial booking implementation | Trace and finish award minimums, pharmacy-local dates/holidays, recurrence/drafts, eligible audiences/availability conflicts, sharing and notices; end-to-end partial/repeated booking and payment coverage. |
| M6 | Prior integer-cent fee schedule and isolated unit cases | Full server previews, repeated/partial payment, trial quotas, GST pharmacy/worker/platform invoice distinctions, reminders, grace periods, seats and Pills ledger; canonical integration and concurrency tests. |
| M7 | Prior completed-posted eligibility/public provenance; repeat feedback data/API, aggregate counts and Vite/Expo dialogs | Private block and review visibility rules; Next ownership/parity and actual UI response tests; exact-head backend/migration/concurrency evidence; review the first-occurrence anchor for deleted/recreated historical assignments. M8 remains separate. |
| M11 | Prior cross-midnight coverage logic and tests | R06 canonical outside cover, contracted hours, leave disposition, swaps/publication, calendar and historical payroll/attendance protection with actual end-to-end acceptance. |
| M12 | Prior anonymous projections/renewal; independent clocks, reminders, owner confirmation, one-tap across three clients, authenticated links | Complete filter, favourites/bookmark, contact privacy and booking-permission trace; native reminder routing, migration/runtime and reminder integration tests. |
| M15 | Prior email privacy; live DM eligibility, closure/read-only history, REST/WS guards, Vite/Expo controls, contact discovery | Admin-only group creation, suspension own-team exception, reporting/block/mute/moderation, full emoji, attachment quarantine/scanning, public hub browser and approved Expo fixes; verify all mutations/revocation paths and Next ownership. |
| M18 | Prior live booking check before Calendar/Maps; 14-day confirmed snapshot expiry, private QR expiry/logout cleanup, account fencing | Separate saved-shift store audit, offline queues/authorized attendance/replay/session races, private invitation surface parity, forbidden offline operations, physical-device acceptance. |

None of the seven entire milestones is signed off. The remaining internal requirements are implementation work, not external-provider blockers. Complete the ten required UI states (empty, loading, error, offline, slow, zero results, permission denied, session expiry, validation, success) on each relevant client and trace all owner decisions, including the full 379-answer corpus, before claiming complete. Existing decision records retained; full corpus trace is unfinished.

### CI evidence (job success is not whole-workflow or release success)

- A head 5caa191b: PG triage 46233159197 passed. Shared Core 46233159154 backend job 141253350490 had 3 failures, 2 errors, 12 skips in 1022 tests; architecture, web and mobile failures also observed. Fixed Recovery and Full Isolated QA task registration failures identified. Corrections committed on B, not A; fresh cumulative runtime proof required.
- Merge head 2d6c596a: Shared Core run 46234513745 passed shared-core, kiosk, boundary, Vite, Next, mobile jobs. Architecture ledger drift failed; remaining backend/PG superseded. Security 46234513729, lint 46234513739, finalization 46234513755, manual E2E 46234513715 and smoke 46234513763 passed at that head.
- 80628819: [46235629796](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46235629796) shared-core 141260982416, boundary 141260982457, architecture 141260982534, mobile 141261141003, Vite 141261141010, Next 141261141015 passed. Backend/PG/kiosk cancelled; aggregate release-gate not passed.
- 9a5e0e95: [46235930753](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46235930753) shared-core, boundary, Next passed; architecture failed due ledger drift, corrected d3c8573e from actual hosted scanner output. Remaining canceled jobs not passes.
- d3c8573e exact-head [46236118608](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118608): shared-core 141262494866, architecture 141262495016, boundary 141262495120, Vite 141262632045 and Next 141262632118 passed when inspected. Security [46236118598](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118598) and lint [46236118555](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236118555) passed. Backend, PG, mobile, serializer, finalization, browser E2E and kiosk still pending/running at inspection; subsequent source changes supersede that head. Full/native/recovery workflows intentionally skipped on B, not passes.

Latest source head run discovery at checkpoint (refresh independently):
- Frontend Static and Mobile Lint: [46236435312](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435312) — in_progress
- Grill M1 PostgreSQL Triage: [46236435307](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435307) — pending
- Backend Finalization Contracts: [46236435392](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435392) — in_progress
- Full Isolated QA: [46236435321](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435321) — skipped
- Architecture Mainline Native Full QA: [46236435364](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435364) — skipped
- Fixed Candidate Recovery Acceptance: [46236435354](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435354) — skipped
- Public Repository Security: [46236435371](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435371) — success
- Frontend E2E Manual Verification: [46236435309](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435309) — in_progress
- Serializer Decomposition Contracts: [46236435306](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435306) — in_progress
- E2E Runner Smoke: [46236435313](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435313) — in_progress
- Shared Core Consolidation: [46236435395](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46236435395) — in_progress

No exact-head final cumulative pass or release acceptance. Do not transfer earlier passes onto new M7 code or the later docs-only commit. Avoid cancelling more CI unnecessarily; use targeted tests while developing, Full Senior Package only on the final cumulative C candidate.


## 29 November 2026 — cumulative M15 checkpoint (supersedes earlier M15 status)

Source: [`38a7e6bc9563b89e5ab93c0776501aebfb45b9ca`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/38a7e6bc9563b89e5ab93c0776501aebfb45b9ca), draft [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), stacked on unchanged A head `5caa191befb3c66bf08d99a98f4a941d1c735bb2`. The branch was verified at this source head before the documentation update; fast-forward only. **A+B is not accepted; C remains on HOLD.**

### Implemented source history (not yet accepted)

| Commit | Change |
|---|---|
| 109ef976, 3e0551be | Amendment notifications; PG test isolation and kiosk coverage |
| 7bbf5e17, bdbd9e45, bab2d388 | Scoped groups, edit/deletion/participants, revocation regression fixture |
| 70770e96, 71757c66, 04269b6a | Admin moderation, server room permissions, unread/pin/notification corrections |
| 6e3b0fe9, 4463a912, 610fd438 | Current authorized contact discovery and privacy; full Unicode reaction migration and clients |
| 5da24e43, 3ed72d48 | Private mute backend and Vite/Expo controls; search-session regression harness |
| b13d664b | Remove legacy duplicate delivery and mute bypass |
| 1db82616 | Versioned complete reaction snapshots, retry-safe PUT, legacy toggle compatibility |
| 64b31868 | GM20-Q14 suspended worker own-team communication policy and tests |
| 06bda8bc | GM20-Q06 private message/user report, durable deduplicated intake, admin resolution audit and tests |
| 504b8e49 | Shared report service and Vite/Expo report dialogs |
| 2ba60763 | Private actor-scoped block/list/unblock; two-way DM write restriction; shared teams unaffected; pair-row locking and tests |
| 38a7e6bc | Shared block API contracts, Vite/Expo confirmation and unblock controls, direct conversation exit/cache removal, serialized unblock |

All seven source commits after 3ed72d48 were advanced together; verified comparison ahead 7, behind 0. Forward migrations include the reaction revision and chat/0008 report and chat/0009 block models; run actual migration drift and both database targets. No local execution or new-head pass is claimed.
### Remaining M15 work and acceptance

- Attachment quarantine, genuine scanner integration, private authenticated storage, fail-closed release, lifecycle, malicious-file and timeout cases, and client processing/rejection states are unfinished. No scanner is simulated as genuine.
- Broader hub posting eligibility, GM20-Q18 tag email opt-out/preferences, public hub browser/Next routing and Expo parity remain unfinished. Prior tag-email tool operation was blocked; no implementation is claimed.
- Verify own-team suspension exceptions, report access/denial, administrator resolution, repeated/block/unblock races, history preservation, shared-team visibility, blocked direct-room deep links, privacy of both sides, revocation and cross-account stale requests on actual clients. Participant reporting currently starts from an existing participant message; empty-conversation entry and read-only Vite participant reporting remain incomplete. Named moderation owner review/notification and user-journey acceptance remain unverified.
- Review runtime dependency audit and four Vite visual mismatches, then re-run exact-head checks; no authenticated local checkout/native device/scanner or provider acceptance performed. Other A+B milestone obligations remain open. Do not start C, merge main, deploy or use live data/flags.


## 29 November 2026 — next M15 source batch (supersedes earlier implementation-gap descriptions)

Candidate source head: `8e023112fce9ad1ed2ea9dde46f4aa77b95fb881`, draft PR #280 on `grill/orchestra-package-b-candidate`; prior head `bae1b390cfc0f5433506ca4a659802ba0319de08`; Package A remains unchanged. Eight source commits prepared, compared ahead 8 / behind 0. No acceptance, merge, deployment, production migration, flag activation, or Package C start.

- `ac755709`: actual ClamAV INSTREAM integration, fail-closed scanning before publication, private chat storage and migration 0010; no fake scanner in runtime.
- `5a55aeca`: scanner protocol, batch rejection, cleanup, and client processing/rejection coverage; genuine scanner acceptance is opt-in, not run here.
- `94942d66`: guarded legacy attachment inventory/migration, operations instructions, live EICAR acceptance test, and Vite cached-activation regression VM missing chatDomain fix.
- `1a7fc535`: verified-profile wider-hub creation/editing gate (GM20-Q16); team scopes and email-verified reactions/votes/reports remain independent.
- `8ecdbf50`: GM20-Q18 tag-email-only preference on web/native, existing in-app alerts retained; enqueue after commit, delivery-time opt-out, access, recipient, and tag recheck. Generic email instead of private post body.
- `496dbfb1`: wider hub/post/article server capabilities and Next composers; backend is authoritative. Vite internal hub capability consumption needs end-to-end verification.
- `821f4d60`: nine runtime dependency pin changes based on previous hosted audit; installation, compatibility and advisory rescans required. Twisted CVE-2026-106454 had no reported fix. Do not waive this gate.
- `8e023112`: GM20-Q19 browser handoff for public community on mobile Explore, direct links and platform hub selection. Internal pharmacy/org/team hubs stay native. Native public hub source retained for post-Grill delivery; path safety and retained behavior regression tests added/updated.

Remaining: new-head CI/migration drift/concurrency/security/visual review; genuine scanner and private Azure/legacy storage provider configuration and isolated validation per CHAT_ATTACHMENT_OPERATIONS.md; verify rejected/migrated files, cleanup retries and provider error behavior; full auth and UI journeys including report entry without existing message, read-only Vite reporting, named moderation ownership, cross-account and stale-session cases; Vite/Next/native parity, physical browser launch and session continuity; complete other A+B milestones, full 379-answer trace and release gates. The configured scanner is required for attachment uploads, otherwise they fail closed. No historical data has been changed. Decisions not explicitly specified: bounded scan batch 10 files / 45 MiB / 20 seconds by default, explicit inventory/apply legacy migration, generic tag email without post body, browser sign-in independent of app tokens, default tag email enabled (existing behavior). These require review where appropriate.

Prior head `bae1b390cfc0f5433506ca4a659802ba0319de08` (not the new source): [Shared Core 46269452490](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452490): architecture, shared-core, kiosk, boundary, Next and mobile passed; Vite failed at job 141367109602, ReferenceError chatDomain not defined in cached-activation test harness, addressed in 94942d66. Backend 141366917068 and PG concurrency 141366916958 in progress at inspection. [Serializer 46269452378](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452378) PostgreSQL and SQLite both passed. [Finalization 46269452374](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452374) both database jobs passed. [Manual E2E 46269452528](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452528) wiring, snapshot capture, Playwright and Vite-to-Next passed; appearance job 141366911673 failed. Do not replace visual baselines without inspection and approval. [Runtime audit 46269452472](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46269452472) failed, 66 entries across nine dependencies; candidate upgrades committed separately. M1 PG triage 46269452575 still running. None of these results demonstrates acceptance of the new commits. No local test execution or native device acceptance in this session.
