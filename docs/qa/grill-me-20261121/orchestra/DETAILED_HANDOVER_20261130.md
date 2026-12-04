> **Current recovery continuation — 1 December 2026:** [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md) records the recovered implementation, subsequent corrections, exact-source evidence and remaining acceptance. The six owner policies are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier status and HOLD entries below describe their historical checkpoints.

> Historical checkpoint: see [Continuation checkpoint 05](CONTINUATION_CHECKPOINT_05_20261130.md) and [owner-answer delta](OWNER_TRACE_DELTA_20261130.md) for the current integration and remaining work. The original evidence below is retained.

# Detailed Package A+B engineering handover — 30 November 2026

## 1. Current candidate and publication state

The reviewed cumulative application source is frozen at **`6e4bdd2581a2812fdd20e9f85073516122e51ee2`**, including the single native Pills-menu correction. The final source/documentation snapshot supplied for publication is **`c930903f0be34df64ccc658ecda9c39431885234`**: **57 local commits** above the previously published `48cffdb0693f4f501e44cb34ea1d85dfc9234d6b`. This includes the original **20 previously unpublished commits**, the reviewed corrections, all 379 owner-answer traces and the final verification manifest. Original worktrees and incomplete work were preserved while isolated lanes completed and integrated the changes.

**The complete source snapshot was published successfully** to public repository `chemisttasker11-ezy/ChemistTasker-Ezy1`, branch `grill/orchestra-package-b-candidate`, as **`5b7dea5b2872f20e19b8a8d30ae33caeb1048117`**. A non-force update with expected previous head `48cffdb0693f4f501e44cb34ea1d85dfc9234d6b` succeeded. Subsequent GitHub reads confirmed both the branch and [draft PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280) at that head; the PR remains open and draft against `grill/orchestra-package-a-candidate`. The published tree is exactly **`e72d00dc26e99fe1875d37164077a09725969a3a`**, equal to local `c930903`, with **449 changed paths** from the prior remote head.

All **57** reconstructed commits passed exact tree-hash comparison. [PUBLICATION_MAP_20261130.json](PUBLICATION_MAP_20261130.json) records every original-to-published commit mapping and preserves the original commit objects. [PUBLICATION_MANIFEST_20261130.json](PUBLICATION_MANIFEST_20261130.json) records the precise published snapshot, changed blob/mode identities, successful ref update and publication timestamp. These documents and this handover follow the mapped source chain as documentation; the 57-entry source map deliberately does not attempt to contain its own future commit hash.

| Evidence anchor | Original local commit | Published equivalent |
| --- | --- | --- |
| Full frontend checks before the Pills delta | `40694688bce42a67a32db0b40791768c40562fa4` | `aeff025f51f91316b802b31f7b92ce117eb18a5a` |
| Final broad PostgreSQL source | `b092fce4670d992025fb4e11054093a5adbef8c4` | `01569ba022076ab74a5fdbb5ba0e881f90e2e939` |
| Frozen application including reviewed Pills correction | `6e4bdd2581a2812fdd20e9f85073516122e51ee2` | `bdfce3e40bc314e0613a544e1399583533fef9f7` |
| Final source and verification documents | `c930903f0be34df64ccc658ecda9c39431885234` | `5b7dea5b2872f20e19b8a8d30ae33caeb1048117` |

Earlier automatic-review rejections are historical: the broader push instructions were not accepted as sufficiently explicit authorization for this public repository and full payload. The user then approved the named public repository, branch, code, documentation, handover and reviewed follow-ups through the approval UI, and publication succeeded. Two synthetic PDF blobs had already been uploaded before the earlier block; no tree, commit or branch ref advanced during the rejected attempts. The approved replay recovered two stalled large tree calls from its durable journal, reused verified immutable blobs and completed with bounded requests. No history was discarded or force-pushed.

