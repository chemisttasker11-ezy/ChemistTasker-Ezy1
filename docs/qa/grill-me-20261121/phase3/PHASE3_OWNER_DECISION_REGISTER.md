# Phase 3 owner decisions

Approved source behavior remains unchanged unless the owner gives later explicit instruction. See the decision compliance register for the six prior approvals and superseded items.

| Boundary | Awaiting owner authority | Preservation rule |
|---|---|---|
| Bundled partial cancellation | Owner confirmed two separate amounts: worker cancellation pay uses the existing timing bands on total agreed worker pay; an otherwise eligible earlier platform refund uses the marginal difference (A$50 → A$30 leaves A$20), without deducting that percentage. No platform-fee refund for the pharmacy cancellation in the final 24 hours. | Do not equal-prorate or deduct worker pay from platform refunds. Require exact frozen payment/date basis and independent reconciliation before enabling any new automated refund. |
| No-show | Numeric cutoff and actionable restrictions for a verified incident, and when review/appeal lifts them. | Do not invent durations or automatic consequences. Review source and carry pending case in acceptance. |
| Financial retention | Which event starts the seven-year period for the applicable financial records. | Keep this distinct from government identity-photo deletion; obtain an explicit decision before changing the retention policy. |

**Watch, not an owner blocker:** undated talent confirmations and 30-day listing renewal have separate clocks. Preserve them unless further operational evidence and an explicit decision require different behavior.

## GM17-Q15: payment reconciliation (owner approved, 3 December 2026)

The owner selected **A**. Platform Support owns review of flagged payments and records a refund, retry, or manual resolution decision against the payment within two business days. Put the queue in ChemistTasker Admin beside Reports, with a separate section if there is no platform Reports section. This is a decision deadline, not a settlement promise. Existing automatic handling of known losing payments (D9) is unchanged. Recording a decision neither authorizes nor executes a provider operation.


## Owner-approved rule: shift time belongs to the pharmacy (3 December 2026)

Across Vite, Expo, Next.js, Windows kiosk and shift communications, show dates and times in the relevant pharmacy's registered IANA timezone. This covers scheduled work, rosters/calendars, posting and booking, widening, shift-related payment and cancellation deadlines, attendance/timesheets, drafts/patterns/history and notices. Label the zone where it matters, especially across state boundaries. The person's device zone and UTC are not substitutes for the pharmacy's clock. Keep anonymous communications within existing disclosure policy.

The same rule applies to entering or editing a shift. A date-only value is a pharmacy calendar date, a wall clock is interpreted in that pharmacy's zone, and an explicitly offset-bearing timestamp denotes an exact instant. For legacy rows without an explicit zone, use the existing canonical pharmacy location where it can resolve the site; show unavailable rather than presenting an unrelated default as known. Use one shared client formatter and the canonical server resolver, not client-specific offset tables.

Keep original booking times, financial cutoff instants, dispatch and stored UTC unchanged. Fix a proven underlying input/calculation defect in a separate prospective regression-tested change; don't silently re-interpret previously saved values. Acceptance examples: QLD versus NSW in daylight saving, overnight work and local date boundaries, and devices set interstate or overseas. No separate product programme or rollout is authorized.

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

GM-08-Q05 asks to keep recording while offline; currently a valid cached worker/device lease expires and capture stops. Preserve all automatic-trust and explicit-revocation safeguards. The narrow proposed alternative is a clearly labelled review-only signed record for a known worker on a still-paired, non-revoked kiosk with cached information at most an attribution hint, never current authentication or a confirmed clock-in/out or bypass of scoped manual verification. Do not capture unknown or incorrectly authenticated identity, reopen a revoked device, or activate a new retention policy without approval. Keep actual Windows and prolonged outage acceptance separate.

### Provisional safe recovery for Expo post-creation listing photos

The published web action and existing Expo creation wizard are unchanged. The new Expo action for an existing listing is held until a lost response can be reconciled after normal navigation without a second upload of the same photo. A same-screen stable key is not sufficient after unmount. The provisional engineering direction, reported to the owner, is to reconcile the exact authenticated upload receipt and retain only scoped retry metadata, with no additional persisted seller photo files. A missing, in-flight, or expired receipt must not be presented as a definite failed upload without evidence. Current seller authority, existing moderation and constraints remain. This does not approve extra retention, public lookup, actual uploads or a new provider. Continue unrelated Phase 3 lanes.

