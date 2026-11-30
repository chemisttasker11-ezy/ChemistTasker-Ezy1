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

- `talent.0015_daily_post_views` follows talent0014. The new client-profile consent migration is numbered0107 for the observed upstream0106; integration must set its dependency to upstream0106 before initial publication.
- Account pause/reason/30-day deletion and retention, canonical M8 booking preflight and M16 consent revocation are in progress.
- Receiving-referee native forms/account-matched alerts, remaining public-site parity and the production Explorer-admin dry-run procedure still need completion/evidence.
- Browser screenshot inspection is pending a working Chromium executable. Component rendering/handler tests are not browser or physical-device evidence.
- No final full-package, hosted exact-head, physical Android/iPhone, staging or release approval is claimed.

## Current audience authorization for shared shifts

Owner references: GM-24-Q22/Q23 and final-plan public-link privacy. The share token now locates an opportunity; current publication, audience membership, dedicated recipient, manager scope, role and private-block policies still authorize the read. Hidden/public-moderated rows, internal roster containers and unpublished slots are never shared. Explorer legacy memberships do not grant Community Shifts access. The serializer receives the request identity, preserving own-staff pay masking and existing anonymous-pharmacy rules; limited links carry no public indexing metadata.

Vite, Next and Expo use the same authenticated-capable shared transport, show a recoverable permission refusal, preserve the link through canonical sign-in, and quarantine delayed responses across account changes. `shifts.shared_access.shared_shift_visible_to_user` is the canonical referral read predicate; it does not grant application or booking authority. `shared_shift_for_user` returns the same fresh publication snapshot used for authorization and serialization.

Validation on source `14925407161f6103cf4d3d7ac1530693c8eff2f9` plus the isolated share-slice diff (runner records exact diff fingerprint; immutable during each run): PostgreSQL16 31 tests passed in 34.254s (`m13-shared-audience-final.log`); shared-core shift API 16 passed (`m13-shared-core.log`); actual Vite/Next/Expo share components and native return-route cohort 24 passed (`m13-shared-components-final.log`); all three client typechecks passed. Initial failed component logs remain retained: an omitted Next refresh reference was corrected; the inherited OTP harness was brought up to the existing registration-correction exports and exact native route object without weakening route assertions. These cohorts overlap previous shift-listing coverage and must not be added to programme totals.

Browser screenshot evidence remains outstanding: the installed Chromium wrapper has no executable; the official browser download was blocked. No screenshot review or real-device acceptance is claimed. Independent root Light Review is required before integration/publication of this commit.
