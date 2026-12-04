# Grill part 1 — run a

Scope: answers-part1.txt and the six assigned areas. Source paths below are relative to `C:/dev/worktrees/ct-pool-6`, at the supplied integration checkout; documentary descriptions are identified as such. This is a partial source audit: absence claims and the full pre-grill/build attribution need further verification. No builds, tests, installs, Docker or repository changes were run. Sizes are provisional. Next is `frontend_web/landing_next`.

Kinds: **staff/internal** = FULL_PART_TIME, pharmacy's roster; **favourite/posted** = LOCUM_CASUAL; **chain/posted** = OWNER_CHAIN or ORG_CHAIN; **public/posted** = PLATFORM. Internal roster is owner-decided with notices. Outside posted work uses escalation, offers and the applicable credential gates. Contractor invoices are distinct from staff attendance/timesheets and pharmacy payroll. Direct named invites expire in seven days; generated link expiry is set at creation. These invite rules are not changed by the answers below.

## GM-08 — attendance and kiosk

### A. Total effect
- **All kinds, attendance:** retain existing eligibility and QR safeguards; record optional mobile location-stamped check-in for locums without requiring a kiosk, and show differences greater than 15 minutes. Clock-out may carry an explanation; workers may challenge manager corrections. [GM-08-Q01, Q03, Q04, Q07, Q08, W01]
- **Staff/internal and applicable posted workers:** kiosk should keep recording while offline with a connection warning; five PIN failures cause a five-minute lock, PIN is 4–6 digits and excludes birth year, manager can unlock/reset. [GM-08-Q05, Q06]
- **Staff/internal:** roster may optionally specify breaks, including paid 10-minute and unpaid 30-minute breaks; offer per-entry “set as rostered” for wrong/unmatched timesheet entries. Keep existing manager clocking and completion behaviour. [GM-08-Q09, Q10, Q11]
- **Contractor/posted:** after an invoice is sent, remind after four days if unpaid or ask that it be marked paid. This is an invoice rule, not attendance. [GM-08-Q02]

### B. Built already
- Backend: kiosk credentials and attendance transitions existed before the grill; grill diff changes `backend/attendance/credentials.py` and `eligibility.py`. Current PIN locks after five for **15** minutes (`backend/attendance/models.py:176`); session model is at `:231`. Offline is explicitly a native device type (`backend/attendance/credentials.py:206`).
- Shared-core: attendance API changed in the grill (`shared-core/src/domains/attendance/api.ts`); exact changed contract not fully traced.
- Web: kiosk captures locally and queues for secure sync (`frontend_web/src/pages/attendance/KioskPage.tsx:667`, `:695`). Expo has the QR scanner and PIN settings (`frontend_mobile/app/attendance/clock.tsx:3`, `frontend_mobile/app/attendance-pin.tsx:11`); web kiosk display versus Expo scanner is a deliberate surface difference. Next: no attendance surface verified.

### C. Still to build
- **Backend L:** `attendance/models.py`, `credentials.py`, `worker_api.py`, `transitions.py`, `protocol.py`, `workforce/timesheet_builder.py`: location evidence and eligibility, PIN policy, offline conflict handling, clock-out notes, break metadata and per-entry roster correction. Confirm offline security and the maximum supported duration before treating unlimited capture as possible.
- **Shared-core M:** `domains/attendance/api.ts` and workforce contracts for location, notes, breaks and correction.
- **Web M:** `pages/attendance/KioskPage.tsx`, manager attendance and timesheet screens. **Expo M:** attendance clock and workforce screens. **Next:** no identified operational screen; verify routing before planning work.

### D. Clashes
- [GM-08-Q06] “5-minute lock” differs from 15 minutes in `attendance/models.py:177`.
- [GM-08-Q05] “keep recording until connected” needs reconciliation with limited native offline credential validity and server review; do not remove security safeguards without a decision.
- [GM-08-Q02] four-day automatic reminder versus [GM17-Q13] worker manually sends a reminder with a note and attachment: decide whether both operate.
- [GM-08-Q03] optional clock-in versus [Q10, GM-09] no-show marking: missing a clock event alone cannot prove absence.

### E. Confirm or discuss
- [GM-08-Q01, Q07, Q10, Q11, W01] KEEP means retain the specific current behaviour; review the applicable source before changing it. Current kiosk queue exists (`KioskPage.tsx:667`); it does not prove unlimited offline operation.
- [GM-08-Q02] Invoice reminder is a new cross-area request; automatic versus manual needs a decision.

### F. Unanswered ids
E17, E18, E1.

## GM-09 — timesheets and payroll