### Owner-approved split for optional public payment details and pharmacy payroll

Latest owner clarification on the scoped-collection proposal: “It is optional any way so leave it there, for public users. For pharmacy members, it should be the way you described.” Keep public worker payment details genuinely optional: do not require TFN or super to join, submit a public profile, or accept payroll-off work. Retain the voluntary public entry; do not infer a payroll relationship from entering details. “Public” does not authorize anonymous submission of sensitive data.

For pharmacy-context collection, verify the relationship with an opted-in ChemistTasker payroll pharmacy on the server. A verified signed-in applicant may use the existing pre-approval flow if the actual opted-in application requires payroll details. Do not trust an unclaimed application or an email match, an externally supplied pharmacy ID, or generic readiness; never add a requirement to payroll-off/timesheet-only work. Independently verify legitimate hiring and explicitly deferred payroll that really is progressing toward payroll, without changing optional pharmacy adoption. Preserve historical stored records and independently authorized contractor super/invoice handling. The earlier provisional exclusion of public users is superseded. No activation, real data use, deployment, or publish-before-review is authorized.

**Implementation and release hold, 2 December.** The current authenticated self-profile can write raw TFN into encrypted onboarding storage without tying the request to an actual engagement. The [OAIC TFN Rule guidance](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/handling-personal-information/the-privacy-tax-file-number-rule-2015-and-the-protection-of-tax-file-number-information) requires an authorised purpose and a notice; voluntary entry and generic Terms are not proof of ChemistTasker's authority. The [ATO's employee onboarding guidance](https://www.ato.gov.au/businesses-and-organisations/hiring-and-paying-your-workers/engaging-a-worker/hiring-a-new-worker) separates withholding when no TFN is supplied from the super choice/stapled-fund path. Product intent to remove public signup friction does not authorize a general statutory-purpose conclusion. Confirm actual recipient/agent role, employer-specific collection purpose, notice, no-quotation path, and pre-approval boundary with a qualified adviser before releasing any new intake path. No changes to stored records or current payroll operation. The owner was told this hold affects the intake change, not the rest of Phase 3.

### GM-23-15 past-post copy: implementation boundary shared with owner

Saved C approves both starting from past work at the same pharmacy and using saved named patterns. Deliver the past-post route first without treating named patterns as superseded. From a wholly ended, ordinary posted shift, a currently authorized manager may start a new, same-pharmacy draft with reusable job details and review-only prior clock windows. For example, copying last Friday's pharmacist shift may show its 09:00–17:00 window, but it must not schedule next Friday or assume its pay, travel, visibility, urgency, or audience. The manager chooses new dates and sees current rate, audience, fee and eligibility rules on normal creation. No identity, private evidence, worker, agreement, posting purchase, receipt, existing vacancy, or live shift state is reused. Preserve existing unsent/pending purchase and signed request recovery; nothing is published or bought by opening a draft. Internal roster, moderation-held, unpublished, withdrawn, ongoing or slotless permanent postings are not implicitly authorized in this slice. The narrow engineering choice was communicated to the owner; it is not new commercial policy or approval to defer named patterns indefinitely.


### Owner-confirmed: scoped Roster Managers may approve attendance

On 2 December 2026 (Brisbane), the owner explicitly answered **yes** to a pharmacy Roster Manager with Manage Roster but without Manage Staff approving a missing clock-out or an unbooked locum’s hours. This supersedes the earlier GM-05-OD-03 composite wording **for these two attendance actions**. The recommendation to require both capabilities was not adopted. Keep current site/scope and active-role enforcement, the existing requirement for a closed provisional session, audit trail, and immutable raw punches. Do not infer new staff, payment, refund, membership, or other wider authorization. Existing roster planning and publishing remain unchanged.


### Later owner decision: named patterns retain pay, audience and automatic escalation

Latest direction on 2 December 2026: keep pay and audience in a named pattern, and retain automatic escalation if selected. This supersedes the earlier provisional job-only scope **for named patterns**. It does not change past-shift History copy, private author/pharmacy scope, or the separate posting and checkout controls. Restore reusable pay choices and the approved audience settings into a new reviewable draft. Restore automatic escalation as a relative mode/cadence; calculate fresh eligible stages from the new posting context without inheriting old calendar dates or absolute escalation times. The pattern itself is not permission to publish, schedule notifications, reuse a booking, charge an account, carry over recipient IDs, or bypass current rates, visibility, pharmacy authority or normal review. The expanded retention has since been implemented and locally verified for Vite and the backend; see the [GM-23-15 B evidence](PHASE3_VERIFIED_DECISION_COMPLIANCE.md). The registered Expo named-pattern UI is also implemented and focused tests passed. Installed and final-source hosted acceptance remain distinct.

### Shift Centre empty-state wording and reference scope (2 December 2026)

The owner approved the proposed mobile/desktop light and dark empty-state design after seeing each before/after pair, with an explicit wording change. Keep “No open shifts right now” and use “Set your availability and turn on notifications to hear about new shifts.” Apply this to the genuine empty board, not an active filter with zero matches. This is UI wording only and does not change how notifications are selected, sent or guaranteed. Re-capture precisely the four screenshots on the revised source; the previously shown images contain superseded copy and must not be adopted. Keep all other references and strict comparisons unchanged. The owner also directed ongoing person-first product copy, recorded in the design review.

### GM26-Q44 owner clarification: separate setup screen and email (2 December 2026)

Asked whether an authorized manager can also see the kiosk pairing code on the separate setup screen, or receive it by email only, the owner answered **both**. This controls the kiosk issuer presentation alongside the existing check-email-only app notification. New notices carry neither the code nor a retrieval link. Email is addressed to the authorized issuer's registered account, not a destination supplied to the request. If email is unavailable, do not claim it was sent; the existing approved manual setup remains available. This is not a wider worker PIN display, legacy access, scope, lifetime or device authorization rule and does not approve real email or physical acceptance in Phase 3.

### GM-03-Q12 owner clarification: changed reviewed pharmacy details (2 December 2026)

After discussing a pharmacy move or replacement of verified business contact details, the owner directed that changed details go through verification again to keep Marketplace access. Apply fresh named review to changes in verified business identity, including ABN, trading name, premises address and business phone/email. Formatting that leaves the verified value unchanged and unrelated profile edits are not a change to the reviewed details. While review is pending the site cannot start new Marketplace trades. Existing parties must keep currently authorized access to agreed trades, messages, historical custody and agreed pickup; do not redirect pickup or silently extend obligations. A successful automated ABN read alone does not establish the other reviewed facts. Do not broaden medicines or restricted ethical trade, change prior adverse restrictions, or promise provider acceptance. The selected two-business-day review commitment still needs operational evidence distinct from these controls.

### 3 December 2026: revised Phase 3 priorities

The owner reauthorized the revised Phase 3 checklist, including versioned **pharmacy-owner** acceptance of platform fees. This does not approve delegated fee-terms assent, new fees or fees text, a production checkout gate, or retroactive assent. Keep existing payer permissions and issued-payment recovery intact; default-off synthetic verification only until the exact release terms and policy are approved. The owner then specified one checkbox for that booking’s payment and cancellation terms in the existing confirmation step, with no extra screen or approval step. This does not turn on the separate default-off worker/pharmacy cancellation-consent path.

Keep the action backlog distinct from unresolved policy:

- **Whole-post cancellation:** continue the scoped preview; confirm treatment of open dates, in-flight or already-paid work, and replacement/repost before irreversible bulk actions. Preserve the existing one-worker flow and approved marginal fee-refund rules.
- **Expired offline attendance:** evidence is review-only, never a punch, approval, or payroll action. Current revocation and identity requirements remain in force. Define evidence retention and independent correction policy before enabling additional capture.
- **Talent refresh:** the optional action does not authorize automatic sync, replacing hand-entered dates, resurrecting expired listings, or publishing private calendar notes. Resolve replacement/empty-calendar and renewal handling separately.
- **Private posting drafts:** verify relative automatic escalation survives a save and reopen; do not replace it silently with fixed dates or turn it off.

The provisional stale source classifications for the three GM-11 widening/matching cards are corrected in the index. Scheduled/manual widening and its eligible email-only matching exist in the candidate. Configured execution and delivery proof are separate. Do not treat the 430 initial dispositions as a count of open defects.
