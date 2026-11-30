# M13 isolated Package C implementation — 30 November 2026

This is a development checkpoint, not final Package C or cumulative acceptance. The current owner explicitly permits isolated Package C development while A+B continues. No A/B branch, production database or historical Explorer administrator row was modified.

## Completed slices

| Requirement | Source and behavior | Targeted evidence |
| --- | --- | --- |
| GM-24-Q30 | `talent.post_views` stores one authenticated person/post/local-day receipt with a database uniqueness constraint. Receipt and counter commit together. Existing count is preserved. | `ed0a17e05e127e7948d65c3d5f3d75f1cc180117`: 33 PostgreSQL tests passed, including four simultaneous view requests, interrupted transaction, local midnight/DST and current visibility. |
| GM-24-Q23 | Sitemap emits the real token-based public shift URL. Hidden, dedicated, internal and audience-limited rows cannot enter the sitemap. Current shared-link API remains authoritative. | Same exact-head cohort resolves an emitted URL through the actual public endpoint and checks privacy exclusions. |
| GM-24-Q27 / final plan decision 31 | Direct staff invitation creates an inactive pending membership and a versioned upgrade-consent record. Explicit authenticated acceptance invokes the canonical onboarding upgrade after expiry/cap/current-inviter checks. Forced activation and first-password setup cannot substitute for consent. Both parties receive the explanation through canonical notifications. | 67 PostgreSQL invitation/membership/admin regression tests passed on the recorded candidate diff, including two simultaneous acceptances and rollback after an interrupted role transition. |
| GM-24-Q27 / connection privacy | The invited Explorer sees upgrade terms in actual Vite and Expo membership screens. Current authorized pharmacy managers receive CV/contact data only after accepted consent and while membership remains active. Administrator assignments added after invitation block the upgrade without modifying their rows. | 10 actual component and native notification-route tests passed. Shared-core decision transport: 17 tests passed. Vite and Expo TypeScript passed. |
| GM-24-Q22 | Explorer navigation omits Community Shifts, an old Vite route redirects to the public board, and the server returns no community audience even for historical Explorer memberships. | PostgreSQL positive/control/legacy membership regression. |

Authoritative sources: `codex-handover/research/answers-all-379.txt`; `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md` decisions 31, 33 and 59; the M13 rows in the three 379-answer trace registers. Historical recommendations are not additional owner approvals.

## Independent Light Review

Root independently reviewed the daily-view/sitemap commit and the invitation service/client changes. The invitation review found inactive-inviter authorization and a legacy administrator assignment added at another pharmacy after invitation. Both are corrected and have negative regressions; the analogous organization-assignment guard is covered too. No admin cleanup was performed.

The CV projection checks current authorization on every response. A storage URL already issued follows the existing storage URL expiration (currently 3,600 seconds); this slice does not promise instant invalidation of a copied URL.

## Reproducible targeted checks

Use the repository's disposable `core.postgres_test_settings` environment:

```sh
python backend/manage.py test talent.test_daily_views talent.test_explorer_api shifts.test_public_sitemap --settings=core.postgres_test_settings --noinput
python backend/manage.py test memberships.test_explorer_upgrade_invites memberships.test_membership_workflows_contract organizations.test_explorer_admin memberships.test_model_code_ownership --settings=core.postgres_test_settings --noinput
python backend/manage.py makemigrations --check --dry-run --settings=core.postgres_test_settings
npm run build --prefix shared-core
npm run test:ci --prefix shared-core -- src/domains/memberships/memberActions.test.ts
node --test frontend_web/scripts/explorer-invitation-consent.test.mjs frontend_mobile/utils/notificationMembershipRouting.test.mjs
npm exec --prefix frontend_web -- tsc -p frontend_web/tsconfig.app.json --noEmit
npm exec --prefix frontend_mobile -- tsc -p frontend_mobile/tsconfig.json --noEmit
```

