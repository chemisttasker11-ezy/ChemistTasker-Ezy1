# Grill Me review fixes: session split (24 Nov 2026)

Parent: Claude desktop session that reviewed `GRILL_CODEX_SESSION_HANDOVER_2026-11-24.md`. Read that file for the full background.

## Done in the parent (all local, nothing pushed)
- The 28-answer work (GM-03/04/05) was moved off canonical `main` onto `build/grill-gm03-05-answers` @ `6c8f9a86`. Canonical `main` is clean at `1f00f6b4` again.
- All 7 review patches are committed on their branches:
  - ABN `build/gm02-abn-gate` `6235b739` (ct-pool-5)
  - booking J `build/bl12-worker-overlap` `66a782fc` (ct-pool-3)
  - payment I `build/bl06-09-pay-deadline` `0b6d7ef3` (ct-pool-2)
  - indemnity `build/gm02-indemnity-cover` `9ea69ee4` (ct-pool-6)
  - offers H `build/bl01-02-booking-gate` `63a1d1b4` (ct-pool-1)
  - auth `build/gm01-auth-clients` `43cd37ed` (ct-build-gm01-fe)
  - kiosk `fix/b64-kiosk-secrets` `f2e3ae83` (no worktree)
- Both Codex accounts are available again (owner, 24 Nov): `~\.codex` (A) and `~\.codex-b` (B). Terra 6.1 by default, Sol 6.2 for hard jobs.

## Owner decision (24 Nov, review round), replaces the earlier "acceptance keeps BL-01" note
"We only notify the owner about his worker but let him do whatever with his internal roster and the inter-group booking."
My reading (confirm or change): for the pharmacy's own staff/internal roster and for OWNER_CHAIN / ORG_CHAIN shifts, the credential gate does not block sending, accepting or finalising. The manager gets the worker's check result as a notice (and it shows on the offer). LOCUM_CASUAL and PLATFORM keep the full BL-01 gate. Record this in the consolidated ledger on `build/grill-gm03-05-answers`.

## Open work, one session each
| Session | Area | Branch / worktree | Codex |
|---|---|---|---|
| A | GM-01 sign-in lockout (patch 7 follow-up) | `build/gm01-auth-clients`, `C:\dev\worktrees\ct-build-gm01-fe` | A |
| B | Booking: group-offer rule + owner notice (patch 4 follow-up) | `build/bl01-02-booking-gate`, `C:\dev\worktrees\ct-pool-1` | B |
| C | GM-05 member removal into a service, ledger entry | `build/grill-gm03-05-answers`, `C:\dev\worktrees\ct-pool-4` (switch it; it holds the BL-11 branch, already superseded by J) | A or B, whichever is free |
| D | Integration + full gate (after A, B, C) | new integration branch from `1f00f6b4` | split |

Each session appends its result (commits, tests, open points) to the end of this file.

