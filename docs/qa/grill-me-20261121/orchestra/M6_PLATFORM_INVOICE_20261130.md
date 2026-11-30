# M6 platform booking invoices — configured request and durable receipt

## Owner authority and boundary

GM16-Q15 in `codex-handover/research/answers-all-379.txt` confirms that ChemistTasker is GST registered and that its invoice should accompany payment. The final plan requires a separate platform invoice for the booking fee. This does not supply the legal issuer name, ABN, provider account and tax identifiers, or authority to increase an existing quoted total.

This slice therefore adds a configured Stripe invoice request to the canonical charged booking path. It preserves every existing quoted cent and refuses a new charged checkout when the required configuration is missing, inconsistent, exclusive, or unverifiable. It does not supply invented business details, increase a fee by ten percent, or treat a fixture as deployment configuration.

The canonical path remains `shift_payments.charge_shift_fulfillment` → `checkout_reservations.prepare_checkout/open_checkout` → the existing signed webhook receipt → `payment_events.handle_payment_checkout`. `platform_invoices.py` verifies invoice configuration and binds the resulting invoice to the existing `ShiftPayment`; it is not a new payment or invoice ledger. The invoice binding reuses existing fields; migration `billing.0011_subscription_purchase_receipts` adds only the durable recurring-purchase intent described below.

## Exact configuration contract

Root owns the sole settings entry: `BILLING_PLATFORM_INVOICE_CONFIG = env.json('BILLING_PLATFORM_INVOICE_CONFIG', default={})`. The object must contain exactly these fields. An empty default intentionally keeps new charged booking checkout closed.

| Field | Required evidence/value |
| --- | --- |
| `verified` | Boolean `true`, after the operator has approved this exact configuration |
| `issuer_name` | Approved legal issuer name, matching the provider account's company or individual name |
| `issuer_abn` | Approved eleven-digit issuer ABN, matching the provider's Australian account tax ID |
| `stripe_account_id` | Exact `acct_…` issuer account returned by the configured API key |
| `stripe_account_tax_id` | Exact `txi_…` account-owned Australian ABN tax ID; a customer tax ID is rejected |
| `stripe_gst_tax_rate_id` | Exact active `txr_…` Australian GST rate, inclusive and ten percent |
| `fee_tax_behavior` | Explicitly approved `inclusive`; exclusive or unknown treatment is refused |
| `automatic_invoice_emails_verified` | Boolean `true`, after the provider's automatic invoice email configuration has been checked |

These flags record operator approval; they are not government ABN verification or proof of actual email delivery. Each new or resumed checkout also retrieves the provider account, tax ID, rate, applicable fixed prices and existing customer. Account identity, Australian country, legal name, ABN ownership, test/live mode, rate type, inclusivity and fixed AUD amount must match. Existing deleted or tax-exempt customers are refused for review rather than silently producing a different GST treatment. Unknown and recurring prices cannot enter this one-time booking path.

The selected fixed prices must already specify inclusive tax behavior at Stripe. Server-priced locum items receive explicit inclusive behavior. In either case the app retains the existing integer amount and quantity. It does not recalculate the quote from a tax rate. A deterministic configuration hash becomes part of the frozen checkout intent and invoice metadata; changing configuration cannot mutate a saved intent or its idempotency parameters. Legacy unconfigured checkouts cannot be resumed into a new charge through this feature. Their already paid settlement remains supported.

## Invoice request, recipient and event binding

The final server-priced selection requests `invoice_creation.enabled=true`, the approved account tax ID, self issuer, explicit inclusive line tax rates, legal issuer/ABN footer, customer identity, and inclusive-tax rendering. The full canonical customer name is in the invoice description; the short custom field is bounded to Stripe's supported length. The platform billing contact receives the payment receipt. Invoice email delivery still depends on the separately verified provider configuration.

Checkout collects a billing address for the transaction. A delegated pharmacy payer cannot overwrite the existing subscription customer's saved name, address or tax identity through this flow. A checkout without a saved customer requests customer creation so the provider can issue its invoice. The existing billing account resolver and payment permission remain authoritative.

The invoice carries the immutable checkout UUID, selection fingerprint and configuration hash. A signed checkout completion can persist the invoice ID only after the existing exact amount, currency, session, payment intent and booking-selection binding succeeds. A replay may attach an invoice that was unavailable on the first completion, but cannot replace a different persisted invoice.

`invoice.paid` is routed to this handler only for its explicit platform-booking purpose. It verifies the frozen invoice metadata, gross amount, currency, paid status and issuer tax ID, then retrieves the exact saved checkout to verify its invoice and customer identities. It locks the existing payment row before writing `stripe_invoice_id`. An invoice arriving before checkout settlement stays in the existing failed/retryable webhook receipt; a later delivery binds once after payment. Missing current settings do not block this recovery. Subscription invoices continue through the existing subscription handler.

The invoice gate does not run on existing paid settlement, refund handling, renewal reconciliation or cancellation. It does not cancel a completed payment or discard its durable reservation when configuration later becomes unavailable.

