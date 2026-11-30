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