The completed broad PostgreSQL run used immutable backend snapshot **`b092fce4670d992025fb4e11054093a5adbef8c4`**. The later backend change, `087b87d`, removes one final blank line from each of four proprietor/SMS files; their Python syntax trees are identical. Migration drift was checked at `a4e1a25`, whose backend tree equals the tested snapshot. The current client trees exactly match tested Pills-lane commit **`3aed2c2ccf58d5cf21dbcad9afa7f8f3a1a6ad75`**. Shared-core and web remain identical to `4069468`; the mobile comparison to `4069468` is historical because the reviewed Pills follow-up changes four mobile files. These are precise evidence-reuse bounds, not an assertion that every current surface was tested by one run.

The authoritative final source, test head, publication result and acceptance statement belong in [AB_COMPLETION_CHECKPOINT_20261130.md](AB_COMPLETION_CHECKPOINT_20261130.md). This handover explains implementation and continuation. A+B acceptance remains incomplete; Package C remains on HOLD. Source publication is not a main-branch merge, deployment, provider activation or release approval.

## 2. Implemented work and boundaries

### Booking authority, private preferences and retained workforce history

Private pharmacy preferences now affect future outside-work discovery and admission through `backend/ratings/private_blocks.py` and the existing shift authority. The preference and its reason stay private. Current bookings and accepted work retain access, and the approved own-team permanent-work distinction remains. Owner accounts with the explicit pharmacist persona can participate as workers; the received-offers path now recognizes that actual participant authority. Web/native controls reject late responses after a session or pharmacy change.

Booking and receipt paths preserve the reviewed Shift-before-worker lock order. A later regression test deliberately restored the former worker-first order and observed a real PostgreSQL deadlock, proving that the corrected race test still detects the inversion. This was a temporary negative-control mutation, restored before verification.

Leave approval now requires an explicit staffing choice in `backend/workforce/leave_staffing.py`. Exact approved windows are removed from current staffing while the original assignment, rate and accepted terms remain historical evidence. `backend/workforce/roster/cover_vacancies.py` and the canonical roster-cover path reuse the appropriate shift/slot and normal outside booking/payment authority. Released history neither occupies future availability nor restores a privately blocked new opportunity. Historical detail remains owner-scoped even after membership removal. See [M4_PRIVATE_BLOCK_COVER_INTEGRATION_20261130.md](M4_PRIVATE_BLOCK_COVER_INTEGRATION_20261130.md).

### Discovery, availability and queued opportunities

`backend/talent/discovery.py` applies location, date and other supported filters before pagination; saved professionals remain private to the saving account. The clients exercise the real server feed hooks. `backend/shifts/talent_availability.py` supplies a bounded confirmed-assignment projection, respecting frozen accepted occurrences, overnight work, time zones, adjacency and released-cover history. Discovery receives eligible IDs, not another worker's booking details. Pending interest does not become confirmed occupancy. See [M12_CONFIRMED_AVAILABILITY_20261130.md](M12_CONFIRMED_AVAILABILITY_20261130.md).

The same projection now excludes confirmed conflicts from recommendations, newly queued availability announcements and delivery of older queued matches. The existing email worker rechecks current account, address, pharmacy, audience, private preference, consent, travel, privacy and genuinely open matching occurrences before SMTP. Withdrawn, filled, expired or newly ineligible opportunities are suppressed; mandatory notices for existing bookings retain their separate delivery policy. No second notification engine was added. [QUEUED_OPPORTUNITY_DELIVERY_20261130.md](QUEUED_OPPORTUNITY_DELIVERY_20261130.md) records the private-block, stale-open-work and confirmed-conflict failures reproduced before correction.

GM-19-Q10 past-date validation now rejects new or moved backdated availability through the canonical serializer. Today/future dates and owner maintenance/deletion of historical rows remain supported. Offline date conflicts retain their existing 409 code, and saved receipts still replay after time passes. The exact API projection includes the intentional, server-owned `updated_at` version. Positive ordering/range fixtures now use actual relative future dates; explicit negative cases prove the past-date rule. See [M12_AVAILABILITY_PAST_DATE_20261130.md](M12_AVAILABILITY_PAST_DATE_20261130.md).

