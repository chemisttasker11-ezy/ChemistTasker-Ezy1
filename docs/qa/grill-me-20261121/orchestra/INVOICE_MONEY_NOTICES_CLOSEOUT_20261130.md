# M14 invoice money notices — 30 November 2026

## Scope and owner decision

This closes the existing invoice payment/status producers required by M14 and
decision 38 in `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md`: money changes
use mandatory app and email notices. It continues the canonical worker finance
and legacy invoicing paths. It does not introduce a new payment calculation,
collection route, invoice attachment protocol or financial ledger.

The root billing lane owns payment/refund/subscription notices. Its financial
audience helper comes from `5e610a89`. Local prerequisite `3f0ee5b7` copies only
that helper and its typed refusal; **do not integrate that prerequisite again**
when applying the invoice feature after the billing slice.

## Result

| Existing command | Durable source | Catalogue kind | Current audience |
| --- | --- | --- | --- |
| Canonical partial payment or remaining-balance mark-paid | Existing `Payment` id/request key, exact invoice version and financial-source digest | `invoice_payment_recorded` | Issuer; currently authorized pharmacy recipients who may view that exact delivered/current-visible revision |
| Legacy sent to paid, or paid to sent | One `InvoicePaymentStatusChange` per actual transition, with invoice version and source digest | `invoice_payment_status_changed` | Issuer and current recipients allowed by the existing private legacy invoice boundary |

Both kinds use `/dashboard/alerts`. The private notice includes the invoice or
super-request number, version, and recorded payment amount/date or actual status
transition. Bank and super account snapshots are not included in the body. The
web/native finite verified-account route is owned by the separate client slice
(`7266107a`); this backend change does not add another client navigation path.

Canonical payment retries reuse the same payment/event identity. Historical
payments with unknown versions remain unbound; the migration does not guess a
revision or backfill notices. A newer unsent draft is never substituted for the
recorded payment revision. Changes to the receipt, its financial revision or its
invoice identity invalidate the old notice. Legacy status retries do not create
new audits, while a later real transition gets a new identity. A queued legacy
status notice is suppressed after a newer transition or document change.

The invoice and finance cores publish transaction-owned hooks. Composition binds
them to the existing alert catalogue, content and delivery policies. Receipts
are committed with the source command; mail and push start after commit. The
shared financial helper skips only an explicitly unavailable recipient. Storage
and unexpected resolver errors still roll back the source command and notices.
Existing pending-event recovery handles queue failures.

## Access and concurrency

Payment/status actions take the acting account before the invoice, matching
existing Save and legacy conversion. Account locks use PostgreSQL `NO KEY UPDATE`
so opposing users can persist each other's notification foreign keys. Scope is
checked again after the invoice wait. The legacy owner early return now records
its real sent/paid transition, and a stale pharmacy-manager read no longer
authorizes a later status write.

Received mark-paid passes the actual actor to the service and persists its
existing approval decision within the same transaction before the receipt is
emitted. A denial or receipt error rolls that approval back. The old direct
`invoice_paid` mark-paid notification is removed to avoid duplication; approval
notices and existing invoice-send/attachment delivery remain in their current
paths.

Current source and recipient checks protect inbox list/detail/count/mark-read,
push/WebSocket, and queued email. External invoices and private unsent drafts do
not gain a pharmacy audience from the new notice path.

## Schema

- `worker_finance/0010_payment_notice_binding`: nullable `Payment.invoice_version`
  and blank historical `notice_fingerprint`.
- `invoicing/0004_invoice_payment_status_change`: durable sent/paid transition
  identity with actor, version and digest; a database constraint limits the two
  permitted transition directions.

Neither migration changes historical amounts, payment states or source rates.

## Verification

Final real PostgreSQL 16 cohort: **130 tests passed**, including **22 new tests**
(15 contracts and seven concurrency tests). Evidence:
`/workspace/scratch/08e399605b90/evidence/invoice-money-notices-03.log`.

Source opening/closing head was
`3f0ee5b72c00ad19322716353dd7bc9d1c72d800`; tracked and untracked source delta was
`6e8bacc5538693e2edefd3d7a0100547082e0be1b85ef0366f4d814d2700a193` with
`unchanged=True`. This closeout note was added after that frozen source run.

The cohort included:

```text
invoicing.test_payment_notifications
invoicing.test_payment_notifications_postgres
invoicing.test_integrity
invoicing.test_delivery_postgres
invoicing.test_mark_paid_confirmation
worker_finance.test_m4_presentation_contract
worker_finance.tests.test_api.MarkPaidReceiptTests
notifications.test_alert_foundation
notifications.test_m4_inbox
```

The new PostgreSQL interleavings cover opposing canonical and legacy actors,
two payers settling the same remaining balance, both real HTTP mark-paid lock
orders, Save-before-payment revision binding, manager revocation after an actual
invoice lock wait, and independently committed recipient revocation between
audience selection and content resolution. The latter preserves the valid
payment/audit while refusing the revoked recipient.

Positive and negative contracts cover mandatory channels, exact amounts and
versions, same-key replay, unknown historical versions, private drafts/external
invoices, historical delivered versions, mismatched sources, current inbox/push/
email access, forged keys/destinations, and actual notification-storage rollback.

The isolated finance API/calculation/worksheet cohort ran 51 tests: **48 passed**
and three production-model-only cases were intentionally skipped there; those
three passed in the PostgreSQL cohort. Evidence:
`/workspace/scratch/08e399605b90/evidence/invoice-money-contracts-01.log`.

Migration drift check: **No changes detected**, same frozen head/delta and
`unchanged=True`. Evidence:
`/workspace/scratch/08e399605b90/evidence/invoice-money-migrations-01.log`.

The first expanded run exposed two attachment SMTP test fakes also intercepting
new eager payment-notice mail. The harness now captures the separate payment
notice queue during the blocked attachment send, preserves the original
single-attachment assertion, and additionally asserts one notice enqueue. The
final 130-test run includes both corrected interleavings. No live payment,
email, push provider or deployment was used.