Both existing web and Expo payment screens display the canonical shared `ApiError.message`. The API emits `PLATFORM_INVOICE_UNAVAILABLE`; shared transport recognizes only that exact 503 code and supplies fixed actionable copy. Provider diagnostics and all unrecognized server error bodies remain hidden. No separate payment-screen engine or duplicated client tax calculation was added.

## Subscription invoices and recoverable purchases

Base card subscriptions, direct `send_invoice`, extra-seat checkout and existing-seat proration now use the same verified issuer, inclusive gross price and Australian GST rate. Recurring prices must match the exact existing monthly licensed AUD prices: $30 for the base subscription and $5 per extra seat. The pinned Python Stripe 14.4.0 Checkout subscription-data invoice settings support `issuer`, but not `account_tax_ids`; the implementation verifies `Account.settings.invoices.default_account_tax_ids` instead of sending an unsupported field. Direct subscription creation and modification support explicit account tax IDs. Customer collection never overwrites a saved customer's identity.

`SubscriptionPurchase` saves the actor, component, method, exact immutable request and previous provider identity before creating a recurring obligation. Account row locks and one active receipt per component serialize competing purchases. The customer binding commits before checkout creation so a lost creation response remains recoverable by the exact request or its signed paid event. Customer and purchase idempotency keys derive from the durable UUID. Retries cannot change quantity, payment method, actor, customer, platform or invoice configuration. An uncertain request older than 23 hours requires reconciliation instead of a fresh provider mutation.

Purchase creation and reopening also recheck extra-seat eligibility and pending/scheduled cancellation under the account lock. Cancellation refuses to claim success while a prepared or open purchase can still create another recurring obligation; a confirmed expired checkout is reconciled locally before cancellation review. Both PostgreSQL lock orderings are tested. An open checkout is reused only after retrieving its saved provider session and verifying its customer; only confirmed provider expiry permits a replacement. Paid card events verify the full frozen metadata, session, gross amount, currency, current provider customer and exact price/quantity. Stripe's string metadata representation is normalized before comparison. A paid initial direct invoice can recover a response-lost plan using its signed purchase metadata and current provider state. Later renewals use the existing renewal authority instead of reapplying the original purchase total. Card invoices cannot activate a receipt-backed account before Checkout binds its plan. Distinct event IDs replaying an already completed purchase cannot overwrite a replacement plan or undo a later seat-quantity change. An unexpected paid purchase conflicting with the current plan remains retryable for reconciliation. A verified addon payment after external base cancellation retains its provider obligation without reactivating the base. Existing seat updates consult the current provider quantity before declaring a no-op, so a lost response cannot hide an unwanted quantity. Legacy event recovery remains supported.

The structured `SUBSCRIPTION_PURCHASE_UNCERTAIN` 503 message tells both clients to retry the same purchase or contact support. It does not claim that the provider failed to charge. The prepared intent survives provider failures and the unique account/component constraint prevents a second live purchase.

## Exact fee review before payment

`POST /billing/charge-fulfillment/<shift>/preview/` checks payer authority, the exact accepted offers/occurrences, credentials, availability and deadlines without creating a payment, reserving work or consuming trial days. It returns the actual server amount in integer AUD cents and the current fee-free confirmation method. `checkout_prices.fulfillment_line_items` is shared by preview and the locked checkout preparation; `quoted_amount_cents` is removed before the provider request and compared to the recomputed total under the shift lock. A changed total produces `booking_fee_changed` and creates no checkout.

Vite and Expo display that fee in a confirmation dialog before requesting checkout. Both preserve explicit no-fee confirmation, suppress rapid duplicate taps and ignore stale account results. A changed fee or an expired/replaced checkout requires a fresh review; neither path starts a replacement charge automatically. The shared API explicitly validates and maps the raw snake-case wire response. No frontend pricing calculation is an authority.

Owner decision 14 in `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md` specifies $30/$50/+ $20 per worker per post. GM16-Q09 in `codex-handover/research/answers-all-379.txt` preserves subscription discounts through the paid period and renewal grace. The current subscriber path still charges its existing $15 per accepted locum offer ($40 for part/full-time); no source explicitly settles its interaction with the newer day schedule. This change preserves those amounts, removes the blanket “half price on every public shift” claim, and shows the actual payable total. It does not silently apply or withdraw a discount. GM16-Q06's separate cost-before-posting and part/full-time upfront-payment requirement is not proved by this prepayment review and must remain visible in the cumulative milestone register.

## Verification

| Check | Result |
| --- | --- |
| Entire `billing` package and `workforce.tests.test_assignment_freeze`, normally migrated disposable SQLite | 359 tests: 339 passed, 20 PostgreSQL-only skips |
| PostgreSQL 17.12: invoices, recurring purchase recovery, cancellation, renewal grace, reservations and fee review, including independent-connection races | 170 passed with no skips; after independent review fixes, 65 current-source subscription/cancellation/seat contracts passed, including both account-lock orderings |
| Shared transport and billing API contracts, including real wire decoding | 31 passed |
| Executed Vite hook and Expo Shift Centre components | 36 passed |
| Shared-core TypeScript | Passed |
| Django billing migration drift | No changes detected |
| Existing import graph baseline | 116 module-level edges, 58 delayed edges, zero mutual pairs; no allowance changed |