The isolated runner logs record before/after SHA and dirty-diff fingerprint. Failed fixture runs are retained separately; they are not included in passing totals. These overlapping cohorts are not summed.

## Integration and remaining M13 work

- `talent.0015_daily_post_views` follows talent0014. The isolated consent migration remains0107 in this lane's ancestry. New upstream B migrations now extend through0110; root will reconcile the still-unreleased consent migration to0111, then personal-file erasure0112, before initial publication. `users0011_account_lifecycle` follows users0010.
- Account pause/reason/30-day state engine and actual Vite/Expo profile controls are implemented below. Canonical M8/M16/financial/other-domain adapters are integration-owned and remain an explicit gate; default unbound adapters fail closed.
- Receiving-referee native forms/account-matched alerts, remaining public-site parity and the production Explorer-admin dry-run procedure still need completion/evidence.
- Browser screenshot inspection is pending a working Chromium executable. Component rendering/handler tests are not browser or physical-device evidence.
- No final full-package, hosted exact-head, physical Android/iPhone, staging or release approval is claimed.

## Current audience authorization for shared shifts

Owner references: GM-24-Q22/Q23 and final-plan public-link privacy. The share token now locates an opportunity; current publication, audience membership, dedicated recipient, manager scope, role and private-block policies still authorize the read. Hidden/public-moderated rows, internal roster containers and unpublished slots are never shared. Explorer legacy memberships do not grant Community Shifts access. The serializer receives the request identity, preserving own-staff pay masking and existing anonymous-pharmacy rules; limited links carry no public indexing metadata.

Vite, Next and Expo use the same authenticated-capable shared transport, show a recoverable permission refusal, preserve the link through canonical sign-in, and quarantine delayed responses across account changes. `shifts.shared_access.shared_shift_visible_to_user` is the canonical referral read predicate; it does not grant application or booking authority. `shared_shift_for_user` returns the same fresh publication snapshot used for authorization and serialization.

Validation on source `14925407161f6103cf4d3d7ac1530693c8eff2f9` plus the isolated share-slice diff (runner records exact diff fingerprint; immutable during each run): PostgreSQL16 31 tests passed in 34.254s (`m13-shared-audience-final.log`); shared-core shift API 16 passed (`m13-shared-core.log`); actual Vite/Next/Expo share components and native return-route cohort 24 passed (`m13-shared-components-final.log`); all three client typechecks passed. Initial failed component logs remain retained: an omitted Next refresh reference was corrected; the inherited OTP harness was brought up to the existing registration-correction exports and exact native route object without weakening route assertions. These cohorts overlap previous shift-listing coverage and must not be added to programme totals.

Browser screenshot evidence remains outstanding: the installed Chromium wrapper has no executable; the official browser download was blocked. No screenshot review or real-device acceptance is claimed. Independent root Light Review is required before integration/publication of this commit.

## Account lifecycle and erasure foundation

Authority: confirmed final-plan decision59 / GM-26-Q40 (pause offered first, deletion reason, confirmed bookings resolved through normal cancellation rules, interests/offers closed, 30-day waiting period, required financial records seven years); decision60 and ONR01 (government IDs deleted after a recorded result, other required verification proof retained). Historical research's suggested seven-year starting clock is not treated as an approved financial purge date.

The existing authenticated `/api/v1/account/` route now exposes status, explicit pause/resume/cancel/retry actions, and a reason-bearing deletion request. Pause and pending deletion keep normal sign-in and existing two-factor protection available. Existing sessions, trusted-device validity, push tokens, websocket tickets and personal-calendar consent are revoked through canonical services. The user explicitly resumes or cancels deletion after signing in; there is no anonymous resume credential or automatic reactivation.

