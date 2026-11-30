# Confirmed-booking pending-intent cleanup — 30 November 2026

Owner source: answer row 102, GM-12-Q21, and final plan section F: once a worker wins a confirmed booking, close their genuinely clashing pending applications and offers and tell the affected parties.

Baseline: `84486a325c1cd3cc581b6aa32c247852693a8d29`, with the unfilled-reminder task-registry entry already present on integrated main. The local prerequisite commit containing that single expected entry is not a separate feature for integration.

## Actual gap and implementation

Existing `expire_competing_offers` handles losing applicants on the same posting. It does not clean up the winning worker's pending intents on other postings. `shifts/clashing_intents.py` now performs that separate action after `finalize_shift_offer` commits. A five-minute recovery task reads durable confirmed assignments and remaining pending intents, so a lost callback does not lose the work.

The confirmed source must be a current, unreleased assignment from an accepted posted booking. Unpaid acceptance, a checkout success redirect, a released assignment, and internal draft work do not qualify. The worker and source assignments are reread after the worker lock is acquired.

For each other posting, cleanup follows canonical Shift → AHPRA profiles → offers → worker locking. It never acquires another posting lock while the winning transaction still holds the worker/profile locks. Worker locks retain PostgreSQL `NO KEY UPDATE`, allowing cross-party notification foreign keys without surrendering serialization.

UTC half-open intervals come from the booked occurrence, frozen timezone and wall times. Offer scope uses the existing accepted-occurrence selector, including exact multi-date selections. Application scope remains its original whole posting or slot. A genuinely overlapping intent closes as that intact intent; the implementation never silently trims accepted dates. Unselected recurring dates, adjacent work, other workers' intents, confirmed offer assignments, and internal roster postings remain outside this cleanup.

`ShiftOpportunityClosure` (client_profile migration 0105) records the reason, original intent/posting/pharmacy references, worker, confirming assignment reference, complete selected occurrence IDs and overlapping occurrence IDs. Closing an offer uses the existing declined state; closing an application removes its pending interest while retaining the audit. No confirmed assignment is removed or changed.

## Payment ownership

A narrow billing-owned signal checks durable `FulfillmentCheckout.original_shift_id`, selected offer IDs, payment links and legacy payment ledger rows under the existing Shift lock. Prepared, open, unknown, complete or payment-linked attempts retain their intent and reservations. An unmapped pending/paid/partially refunded or reconciliation-required ledger also retains its intent. A missing billing binding fails closed.

Confirmed provider expiry can make an intent eligible on a later recovery pass. Cleanup performs no provider call and does not infer payment from a transient response. An uncharged awaiting-payment offer that closes uses the existing `unpaid_offer_cancelled` callback. Existing expiry, late-payment reconciliation, compensation and refund flows retain ownership of financial outcomes. Aggregate posting payment state is refreshed only when the billing guard also clears its complete offer set.

## Notifications and access

The existing optional `offers` catalogue owns `clashing_intent_closed` app/email delivery, preferences, deduplication and claims. The audit and receipts persist in the same closing transaction; a receipt failure rolls the close back for recovery. Workers and current authorized managers receive established role-aware routes. The content explains that overlapping work was booked elsewhere and does not disclose the winning pharmacy or its manager.

Current-access policies apply to inbox/detail/read/count, queued email, WebSocket and push. A removed manager cannot reopen or receive the old receipt. The separately integrated current-access WebSocket consumer also rechecks already queued messages using the kind registry. No additional frontend route or billing engine is introduced.

## Verification and limits

`/workspace/scratch/08e399605b90/evidence/workforce-clashing-intents-04.log`: PostgreSQL 16, **93 passed**, unchanged source delta SHA-256 `bd45ab515c889b1fe1cef8d48946fa09f020af47e91cc19fe0365aac5e9ddcec`.

```text
shifts.test_clashing_intents
shifts.test_offer_withdrawals
billing.test_fulfillment_confirmation
core.test_task_contracts.TaskIdentityContractTests
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

The 17 new tests include the real acceptance/confirmation API and outer rollback; precise recurring/frozen/overnight scope; retained provider/ledger ownership including a nullable checkout FK; optional channels and revoked-manager receipts; retry after receipt failure; and missing billing binding. Four real PostgreSQL concurrency contracts prove duplicate cleanup deduplication, post-lock source freshness, opposing workers persisting cross-party receipts, and two confirmations already holding opposite posting locks. The last test isolates unrelated credential/rate evaluation while executing actual booking locks, overlap checks, assignment writes, commit callbacks and receipts; credential/payment behavior is also exercised by the unchanged fulfillment and date/rate suites.

`workforce-clashing-migrations-01.log`: migration drift check passed. `workforce-clashing-holidays-01.log`: offline holiday reconciliation passed with existing pending declarations. `git diff --check` passed. No source rate/calendar/golden was changed, and no live provider or deployment was exercised.

The initial test run found two new harness mistakes (the notification push helper name and mock lifetime around on-commit execution). Both were corrected; no production workaround or test assertion relaxation was used. Pending provider-owned intents intentionally remain until existing reconciliation confirms they can safely close.

Follow-up review replaced a 404 assertion against an invalid mark-read URL with both real collection `mark-read/` routes. The current test proves both inbox lists/counts hide the revoked receipt, both read operations return `marked: 0`, and its durable `read_at` stays null. `workforce-clashing-read-01.log`: PostgreSQL 16, **1 passed**, production unchanged, source delta `4908e34294149cb0ce8aad31c55845b65a6257d1ae7bd7a4d8b6edf4bf1f42f7` on `ee7d57f7`.