### Finance: recovery, invoices and actual fee disclosure

Seven-day renewal grace is persisted per verified provider invoice and separately for base and additional-seat subscriptions. Retries cannot restart the deadline. Read-time entitlement checks enforce expiry even before the scheduled worker runs; invoice-paid recovery and expiry serialize under the same account authority. Initial unpaid purchases and intentional cancellation do not acquire an invented grace period. Queued renewal notices recheck the current plan, recipient and billing authority. Organization fallback entitlements do not expose an owner's private renewal invoice. [M6_SUBSCRIPTION_GRACE_20261130.md](M6_SUBSCRIPTION_GRACE_20261130.md) explains the state transitions.

Cancellation uses a durable request, current provider dates and explicit web/native confirmation. Base and addon periods can differ. Unknown responses remain pending and reconcile safely; the UI never equates submission with completion. `billing.tasks.retry_subscription_cancellations` runs every **300 seconds** and rechecks actor authority and provider identity. [M6_SUBSCRIPTION_CANCELLATION_20261130.md](M6_SUBSCRIPTION_CANCELLATION_20261130.md) records the provider contract and race evidence.

`backend/billing/platform_invoices.py` adds verified inclusive-GST invoice requests to existing payment records without changing quoted cents. `BILLING_PLATFORM_INVOICE_CONFIG` defaults to `{}`: a new charged checkout fails closed until the actual legal issuer, ABN, provider account/tax IDs, inclusive rate, fixed prices and automatic-email configuration are approved and verified. Existing paid settlement and recovery do not depend on current configuration. Invoice events bind to the exact frozen checkout, customer, amount, currency and issuer; reordered events remain recoverable. Worker service invoices and contractor payment remain separate.

`SubscriptionPurchase` persists the actor, component, method, customer, previous plan and exact request before a recurring obligation is created. Stable keys and provider reconciliation recover lost responses without opening another plan. Independent review reproduced and then cleared four defects: cancellation winning the purchase lock gap, an open addon surviving whole-plan cancellation, a stale-local seat no-op ignoring provider quantity, and an old checkout event replacing a newer plan. Paid historical events cannot rewrite current entitlement, and a late addon obligation is retained without resurrecting a cancelled base. Detailed contracts and evidence are in [M6_PLATFORM_INVOICE_20261130.md](M6_PLATFORM_INVOICE_20261130.md).

Before checkout, web and Expo show the actual server fee; accepted cents are compared again under the shift lock. Changed prices require a fresh review, including explicit no-fee confirmation. A separate read-only posting preview describes the current schedule, trial allowance and pricing unit before submission. It deduplicates selected dates and states that the final total depends on accepted work; it does not reserve allowance or alter payment timing. The approved six-month posting window uses the pharmacy's local date across supported clients. See [M6_PREPOST_FEE_DISCLOSURE_20261130.md](M6_PREPOST_FEE_DISCLOSURE_20261130.md) and [M5_POSTING_WINDOW_20261130.md](M5_POSTING_WINDOW_20261130.md).

Worker invoice reminders use the existing invoice/delivery authority: automatic four-day reminders and explicitly confirmed manual reminders preserve idempotency, pending/uncertain single-flight protection, existing API throttling and session isolation. This does not claim a new dedicated reminder rate limiter. Manual invoice lines and nullable provenance survive partial serializer updates. See [M6_REMINDERS_RUNTIME_20261130.md](M6_REMINDERS_RUNTIME_20261130.md).

### Pharmacy identity and professional hub access