`users.lifecycle` owns one durable request with a generation UUID, exact 30-day deadline, retry scheduling and minimal permanent action history. Canonical M8 read-only preflight runs under the existing User lock and refuses confirmed posted bookings with the cancellation route. Internal roster obligations remain informational, with their assignments/history preserved against the anonymized User row. Canonical intent closure runs after releasing the User lock so it can use the established Shift-to-offers-to-User lock order. Its adapter must recheck pending state and exact request generation before mutation. A saved request whose cleanup is interrupted returns 202 with `DELETION_PENDING` and `cleanup_pending:true`; this preserves the shared transport's intentional 5xx redaction. Unconfigured/unsaved failures remain 503 and do not acknowledge a state change.

Finalization rechecks the deadline, completed intent closure and canonical booking preflight. Financial preservation precedes editable profile erasure. The User row is anonymized and protected from hard deletion, keeping existing invoice/assignment FKs and immutable invoice snapshots. CV/photo storage keys are encrypted in durable retry intents; current aliases prevent deletion of a file referenced elsewhere. Government IDs use the existing durable government-ID deletion engine. Required verification proofs are retained; private contact, CV/photo references, editable tax/payment details, referee free text and unnecessary provider register payloads are cleared. Storage deletion happens only after the database commit and retries provider failure. No real storage/provider operation was executed in tests; files used Django's isolated in-memory storage.

Both actual Vite and Expo panels offer pause first, require a deletion reason and explicit confirmation, show canonical booking obligations, support pending-cleanup recovery and request cancellation, and fence old account loads/saves. All five native role profile screens use this shared native component. Next and Vite publish the same account lifecycle information. These changes replace old screens and tests that claimed immediate erasure or a seven-day ID cleanup; original anonymization, other-user isolation, revoked-token and rollback regressions remain protected under the approved waiting period.

Validation before commit on `accb86d91482be37d215d40ec14338057a309cf6` plus dirty delta `93549c718ed0b254b829f3541c134a196b870bb61adeaeeb14bfb8dced5f74ff`, unchanged throughout PostgreSQL run:

- 136 PostgreSQL16 tests passed in 32.025s (`m13-lifecycle-regression.log`), including real two-request and finalization/profile-update concurrency, exact 30-day cutoff, two-factor login, paused talent/connection/share/referee privacy, durable cleanup retry, protected invoice/history, aliased files and rollback. Verification reminders' unavailable isolated Redis adapter is logged, not counted as real delivery evidence.
- 49 shared transport/legal/browser-operation tests passed (`m13-lifecycle-transport-final.log`). The first transport run deliberately exposed the 5xx-redaction mismatch and remains preserved as failed evidence; source was corrected without weakening the security gate.
- 21 actual Vite/Expo lifecycle and invitation component tests passed (`m13-lifecycle-components-final.log`). This includes offline/error recovery, validation, pending/success states, rapid duplicate taps and delayed logout/account switching. These are component tests, not screenshots or physical-device acceptance.
- Shared build and all three client typechecks passed on the first lifecycle draft; final updated source typechecks and migration-drift verification are recorded in the integration checkpoint.

Reproduce the focused cohort:

```sh
python backend/manage.py test users.test_account_lifecycle users.test_account_security_contract users.test_delivery_resilience memberships.test_explorer_upgrade_invites shifts.test_shared_access talent.test_explorer_api onboarding.test_verification_transitions --settings=core.postgres_test_settings --noinput
npm run test:ci --prefix shared-core -- src/domains/auth/accountLifecycle.test.ts src/domains/auth/legalStatus.test.ts src/domains/auth/browserOperations.test.ts
node --test frontend_web/scripts/account-lifecycle.test.mjs frontend_web/scripts/explorer-invitation-consent.test.mjs
```

Integration contract: `AccountLifecycleServices` binds `booking_obligations`, `close_account_intents`, `revoke_calendars`, `revoke_calendar_device`, `erase_feature_data`, and `preserve_financial_records`. Root owns composition/new-booking participation guards/logout transport and final retention projections. Recurring jobs are `users.lifecycle_tasks.recover_account_deletions` and `onboarding.tasks.retry_profile_file_erasures`. The users-owned history export is `users.lifecycle.account_lifecycle_history(subject_reference)`; support supplies case authorization without duplicating this history.

