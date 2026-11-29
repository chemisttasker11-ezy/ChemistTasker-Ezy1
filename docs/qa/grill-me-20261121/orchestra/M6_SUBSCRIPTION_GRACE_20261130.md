# M6 subscription renewal grace — source and runtime evidence

## Owner decision and canonical path

The final plan, section I, carries GM16-Q09, GM16-Q10 and GM17-Q14: retain the period already paid and provide seven days of warning and grace after a missed renewal. This batch implements those decisions through the existing `OwnerSubscription`, signed Stripe event receiver, account authority, subscription projection, platform-fee discount and M14 alert outbox. It does not introduce another subscription or notification engine.

Initial unpaid purchases do not obtain renewal grace. Intentional cancellation retains only the known paid period and does not create a new unpaid window. A provider cancellation caused by failed payment preserves an existing seven-day deadline. Base-plan and extra-seat invoices have independent provider identities and paid-through dates; a paid extra-seat invoice can no longer overwrite the base plan's period.

`SubscriptionRenewalGrace` stores one immutable deadline per provider invoice. The start is the later of the verified previously paid period and the renewal invoice's due date. Retried webhooks and later failed attempts cannot restart that window. Access and seat projections enforce the deadline directly, even before the expiry task runs. The expiry worker and invoice-paid handler take the same account lock. Payment recovery is monotonic and old invoices cannot move the paid period backward or clear a newer unpaid renewal.

The new extra-seat paid-through field is deliberately not populated from the base plan date. At the first missed renewal after upgrade, an absent period is reconciled from that exact customer's exact subscription's paid invoice history. Unrelated, unpaid and unproven receipts grant no grace. A newly bound checkout also records its verified paid invoice period when the invoice event preceded checkout binding.

## Delivery and clients

The mandatory money alert kinds are `subscription_payment_failed` and `subscription_grace_ended`. Their existing app receipts persist the precise UTC deadline; delayed email delivery reuses that body. An allowlisted `deadline` argument is accepted only for these two kinds. App and email delivery remain in M14. Email links to the authenticated billing account; the private Stripe invoice URL is returned only through the authorized subscription endpoint, after validation against Stripe's invoice hosts.

Both Vite and Expo show the outstanding renewal and its deadline, including after grace has expired, and open its saved Stripe invoice. Reads, navigation and late responses are fenced by session and screen lifetime. Organization billing reuses the same subscription screen with an explicit pharmacy context and an Organization Admin gate. The shared checkout API now preserves that pharmacy ID. The server still checks authority for every operation.

The established organization entitlement fallback may use an owner's active plan. That fallback must not reveal the owner's private renewal invoice. The billing read therefore takes renewal actions from the primary organization account while preserving the existing entitlement selection. Tests exercise both directions: owner invoice secrecy and an organization's warning remaining visible when an owner's plan supplies fallback entitlement.

## Verification

- `billing` plus `notifications.test_alert_foundation`, using normally migrated retained disposable SQLite: **264 tests: 252 passed, 12 PostgreSQL-only skips**. This includes 19 renewal tests, existing entitlement/order/account/seat contracts, payment and refund paths, and mandatory-alert delivery. Two history-reconciliation cases were added after the PostgreSQL run had discovered its tests; both passed in this owning-package run.
- `billing.test_subscription_grace` plus `billing.test_subscription_grace_postgres`, on a fresh private PostgreSQL **17.12** server: **20 tests passed, no skips**. The three independent-connection interleavings prove recovery before expiry, expiry before recovery, and concurrent failed-payment retries. Each observes PostgreSQL lock waiting with bounded database timeouts.
- Actual Vite/Expo TSX callbacks: **20 passed** across `subscriptionGrace.test.mjs` and `organizationBillingScope.test.mjs`. Cases include active and expired recovery, account/unmount boundaries, checkout pharmacy context, allowed organization scope and rejected operational chief-admin controls.
- Shared billing API: **6 passed**. Shared-core TypeScript build and Vite application typecheck passed. Django migration drift: **no changes**. Import graph: **115 module-level / 60 delayed edges, zero mutual pairs**; no baseline allowance changed.
- The final email-link extension has its own focused renewal/M14 rerun. Provider responses and SMTP are disposable captured fixtures. These checks are not a claim of live Stripe acceptance or production delivery.

Reproduction uses the repository workflow's synthetic test environment and the recovered Python runtime. The PostgreSQL runner starts an isolated child server and synthetic database and stops it after the tests. No shared database, real account or deployment was used.

Local evidence: `lanes/billing-grace-final.log`, `billing-grace-postgres.log`, `billing-grace-warning-final.log`, `billing-web-typecheck.log`, `billing-migration-check.log`, and `billing-architecture.log`. The repository contains the regression tests; these temporary logs are not release substitutes.

## Integration and remaining work

Root owns the hourly schedule and route for `billing.tasks.expire_subscription_grace`, and the final combined runtime-cycle ledger. Root must preserve its M15 alert delivery guard, hub-tag and moderation catalogue additions while merging the focused deadline extension in `notifications/alerts.py`. The mobile handoff lane owns native notification routing for the canonical owner/organization billing links.

This batch does not mark all M6 complete. Owner-authorized cancellation at renewal is the next separate batch. Root owns the missing Pills reserve/return lifecycle and the M5 four-versus-six-month posting correction. Platform booking-fee checkout still has no configured platform GST tax invoice. GM16-Q15 already confirms GST registration; the exact legal issuer, ABN and inclusive/exclusive price authority must be established. Worker invoice GST calculations and PDFs already exist and are not replaced.

## Primary provider references checked

- [Stripe subscription webhook guidance](https://docs.stripe.com/billing/subscriptions/webhooks) — failure and recovery events and provider status.
- [Stripe invoice object](https://docs.stripe.com/api/invoices/object) — subscription ancestry, invoice state, due date, hosted invoice and service lines.
- [Stripe invoice listing](https://docs.stripe.com/api/invoices/list) — customer/subscription/status filters used for verified historical paid receipts.
- [Stripe cancellation guidance](https://docs.stripe.com/billing/subscriptions/cancel) — scheduled cancellation and paid-period semantics.
- [Stripe period-field API change](https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end) — current subscription items carry their own periods; unpaid future dates are not used as proof of payment.
