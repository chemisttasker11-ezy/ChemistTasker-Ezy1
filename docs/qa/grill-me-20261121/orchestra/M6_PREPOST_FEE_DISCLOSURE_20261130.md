# M6 pre-post fee disclosure — 30 November 2026

This follows the exact payment review in `M6_PLATFORM_INVOICE_20261130.md`. The shared web Post Shift form and Expo Review step now show the server's current platform-fee schedule before submission. A draft cannot determine which workers and offers will eventually be accepted, so the panel states its pricing basis, gives the available estimate, and explicitly says that the final total depends on accepted work. It makes no new charge and changes no payment timing.

## Source decisions and the remaining timing decision

The authoritative local sources are `codex-handover/research/answers-all-379.txt` and `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md`, relative to `docs/qa/grill-me-20261121/`.

| Source | Implemented consequence or unresolved rule |
| --- | --- |
| GM16-Q06 | Show cost before posting and paying; locum is paid when a candidate is found, while part-time/full-time is paid ahead. This follow-up supplies draft cost disclosure; the earlier batch supplies exact review before accepted-work checkout. |
| Revised decision 9, confirmed 29 November | First server-recorded payment wins each shift date; only dates agreed by the worker can be charged, and a losing payment is refunded. Existing accepted-work payment behavior is retained. |
| Revised decision 13, confirmed 29 November | Two-month trial, ten shift-days, no weekly/monthly cap; publication during trial preserves eligibility until work starts if allowance remains. The quote reads the same publication and usage authority without consuming allowance. |
| Revised decision 14, confirmed 29 November | $30 for one day, $50 for two, and $20 per additional day, for one worker on one post. The quote uses the canonical day function and identifies separate worker bookings. |
| GM16-Q09 | Discounts survive the already-paid subscription period and grace. The quote reads current subscription authority and preserves the existing subscriber fee instead of inventing an interaction with the newer day schedule. |

**Part-time/full-time upfront payment remains an internal policy and workflow decision, not merely a provider-configuration gate.** GM16-Q06 explicitly asks for it. The newer payment-winner rule and current implementation operate on accepted workers and dates; the sources do not specify how an upfront posting payment maps to subsequent booking charges, credits, failed publication, or a post that never hires anyone. Today `shifts.posting.post_shift` publishes without a payment intent, while `billing.shift_payments` charges accepted offers. Moving that existing charge to submit would invent those missing financial semantics. This follow-up therefore preserves timing and records the unresolved integration decision instead of claiming upfront charging is complete.

The current subscriber locum path remains $15 per accepted offer, and the fixed non-locum path remains $80, or $40 for a subscriber. No approved source explicitly defines the subscriber percentage against decision 14's bulk schedule. The UI labels the current fee per accepted offer and does not make a blanket half-price claim or silently change the charged total.

## Read-only contract

`POST /api/v1/billing/posting-fee-preview/<pharmacy_id>/` accepts the draft employment type, selected ISO dates and an optional editing shift ID. The same pharmacy-management authority used for posting guards the endpoint. An existing shift must belong to the selected pharmacy. Unknown types, malformed dates, invalid IDs and non-object bodies are refused without a server error. No provider request, customer mutation, receipt, reservation, shift, assignment or trial usage is created.

The service shares `checkout_prices.fulfillment_fixed_price_id` and `locum_booking_fee_cents` with actual checkout. Duplicate dates count once. For a non-subscriber public locum post, the estimate describes one worker across all selected days and discloses the first/additional-day schedule. Subscriber and fixed-price paths disclose the current per-offer unit; the service cannot know the future number of offers. A roster container keeps its distinct fixed-price behavior and does not inherit public-post trial eligibility. The global no-fee period returns zero.

Trial disclosure includes remaining pharmacy shift-days and any selected days already counted for the edited post. It says eligibility is checked again at booking and does not promise or reserve the allowance. Own-staff fees may be waived. Worker pay is explicitly separate from platform fees. The final charge remains the locked accepted-work fee reviewed before checkout.

Both clients render the returned lines without their own pricing formulas. Changing account scope, pharmacy, employment type, dates or edit target hides the previous result and ignores stale responses. A failed estimate shows a retry action without inventing a price. This is an advisory review panel; it does not add a publication payment or a new submit gate. Transport validates the actual raw snake-case response before exposing camel-case fields.

## Verification and integration

| Check | Evidence |
| --- | --- |
| New draft API, exact fulfillment preview and posted-booking policy | 35 passing Django tests against the normally migrated synthetic database; provider HTTP forbidden |
| Actual Vite and Expo fee components plus existing mounted Expo posting contracts | 25 passing Node tests; stale account/date responses, errors and retry included |
| Shared billing wire contracts | 13 passing tests, including malformed-response refusal |
| Shared-core TypeScript | Passed |
| Existing import graph policy | 116 module-level edges, 58 delayed edges, zero mutual pairs; baseline unchanged |

Logs are `/workspace/scratch/54e19c3ff692/finance-evidence/posting-fee-backend.log`, `posting-fee-clients.log`, `posting-fee-shared.log`, `posting-fee-typecheck.log`, and `posting-fee-import-graph.log`. The follow-up has no schema migration or money-state mutation; the preceding finance batch retains its independent-connection PostgreSQL evidence.

Root integration must register the shared export `previewShiftPostingFee` and its type `ShiftPostingFeePreview`, and include `frontend_mobile/scripts/m6-posting-fee-preview.test.cjs` in the client gate. The existing web calendar form harness needs a local `./PostShiftFeePreview` component stub; the fee component itself is executed by the new cross-client script. No existing test assertions or release gates are relaxed. Actual browser/native acceptance and provider PDF/email acceptance remain separate from these local contracts.