Optional proprietor nomination/confirmation is connected across web and native pharmacy setup/detail. `backend/organizations/proprietors.py` retains current permission checks, hashed codes, persistent failed-attempt counts, serialized resend/verification, and replacement-request fencing. A queued AHPRA result cannot overwrite a newer nomination. Client denial removes private controls; stale sessions and offline writes are refused. Existing pharmacy creation still works without nomination or a provider call. The mandatory proprietor/business-contact policy conflict remains explicit; implementation has not silently made optional nomination compulsory. See [M3_PROPRIETOR_CONTINUATION_20261130.md](M3_PROPRIETOR_CONTINUATION_20261130.md).

Public-community denials no longer eagerly import onboarding dependencies during startup. The test harness now loads the genuine application registry instead of a partial identity graph. Professional pharmacist-hub reads additionally require recorded verification, a valid normalized registration number and no overriding current adverse/review state. Lists, details, polls and comments agree with navigation capability. Private pharmacy/group/organization permissions and fuller publishing requirements remain separate. Blank or malformed numbers with an old true flag are refused. See [M2_M15_PHARMACIST_HUB_ACCESS_20261130.md](M2_M15_PHARMACIST_HUB_ACCESS_20261130.md).

### Offline mobile evidence, alerts and held marketplace entry

The encrypted phone queue is bounded to **14 days** and account scope. Its allowlist covers availability changes, private shift notes and optional arrival evidence for eligible confirmed locums. Booking, payment and payroll mutations cannot enter it. Immutable request keys survive unknown outcomes; server receipts prevent duplicate writes, current versions prevent stale overwrites, and conflicts retain the draft for review. Sign-out purges all account scopes. Private responses, including errors, disable caching.

Arrival eligibility follows the actual booking finalizer and accepted engagement provenance; a source-less internal assignment does not gain the locum feature. Notification inbox/push actions use persisted authenticated destinations, current session generation and organization membership authority. Pills-return notices remain mandatory in-app only; an old queued email cannot bypass that channel decision. [INTEGRATION_RECOVERY_20261130.md](INTEGRATION_RECOVERY_20261130.md) links the connected runtime journeys. Ethical marketplace intake and mobile entry remain disabled pending the separately approved release; no Package C business rule was activated.

The reviewed GM-16-OD-11 follow-up now gives owner and organization workspaces one **Pills** menu entry. The existing wallet page exposes **Referral code & rewards** through the unchanged rewards route, preserving the unique referral-code function, balance/history, pharmacy context and old aliases. Both duplicate-menu assertions failed before correction; 66 component/navigation and related client checks, the shared build and full mobile TypeScript passed afterward. Lane commit `3aed2c2` is integrated as `6e4bdd2`. See [M6_PILLS_NAVIGATION_20261130.md](M6_PILLS_NAVIGATION_20261130.md); this is not physical-device appearance acceptance.

### Chat, storage and runtime/CI

Chat uploads use private storage and authenticated current-participant reads. Both writers require a complete clean ClamAV result before publication; absent configuration, timeout, malformed response, infection or unsupported input fails the batch. Existing per-file limits remain, with bounded batch/archive expansion. Durable deletion intents survive committed message removal and retry every five minutes; referenced files are retained. Moderation intake, private tag delivery and empty-room report access are connected. Local genuine scanner checks covered clean, EICAR and encrypted-PDF cases. Deployment storage privacy, legacy URL removal and live scanner operations remain separately gated by [CHAT_ATTACHMENT_OPERATIONS.md](CHAT_ATTACHMENT_OPERATIONS.md).

Chat header keys and the JavaScript/CSS breakpoint now agree. Actual browser regressions cover readable titles and reachable controls at 320–1440px, including the formerly broken 768px boundary. Frontend workflows select immutable candidate SHAs while retaining the independent approved-main visual reference and strict Windows difference gate.

