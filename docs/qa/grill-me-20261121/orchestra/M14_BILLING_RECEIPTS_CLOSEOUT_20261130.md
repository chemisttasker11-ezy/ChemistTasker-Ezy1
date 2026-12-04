# Billing receipt closeout — 30 November 2026

Owner rows289–293 require mandatory money notices through the existing M14 catalogue. This is an adapter into current billing ledgers, not new fee, tax, cancellation, credit, refund or subscription entitlement policy.

## Delivered behavior

- A paid platform checkout creates one mandatory app/email receipt per canonical payment, including a reconciliation warning when applicable. A receipt explicitly does not claim the worker was booked. Existing booking confirmations and required reconciliation actions remain separate facts.
- Confirmed provider refunds produce one notice per monotonically increasing cumulative amount, for ordinary, partial and automatic full refunds. Repeated or older callbacks do not create another notice. Refund initiation policy is unchanged; this hook only reports existing confirmed refund facts. Historical duplicate_payment_refund receipts receive current financial access guards.
- Subscription checkout and invoice.paid both feed an immutable provider-invoice receipt. Unique invoice identity deduplicates either callback order. Customer, subscription, component, currency and integer paid amount are verified; a first verified invoice arriving before checkout binding is supported. The new receipt never grants access or rewrites a paid-through date. Zero amount is explicitly reported as zero, not a cash charge.
- Frozen checkout organization scope selects current billing administrators. Standalone notices require the current billing owner while the shift survives; a deleted legacy shift retains only its canonical payer receipt. Operational roster authority does not imply billing access. Exact destinations are the authenticated own-alert inbox.
- Private contents are reauthorized for inbox list/detail/count/read, email, WebSocket and push. A typed unavailable-recipient refusal can be skipped per recipient without rolling back a confirmed financial fact. All other persistence failures still roll back for provider retry. The command actor's own permission requirements are unchanged.
- Existing invoice attachment emails, actual refund submission and provider tax-invoice configuration remain on their established protocols. No provider transaction or external message was sent during tests.

## Verification

Real PostgreSQL cohort:175 tests passed, zero failures or skips, immutable source delta4a7ce10acd152b85a1b55c5200950cdbae2fb77b36f1d741c9e3049160fc24b7 on base1815d0da. Includes20 new cases, actual signed-event API routing with fake provider objects, mandatory-channel preferences, exact replay, invalid invoice facts, actor/scope separation, rollback and three independent-connection PostgreSQL races (duplicate invoice, duplicate refund and committed audience revocation between selection and content). Evidence: `evidence/money-notices-pg-02.log`.

Migration drift check passed: `billing.0012_subscription_payment_receipts` is additive. Existing money records are not backfilled, deleted or altered. Final combined-source acceptance remains a separate gate.

Diagnostic run01 exposed three old global callback/count assumptions: adding a mandatory payment receipt correctly adds one app and one email callback alongside the existing booking action. Assertions now check each business receipt and each post-commit callback explicitly, preserving outage/replay/rollback requirements. The diagnostic command also named a nonexistent notification test module; the passing cohort uses `notifications.test_alert_foundation`.

Independent review caught an active former payer causing an automatic refund webhook to roll back at private-content resolution. All newly confirmed refunds now use the same current-recipient adapter. The regression covers both already revoked authority and a separately committed revocation while a callback waits. A final focused run retains an exact surviving-membership assertion after deletion.