### A. Total effect
- **Public/favourite contractor, posted:** pharmacy pays the contractor's invoice and platform fee separately; send owner a shift-completion survey/acknowledgement and invoice expectation. Kiosk use is optional; invoice governs contractor payment. [Q1, Q2, Q3, Q8]
- **Staff/internal:** timesheets are pharmacy attendance/payroll records; worker may notify managers of errors with shift details and access personal history and any payslips actually generated. Export a spreadsheet for pharmacy payroll; discuss integrations later. [Q4, Q6, Q9, GM-09-OD-07, OD-08]
- **All applicable kinds:** retain all shifts and mark no-shows; warn about missing clock-out. Preserve existing locked-period and correction permissions. Collect payroll information only when ChemistTasker acts as payroll gate. [Q7, Q10, GM-09-W01]

### B. Built already
- Backend: submit, approve, reopen, comment and correction notifications are present (`backend/workforce/timesheet_transitions.py:41`, `:59`, `:85`, `:128`, `:146`); locked period handling starts at `:172`. These files are not in the compared grill changed-file list, so the existing transition implementation predates these builds.
- Shared-core, Web and Expo: workforce and timesheet flows are described in `docs/areas/GM-09-timesheet-payroll.md`; exact screens, export contents and parity require direct verification. Next: no operational timesheet screen verified.
- Grill builds changed roster modules, including `backend/workforce/roster/publication.py` and `worker_actions.py`, not the above timesheet transitions. Do not infer a completed payroll integration.

### C. Still to build
- **Backend M:** `workforce/timesheet_builder.py`, `timesheet_transitions.py`, export and notification modules: no-show/clock-out warnings, scoped history and export, survey; separate contractor invoice references from staff payroll.
- **Shared-core M:** workforce API/types and export contracts. **Web M / Expo M:** timesheet review/history, worker correction and export screens. **Next:** verify need first.

### D. Clashes
- [Q3] invoice is authoritative for contractors, while [GM-08-Q11] keeps today's time-based shift history; neither establishes approval as prerequisite for a contractor invoice.
- [Q10] “mark no-shows” needs the review and 48-hour response in [GM15-13], especially because [GM-08-Q03] clocking is optional.
- [Q7] payroll-gate data collection versus [GM-03-Q11] payroll defaults off: ensure collection is conditional, not implied by merely adding staff.

### E. Confirm or discuss
- [Q2, Q3, Q8] Existing attendance and invoicing paths exist, but optional clocking does not itself establish worked hours; owner/pharmacy and contractor reconcile them. Invoice revisions exist (`backend/worker_finance/views.py:174`).
- [Q6] Decide payroll vendor, export columns and mapping before an integration; spreadsheet is the current direction.
- [Q7] Verify actual collection triggers in workforce onboarding before asserting the requested condition is already enforced.
- [Q10] No-show and missing-clock-out handling needs the GM-15 review workflow, not automatic inference.

### F. Unanswered ids
None listed in `remaining-by-area.txt` for GM-09.

## GM-14 — terms, award, GST and super

### A. Total effect
- **Posted contractors:** show rate, fixed/flexible and super preference clearly in the post and application; both parties receive a downloadable emailed agreement. Material changes require consent, old terms remain pending; rejection can lead to fee-free cancellation confirmed by both. [GM14-Q01, Q04, Q06–Q09]
- **Posted:** negotiated changes may happen before final confirmation/payment, not afterwards; owner can send shift notes. [GM14-Q07, Q10]
- **Public posted other staff:** ChemistTasker maintains award rates and applies them to public shifts; inform owners/admins to import into their own payroll. [GM14-Q12]
- **Cover:** retain stale-terms protection. [GM-14-W01]

### B. Built already
- Backend: finalisation reads accepted terms and checks credentials (`backend/shifts/finalize.py:40`, `:66`, `:112`, `:170`); checkout performs a credential check (`backend/billing/shift_payments.py:58`). Grill changed both shift/payment implementation files, including cancellation and finalisation. The area document describes existing rate/super controls, but no end-to-end agreement PDF or award update workflow was verified here.
- Shared-core/Web/Expo: post-shift and offer surfaces exist, with mobile `roles/shared/shifts` and web `shared/postShift`; complete rate/GST presentation requires direct inspection. Next: no separately verified operational terms screen.

### C. Still to build
- **Backend L:** `shifts/engagement.py`, offer/edit/finalize, agreement PDF/email, award-rate data/update and notifications. Preserve accepted snapshots and scope employee award treatment separately from contractor super.
- **Shared-core M:** terms and cost breakdown contracts. **Web M / Expo M:** post, apply, offer, agreement/download and consent screens. **Next:** verify routing.