Backend runtime recovery resolved the incompatible dependency pin set, retained advisory fixes, pinned the resolved application dependencies and separated audit tooling from application installation. Failed installation metadata is labelled as requested pins, never a successful audit. Real startup and PDF contracts ran locally; both hosted container runtime jobs subsequently passed on the published source head. API inventory, package boundaries, import/cycle ledgers, typechecks and client contracts were reconciled without relaxing their baselines. See [BACKEND_RUNTIME_RECOVERY_20261130.md](BACKEND_RUNTIME_RECOVERY_20261130.md) and [CI_CONTINUATION_20261130.md](CI_CONTINUATION_20261130.md).

## 3. Evidence ledger and limits

Counts overlap and must **not** be added into a grand total. Earlier passes apply to their recorded source and scope.

The [published source-head checks](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/5b7dea5b2872f20e19b8a8d30ae33caeb1048117/checks) at **16:55:42 UTC on 29 November 2026** showed **11 passed, 16 running and four label-gated skips**, with no failures observed. Both runtime container jobs and the resolved dependency audit had passed. This is a timestamped observation of source `5b7dea5b`, not the final result of the running jobs. CI for the subsequent documentation commits may supersede that observation; neither this partial snapshot nor documentation publication establishes full A+B release acceptance.

[VERIFICATION_MANIFEST_20261130.json](VERIFICATION_MANIFEST_20261130.json) records **19 verification groups/checks**, **53 SHA-256-bound artifacts**, exact commands/source anchors, failed-attempt history, all 379 source IDs, and the frontend-tree/Python-AST equivalence bounds. Missing npm-script attempts and the initial stale shared-package typecheck remain explicit failures followed by the correct successful reruns.

| Source/scope | Observed evidence |
| --- | --- |
| Final broad backend run, immutable `b092fce` | **Passed: 2,707 run, 2,677 passed, 30 skipped, zero failures/errors, 961.359 seconds.** Runner and both schema exports exited 0; opening/closing source markers agree. `/workspace/scratch/54e19c3ff692/evidence/final-combined-ab-pg.log`. |
| Earlier broad `3a9a9b3` run | **Failed:** 2,634 tests, 11 failures, 84 errors, 30 skips. Inode exhaustion and genuine stale contracts were mixed; `evidence/combined-ab-pg.log` is not pass evidence. |
| Recorded full client checks at `4069468`, before the Pills follow-up | Shared **621** in 78 files, Vite **299**, mobile **819**, Next **37** passed. Exact evidence: `evidence/verified-shared-tests.log`, `evidence/recovered-web-vite/results.json`, `evidence/recovered-mobile/results.json`, `evidence/recovered-web-next/results.json`. Current shared/web trees are identical; current mobile has the separately checked Pills delta. |
| Types and production builds | Web, native, kiosk and Next typechecks and Vite/Next builds passed. `evidence/verified-types-results.json` and `evidence/recovered-build-results.json` retain the exact commands, including the two missing npm-script failures and subsequent correct compiler passes. |
| Reviewed Pills follow-up at `3aed2c2`, integrated as `6e4bdd2` | **66/66 passed**, no skips; shared build and full mobile TypeScript passed. `pills-navigation-evidence/{after,typecheck,shared-build}.log`. All current client trees equal this checked lane. |
| Actual browser lane | Chat **15 passed**; Next **22 passed, one intentional Vite-only skip**; Vite→Next **one passed**. `lanes/ci/evidence-ci/{chat-after,next-browser-final,next-cross-origin-final}.log`; local Chromium, not physical devices or Windows visual acceptance. |
| Finance lanes | PostgreSQL **170 passed**, then **65 current-source review contracts passed**; unchanged independent four-repro suite passed. `finance-evidence/finance-postgres-final.log`, `finance-review-fixes-postgres-final.log`, and `workforce-evidence/finance-independent-neutral-import-after.log`. |
| Availability date correction | SQLite **49**, PostgreSQL **51**, native/session contracts **74**, all passed without skips. `availability-evidence/{date-after,date-postgres,client-contracts}.log`. |
| Professional hub final correction | **123 passed**, no skips; `workforce-evidence/pharmacist-hub-number-final.log`. |
| Replay race/harness correction | **52 PostgreSQL tests passed**, no skips; actual old-lock deadlock negative control retained. `lanes/pg-replay/evidence-pg/{verified,legacy-lock-witness,legacy-lock-witness-server}.log`. |
| Genuine scanner/local attachment runtime | **Seven scanner tests** and **28 PostgreSQL attachment/moderation/tag tests** passed; deployment configuration remains unaccepted. |