Remaining mandatory follow-ups: independent Light Review, canonical adapter acceptance, all relevant late provider writes and inviter transitions serialized against lifecycle changes, receiving-referee native/forms notifications, actual owner/org/manager public-share handoff parity, migration reconciliation, physical devices, browser screenshots, hosted exact-head CI and final cumulative acceptance. The new immutable booking-information-note context must receive an explicit financial/privacy retention disposition without mutating its integrity hash. No complete account-lifecycle or Package C release acceptance is declared here.

## Lifecycle follow-up: delayed providers and invitation races

Authority: final plan decision 59 / GM-26-Q40 (personal-data erasure and paused participation), decision 60 (government-ID disposal), GM-24-Q27 (explicit, current authorized connection).

Verification provider writers now serialize on the current profile and recheck the current account before applying OCR, skill, ABN, AHPRA, government-ID or desktop repair results. Erasure takes profile/check locks with NOWAIT so a provider holding a different lock order finishes before a durable retry, without a deadlock. Completed verification outcomes remain; unneeded raw register/error/repair text and certificate notes are erased. Extension-to-bridge fallback also checks the current account before saving an error or enqueueing work. External providers in this cohort are synthetic only.

Invitation creation and acceptance lock both parties' User rows in deterministic order, then recheck pause/deletion and the inviter. Current membership-cap and explicit Explorer consent checks remain. Tests prove owner pause while invitation/acceptance is blocked, reciprocal invitations without lock-order deadlock, in-flight provider completion after erasure, and a contended profile delaying erasure until retry.

Reproducible command: isolated PostgreSQL runner, `test onboarding.test_account_erasure_fences memberships.test_account_lifecycle_fences memberships.test_explorer_upgrade_invites core.test_task_contracts onboarding.test_ahpra_desktop onboarding.test_gov_id_deletion --keepdb --noinput --verbosity=1`.

- First run: 145 tests, 26 failures, retained in `m13-lifecycle-fences-first.log`. Twenty-five failures were older pure provider/evaluation fixtures not representing the newly introduced database boundary; the reciprocal invitation fixture also omitted the required full-time job title. The test harness now supplies the mocked row to the new lock collaborator and a current-account predicate for the pure evaluation fixture, preserving all original privacy, temporary-file, stale-result, retry and provider assertions. The reciprocal valid CONTACT invitation uses CASUAL. No production lock or permission guard was bypassed.
- Corrected run: 146 tests passed in 55.298 seconds against `9fc4f31138e9adde74d7c35c062083b0e7f24e49` plus the runner-recorded immutable delta; `unchanged=True`, log `m13-lifecycle-fences-second.log`. These are overlapping regression cohorts, not additive test totals.

Exact-head lifecycle core evidence: 23 tests passed in 7.847 seconds at `9fc4f31138e9adde74d7c35c062083b0e7f24e49`, empty delta and unchanged source, `m13-lifecycle-exact.log`.

## Target-aware public handoff and Explorer section correction

Owner requirements: GM-24-Q22/Q23, decision 56 (Next public, Vite operational), direct staff/admin authority and current audience rules. Parent Light Review found role-only Vite/Next redirects selected an unrelated owner's dashboard or lost a PHARMACY_MANAGER's shared link at admin invitations. Native also used the selected pharmacy instead of the linked pharmacy.

The shared serializer now supplies `management_context` only after canonical current manager authorization for the linked pharmacy. Shared-core resolves the current target's owner, organization or delegated admin destination; unrelated manager roles remain on the privacy-safe shared view. Native selects the exact active target assignment through the existing account-scoped persona service before mounting the admin shell, and checks the caller's account-generation fence before/after asynchronous selection. The anonymous native board uses the shared-link request for manager handoffs; it no longer invents management from an anonymous card. Explorer's Community tab and stale Community deep links now normalize to Public, matching the existing server refusal. The native public role selector includes New to Pharmacy.