The PostgreSQL contracts observe real row-lock waits for invoice binding, response-lost competing purchases, cancellation/grace reconciliation and a subscription change committed while checkout is waiting. Provider fixtures prohibit synchronous and asynchronous Stripe HTTP for the full test process. No provider-connected payment is used as test evidence.

Reproducible logs are in `/workspace/scratch/54e19c3ff692/finance-evidence`: `billing-workforce-final.log`, `finance-postgres-final.log`, `shared-finance-final.log`, `client-fee-final.log`, `shared-typecheck-final.log`, `finance-migration-drift.log`, and `finance-import-graph.log`. The private PostgreSQL cluster is retained stopped at `postgres-contract-cn4vpf8g`; `schema.sql` and `migration-records.sql` allow an independent synthetic test database to be restored. Both databases ran the repository's full migration graph; no schema shortcut or weakened release gate was used.

An independent reviewer reproduced four money-state regressions against the pre-fix source (purchase/cancellation lock gap, existing collectible addon during cancellation, stale-local seat no-op, and old checkout replay replacing a newer plan), then verified the same four tests passing against the corrected source. The final full suite also caught the purchase/cancellation import cycle; current actor authority was extracted to `subscription_authority.py`, and the unchanged ownership gate passed on the complete rerun. Their logs are `/workspace/scratch/54e19c3ff692/workforce-evidence/finance-independent-before.log`, `finance-old-checkout-before.log`, and `finance-independent-after.log`. The final subscription PostgreSQL log is `finance-review-fixes-postgres-final.log`.

An initial PostgreSQL migration run exited with signal 11 while a periodic diagnostic traceback was printing; the retry disabled only that diagnostic timer. During development, a long-running process imported the old view module before migration and encountered the new route afterward. A fresh process against the completed schema reran the current sources. These incomplete runs are retained separately and are not pass evidence.

## Primary provider references and limits

- [Stripe paid invoices and receipts](https://docs.stripe.com/receipts): one-time Checkout can request a paid invoice; automatic invoice emails require the provider email configuration; invoice creation and receipt delivery are related but distinct. Test-mode contracts are not automatic email acceptance.
- [Stripe tax-rate object](https://docs.stripe.com/api/tax_rates/object): the configured rate exposes its active status, country, percentage, type, inclusivity and test/live mode.
- [Stripe account tax-ID retrieval](https://docs.stripe.com/api/tax_ids/retrieve): invoice account identifiers must belong to the correct issuer, not a customer's tax identity.
- [Stripe invoices for Australia and New Zealand](https://support.stripe.com/questions/issue-invoices-to-australia-and-new-zealand-customers): account tax identifiers and tax-rate configuration affect invoice content. The actual configured PDF still requires review.
- [Stripe Checkout tax-ID collection](https://docs.stripe.com/tax/checkout/tax-ids): updating an existing customer's name/address for collection changes saved customer data. This booking flow deliberately keeps transaction address collection separate from that shared customer mutation.

No live Stripe call, actual customer, real payment, automatic email, legal tax-invoice acceptance, browser/device acceptance, hosted PostgreSQL 16 or production enablement is claimed. The exact issuer name/ABN, inclusive-price authority, verified provider objects, actual PDF and email acceptance remain external prerequisites. GST registration itself is already confirmed by the owner.

## Remaining fee-path coverage

| Existing path | This slice's coverage and remaining work |
| --- | --- |
| New paid booking fulfillment, including fixed and server-priced locum selections | Configured invoice request, exact unchanged gross amount, safe resume and persisted invoice ID implemented |
| Already paid booking settlement, duplicate/reordered events and refunds | Existing ledger and recovery retained; no dependency on current invoice settings |
| Base subscription card checkout and direct `send_invoice` | Verified platform issuer/GST wiring, immutable purchase intent, stable recovery and paid-event binding implemented; actual invoice PDF/email acceptance remains external |
| Extra-seat purchase and existing-seat resize/proration | Verified issuer/GST wiring and response-lost purchase recovery implemented; existing quantity updates reconcile the provider before repeating proration |
| Pills spend/return | Rewards ledger lifecycle belongs to root/mobile; no paid Pill-purchase Stripe path was found in `rewards` |
| Cancellation penalties | Separate disabled M8 path remains HOLD; no platform tax treatment is inferred for direct-party worker compensation |
| Worker service invoices | Existing worker-finance GST/PDF and reminder authority remains separate |

This work, subscription grace, cancellation at renewal and reminders do not prove every M6 launch prerequisite. The separate follow-up in `M6_PREPOST_FEE_DISCLOSURE_20261130.md` implements the server-authoritative draft fee disclosure on web and Expo. The subscription/day-price interaction and part/full-time upfront timing still need explicit cumulative tracking; provider PDF/email and hosted/native acceptance remain external release prerequisites. Root must retain the platform-invoice setting and the `billing.tasks.retry_subscription_cancellations` beat task every 300 seconds during integration.
