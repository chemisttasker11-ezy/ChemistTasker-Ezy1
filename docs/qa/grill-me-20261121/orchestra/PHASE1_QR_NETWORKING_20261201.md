# Phase 1 — permanent profile QR networking

Date: 2026-12-01. Backend and Shared Core lane; native integration is completed in the parent Phase 1 checkout.

## Authority and scope

The owner's 2026-12-01 instruction, Priority B1–B4, explicitly authorizes both personal QR directions and supersedes the earlier QR enhancement freeze. It is the primary authority for this feature. Existing GM-05 Q-05 (direct invitation expiry), Q-06 (organization and regional scope), Q-07 (pharmacy administrator capabilities), Q-08 (generated invitation links), Q-11 (worker/manager personas), and GM-24-Q27 (Explorer restrictions) remain applicable to the underlying canonical flows. No historical answer ID is invented for the newly authorized permanent two-way QR feature.

This lane adds profile discovery and entry points to the existing membership operations. It does not activate any of the six deferred commercial or owner-policy decisions. GPS, calendar, billing configuration, and production operations are outside this lane.

Base: `d8c6bcda76de4ff9aabca0fa92aa9e2329abefd1`.

Backend implementation commits:

- `24892d1cf64dd00890bc512698b863b84f5a4d7c`: revocable identity, canonical actions, API, Shared Core contracts, and initial regression coverage.
- `ee9c2d3815ab29a578bd4c7e9fb65866638176d4`: retain the canonical invalid-invitation response during lifecycle revocation.
- `464e4a26caaca445c33759a3d0578005e9b80755`: preserve outstanding invitation consent policy and recompute approval inputs after lock waits.

Backend source tree at acceptance: `dc98c0a88f517d1ed41b4cac671431103572e78d`.

## Both journeys

### Owner or authorized manager scans a worker

An eligible worker creates one stable worker code from their profile. No Talent Board listing is required. An authenticated pharmacy representative resolves the opaque code to the permitted display name and professional role, then explicitly chooses a currently authorized pharmacy. Sending invokes the existing `create_membership_invite` operation with the exact scanned account ID and `activate_immediately=False`.

The result is a targeted canonical `Membership`, with the existing invitation email and in-app notification. The worker uses the existing acceptance or decline flow. Scanning or sending alone does not create active favourite membership. The invite targets the authenticated account identified by the QR; a forwarded QR or subsequently reassigned email cannot redirect it to another account.

### Worker scans an owner or authorized representative

A representative creates one stable pharmacy code and explicitly selects which currently authorized pharmacies it shares. A worker sees only that selection after current server authorization, chooses a pharmacy, and submits through the canonical membership-application validator. Missing identity fields use the existing form validation. Account identity, email, role, category, and activation are server-derived, not accepted as client overrides.

The existing application notification, review, approve, and reject paths remain responsible for the outcome. Approval creates or activates the canonical membership. The application remains tied to its original authenticated `submitted_by` account; if that account's email changes or is reassigned, approval safely refuses and requests a refreshed application instead of enrolling another account.

## API and Shared Core contract

All paths are relative to `/api/v1`. Every endpoint requires authentication and current account participation. Responses set `Cache-Control: private, no-store`.

| Method and path | Input | Result |
| --- | --- | --- |
| GET `/profile-qr/` | Optional single `kind=worker` or `kind=pharmacy` | Side-effect-free own-code state; null token before creation |
| POST `/profile-qr/` | `{kind}` | Explicit idempotent own-code creation |
| PATCH `/profile-qr/` | `{kind, enabled?, pharmacy_ids?}` | Saved owner controls and eligible choices |
| POST `/profile-qr/rotate/` | `{kind}` | New opaque token; previous token immediately unavailable |
| POST `/profile-qr/resolve/` | `{token}` | Minimal profile and authorized pharmacy choices |
| POST `/profile-qr/invite/` | `{token, pharmacy_id, request_id}` | Minimal canonical invitation receipt |
| POST `/profile-qr/apply/` | `{token, pharmacy_id, request_id, application?}` | Minimal canonical application receipt |

Success responses are HTTP 200. A malformed or duplicated query value is a validation error. The token and `request_id` are UUIDs; the native client generates its request UUID cryptographically.