### A: sign-in lockout
Patch 7 refuses browser sign-in while a sign-out is queued. Two lockouts: (1) with no Web Locks and no IndexedDB, `withBrowserSessionLock` passes `exclusive=false`, so the queue is never flushed and every sign-in is refused; (2) an older queued entry next to a `pending:` session version always throws "Sign-in outcome unknown", so it can never clear. Fix in `shared-core/src/domains/auth/logoutQueue.ts` / `browserSession.ts`: without a lock, keep the old behaviour (try once, then allow sign-in); drop entries older than the longest browser session lifetime (the age is in the entry's `version` stamp `${Date.now()}:...`). Add tests in `frontend_web/scripts/auth-flow.test.mjs` / `frontend_mobile/scripts/gm01-auth-clients.test.cjs` for both cases.

### B: group-offer rule
Patch 4 skips `lock_public_ahpra` at send for OWNER_CHAIN / ORG_CHAIN. Extend per the owner decision above: acceptance and finalisation for those tiers (and internal roster) also stop blocking on credentials, and the manager gets a notice with the worker's credential state. Keep the AHPRA row lock and the recheck queue. LOCUM_CASUAL and PLATFORM unchanged. Restore exact status assertions in `test_shift_actions_contract.py` (patch 4 loosened two to "400 or 403"). Business rules stay in `onboarding/verification/state.py` / `shifts` services, not views.

### C: member removal
On `build/grill-gm03-05-answers`, `MembershipViewSet` destroy in `backend/memberships/views.py` now holds business rules (locking, reject-pending, the confirmed-bookings decision, and the "join from invitation first" check). Move them into a `memberships` service; the view parses the `confirmed_bookings` param, calls the service and shapes the response. Behaviour and tests unchanged. Also add the owner decision above to the ledger.

### D: integration
Join, in order: launch (B62/B65, B64+kiosk, BL-08, BL-13), H, I, J, K, GM-01 backend stack, GM-01 clients, GM-02 (AHPRA, ID, indemnity, ABN), then `build/grill-gm03-05-answers`. Known conflicts: `shifts/finalize.py` (H/J, and the 28-answer copy of the price guard: keep J's version plus the `booking_site` snapshot), I/J shift action tests, shared-core `api.ts` / `browserOperations.ts`. Repoint `client_profile/0093` after the integrated `0092`. Then the full regression gate per `AGENTS.md`. Nothing merges into `main` or gets pushed without the owner's word.

## Result A: sign-in lockout (session A, 24 Nov)
- Commit `a4ffcec7` on `build/gm01-auth-clients` (on top of `43cd37ed`), local only, not pushed or merged.
- Codex (`~\.codex`, terra 6.1, medium) wrote the `logoutQueue.ts` change and the tests. Its sandbox was refused a write to `browserSession.ts`, so I made that 6-line change myself.
- Fix: (1) no lock: `beforeBrowserLogin` signs in without flushing and clears the queue after success (the behaviour from before patch 7). (2) A `pending:` session version now sends the older queued logout (it revokes whichever cookie the browser has; a logout with no cookie does nothing on the server) instead of throwing. (3) Each entry gets `queuedAt`, and entries older than 90 days are dropped.
- My call (confirm or change): the age is measured from `queuedAt` (the sign-out time), not from the `version` stamp the brief named. `version` is the sign-in time, and refresh rotation keeps a session alive past sign-in + 90 days, so dating from it could drop a cookie that still works. Entries without `queuedAt` (local dev builds only) are dropped. The 90-day cap alone would still lock case 2 out for 90 days; sending in the pending case is what actually fixes it.
- Tests: 3 new tests in `frontend_mobile/scripts/gm01-auth-clients.test.cjs`. All 3 fail on `43cd37ed` (409) and pass now: 16/16. Shared-core typecheck and build pass. All three audits pass.
- Open, outside section A: `frontend_web/scripts/auth-flow.test.mjs` can't load on this branch since `9ab17cbd`. `landing_next/shared/browser-session.ts` now imports `@chemisttasker/shared-core` at runtime, and plain node can't load its dist (extensionless ESM imports, plus a JSON import with no import attribute). CI's "Cross-frontend auth flow tests" step should fail the same way. This needs a fix before D's full gate.
- Local-only scaffolding in the worktree (gitignored): junctions `shared-core/node_modules` and `frontend_web/node_modules/{typescript,@chemisttasker/shared-core}` pointing at the main checkout and this worktree. Remove them before any `npm install` there.

## Result B: group-offer rule (24 Nov 2026)
- Commit `58a2e3a8` on `build/bl01-02-booking-gate` (ct-pool-1), local only, not pushed or merged. Codex `~\.codex` (gpt-6.2-sol, medium) wrote it; the session reviewed it. The run on `~\.codex-b` was refused because ACCOUNTS.md marks B out of credits.
- One rule in `onboarding/verification/state.py`: `GROUP_BOOKING_TIERS` plus `lock_public_ahpra(..., allow_group_booking=True)`. For OWNER_CHAIN/ORG_CHAIN it keeps the AHPRA row lock and the recheck queue, and returns `{'ok': False, 'code': ...}` instead of raising. Shifts wrapper `assignment.lock_shift_offer_credentials`; notice `notifications.notify_worker_credentials` (kind `shift_worker_credentials_notice`, sent to shift managers on commit).
- Unblocked for group tiers: manager send (`offer_shift`, the dedicated user in `post_shift`), counter-offer accept, worker offer accept, finalisation. The send response carries `worker_credentials`. LOCUM_CASUAL and PLATFORM: unchanged 403 `candidate_ahpra_ineligible`. Worker applications (express interest, counter-offer submit) still return 403 at every tier.
- Tests: the two loosened assertions are exact 403 again; the chain-tier test now covers send, counter accept, worker accept, assignment, notices and the recheck queue; a new test covers group finalisation and its notice. Gate `btest shifts onboarding`: 586 OK (12 skipped) vs the 585 OK baseline on `63a1d1b4`. The architecture, shared-core and api-v1 audits pass.
- Layering: the decision lives in state.py. `ShiftOfferViewSet.accept` (an existing fat view in `shifts/offers.py`) now calls the shifts wrapper and the notice helper and holds no rule of its own; moving that view's logic into a service is pre-existing debt and was left out.
- Calls to confirm or change: (1) own-staff/internal roster stays exempt from the check entirely, so no notice is sent for own staff; (2) a group booking can raise several notices (send, counter accept, worker accept, finalise; the free path finalises inside accept, so the manager gets 2 notices on accept); (3) worker-initiated applications stay gated at chain tiers.

## Parent review of A and B (24 Nov)
- A `a4ffcec7` and B `58a2e3a8` reviewed and accepted. The 90-day cap matches the backend's longest refresh lifetime (remember-me is capped at 90 days).
- B's calls, parent's answers (confirm or change): (1) own staff stay exempt with no notice: yes. (2) Several notices per booking is noise: D sends at most one `shift_worker_credentials_notice` per worker per shift (dedupe on the existing notification). (3) Worker-initiated applications stay gated at chain tiers: yes, since the owner's rule covers what the owner does, not what the worker does.
- For D: B now locks the shift before the AHPRA profile row in `counter_offers.py`. `apply_state_transition` locks the profile and then cancels bookings, so check the lock order on PostgreSQL for deadlocks. Also fix A's open point (`frontend_web/scripts/auth-flow.test.mjs` can't load shared-core dist under plain node) before the full gate.
- Codex B is now marked available in `C:\dev\my-stack\local\AGENTS.resolved.md` and the workspace `AGENTS.md` too, so B's run will no longer be refused.
- Docker (owner, 24 Nov): D may use the local Docker stack for the PostgreSQL concurrency and lock-order checks and the migration replay. Follow the playbook: only the owner starts or quits Docker Desktop; run `docker info` first and stop with "Docker Desktop is not running" if it fails; the orchestrator runs Docker steps itself, never inside a Codex/agy sandbox; back up the database before migrating; `docker compose stop` (never `down -v`) at the end. When checked at 24 Nov evening, Docker Desktop was not running.

## Result: session C (24 Nov 2026)
- Commit `71e8218e` on `build/grill-gm03-05-answers` (local, not pushed; ct-pool-4 is now on this branch; BL-11 stays at `build/bl11-zero-rate` `7e2475f2`).
- New `backend/memberships/member_management.py`: `remove_member` (locks, permission re-check, pending withdrawal, confirmed-bookings decision) and `lock_membership_for_change` (join-from-invitation rule and the membership cap on the locked row). `MembershipViewSet` only parses, calls and shapes the response. Done inline by the orchestrator, no Codex run.
- Ledger: GM02-Q21-R1 holds the owner's words and the reading (my call: confirm or change); GM02-Q21's acceptance sentence is marked SUPERSEDED_BY_OWNER. Status IMPLEMENTATION_GAP until `build/bl01-02-booking-gate` is integrated.
- Tests: `memberships core.test_backend_ownership_boundaries` 56 OK before and after; no test edited. Wider SQLite run (core, organizations, pharmacy_hub, team_calendar, notifications, client_profile.test_membership_application_integrity; 502 tests) 26 failures and 9 errors, the same test names before and after the refactor. The 3 boundary audits pass. Not run: Docker/PostgreSQL gate, full suite, schema/URL replay.
- **Open for D:** against `1f00f6b4` (25 failures, 3 errors) that set has 7 new failures, all from `6c8f9a86`, not from C:
  - 6 errors in `client_profile.test_membership_application_integrity.ExternalShiftSettlementRoutingTests`: acceptance now queries `Membership` for the closest relationship, and these tests pass `SimpleNamespace` users.
  - 1 failure `core.test_admin_registry_contract ... test_moved_models_keep_their_admin_configuration`: the snapshot does not match the new pharmacy marketplace-review admin in `organizations/admin.py`.

## Owner direction (24 Nov, late)
- No new Grill Me area is built until the owner has answered all remaining areas (GM-06..GM-27). Then one plan by code area.
- Meanwhile: finish D (integration + full gate), then prepare the five release slices: launch blockers + kiosk; booking/payment H-K; GM-01; GM-02; GM-03/04/05. Each gets its own PR and staging soak. Pushing and merging still need the owner's word.

## Owner instruction (24 Nov, ~22:40)
Owner is asleep. The parent session keeps going until every problem D raises is fixed and gated, then writes a morning report in `playground/GRILL_MORNING_REPORT_2026-11-25.md`, stops the Docker containers it or D started (`docker stop`, no volume removal), and shuts the PC down. Still no push and no merge into `main`.

## Result D: integration and full gate (24 Nov 2026, ~23:50)
- **Integration commit `a0b8d01e`** on `integration/grill-20261124` (ct-pool-6, clean), 57 commits on `1f00f6b4`. Local only: not pushed, `main` untouched. All 15 tips are merged in the section D order. `0093` now follows `0092_indemnity_cover`.
- Codex: A (sol 6.2) lock order; B (terra 6.1) four stale-test repairs. I made the small fixes and reviewed every diff. I removed Codex's `booking_locked` flag (row locks can be re-taken by the same transaction) and a stray backspace in its test regex.

### Asked items
1. `0093` repointed; no migration drift.
2. `shift_worker_credentials_notice`: at most one per manager, worker and shift (callers hold the shift lock). Tests changed from 2 and 4 notices to 1.
3. `auth-flow.test.mjs` loads again through `frontend_web/scripts/load-shared-core.mjs`, 33/33. Loading it exposed 7 stale tests, updated to the GM-01 sign-out queue.
4. Lock order: real deadlocks. On the merged code before the fix, PostgreSQL reported `deadlock detected` for (a) suspension against paid finalisation and (b) accept against finalise of another shift for the same worker. All booking paths now lock shift, AHPRA profiles (sorted), offers, workers, slots, roster weeks (`ab47dfe2`). New `BookingLockOrderTests`: 3 pass now, 3 fail on the old code (the third on its lock-order assertion, not a deadlock). Suspension never locks a Shift row.

### Other integration bugs found and fixed
- GM-01 password reset refused every invited account (unverified, no password yet), and its one-hour link limit also cut the 7-day GM-05 invite links. Now: first-password links last 7 days and verify the account; reset links still one hour (`users/api_passwords.py`, `PASSWORD_RESET_LINK_SECONDS`; new test).
- `PHARMACY_STAFF_TYPES` NameError in `shifts/engagement.py` (H removed it, the 28 answers used it): every outside offer's terms would have failed.
- GM-01 clients did not typecheck on web or Next (`fetchImpl` missing from `FinanceConfig`). Stale client-boundary manifest (6 entries), runtime cycle ledger and export contract updated (no new cyclic edges).
- Two-factor sign-in (`browserCompleteTwoFactorLogin`) now goes through the sign-out queue, like the other sign-in paths.
- J regression on PostgreSQL only (its tests skip on SQLite): accepting locks the worker, so a roster edit waited and the booking was refused. Roster edits and publication now use one no-wait worker lock and return the existing "Refresh and retry" 400; the booking commits.

### Gate on `a0b8d01e` against `1f00f6b4`
| Check | Result |
|---|---|
| Full backend, PostgreSQL 16 (all apps, 5 shards) | 2796 tests; the same 27 failing test ids as the baseline (2685 tests), 0 new |
| Isolated CI suites (roster adapters, worker_finance, public_hub, staging scripts) | totals equal to baseline; public_hub 4 errors, test_staging_resources 1 and test_staging_assets 2 on both (read as container environment; not investigated) |
| Late payment, concurrent reservation, race and lock tests | in the PostgreSQL run, no new failures |
| URLs / Celery / beat | nothing removed except one admin 2FA profile view swapped for its subclass; new URLs for 2FA and login 2FA, sessions, change-registration-email, kiosk notice-code, pharmacy booking-impact; 1 new task and beat entry (`expire_payment_reservations`, 60 s) |
| OpenAPI | 15 operations added, 0 removed; login and refresh schemas changed by GM-01. Generation needs a shim for an existing baseline error (`InviteOrgUserSerializer` has no Meta) |
| Schema / migrations | 8 new migrations; schema changes only add columns, tables and indexes. `notifications/0005` also rewrites data (see open point 6) |
| API replay | 3232 baseline entries: 0 removed, 112 added, 25 changed: BL-08 hides the author on anonymous explorer posts (staff and superusers too), new `expired_invite_application_token` and `pay_by_at` fields |
| Migration replay on populated data | copy of `smoke_live`: baseline then integration migrate cleanly, row counts unchanged (only new permissions, content types and 2 empty tables). `smoke_live` itself not touched; dump in `grill-integration-20261124/` |
| Frontend CI steps | shared-core 570/570; web, Next and mobile typecheck, lint, tests, Vite and Next builds pass; all audits pass |

Notes: URL, schema, OpenAPI, replay and migration replay ran on the integration around `60fe58fc` to `7f0a6001`, not on `a0b8d01e`. Non-test backend changes after that are only the 4 roster locking files (no URL, model or migration change). The Next build fails on its first call with an npm-advisory notice and passes on the retry. That notice tells agents to run a `next upgrade` command and to ask the owner about it; I did not act on it. Not run: live Stripe, staging, deployed ingress, devices, authenticated browser e2e, CodeQL, the backend dependency audit, kiosk Rust `cargo test`.

### Open points (confirm or change)
1. BL-01 exempts the pharmacy's own staff even on **anonymous PLATFORM** posts, so a suspended employee can apply there. H tests this explicitly and the parent confirmed the exemption, so I kept it and moved the older `test_ahpra_optional_membership` check to another pharmacy's post. The baseline refused it.
2. No web, Next or Expo screen handles the two-factor challenge or device list yet (backend and shared-core only). Do not let users enable 2FA before that ships.
3. `PASSWORD_RESET_TIMEOUT` is 7 days globally. Only the two app confirm endpoints apply the one-hour limit, so any new reset view must use `password_link_tokens`.
4. `base.py` no longer locks the actor row for keyed submissions (it would invert the lock order); the unique receipt serialises retries.
5. `ShiftOfferViewSet.accept` and the pills view are still fat views (existing debt).
6. `0005_scrub_kiosk_notice_secrets` changes data: back up and get the owner's word before a real migration.

### Local state
- Mistake, repaired: my `npm ci` in ct-pool-6 ran through a junction and emptied `chemisttasker-ezy-main/shared-core/node_modules`; restored with `npm ci` from its lockfile (typecheck passes). No tracked file changed.
- A cleanup command of mine also force-stopped every bash process whose command line contained `gate.sh` (about 21:50). I believe they were all mine, but I did not list them first.
- All containers are stopped. `ct-grill-pg` (throwaway, holds the `replay_live` copy) and the `ct-grill` network remain; nothing was pruned. `ctpg` was started for the dump and stopped again.
- ct-pool-6 keeps real installs for Next, mobile and shared-core; ct-pool-5 is back on `build/gm02-abn-gate`. Gate scripts: `playground/grill-integration-20261124/` (`gate.sh`, `suite.sh`, `ident.sh`, `ci2.sh`, `fe.py`).
- Session length: D ran to the end in one session and I can't measure its context share, so it may have passed the 40% limit. The running checkpoint is `GRILL_SESSION_D_CHECKPOINT_2026-11-24.md`.

## Parent check after D (25 Nov, ~00:50)
- Re-ran identity, migrations, OpenAPI and API replay on `a0b8d01e`: identical to the run on the earlier commit. Reviewed the lock-order and roster no-wait lock diffs: no issues. Open point 1 is now call #19 in GRILL_OPEN_CALLS. Morning report: `GRILL_MORNING_REPORT_2026-11-25.md`.

## Codex follow-up review (26 Nov 2026)

See [the post-handover review](GRILL_POST_HANDOVER_REVIEW_2026-11-26.md) for the verified local integration state, independent auth/Vite and gate checks, and five findings to resolve before release. The review made no branch or source changes.

## Owner decisions and fixes (26 Nov 2026)

- The owner confirmed that browser sign-in can proceed when both coordination mechanisms are unavailable. The legacy zero-rate finding is deferred because launch starts with fresh data. Both decisions are in the integration decision ledger.
- The other three fixes are applied as local working-tree changes on `integration/grill-20261124` at base `a0b8d01e`. The patch is saved at [owner-three-fixes.patch](grill-review-20261126/owner-three-fixes.patch).
- App 2FA enrolment defaults to off through `APP_TWO_FACTOR_ENROLLMENT_ENABLED`. Setup and confirmation are blocked by the server while off, and existing enrolled-account verification still works.
- Credentials can become a warning only for active staff in the applicable chain or organisation. Confirmed assignments retain their booked time zone for confirmation, availability, reminders, clock-in checks and leave overlap when pharmacy details change.
- The exact source copy passed [169 SQLite tests](grill-review-20261126/three-fixes-sqlite.log). All 19 applied files match that copy. Migration drift, `git diff --check` and the three architecture audits passed. PostgreSQL concurrency requires a separate run. The changes remain uncommitted on the integration worktree.

## Parent follow-up (26 Nov 2026)
- Committed locally on `integration/grill-20261124`: `99dd7224` (Codex: 2FA enrolment off, group exception needs active group staff, booked time zone kept) and `bda8306a` (credential re-check at checkout before payment; invite link `expires_in_days` must be a whole number >= 1; 12 billing fixtures now use verified workers).
- SQLite: billing 207 OK; billing, memberships, shifts, users, organizations: only `users.tests.BrowserTokenExposureTests.test_expo_origin_cannot_spoof_native_login_or_skip_cookie_csrf` errors (RawPostDataException), also on `a0b8d01e`, so not new. Three audits pass.
- **Not run: PostgreSQL gate on `bda8306a`.** Docker Desktop is not running. Next: `bash grill-integration-20261124/gate.sh bda8306a fix2 "$(cat grill-integration-20261124/suite.sh)"`, compare with the 27 baseline failure ids.
- Owner 26 Nov: browser sign-in may proceed when both lock mechanisms are unavailable; zero-rate fix deferred (fresh data); invite links: generated link duration set by owner/admin, direct invites 7 days.
- PostgreSQL gate on `bda8306a` (26 Nov): 2800 tests; the same 27 failure ids as `a0b8d01e` plus 1 stale race-test fixture (unverified competitor), fixed in `7dd48c6b` and that module re-run on PostgreSQL: 6/6 OK. The SQLite-only `test_expo_origin...` error passes on PostgreSQL. Containers stopped.