Evidence (local, synthetic actor/provider data; no browser/simulator/physical-device claim):

- 33 PostgreSQL share/list/sitemap tests PASS in 45.984s at `70a51589a931d9a03978296d66ffcf4ae17d368a` plus delta `12b4db96a3dc3f62d911ebc0c6f13396ba054bdf36185d50b40a304f4f1f73a9`, source unchanged; `m13-handoff-backend-first.log`.
- 25 shared-core policy/transport tests PASS, `m13-handoff-policy.log`; 51 actual client component/native route tests PASS, `m13-handoff-components-second.log`; the focused native public-board filter component also passed (`m13-handoff-board-component.log`). These cohorts overlap previous coverage and are not additive programme totals.
- Shared build and Vite/Next/Expo TypeScript checks pass (`m13-handoff-build.log`, `m13-handoff-vite-second.log`, `m13-handoff-next-second.log`, `m13-handoff-native-first.log`). Initial malformed loading JSX was found by component/TypeScript checks, corrected, and the failed logs remain. A broader horizontal-tab harness also has an inherited unrelated PharmacyForm mock failure (`emptyProprietorInput` missing); it is not represented as a passing full suite. Root should reconcile the latest upstream fixture before final cumulative testing.
- Exact-head provider/invitation fences: 11 tests PASS in 9.372s at `70a51589a931d9a03978296d66ffcf4ae17d368a`, empty delta and unchanged source (`m13-lifecycle-fences-exact.log`).

Next M13 integration slice is the root-assigned canonical pending-intent closure and new-participation guards, based on immutable cumulative C `188a0f0c`. Referee native forms/notifications, public role-filter parity and the legacy Explorer-admin remediation procedure remain explicit follow-ups; no M13 completion is claimed.

Hosted breadth regression follow-up: the Explorer canonical-route expectation now includes Community, alongside Confirmed/History. The fixture deliberately returns forbidden sentinel content if an Explorer requests Community data; each Explorer breadth journey asserts no such request, heading, link or content. This test still requires hosted/browser execution. The real API legacy-membership regression passed in 0.158s (`m13-explorer-community-api-final.log`): list is empty, detail is 404, claim is 403, and no offer or assignment is created. Earlier attempts (incorrect class label and a too-specific expected claim404) are retained; the actual role-level claim403 is the stronger earlier refusal, with the data and mutation assertions preserved. The final 51-test client cohort also passes after user-facing wording cleanup (`m13-handoff-components-final.log`).

## Canonical pending-intent closure and new participation admission

Owner decision 59 / GM26-Q40 requires closing outstanding interests and offers
after the account deletion request. `shifts.account_intents.close_account_intents`
now owns that operation. It runs outside the lifecycle User lock, takes the
canonical Shift → profiles/offers → ordered User locks, then verifies the exact
pending request UUID. It closes worker or current pharmacy-owner pending intents,
preserves every confirmed assignment and its interest history, and uses the
existing M1 billing ownership/release signals. Unknown or still-owned provider
checkout state returns retryable cleanup pending, retaining the durable 30-day
request. No provider operation or alternate cancellation engine was introduced.

Append-only `shifts.ShiftAccountIntentClosure` records minimal references and state
transitions. Migration `shifts.0003_account_intent_closure` depends on the existing
cancellation history guard and has both ORM and PostgreSQL immutability checks.
Canonical M14 `account_intent_closed` notices re-authorize the current worker or
pharmacy manager from that receipt. Root integration owns composition bindings.
New interest, offer, counter-offer, posting, checkout, reward/free confirmation
and finalization paths include the current posting owner and worker in the same
ordered User lock and reject paused/pending accounts before new work or payment.
Delegated actor authority is re-read after its lock. Confirmed historical replay
and obligation handling remain usable.