### D. Clashes
- [GM14-Q07–Q09] permit post-booking change requests with consent, whereas [GM14-Q10] prohibits change after confirmation/payment. Decide whether Q10 supersedes post-confirmation re-consent or whether a later separate agreement is allowed.
- [GM14-Q09] mutual fee-free cancellation intersects [FEES] and [GM15-08]; record both approvals and waiver rather than silently applying a charge.
- [GM14-Q12] “applied directly” to public other-staff shifts needs the same rate/version agreed in [GM14-Q06–Q08], not a silent change after acceptance.

### E. Confirm or discuss
- [GM14-Q01] The owner describes rate and super preferences; the finalisation snapshot exists (`shifts/finalize.py:170`). Whether all claimed options appear in both client flows and whether the legal super decision needs strengthening remains unverified; a preference alone does not determine liability.
- [GM14-Q07] Decide how post-confirmation changes interact with Q10; see D. [GM14-Q09] requires explicit confirmation from both parties. [GM-14-W01] verify stale response on each client before modifying it.

### F. Unanswered ids
None listed for GM-14.

## GM-15 — cancellation, disputes and ratings

### A. Total effect
- **Posted cancellation:** fee bands are >7 days 0%, 72h–7d 0%, 48–72h 5%, 24–48h 10%, <24h 15%, at/after start 20%; use the lower charge exactly at a boundary. Cancellation pay is between parties, disclosed and agreed. [FEES, GM15-04, GM16-Q14]
- **Staff/internal:** notify the poster plus roster manager/owner/admin. **Posted:** normal approval window at least seven days; no response before start and non-attendance follows late-cancellation rules. Mutual cancellation requires both parties; disputed evidence only for a requested exemption; proven pharmacy emergency waives fee. [GM15-05–10]
- **Posted:** no-show gives worker 48 hours to respond; count one incident per cancellation; manager decides repost and may notify matching workers. Referred replacement plus owner waiver, or mutual cancellation, prevents an incident; otherwise late cancellations count. Equal replacement alone does not waive. [GM15-13–18]
- **Posted:** pharmacy cancellation: contact support about platform fee; worker cancellation: offer credit/refund. Support handles disputes; appeal within 14 days, response in five, share summaries and protect evidence. [GM15-19, 23–25]
- **Posted:** count qualifying cancellations within 72 hours over six months; notice, response and appeal before suspension. Warning-removal timing remains internally inconsistent. [GM15-26, 28–30]
- **Public/first-time parties:** ratings after shift, no staff roster ratings; show reviews and reliability separately, repeat-work counts and completed shifts; pharmacy may privately block a worker; retain outcome history and shift notes. [GM15-35–37, 39, 42, 43, 47]

### B. Built already
- Backend: rating relationship checks and creation exist (`backend/ratings/views.py:54`, `:85`, `:97`); talent aggregation is in `backend/talent/views/explorer.py:70`. AHPRA-specific cancellation exists (`backend/shifts/cancellation.py:29`) and changed in the grill; the old penalty checkout also remains (`backend/billing/shift_payments.py`). Area documentation reports no general booked-cancellation, incident or dispute workflow; this broad absence needs a fresh code search before scheduling.
- Shared-core/Web/Expo: rating flows exist; exact UI parity and grill delta were not fully verified. Next operational cancellation surface not verified.

### C. Still to build
- **Backend L:** `shifts/cancellation.py`, `billing/shift_payments.py`, `ratings/`, `talent/`, new incident/dispute records and notifications: consent, banded obligations, timezone/slot scope, replacement, evidence/access, appeals, incident expiry, rating eligibility and blocks.
- **Shared-core L:** cancellation/incident/rating contracts. **Web L / Expo L:** shift detail, history, rating, support and management screens. **Next:** verify operational routing. Coordinate with GM-17 on refunds and GM-14 on terms.

### D. Clashes
- [GM15-29] says “Remove after three clear months” and also “warning comes off after 6 months without another incident”; choose one and the interaction with “fewer than three incidents.”
- [GM15-19] pharmacy cancellation: “contact support, we did our part”; [GM17-Q01] “Refund early cancellations and credit late ones.” Decide whether any pharmacy-initiated cancellation earns refund/credit.
- [GM15-26] 72-hour incidents versus [GM15-17] “all other late cancelations cases will be counted”: define late and whether longer-notice cancellations count.
- [GM15-36] restrict ratings to unknown first-time parties; current rating checks use completed relationships (`ratings/views.py:54`), and talent aggregation needs source filtering.
- [FEES] supersedes old bands; area documentation identifies legacy 10%/20% platform checkout and inadequate slot/idempotency handling. Do not treat it as the new worker compensation mechanism.

