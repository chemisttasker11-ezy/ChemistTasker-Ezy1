# Approved locum rates and subscriber booking fees — 1 December 2026

## Authority and delivery boundary

The owner's full attachment `Pasted text(20261201-042925).txt`, sections 6–7, approves decisions 3 and 4: a fixed AUD50/hour commercial floor for locum pharmacists and subscriber locum platform fees equal to half the standard booked-day schedule. The other four decisions remain owned by their respective implementation lanes. This record supplements the lead's authoritative decision ledger; it does not replace it or introduce another policy decision.

This lane implemented and locally tested the changes below. It did not push, merge, enable production billing, send live provider requests, or claim installed-device acceptance. Parent integration and the full candidate release gates remain separate evidence.

Local implementation commits, before any lead publication mapping:

| Commit | Purpose |
| --- | --- |
| `6330ea87842022827feb3150fc49704967f9ea79` | Supporting `LocumFeeConfirmation` receipt and billing migration 0015. |
| `a5b069ec10aded9de9667c88aee43f4d723002e0` | Server floor, canonical marginal fee calculation, immutable evidence, explicit free confirmation, race controls, and permanent recruitment integration hooks. |
| `259569d55b72073310f05352972e88cf09fb778f` | Shared Core contracts, web/Expo validation and disclosures, and executable client controls. |
| `afd0268411668a0c6673a54e1b58ec10451504e6` | Preserve the existing legacy Pill ledger repair/replay contract while retaining the modern covered-day and permanent no-benefit guards. |

## Rate policy and legal boundary

`shifts.commercial_rates` owns the new fixed commercial floor. Its exact scope is `role_needed=PHARMACIST` and `employment_type=LOCUM`; it does not infer scope from a pharmacist account alone. ABN and TFN arrangements share the commercial floor. Interns, assistants, technicians, students and permanent employment retain their existing rules.

New-work validation covers posting and price edits, fixed and individual slot rates, snake/camel pharmacy-default inputs, private roster-cover preparation, direct and dedicated offers, new counter offers, acceptance of an older counter offer, worker engagement terms, preview, locked checkout preparation and materialization of a new assignment. Provider rates use the existing canonical calculator. Individual time bands are checked so an average cannot conceal a band below AUD50.00. New accepted provider terms freeze the actual agreed rate; later profile edits do not silently alter that accepted amount.

The source keeps statutory rates, penalties, overtime, superannuation, GST definitions and holiday classification in their existing owners. A historical assignment or invoice read still uses its confirmed amount. An idempotent finalization of an already assigned occurrence does not reprice it. Text-only edits to historical posts do not create a retroactive price correction.

Primary sources checked on 1 December 2026:

