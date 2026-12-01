# Queued booking-reminder authorization — 1 December 2026

## Recovered scope

The final workspace inventory found a committed booking-reminder correction that was outside the earlier publication manifest. Its local source was `af53cde53a76b8292d4c853cf56e8b42aef4fb3e`, with sole parent `e7f476a3f0c1b95213e2386d6198c1a7f38c3393`. The original worktree and its evidence remain preserved. This continuation reviews that correction, resolves an existing test-fixture incompatibility, adds focused dispatch controls, and registers the controls in the established CI commands.

The publication is based on the already-published route-test correction `a4c911e8c99b5b4c0131d9a6316a781763cde766`. Its web correction remains included. The six approved owner policies, reminder timing rules, commercial rates, payment settings and native business journeys are unchanged by this reminder work.

## Problem and resulting behavior

The existing scheduler checks a confirmed outside-worker occurrence when it records a 24-hour or 2-hour reminder. A queued event can outlive that decision: cancellation, an accepted start-time change, or a change of recipient can occur before the email worker or a queued socket message executes. The two booking-reminder kinds previously lacked their own current-booking policy at those delivery boundaries.

The recovered correction registers both kinds with the existing notification authorization interface. Before delivery, it matches the durable receipt to the current assignment and recipient, an accepted source offer for the same shift and worker, the confirmed occurrence and schedule version, and the exact canonical destination. Cancelled, reassigned, malformed, superseded or mismatched receipts are refused. Dispatch also requires the applicable reminder window to remain active.

Current inbox access has a separate purpose. A reminder for the same still-confirmed schedule remains readable after its delivery window closes; an ordinary mark-read update can still reach its recipient. A new delayed notification is suppressed after the window expires. Cancellation or an accepted reschedule revokes the superseded receipt for inbox reads and both created and updated socket messages.

The extracted schedule calculation retains the original eligibility and UTC timing arithmetic, including frozen occurrence selection, timezone handling, late-confirmation exclusions and idempotent event keys. The change introduces no holiday, payroll, booking-price or owner-policy decision.

## Integration review

All six application files in the recovered correction remain byte-identical to the reviewed `af53cde5` versions. The existing account-intent fixture was the sole backend caller found to write a callback directly into the private policy dictionary. The new policy representation stores separate read and dispatch callbacks, so that fixture produced a `TypeError` and a 404 where its existing authorized-inbox assertion required 200.

The fixture now uses `configure_alert_delivery_policy` inside its existing restoration scope. Every one of its 29 test method bodies is unchanged. Existing single-callback registrations still apply the same decision to read and dispatch. Missing registration and invalid dispatch-policy configuration remain refused.

Six additional controls exercise the public policy interface and the actual ticket-authenticated ASGI middleware, router, channel layer and notification consumer. They cover valid delivery, expired created-message suppression with current read/update access, canonical cancellation, accepted rescheduling with successful delivery of the new version, and a dispatch-policy exception. A following counter message acts as a processing barrier, so a suppression assertion cannot pass merely because a queued message was left unread or a timeout expired.

## Bounded local execution

The root review used an isolated SQLite test database, the full migration graph and explicit synthetic provider configuration. Email was captured locally. No provider credentials were inherited.

| Check | Recorded result |
| --- | --- |
| Existing account-intent scope test on pristine recovered source | 1 executed, 1 failure: authorized inbox returned 404 because the fixture inserted a raw callback into the changed private map |
| Corrected focused cohort | 133 executed: 119 passed, 14 skipped, zero failures or errors; test phase 20.032 seconds |
| New dispatch controls | All six passed within the focused cohort |
| Source stability | All 11 application, test and CI files had identical before/after hashes during the successful run |
| Independent source and execution review | Clear for integration; PostgreSQL, staged worker and release acceptance remain separate |

The fourteen skipped checks explicitly require PostgreSQL: one unfilled-reminder race, seven account-intent races and six notification-erasure races. They are not counted as passes. This cohort overlaps existing suites and must not be added to other cohorts as a unique project test total.

The executed command, from `backend/`, was:

```sh
python manage.py test \
  shifts.test_booking_reminders \
  shifts.test_booking_reminder_dispatch \
  shifts.test_unfilled_reminders \
  shifts.test_account_intents \
  notifications \
  core.test_foundation_startup \
  core.test_foundation_dependencies \
  core.test_package_c_composition \
  --settings=core.contract_test_settings --noinput --verbosity=2
```

An initial isolated-checkout startup attempt lacked the canonical shared-core skills registry. No test executed in that attempt. The checkout was populated with the unchanged registry before the negative reproduction and successful cohort; that setup failure remains preserved in local evidence.

## CI registration and evidence identity

Both `shifts.test_booking_reminders` and `shifts.test_booking_reminder_dispatch` are added to Shared Core Consolidation's PostgreSQL command and to Full Isolated QA's affected ordinary and PostgreSQL commands. Shared Core's ordinary shifts discovery also includes them. Every previous label, setting and timeout is retained.

The two prior CI files were fetched directly from GitHub. Removing only the added test labels restores each public predecessor byte-for-byte. No credential, provider value or permission changes are included.

| Local evidence | SHA-256 |
| --- | --- |
| Existing account-intent failure log | `3b1afc5d0ceeb44ec2a4079d87dcde7558c3b2c3208c3de035f28c59bfdd700b` |
| Successful focused execution log | `c489c26413113a08c684641b456f3f0e7ba2be29ee260dfbdc5c8b59d3285a9d` |
| Successful command/source receipt | `062d0d716f83d334a167eb312ee0270c4629a83c11cfb099a12a51addf115fc4` |
| Independent 11-file source review | `41816053440518609e53167c571c2f7a3d5839b41b70b30c896c12ccf83ddaa4` |
| Independent bounded validation review | `40b73454632812804241a4923d7a6328fef66657724fababc2006b7c14f237a8` |
| Unchanged public CI provenance | `9e194b0a73d9ae75a10d138fb50615ba99ea3144ad2a44493844fd768445a897` |

Raw logs and the preserved recovery history are not part of this source publication.

## Remaining acceptance

Hosted checks must execute the published combined source, including the added PostgreSQL labels. Earlier `e7f476a3` results remain evidence for their original source and commands; they do not establish this new backend continuation's acceptance.

Configured staging still needs a queued-worker/beat journey that records a valid reminder, applies a cancellation or accepted start change before dispatch, and observes the provider-side outcome. The current checks establish authorization at the existing delivery boundaries; they introduce no new atomic guarantee between a push/socket provider send and a simultaneous booking mutation. Installed-device, real provider, staging, private-storage recovery and the remaining recorded owner-input obligations retain their existing acceptance status. This document is not release or deployment authorization.