`ProfileQrOwn` contains `kind`, nullable `token`, `enabled`, selected `pharmacy_ids`, `eligible_pharmacies`, and `available_kinds`. `ProfileQrResolution` contains only `kind`, `profile: {display_name, role}`, and `pharmacies: [{id, name, suburb, state}]`. Neither exposes the resolved account ID, email, phone, birth date, identity documents, payment information, or referees. The existing under-18 first-name-only presentation is preserved without an email fallback.

`ProfileQrActionResult` contains `kind`, canonical `id`, `pharmacy_id`, original operation `status`, and `replayed`. It does not return an invitation token, reusable link, or application body. A replay reports the original operation receipt; it is not a promise that a later decline or rejection has been reversed.

Shared Core exports `getProfileQr`, `createProfileQr`, `updateProfileQr`, `rotateProfileQr`, `resolveProfileQr`, `inviteProfileQr`, and `applyProfileQr`, plus all typed inputs and results. Transport remains in `shared-core/src/domains/memberships/profileQr.ts`; native code does not assemble separate HTTP requests.

## Supporting entities and ownership

`ProfileQRCode` is necessary because stable, revocable, user-owned discovery identities do not exist in the canonical invitation-link model. It stores one random UUID token per user and kind, enabled state, and the representative's explicit pharmacy selection. It contains no duplicated profile data or consent state. Tokens are discovery handles, never authorization credentials.

`ProfileQRActionReceipt` is necessary to distinguish a retry from a fresh action after an unknown network outcome, including retries after a decline or rejection. A unique `(actor, request_id)` key stores a SHA-256 digest of the normalized input and minimal original result identity/status. It stores neither the raw QR token nor the raw private application body. Same-key input changes fail; a consumed key cannot reopen a rejected application or declined invitation. This follows the existing durable consumed-key approach rather than inventing a new replay expiry policy.

Both supporting models belong to the installed `memberships` app. Migration `memberships/0001_initial.py` creates only the new supporting tables and pharmacy-selection join table. It depends on the existing user model and `client_profile/0114_ahpra_provider_stages`. Existing canonical models retain their tables and `client_profile` labels; there is no new behavior in the `client_profile` compatibility surface.

The existing `MembershipApplication.invite_link` relationship remains populated by an internal inactive, expired canonical link when applying through a permanent profile QR. That record provides the existing required application context and history; its token is never disclosed or accepted as a reusable QR shortcut. Validation failure or an existing accepted membership rolls the internal link back together with the action. There is no separate QR application table, approval engine, or favourites list.

The composition account-erasure boundary invokes memberships-owned cleanup for the subject's codes and consumed request keys. This matters because account erasure anonymizes a retained user row rather than necessarily deleting it.

## Current authorization, idempotency, and locking

Resolve, configuration, and every action recheck present account lifecycle, eligibility, current pharmacy scope, and code state. Disabled, paused, deleted, ineligible, self-targeted, or Explorer operations fail without disclosure or membership writes. Managers cannot share or act for pharmacies outside their current authority. Rotation or disabling invalidates old code actions even when a request receipt already exists.

Mutation lock order is pharmacy, participating users in ascending ID order, code, then canonical membership/application. Updating a representative's pharmacy selection locks the selected pharmacy rows before user/code rows, avoiding the foreign-key lock inversion with an in-progress connection. Approval and rejection use the same pharmacy-first order and recheck the deciding account's lifecycle and authority after waiting.

Concurrent identical actions create one canonical record, one receipt, and one notification. A new request key can reuse an already pending targeted invitation. An identical pending application is reused without altering its submitted snapshot; a changed pending application is refused instead of silently overwriting it. Receipt-write failure rolls back the canonical write and any internal link, with notifications only after commit.

The canonical application intake helper now enforces the existing active-membership limit itself, so the new entry point cannot bypass the limit previously checked by the generated-link view. Its `ApplicationRefused` exception is translated to the original HTTP error contract rather than surfacing as a server error.

Independent review also found that existing approval readiness and default employment type were computed before locks. Those existing calculations now run after the fresh pharmacy/application reads. A pharmacy enabling its existing payroll option while approval waits cannot bypass existing TFN/super readiness or employment-term requirements, and a reviewed role change selects the current role's existing default. No payment, employment, or commercial policy is changed.

## Existing invitation behavior deliberately preserved

The existing canonical regression `test_revoked_inviter_receives_no_worker_responses` establishes that an outstanding targeted invitation remains acceptable after the sender loses pharmacy or organization scope, while notifications go only to current controllers. An initially proposed additional acceptance-time scope rejection conflicted with that established contract. It was removed; the original test is unchanged, and a QR-specific test now proves the same acceptance and notification behavior.