| Source | Finding relevant to this implementation |
| --- | --- |
| [FWC consolidated Pharmacy Industry Award MA000012](https://awards.fairwork.gov.au/MA000012.html) | Consolidated through 1 December 2026, including PR813656. Clauses 16, 21 and 22 and Schedule B remain separate legal minimum/penalty/overtime rules. Schedule B.2.1 lists AUD52.18 for an adult pharmacist's casual ordinary weekday hours; AUD50 is therefore not a substitute for the applicable employee minimum. |
| [Fair Work Ombudsman: independent contractors](https://www.fairwork.gov.au/find-help-for/independent-contractors) | Contractor/employee status depends on the applicable relationship test and circumstances. The ABN/TFN choice and commercial floor do not determine that legal classification. |
| [Federal Register: Fair Work Act 2009, latest text](https://www.legislation.gov.au/C2009A00028/latest/text) | The register identified compilation C2026C00355, dated 7 July 2026. This lane does not amend the statutory employment framework or encode a new classification rule. |

No Award table, holiday JSON, golden pricing fingerprint or legal rate calculation was revised in this lane. The existing higher TFN Award control and calendar/pricing regressions were exercised. Offline calendar reconciliation retains the existing explicit pending local declarations and unannounced dates; passing that structural check does not certify a pending legal calendar.

## Exact platform fee schedule

All amounts below are AUD gross platform fees. Worker pay is separate. The pure fee owner uses integer cents:

| Unique booked days for one worker on one post | Standard | Eligible subscriber |
| --- | ---: | ---: |
| 1 | 3000 cents | 1500 cents |
| 2 | 5000 cents | 2500 cents |
| 3 | 7000 cents | 3500 cents |
| Each additional day | +2000 cents | +1000 cents |

The fee for a later selection is `schedule(prior ∪ selected) − schedule(prior)`. The prior set is zero for a worker without canonical confirmed history. Multiple offers for the same worker share that history. Different workers retain separate schedules. Duplicate dates count once.

The lead confirmed these interpretations while implementing the approved rule:

1. Canonical previously confirmed dates count even after attendance completion, release or withdrawal. Prior authorized fee-free work, including trial/own-staff coverage, also counts. These states cannot reset the first-day fee.
2. A later booking uses the then-current standard/subscriber tier only for its marginal amount. Earlier purchases retain their actual original amounts. For example, standard day one costs AUD30; a later second day booked while subscribed costs AUD10. The earlier AUD30 is not rewritten to AUD15.
3. Existing trial duration and ten-total-day allowance, paid-period/grace access, own-staff treatment, cancellation/replacement/refund authority and Pill prices remain in their established owners.
4. A partial refund without an established allocation to dates requires review. The code does not invent refunded day credits. An exactly attributed full cancellation refund preserves historical counts but does not grant an implicit free reconfirmation of those refunded dates. An additional charge is refused with `locum_fee_history_review_required` where canonical facts cannot establish the intended entitlement.
5. Historical slotless fee records retain their existing fallback basis; no fake historical confirmations or money rows are manufactured.

The canonical checkout parameters freeze policy version, currency, subscription eligibility and assessment time, paid-period/grace evidence, each worker's prior/selected/new dates and counts, gross cents and the canonical history source IDs. A paid quote becomes confirmed coverage only after the existing finalizer succeeds. A provider payment which requires reconciliation is not treated as a completed booking.

## Locking, retries and explicit zero confirmations

The existing Shift/offer/profile/participant lock order is retained. A pending locum checkout for the same worker and post excludes a second disjoint pending checkout, preventing two simultaneous first-day charges. Different workers are still independently priced. An unchanged retry reuses the original checkout and provider idempotency identity before recomputing current tier prices. A caller's stale quoted amount receives the existing `booking_fee_changed` response and requires a new review.

An additional occurrence on an already covered calendar day costs zero. It requires the same explicit manager confirmation as other fee-free bookings. The supporting `LocumFeeConfirmation` records the canonical selection, source type and outcome without pretending a provider charged money. Its selection identity is unique; model/queryset guards prevent ordinary writes from rewriting or deleting the historical receipt, while nullable references can still be cleared by established account/shift deletion. No backfill invents old receipts.

The first race control exposed an actual defect during implementation: both concurrent requests found no receipt, one completed, and the other returned HTTP400 because the selected offer had become accepted. `pricing-races-before.log` records `[400, 200]` rather than the required `[200, 200]`. The fix holds the Shift lock across the explicit confirmation's receipt lookup, pending selection, authorization and finalization. The committed test uses two independent PostgreSQL connections observed waiting on the same row, then verifies two successful responses with one identical receipt and no second paid checkout. Paid provider dispatch remains outside that outer free-confirmation transaction.

Receipt replay rechecks current caller/account authority and returns a minimal historical outcome. It never revives a later cancelled booking. Explicit selection/date mismatches are refused.

## Shared confirmation integration

`billing.confirmation_options.fulfillment_confirmation_option` centralizes the server-selected mode used by payment review, shift payment options and alternate tender guards. The serializer's read projection can keep history readable when money needs review; the mandatory fee review returns the precise refusal.

The permanent recruitment owner supplies the authority for `posting_purchase` and `internal_recruitment`. This lane consumes those server decisions without accepting a client-declared entitlement. Purchased confirmation calls the canonical vacancy-claim helper after successful finalization in the same transaction. Exact purchased lost-response replay resolves before the pending-only offer filter. Internal recruitment does not call the purchased-vacancy claim helper. Both modes consume no locum trial, Pill balance or additional Stripe checkout.

The new `covered_days` Pill refusal applies to canonical posted-booking offers. Legacy Pill tenders keep their original per-offer ledger repair/replay semantics. The original legacy batch/slot-selector positive test is unchanged; the modern covered-day negative test remains mandatory. Purchased/internal and the original free-confirmation guards are retained.

## Client behavior

Shared Core exports the scoped rate predicate and exact-cent validator, stable disclosure text and the new confirmation method union. It rejects malformed monetary review responses and a paid response that claims a fee-free method. Booking prices still come from the server.

Vite, Next and Expo show the commercial minimum in locum pharmacist rate/counter-offer flows. New values below AUD50.00 are refused before dispatch where these flows validate rates. The native counter-offer recovery path retains the exact saved body and request ID of an uncertain valid submission even if the visible form is later edited; the server remains authoritative for that original request.

Pricing/subscription pages explain both schedules, the same-worker split-offer aggregation and marginal later-date rule. The three new fee-free modes use the existing separate confirmation dialog. Closing it is inert; rapid confirmation is single-flight; the exact offer/date selection is preserved. Root owns the separate permanent recruitment marketing rows, quantity/eligibility form fields and their final integrated acceptance.

## Verification and evidence

Raw local logs and checksums are retained under `evidence/phase2-locum-20261201/`. All PostgreSQL checks used a disposable database with fsync on and synthetic provider boundaries. Counts below overlap and must not be summed as distinct tests.

| Cohort / check | Observed result |
| --- | --- |
| Canonical server cohort: new rate/pricing controls, four actual row-lock races, existing fee/confirmation/legacy/trial and mandatory Award/holiday/pricing controls, module-size ratchet | 132 passed, zero skips, 38.461s. |
| Existing Pill API/ledger/concurrency, posting and counter-offer contracts after the legacy Pill scope correction | 75 passed, zero skips, 32.329s. |
| Focused original Pill replay plus modern covered-day refusal | 5 passed, zero skips, 1.402s. |
| Shared Core rate/posting/fulfillment review contracts | 53 passed across 3 files. |
| Native posting/counter/pre-post fee/payment disclosure cohort | 43 passed, zero skips. |
| Native active-shift confirmation and counter-offer cohort | 45 passed, zero skips; includes the three new confirmation modes. |
| Web posting-window/time controls | 7 passed, zero skips. |
| Web explicit booking confirmation controls | 7 passed, zero skips. |
| Expo, Vite and Next TypeScript | All passed. |
| Billing migration drift | No changes detected after migration 0015. |
| Django module import graph | Passed all-cycle/baseline checks; no mutual module pairs. |
| Public-holiday offline reconciliation | Passed; existing pending declarations remain explicit. |
| Whitespace/diff check | Passed. |

Reproduction uses the repository's disposable PostgreSQL runner with `--settings=core.postgres_test_settings` fixed by the runner. The server cohort modules are `shifts.test_locum_commercial_rates`, `billing.test_locum_subscription_pricing`, `billing.test_locum_pricing_postgres`, `billing.test_locum_fee_schedule`, `billing.test_fulfillment_fee_preview`, `billing.test_fulfillment_fee_postgres`, `billing.test_posted_booking_policy`, `billing.test_fulfillment_confirmation`, `billing.test_legacy_fulfillment`, `billing.test_posting_fee_preview`, `shifts.test_pr201_b14`, `shifts.test_pr201_holidays`, `shifts.test_pr201_award_floor`, `shifts.test_pr201_employee_work_base`, `shifts.test_pricing_contract`, and `core.test_module_size_ratchet`.

The independent HTTP review of the lead's newly integrated permanent recruitment code is a separate source and cohort, reported to the lead with its own red/green evidence. It must not be counted as proof of this lane's isolated branch or as installed native/real Stripe acceptance. Final hosted CI, artifact identity and release status belong in the lead's integrated handover.