Evidence before the immutable checkpoint: `m13-account-intents-first.log` records
21 tests with a synthetic tax-config fixture error, retained and corrected.
`m13-account-intents-regression-first.log` records 289 tests in 237.725s with five
failed assertions, source 43ddf886 plus delta56783c7c unchanged. Two assertions
expected the retired Stripe penalty engine; the actual 409 canonical M8 response
complies with PR184 NOPEN / GM16-Q14 / GM17-Q05. The updated regression checks
409, its canonical case link, no provider call, no invoice/payment writes and
unchanged assignment for day and overnight bookings. Three admin assertions used
the retired free-text reconciliation request instead of the current mandatory
reason/explicit provider confirmation. The fixture now exercises real OTP, CSRF
and reason/confirmation gates, permanent domain history and transaction rollback.
`m13-account-intents-correction.log` records 35 tests with one test-only incorrect
Invoice import; that import is corrected to its canonical invoicing owner. All
25 new lifecycle/intent/concurrency cases passed in that run. Original failure
logs are retained. `m13-account-intents-migrations.log` reports no model drift.
The next run tests this committed checkpoint; no hosted or release acceptance is
implied by these local cohorts.

### Exact-head closure verification and independent review follow-up

`a8dd79c829c2f37dc9a35349ead64ad9cb593c6d` passed the full selected 290-test
PostgreSQL cohort in 318.292s. `m13-account-intents-exact-head.log` records
`SOURCE_END unchanged=True; exit=0`; PostgreSQL16 retained fsync and synchronous
commit. This supersedes the failed-run assertions above without deleting them.

Independent review challenged reusing an old declined offer after canceling
deletion and possible unrelated-provider blocking. Canonical `offer_shift` only
reuses PENDING offers; a declined offer is immutable history and reinvitation
creates a new intent. Added actual DELETE account → cancel deletion → owner
accept_user invitation → second DELETE account regression, proving both request
generations retain their separate receipts and complete cleanup. Added an
interest-only cleanup with another worker's unknown mapped provider attempt,
proving their offer and reservation remain untouched and do not block this
interest. No global uniqueness failure was reproduced, so the new migration is
unchanged. Unmapped historical payment ownership still conservatively requires
canonical billing reconciliation because the worker cannot be inferred.

### Legacy fee-free acting-account correction

A second independent review identified that legacy PRE_LIVE/FREE_TRIAL
confirmations checked the owner/worker but missed the acting delegate's lifecycle
state. `m13-legacy-free-actor-before-fix.log` reproduces a paused manager receiving
200 and creating one assignment, with source unchanged. The canonical batch
finalizer now optionally receives the confirming actor, includes that account
with the entire selected owner/worker lock set and rechecks both current account
participation and payer authority before finalization. The fee-free caller uses
this contract; settled historical provider events retain their existing ledger
reconciliation path. New actual API tests cover paused delegate denial/resume
success, and PostgreSQL wait-time pause/revocation before booking.

The initial two-test review follow-up failed before tests started because the
disposable runner's 10-second PostgreSQL readiness window expired during durable
fsync recovery. Root increased startup readiness to 45 seconds and graceful
shutdown to 60 seconds, retaining fsync/synchronous_commit and original logs. This
was infrastructure failure, not a test pass.

`m13-account-intents-review-corrections.log` records all 102 selected tests
passing in 48.047 seconds against a8dd79c8 plus this recorded source delta, with
`SOURCE_END unchanged=True; exit=0`. It includes the 29 canonical intent,
lifecycle and concurrency cases together with the affected legacy fulfillment,
checkout and posting-policy regressions. This is local PostgreSQL evidence;
the correction still requires the independent integration review and hosted
candidate gates.
