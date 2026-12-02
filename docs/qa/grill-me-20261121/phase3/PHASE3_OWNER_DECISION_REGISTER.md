# Phase 3 owner decisions

Approved source behavior remains unchanged unless the owner gives later explicit instruction. See the decision compliance register for the six prior approvals and superseded items.

| Boundary | Awaiting owner authority | Preservation rule |
|---|---|---|
| Bundled partial cancellation | Owner confirmed two separate amounts: worker cancellation pay uses the existing timing bands on total agreed worker pay; an otherwise eligible earlier platform refund uses the marginal difference (A$50 → A$30 leaves A$20), without deducting that percentage. No platform-fee refund for the pharmacy cancellation in the final 24 hours. | Do not equal-prorate or deduct worker pay from platform refunds. Require exact frozen payment/date basis and independent reconciliation before enabling any new automated refund. |
| No-show | Numeric cutoff and actionable restrictions for a verified incident, and when review/appeal lifts them. | Do not invent durations or automatic consequences. Review source and carry pending case in acceptance. |
| Financial retention | Which event starts the seven-year period for the applicable financial records. | Keep this distinct from government identity-photo deletion; obtain an explicit decision before changing the retention policy. |

**Watch, not an owner blocker:** undated talent confirmations and 30-day listing renewal have separate clocks. Preserve them unless further operational evidence and an explicit decision require different behavior.

## Owner direction on pending decisions (2 December 2026, Brisbane)

Raise material decisions to the owner, with a realistic example and a recommendation. Do not pause unrelated work or wait indefinitely for a reply. Where a reversible engineering assumption is necessary, record the assumption, rationale, scope and any tests before proceeding. This is a provisional engineering choice, not new owner authorization. Keep final merge, deployment, pilot execution, production launch and any other reserved or irreversible action pending explicit owner approval.

### Owner-approved separation: worker cancellation pay and platform booking-fee refunds

For the example of a pharmacy cancelling one date of a two-date A$50 bundle, the owner confirmed A$30 is retained for the remaining date and the marginal difference is A$20 if the platform fee is refundable. The owner then clarified that the cancellation percentage is calculated from the **total agreed worker payment**, not the booking fee, and that there is **no booking-fee refund for late cancellation in the final 24 hours**. The percentages remain 0% at 72+ hours, 5% from 48 to under 72, 10% from 24 to under 48, 15% under 24 before commencement, and 20% at or after commencement, where the existing worker-compensation rule applies. Use the lower band at the cutoffs. Paid worker compensation is separate from platform settlement. For example, on one cancelled A$600 worker booking, a 36-hour notice gives A$60 worker cancellation pay and an otherwise eligible A$20 booking-fee refund; at 12 hours, A$90 worker cancellation pay and no booking-fee refund.

Read this as a later specific instruction for the pharmacy-cancellation example, not approval to alter worker-caused cancellation, no-show, mutual cancellation, emergency replacement, or the independent Pills ledger. Where previous GM15-19 routed pharmacy-initiated fee disputes to support, the new A$20 decision supplies a specific earlier partial-booking case; exact settlement proof and unsupported historical/discount/payment scenarios still need review. No real payment or refund is authorized. No provider automation enabled by this entry.

### Provisional preserved behavior: original dates while a reduction is pending

D9 expressly requires worker consent before booking a reduced subset. PR #281 additionally permits booking the full original worker-accepted dates while a proposed reduction awaits consent. Preserve the current behavior provisionally: the UI must enumerate the full original dates and make the pending subset explicit, and booking the full set must invalidate a now-stale proposal. This is a continuation of the existing implementation, not a separately verified owner approval of this edge. Verify the full-set choice and stale proposal outcome using synthetic accounts. If the owner later prefers to freeze both choices pending a response, revise only this edge without weakening D9.

### Provisional first support review calendar

GM15-24 approves 2 business days for the first support review plus the separate 14-day appeal and 5-day response. Use Brisbane support weekdays, excluding covered Queensland statewide full-day holidays, as the provisional local rule. This does not shorten the 48-hour worker reply. Do not guess a year not covered by the reviewed calendar; flag it for operational review. Existing support, refund and Pills operational deadlines retain their own scope. No separate approval of this calendar has been presumed.

### Prolonged kiosk outage and evidence, owner approval pending

GM-08-Q05 asks to keep recording while offline; currently a valid cached worker/device lease expires and capture stops. Preserve all automatic-trust and explicit-revocation safeguards. The narrow proposed alternative is a clearly labelled review-only signed record for a known worker on a still-paired, non-revoked kiosk after valid cached identity verifies, never a confirmed clock-in/out or bypass of scoped manual verification. Do not capture unknown or incorrectly authenticated identity, reopen a revoked device, or activate a new retention policy without approval. Keep actual Windows and prolonged outage acceptance separate.

### Provisional safe recovery for Expo post-creation listing photos

The published web action and existing Expo creation wizard are unchanged. The new Expo action for an existing listing is held until a lost response can be reconciled after normal navigation without a second upload of the same photo. A same-screen stable key is not sufficient after unmount. The provisional engineering direction, reported to the owner, is to reconcile the exact authenticated upload receipt and retain only scoped retry metadata, with no additional persisted seller photo files. A missing, in-flight, or expired receipt must not be presented as a definite failed upload without evidence. Current seller authority, existing moderation and constraints remain. This does not approve extra retention, public lookup, actual uploads or a new provider. Continue unrelated Phase 3 lanes.

### Owner-approved split for optional public payment details and pharmacy payroll

Latest owner clarification on the scoped-collection proposal: “It is optional any way so leave it there, for public users. For pharmacy members, it should be the way you described.” Keep public worker payment details genuinely optional: do not require TFN or super to join, submit a public profile, or accept payroll-off work. Retain the voluntary public entry; do not infer a payroll relationship from entering details. “Public” does not authorize anonymous submission of sensitive data.

For pharmacy-context collection, verify the relationship with an opted-in ChemistTasker payroll pharmacy on the server. A verified signed-in applicant may use the existing pre-approval flow if the actual opted-in application requires payroll details. Do not trust an unclaimed application or an email match, an externally supplied pharmacy ID, or generic readiness; never add a requirement to payroll-off/timesheet-only work. Independently verify legitimate hiring and explicitly deferred payroll that really is progressing toward payroll, without changing optional pharmacy adoption. Preserve historical stored records and independently authorized contractor super/invoice handling. The earlier provisional exclusion of public users is superseded. No activation, real data use, deployment, or publish-before-review is authorized.