### E. Confirm or discuss
- [GM15-01, 47, 48] “already answered” points to FEES, mutual consent and earlier credential decisions, but does not itself define full cancellation execution. Ledger [GM02-Q21-R1] limits a send-gate exception to group/chain; do not treat it as permission to skip checks at public payment/finalisation (`billing/shift_payments.py:58`, `shifts/finalize.py:112`).
- [GM15-17] Define what proves a referred colleague filled the same shift and records owner waiver. [GM15-29] choose the warning expiry described in D.

### F. Unanswered ids
D04, D05, R04D, P02, P04, P05, P06, P07, P08, P09, P10, P11, P12, NOPEN.

## GM-16 — subscriptions, Pills and fees

### A. Total effect
- **Pharmacy, posted:** two-month trial, all features including optional team management, at most two shifts/week, six/month and ten total; trial payment step is final confirmation. [GM-16-W01, GM16-Q04, Q08]
- **Pharmacy:** purchase/change seats on website; cancellation at renewal, retain discount through paid period and provide seven-day payment warning/grace; retain extra places until renewal. [GM-16-W02, GM16-Q09, Q10, Q16]
- **Posted:** charge by booked day, proposed bulk two days $50 plus $20 per extra day; show all costs before posting, locum fee payable when candidate found, full/part-time paid ahead. [GM16-Q01, Q06]
- **Posted:** cancellation charge is paid directly to worker by invoice, terms accepted at payment; no fee in the specified exempt case; platform issues GST invoice for its own fee. [GM16-Q11, Q13–15, Q18]
- **Pills:** retain 200 and return on cancellation; combine the two menu entries. [GM16-Q17, GM-16-OD-11]

### B. Built already
- Backend: trial is date-based (`backend/billing/utils.py:18`); configured days are zero (`backend/core/settings.py:700`), free confirmation exists (`backend/billing/shift_payments.py:61`). Seat changes call Stripe (`backend/billing/subscription_operations.py:128`). Grill changed shift checkout, reservation and fulfillment modules; not `subscription_operations.py` or trial settings.
- Shared-core: billing APIs exist; exact seat parity not rechecked. Web and Expo both have subscription/Pills surfaces per area document; seat purchase is directed to website. Next: no separate billing surface verified.

### C. Still to build
- **Backend L:** `billing/utils.py`, `shift_payments.py`, `subscription_operations.py`, models/tasks and pricing: trial counters and windows, day/bulk pricing, tax invoice, grace/seat transitions, fee disclosure; coordinate payment/finalisation.
- **Shared-core M:** billing and Pills contracts. **Web M / Expo M:** pricing breakdown, trial usage, renewal reminders, Pills navigation; Expo should direct seat purchase to web. **Next:** verify routing.

### D. Clashes
- [GM-16-W01] no-payment trial versus “payment step ... last confirmation” and ledger [GM-16-W01]: define zero-charge confirmation and eligibility of work dated after trial expiry. Ledger records two-month post-trial shift window; answer does not repeat that detail.
- [GM16-Q01] “2 days $50” does not specify one-day fee or whether nonconsecutive/multiple-worker bookings count for bulk.
- [GM16-Q10] seven days after nonpayment and extra places until renewal versus [GM17-Q14] seven days with eventual loss of discounted posting/team management: specify exact access and effective date.
- [GM16-Q11, Q14] worker receives cancellation charge directly, unlike existing platform charge route; [FEES] provides bands, not a platform payout.

### E. Confirm or discuss
- [GM16-Q04, Q08] Prior answer is W01; code currently uses zero trial days (`core/settings.py:700`), not the requested caps. Ledger asks whether trial ends on tenth shift or at two months, and how the post-trial date window works.
- [GM16-Q09] Paid-period discount and seven-day warning need precise renewal and nonpayment dates. [GM16-Q14–15] platform and contractor invoices must remain separate.

### F. Unanswered ids
GM16-Q02.

## GM-17 — invoices and refunds

### A. Total effect
- **Posted:** early cancellation refunds and late credits follow agreed timing; worker cancellation offers refund or urgent widened repost; replacement filling the same date/shift must not trigger a second platform payment. Automate clear cases. [GM17-Q01–Q03]
- **Contractor/posted:** cancellation pay uses a labelled ordinary contractor invoice, no super; show hourly rate, super, GST and total where applicable. [GM17-Q05, Q09]
- **Public pharmacist:** check AHPRA before payment and notify pharmacy of unavailability. [GM17-Q11]
- **Contractor invoices:** retain review/mark-paid pathway; worker can send an emailed reminder with personal note and attached invoice. Direct off-platform invoices remain between parties. Show organisation invoices in both menus. [GM17-Q12, Q13, Q18, GM-17-OD-12]
- **Subscription:** retain paid access until expiry and notify during seven extra days of impending loss of discount/team management. [GM17-Q14]