The broad run's 30 explicit skips comprise **29 “Use the isolated finance contract settings.”** cases and **one “No real clamd configured for acceptance”** case. Earlier isolated finance and genuine-scanner results retain their own source anchors; they are not converted into passes in this broad run.

The PostgreSQL replay recovery moved a barrier to the actual contended-lock boundary and corrected overlapping thread-global mock lifetimes. It did not replace locks with stubs. The local server checkpoints every 30 seconds with bounded WAL; fsync and synchronous commit remain enabled. No operating-system durability relaxation was used. [PG_REPLAY_TEST_RECOVERY_20261130.md](PG_REPLAY_TEST_RECOVERY_20261130.md) preserves failures, negative control and final commands.

## 4. Remaining requirements: internal work versus acceptance

All **379 answer rows** are traced in `ANSWER_TRACE_001_130_20261130.md`, `ANSWER_TRACE_131_260_20261130.md` and `OWNER_ANSWER_TRACE_261_379_20261130.md`. [OWNER_ANSWER_COVERAGE_20261130.json](OWNER_ANSWER_COVERAGE_20261130.json) verifies every original ordinal and exact ID, with no omissions or duplicated ordinals, and hashes the current traces. Each row records implementation/evidence and a remaining criterion; coverage does not mean all-green acceptance. The first trace's post-reference addendum supersedes row 126's historical missing-menu finding with the reviewed Pills correction. Other historical classifications retain their stated source bounds.

Internal A+B work still includes:

- Resolving PT/FT upfront payment against accepted-work charging, and defining subscriber interaction with the newer per-worker/day schedule. Existing cents and timing are preserved; provider configuration cannot answer these product questions.
- Resolving mandatory proprietor/business-contact policy; closing attendance clock-out notes, paid/unpaid planned-break semantics, native rostered-time parity, payroll spreadsheet download and agreed-terms PDF/email where the trace records missing behavior.
- Private drafts, pharmacy-specific unavailability, later-ineligible talent visibility, employment/leave policy details, and the traced M9 immediate-publication/transfer behavior.
- M11 communication-calendar working-day access, daily overview and audit; M2 versioned legal agreements; M14 business producers and settings journeys not proved by the generic delivery framework.

External/environment acceptance separately requires completion of the applicable hosted CI on the final published SHA, strict Windows visual review, real configured issuer/PDF/email acceptance, SMS/AHPRA and push/GPS/native-browser journeys, physical devices, and private storage/scanner/legacy-object operations. The two runtime container jobs already passed at the source head as recorded above; later required gates retain their own source bounds. Synthetic tests do not satisfy provider/device checks.

**M8, M13, M16 and M17 remain Package C HOLD.** Do not add cancellation/no-show adjudication, broader marketplace/commercial rules, personal two-way calendar synchronization or release operations merely to make a trace green. Do not merge main or deploy from this handover.

## 5. Concrete continuation

Start with the final completion checkpoint and publication manifest. **Continue from the published mapped branch**, preserving the original local source branches. The Git-data API regenerated commit metadata, so original local commit IDs in the area notes are not automatically present in a fresh clone even though every source tree is identical. Translate the 57 source-chain IDs through `PUBLICATION_MAP_20261130.json`; independent lane IDs remain evidence provenance and are not all separate published ancestors. Never force-push the original local ancestry over the published mapped history.

For example, create a fresh continuation worktree from the current published branch:

