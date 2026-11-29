# Package A+B integration recovery — 30 November 2026

This is targeted implementation and Light Senior Review evidence for draft PR #280. Package C remains on HOLD. No merge, deployment or live payment has been performed. Full package acceptance belongs to the final cumulative candidate, after remaining implementation is integrated.

## Connected behavior reviewed

- M6 renewal grace uses the persisted original seven-day deadline for base and seat subscriptions independently. A failed renewal cannot silently create a second recurring subscription. Queued emails recheck current plan identity, unpaid grace state, recipient billing authority and the authenticated destination before SMTP starts; recovery or revoked authority suppresses an obsolete email. A temporary authorization-read failure leaves the durable event pending.
- The invoice reminder task and renewal expiry task are registered with Celery beat. Read-time entitlement checks enforce the exact grace deadline even before the expiry task runs.
- M18 keeps only availability changes, private shift notes and optional locum arrival evidence in an encrypted, bounded phone queue. Original request keys survive unknown outcomes. Booking, payment and payroll actions cannot enter it. Server receipts prevent duplicate mutations; conflicts retain the local draft for review.
- Private evidence and availability responses, including validation and authorization failures, carry `private, no-store` and vary on Authorization and Cookie. Real account erasure invokes the attendance-owned evidence cleanup through the composition port while retaining booking history.
- The real M1 finalizer marks outside assignments as rostered too. Arrival eligibility now uses accepted booking provenance and actual staff membership. A test traverses finalization, the confirmed-shift API and arrival evidence. A source-less internal staff assignment does not gain the locum feature.
- Native organization billing navigation reads the authenticated organization membership, because the account role is `ORG_STAFF`. It accepts the same persisted action path as the inbox, checks session teardown and preserves pharmacy scope. Push delivery now includes that saved action path and the notification ID, rather than requiring a client fixture to invent them.
- Pills return notices are mandatory in-app only, consistent with the owner decision. A pending legacy email row cannot bypass that channel policy. The return producer is separately reviewed before integration.

## Targeted local evidence

These runs were performed during integration and are not represented as a final all-package pass.

| Scope | Observed result |
| --- | --- |
| PostgreSQL 17.12: grace, concurrent renewal handling, alert foundation, private evidence, offline availability and account-delivery resilience | 68 passed; no skips |
| Actual Vite/Expo billing handlers, reminder confirmation/session isolation and pharmacy-local posting window | 39 passed; no skips |
| Native queue, actual notification inbox/push callbacks and availability draft/confirmation behavior | 82 passed; no skips |
| Dedicated mobile lane: fresh PostgreSQL offline migrations, replay, booking revocation and real lock waits | 45 passed; no skips |
| Dedicated mobile lane: actual finalizer → confirmed-shift projection → arrival evidence, occurrence and required holiday/engagement/pricing guards | 58 passed; no skips |
| Shared build, Vite application TypeScript and Expo TypeScript | Passed at the reviewed integration snapshots |
| Runtime architecture graph and package-boundary checks | Passed; zero direct cyclic edges, 37 existing combined cyclic edges; source ledger regenerated without relaxing the baseline |

A local public-content retest overlapped a source cherry-pick during Django startup and loaded two different module versions. That run is invalid evidence. Subsequent backend verification uses a detached, immutable candidate checkout, so implementation can continue without changing the modules under test.

## Hosted recovery findings

At published head `48cffdb0693f4f501e44cb34ea1d85dfc9234d6b`, the production dependency audit, production container startup/PDF smoke, PostgreSQL concurrency, finalization, shared-core, Vite/Next/Expo build gates and security checks passed. Those results are evidence for that head only.

The remaining observed failures were investigated:

- The development container expected its normal source bind mount. Its CI smoke now supplies that mount; the production container continues to prove its own packaged source.
- The serializer run passed 1,066 of 1,067 tests. Its one outdated upload-path assertion expected the old public `chat/` prefix. The corrected private-path assertion is already in the M15 repair.
- The Vite browser run passed 193 journeys and failed the failed-upload draft-preservation case. The M15 composer repair passed that case in the later actual Chromium run.
- The Next hub-draft fixtures omitted the server's explicit authorship capability. The reviewed fixtures and negative read-only capability journey are in the Next recovery commit.
- The old isolated public-hub harness used Django's generic auth model and did not install onboarding. The actual public serializer now requires current verification policy. That harness now uses the common hermetic application settings and real identity/verification models; it does not replace the authorization policy with a permissive stub.
- Windows appearance differences remain a separate visual-review gate. Capturing a candidate image alone is not acceptance.

Real provider credentials, deployment acceptance, installed-device GPS/push/native-browser behavior and operational storage retention remain distinct from synthetic local tests. Do not infer those passes from TypeScript, mocks or server-unit evidence.
