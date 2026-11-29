# M6 cancellation at renewal — source and runtime evidence

## Owner decision and canonical implementation

GM16-Q16 in `codex-handover/research/answers-all-379.txt` authorizes cancellation in the app at renewal. GM16-Q09 retains the period already paid. GM16-Q10 keeps additional seats through their own renewal and preserves the separately approved missed-payment grace.

The existing billing account resolver remains the authority: a standalone owner, or an authorized owner/Organization Admin for the selected pharmacy. Operational chief-admin membership alone cannot change billing. Organization entitlement fallback never exposes or authorizes cancellation of the owner's private subscription.

`GET /billing/subscription/cancellation/` is a non-cached, read-only preview. It verifies the current Stripe customer, subscription identity, recognized single price, and actual component end dates. Its confirmation token binds the account, customer, both provider identities and dates. `POST` requires explicit confirmation, a UUID request key, the preview token and either the whole subscription or extra seats alone. A changed account or renewal period requires a new review.

`SubscriptionCancellationRequest` is the durable receipt. The intent commits before provider mutations. Each component then takes the same account lock and its own receipt lock, rechecks current actor authority and provider identity, and records its outcome independently. A confirmed base cancellation survives an unknown extra-seat response. Replaying the same request never rolls back a completed component or silently targets a replacement plan. The API reports pending, blocked or confirmed accurately.

The only new provider mutation is `Subscription.modify(..., cancel_at_period_end=True, idempotency_key=...)`. The request does not change items, amounts, payment collection, refunds or invoices. Each component has a stable receipt-based idempotency key. Unknown replies remain pending; retries retrieve current provider state before deciding whether another update is necessary. Existing period-end or custom `cancel_at` schedules retain their current date. The app does not extend an already scheduled cancellation to a later period.

Base and additional-seat end dates remain separate. Access and seat projections enforce their cutoff even if webhook delivery is delayed, while an existing renewal grace keeps its original deadline and debt. Verified replacement checkouts clear the old component's cancellation date. A new base plan preserves still-valid separately paid additional seats. An initial paid invoice arriving before checkout retains its established paid-through date; unrelated checkout saves do not overwrite it.

Seat changes pause while the current component has a scheduled or pending cancellation. Once the additional-seat subscription has actually ended and its provider identity is cleared, a later additional-seat purchase is allowed. Cancellation does not create a second subscription or bypass the existing replacement-provider guard.

## Clients and retry worker

Vite and Expo reuse the existing owner billing screen for both owner and explicit organization pharmacy contexts. The dialog fetches current provider dates before asking for confirmation. It distinguishes cancelling the whole subscription from extra seats only, explains the separate dates, retains the same request key after an unknown reply, and resumes a pending server receipt after reopening. A pending or blocked result is never presented as completion.

Every read and mutation is fenced by session and screen lifetime. The web portal invalidates immediately when the canonical browser-session generation changes. Native uses the current authenticated identity and session generation. Closing, late responses and double taps cannot initiate or complete another account's cancellation.

The periodic worker is `billing.tasks.retry_subscription_cancellations`. Root owns its 300-second beat entry. It rechecks the actor's current authority and current provider identity before mutation. The migration is `billing.0010_subscription_cancellation`, following the renewal-grace migration. Root must retain its independent queued-renewal-alert delivery policy when merging the five-line entitlement extension in `subscription_grace.py`.

## Verification and limits

| Check | Result |
| --- | --- |
| Entire `billing` package plus `notifications.test_alert_foundation`, normally migrated disposable SQLite | 291 tests: 277 passed, 14 PostgreSQL-only skips |
| Cancellation, cancellation concurrency, renewal grace, grace concurrency and provider-status regressions on fresh private PostgreSQL 17.12 | 52 passed, no skips |
| Actual Vite/Expo cancellation, grace and organization-scope TSX callbacks | 46 passed |
| Shared billing API contracts | 7 passed |
| Shared-core build and Vite application typecheck | Passed |
| Django migration drift | No changes detected |
| Import graph and existing cycle baseline | 115 module-level edges, 60 delayed edges, zero mutual pairs; no allowance changed |

The PostgreSQL race contracts observe lock waiting on independent connections. Concurrent identical confirmations produce one durable intent and one mutation per component. A separate connection sees the committed pending intent before the first provider mutation, then sees the base confirmation before the additional-seat mutation. The initial PostgreSQL run exposed a nullable-actor outer join in a `FOR UPDATE` query; the lock now covers only the account and receipt, and the actor is resolved separately.

The final owning-package run additionally verifies existing out-of-order invoice/checkout regressions, recognition of a provider's custom cancellation date, and the installed Stripe SDK's separation of the idempotency request option from the single cancellation parameter. These last two cancellation cases were added after the PostgreSQL run discovered its tests; their final evidence is the owning-package run. No claim is made that those two cases ran on PostgreSQL in the 52-test result.

Provider responses are synthetic. Cancellation fixtures forbid raw Stripe HTTP transport, and worker threads are joined before fixture stubs are removed, including on failure. The successful PostgreSQL invocation additionally blocks the SDK's synchronous and asynchronous raw transport for the entire process. A failed earlier concurrency assertion had allowed a worker to outlive its mocks and attempt a blocked retrieval; automatic review rejected resuming that execution. The corrected offline run replaced it. There is no live Stripe acceptance, real card, actual customer, hosted PostgreSQL 16, device/browser acceptance or production delivery claim here.

Reproduction uses the repository's synthetic `core.contract_test_settings` and `core.postgres_test_settings`, the exact installed runtime, and the committed regression modules. The local PostgreSQL runner starts and stops a fresh private PostgreSQL 17.12 server. Local logs are `lanes/billing-cancellation-owning.log`, `billing-cancellation-postgres-offline.log`, `billing-cancellation-clients.log`, `billing-cancellation-web-typecheck.log`, `billing-cancellation-sdk.log`, and `billing-cancellation-drift.log`.

## Provider contract checked

The installed and locked SDK is `stripe==14.4.0`. Its real `Subscription.modify` path is exercised without network access, verifying a POST to the exact subscription resource with only `cancel_at_period_end` in the API parameters and the stable key in request options.

- [Stripe cancellation guidance](https://docs.stripe.com/billing/subscriptions/cancel): period-end cancellation preserves the period already paid; scheduled changes use `cancel_at`; pending invoices/prorations are not forgiven; the update and actual deletion events have different meanings. We never use `canceled_at` as the entitlement deadline because it can be the request time.
- [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests): use a stable key for retries of the same parameters. Keys may be pruned after 24 hours, so the local durable intent and current-provider reconciliation remain necessary.
- [Stripe item-level period change](https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end): current API versions use subscription-item periods. The adapter accepts those and the older top-level field.

## Remaining M6 work

Cancellation at renewal, seven-day renewal recovery and invoice reminders are implemented slices, not proof that every M6 launch prerequisite has closed. Root/mobile owns the Pill return lifecycle. The platform GST tax-invoice request/persistence path is a separate next slice. Owner GM16-Q15 already confirms ChemistTasker is GST registered. The exact legal issuer, ABN, inclusive/exclusive price authority and verified Stripe invoice/tax configuration remain external prerequisites; none are invented in this batch. Worker service invoices already have their own GST-capable path.