```sh
git fetch origin grill/orchestra-package-b-candidate
git worktree add -b orchestra/ab-next ../chemisttasker-ab-next \
  origin/grill/orchestra-package-b-candidate
```

Confirm the checked-out SHA before testing. Keep a running Django process on an immutable source snapshot; an earlier source change during startup produced invalid mixed-version evidence.

The map also stores all 57 complete original commit objects as base64, including the original author, committer, dates, messages and parent order. Each object's Git SHA-1 was independently checked. If exact original evidence IDs are needed locally, the following optional command restores objects only; it creates no branch, changes no checkout and updates no remote ref:

```sh
python - <<'PY'
import base64
import hashlib
import json
import subprocess
from pathlib import Path

path = Path('docs/qa/grill-me-20261121/orchestra/PUBLICATION_MAP_20261130.json')
rows = json.loads(path.read_text())['mapping']
for row in rows:
    raw = base64.b64decode(row['original_commit_object_base64'], validate=True)
    calculated = hashlib.sha1(b'commit ' + str(len(raw)).encode() + b'\0' + raw).hexdigest()
    assert calculated == row['local_sha']
    restored = subprocess.check_output(
        ['git', 'hash-object', '-t', 'commit', '-w', '--stdin'], input=raw
    ).decode().strip()
    assert restored == row['local_sha']
print(f'Restored {len(rows)} original commit objects; refs unchanged.')
PY
```

From the candidate repository root, these existing commands reproduce the relevant guards and frontend workflow subjects:

```sh
git rev-parse HEAD
python scripts/module_import_graph.py --check --check-all-cycles --check-baseline
python scripts/runtime_cycle_ledger.py --check
node scripts/inventory-client-api-boundaries.mjs --strict
npm --prefix shared-core run build
npm --prefix shared-core run test:ci
python /workspace/scratch/54e19c3ff692/evidence/client_gate_runner.py web-vite
python /workspace/scratch/54e19c3ff692/evidence/client_gate_runner.py mobile
```

The helper reads actual `node --test` commands from `.github/workflows/shared_core_consolidation_ci.yml`, records the source SHA, and checks it has not changed. The workflow remains the full build/typecheck/Next command authority; running the helper alone does not run every gate. Absolute `/workspace/scratch` commands identify preserved local evidence helpers, not files guaranteed in a fresh GitHub clone. A fresh environment should use the repository workflows and the exact commands/source bounds in the verification manifest.

For a focused local PostgreSQL continuation with the recovered interpreter:

```sh
/workspace/scratch/ed2fe70a2894/lanes/backend-runtime/bin/python \
  /workspace/scratch/54e19c3ff692/evidence/run_pg.py test \
  ratings.test_private_blocks ratings.test_private_block_cover \
  shifts.test_owner_worker_offers shifts.test_opportunity_delivery \
  shifts.test_submission_replay_postgres \
  talent.test_availability_date_validation talent.test_offline_availability \
  attendance.test_offline_evidence_postgres \
  pharmacy_hub.test_professional_hub_scope \
  --verbosity=2 --noinput --keepdb
```

This starts an isolated PostgreSQL 17.12 child process with synthetic settings. Use a lane-owned `ORCHESTRA_PG_ROOT` for reuse; optional `ORCHESTRA_PG_SEED_DIR` accepts the preserved schema-only and migration-record dumps. Never point it at another active lane's data directory or a real environment. The focused command is diagnostic coverage, not a replacement for the final cumulative run or hosted PostgreSQL 16 gate.

Review each remaining internal requirement against its exact owner answer and revised decision before implementation. Preserve existing ledgers, accepted terms, replay keys, role/session fences and negative tests. Record new failures before corrections where practical, add actual scope-specific evidence, then integrate a coherent commit. Hosted CI must be observed at the actual published SHA: label-gated jobs can skip, the shared-core release-gate covers only its nine prerequisites, and captured screenshots do not approve a visual baseline. Later reviewed follow-ups and any eventual acceptance decision need their own immutable evidence.