The original disabled/deleted inviter checks, lifecycle pause fence, invitation expiry, Explorer-upgrade consent, staff categories, membership cap, and recipient identity checks still apply. QR-token revocation stops future discovery and QR operations; it does not introduce a second policy engine that retroactively changes an already issued canonical invitation.

## Native recovery integration

The parent checkout's new `features/profileQr/pending.ts` saves the exact pending request, including its cryptographic request UUID and only the submitted application fields, in Expo SecureStore with device-only keychain accessibility. The record is partitioned by API environment, account ID, and the native JWT `sid`. The session ID survives refresh rotation but changes with a fresh login. Auth credentials and scanned profile display data are not copied into the record; application phone/date-of-birth values are never stored in plaintext AsyncStorage.

The connection component verifies durable persistence before sending. Leaving the screen, losing connectivity, or receiving a timeout/server error retains the same request. Remount/restart can render a generic recovery view and explicitly retry that request without fetching or displaying the previous person's private profile. A definitive response clears only the matching request after verifying its result kind, result identity, pharmacy, status, and cleanup. Malformed or mismatched success responses retain the saved request. Logout/login generation invalidation synchronously fences pending work and serializes secure deletion; a new account or session cannot recover or replay the old request even if deletion fails.

The component checks both current session and interaction eligibility before sending, including after a storage wait. It may safely accept an already-sent result while blurred, but does not initiate a new mutation from a stale handler. Parent route focus and AppState guards control scanner visibility and permission completion. These tests exercise production TypeScript/components with mocked native capabilities; they do not claim physical camera decoding or device keychain execution.

## Verification and remaining integration

The final immutable backend cohort is recorded in `evidence/profile-qr-20261201/acceptance.json` and the accompanying PostgreSQL log. It includes QR HTTP journeys, real lock-contention cases, current approval readiness, existing invitation/application/Explorer contracts, account erasure, ownership boundaries, and billing decomposition boundaries. PostgreSQL runs with `fsync=on`; SQLite results are not used as lock evidence.

Additional completed lane checks:

- Shared Core QR transport: 5 passing tests; with existing membership actions: 22 passing tests.
- Shared Core TypeScript compilation: pass.
- `makemigrations --check --dry-run`: no model changes missing from migrations.
- Strict module-import graph, all-cycle check, and approved-edge baseline: pass; no new domain cycle or ownership exception.
- Independent post-lock approval regressions: 38 passing PostgreSQL tests, with fail-before controls demonstrating the stale readiness/default defect.
- Durable native store, full connection-component recovery, existing auth startup, and auth-client cohorts: 55 passing tests, zero skips.
- Native TypeScript compilation after durable recovery changes: pass.

The parent integration lane regenerates the runtime import ledger once all lanes are combined, adds the explicit PostgreSQL CI labels, and supplies final source-bound consolidated evidence. No architecture baseline is weakened. The required PostgreSQL labels are `memberships.test_profile_qr`, `memberships.test_profile_qr_postgres`, and `memberships.test_profile_qr_approval_freshness_postgres`.

Android/iPhone runtime screenshots and any hardware limitations belong to the parent native acceptance evidence. This backend lane does not claim camera hardware, physical device, deployment, merge, or production acceptance.

## Original CI regression repaired

The original base's Shared Core CI run `46565567657`, backend job `142363492503`, failed one of 1,732 tests in the “Promoted domain app and architecture contracts” step (166 PostgreSQL-only skips in that SQLite cohort). `FoundationDependencyTests.test_only_exact_compatibility_facades_import_feature_owners` correctly identified three forbidden imports of `shifts.models` from `core/recovery_engine_fixture.py`. This was a disposable, guarded synthetic recovery harness placed in the operational foundation package.

The helper moved unchanged to the existing `backend/testing` package. Only the candidate recovery fixture and its test-module import paths changed. The original architecture assertions, compatibility exception set, and recovery invariants remain unchanged. The original failing guard, backend ownership checks, and real PostgreSQL recovery omission/corruption controls now pass together: 37 tests, zero skips, 59.607 seconds. The strict import graph reports 132 module-level edges, 66 delayed edges, zero mutual pairs, and zero unapproved edges. The original failure excerpt, repaired test log, graph result, and source hashes are recorded beside `acceptance.json`.