### B. Built already
- Backend: payment and invoice revisions exist (`backend/worker_finance/views.py:174`, `:249`, `:263`), sending attaches the invoice (`:278`, `:292`), and received invoices have a separate viewset (`:330`). Credential check before payment is present (`backend/billing/shift_payments.py:58`) and again in finalisation (`backend/shifts/finalize.py:66`, `:112`). These checks do not establish all refund/notifying outcomes.
- Pre-grill invoice revisions and payment recording existed; grill changed billing fulfillment/payment handling, not `backend/worker_finance/views.py`. Shared finance presentation changed (`shared-core/src/finance.ts`); exact change needs diff review. Web and Expo finance workspaces exist (`frontend_web/src/pages/finance/FinanceWorkspace.tsx`, `frontend_mobile/roles/shared/invoices/FinanceWorkspace.tsx`). Area document identifies organisation invoice menu on Expo but missing from web. Next finance surface not verified.

### C. Still to build
- **Backend L:** `billing/payment_events.py`, `paid_fulfillment.py`, `shift_payments.py`, `shifts/cancellation.py`, `worker_finance/views.py`: auditable idempotent refund/credit/repost linkage, manual invoice reminder with note/attachment, cancellation-pay invoice line and reconciliation queue once policy settled.
- **Shared-core M:** billing and invoicing APIs. **Web M / Expo M:** refund/repost, invoice reminder, detailed price and organisation menu. **Next:** verify need first.

### D. Clashes
- [GM17-Q01] early refund/late credit versus [GM15-19] pharmacy cancellation “contact support, we did our part.” Decision required before automating.
- [GM17-Q13] manual worker reminder versus [GM-08-Q02] four-day reminder; decide coexistence and whether four days is after sending or due date.
- [GM17-Q05] no super on cancellation pay is an owner direction; the implementation must distinguish this from ordinary shift super [GM14-Q01] and its legal treatment requires confirmation.
- [GM17-Q02] no second payment needs an identity for the same occurrence and fee allocation across replacements, shared with GM-16 day pricing.

### E. Confirm or discuss
- [GM17-Q01] Exact early/late refund thresholds are not settled by FEES alone: those are cancellation compensation bands, not a refund matrix.
- [GM17-Q11] **Yes**, a credential check runs before checkout and again at finalisation (`billing/shift_payments.py:58`, `shifts/finalize.py:112`); whether every unavailability notice and paid-booking remedy works is not confirmed.
- [GM17-Q12] **Partly:** review, revisions and payment recording exist (`worker_finance/views.py:174`, `:253`, `:330`). They do not establish a credit note or reversal for an already-paid invoice; decide how to settle errors.
- [GM17-Q14] Decide whether grace applies to first unpaid subscription invoice as well as renewal and which features survive it.
- [GM17-Q15] A reconciliation flag means payment succeeded but the app could not safely fulfil or bind it; a person must decide refund, replay or manual repair. Decide support ownership and response time.
- [GM17-Q18] Existing sent invoice and payment recording exist (`worker_finance/views.py:278`, `:263`); tax-invoice compliance and off-platform settlement are not established by that fact.

### F. Unanswered ids
F01, R1, D3.

## Cross-area shared modules and order

`backend/shifts/cancellation.py`, `finalize.py`, `engagement.py` and billing `shift_payments.py`, `paid_fulfillment.py`, `payment_events.py` are shared by GM-14–17. Sequence accepted terms and occurrence identity before fee/refund/replacement implementation; do not assign concurrent edits to those files. Agree fee recipient, refund matrix, exact boundaries and trial/grace semantics first. Preserve the separately guarded public credential checks.

`backend/attendance/` and `backend/workforce/timesheet_*` cross GM-08/09/15: establish evidence, optional clocking, correction and no-show review contracts before UI work. `backend/worker_finance/views.py` and finance shared-core/screens cross GM-08/09/17: consolidate reminder and invoice changes in one milestone. Shared post-shift and offer screens cross GM-14/16/17, so establish one cost/terms contract first. Ratings and support case screens can proceed independently only after source and incident rules are fixed. The direct-invite/link-expiry distinction belongs to membership work and is not modified here.
