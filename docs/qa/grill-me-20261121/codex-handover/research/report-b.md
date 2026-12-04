# Report b — partial source review

This is an incomplete working report, not a milestone plan or a complete answer audit. Code references below are to the inspected `C:/dev/worktrees/ct-pool-6` files; the worktree's Git metadata did not resolve through `git -C`, so its exact commit and the requested pre-grill/build diff could not be verified. Area documents describe earlier revisions and should not be treated as current without checking. No builds, tests or installs were run.

## GM-10 — posting and rates

**A. Rules.** For posted casual locum shifts, use fixed, flexible or pharmacist rates; discuss a $50/hour floor and its relationship to award rates and experience. FT/PT rates remain as today [GM-10-Q02, Q03]. Show pharmacy local time; role changes need a new post; notify interested workers of changes and obtain the other party's agreement for confirmed changes [Q05, Q06]. Withdrawal before confirmation is not subject to cancellation rules; private drafts can be deleted [Q07, Q09]. Matching availability and area notifications need checking [Q11]. Past dates are allowed for correcting pharmacy timesheet records, not necessarily for public posts [OD-09].

**B–C.** Web post wizard is under `frontend_web/shared/postShift/`; Expo is under `frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx` and `PostShift*Step.tsx`. Exact current validation, Next coverage and baseline/build attribution remain unverified. A rate floor needs an owner decision before estimating or implementing it.

**D.** GM-10-Q02's proposed $50 floor is explicitly for discussion and cannot by itself establish award compliance. GM-10-Q06's agreement after confirmation crosses GM14-Q10, which says changes cannot happen after confirmation: clarify whether Q06 means a new mutually agreed arrangement.

**E.** GM-10-Q02/Q03: decide the floor and which casual roles and rate components it covers. Q11: availability/location matching notification implementation was not verified. Q12: the referenced previous answer was not identified.

**F.** GM-10-OD-10.

## GM-11 — audience and escalation

**A. Rules.** Posted shifts widen according to the owner's choices, using scheduled or manual escalation; access and notification are separate, and matching location/availability notifications remain relevant [GM-11-Q01–Q06, Q10, Q12]. Group broadcast is excluded [Q01]. Keep pharmacy name and address hidden, with name shown after confirmed payment [Q07, Q08]. Add a within-24-hours job-board filter and an optional 48-hour owner reminder [Q09, Q10]. These tiers cover own staff, favourite locums, owner/organisation chain and platform as applicable; internal roster assignment is separate.

**B–C.** `backend/shifts/escalation.py:90` defines automatic escalation; the relevant scheduler, cumulative access, notices and screens need a complete trace. Web/Expo posting screens are listed under GM-10. Size and Next parity remain unverified.

**D.** GM-11-Q01 says widen until someone reserves; GM-12-Q17 says application/offer must never stop escalation and GM-12-Q15 says several acceptances can coexist until payment. Reconcile the selected option with the owner's later explicit wording. GM-04-Q02 keeps regions outside escalation; do not treat regional admin scope as an escalation tier.

**E.** Q02/Q10: manual escalation exists per the area documents, but current end-to-end controls were not verified. Q03/Q04: confirm how owner-selected dates and automatic intervals interact. Q12 references earlier answers; preserve cumulative audience and independent notification choices under E01/E01A/E01B.

**F.** E01, E01A, E01B, E03 (listed unanswered in the input although ledger records carried decisions; see ledger lines 27–29).

## GM-12 — interest and offers

**A. Rules.** For posted shifts, earliest applicants appear first; reveal names at offer stage; offers last up to 48 hours or shift start, whichever comes first [GM-12-Q08–Q10]. Multiple workers may accept, applications and escalation remain open, and the first paid booking wins; notify other workers when filled [Q12, Q15, Q17]. Worker withdrawal before confirmation has no penalty [Q20]; close conflicting applications/offers when booked, but warn about a conflict that the owner may override [Q21, Q22]. Allow repeated payment attempts within the applicable deadline [Q24]. Show terms and cancellation charges without holding the shift [Q25]. Close at shift end or end of day: the precise cutoff remains undecided [Q26]. Internal roster workers are assigned by the owner and receive notices [Q07].

**B. Current source.** Acceptance rejects another accepted-awaiting-payment offer for the same occurrence (`backend/shifts/offers.py:362`, `:371`); send paths also reject locked or awaiting-payment work (`backend/shifts/assignment.py:93`, `:100`). Offers are given 48 hours (`assignment.py:23`, `:148`) without an evident shift-start cap in that creation expression. This directly conflicts with the owner’s latest first-paid model. A full platform-by-platform baseline comparison has not been completed.

**C.** Large backend change: redesign offer concurrency and atomic payment/finalisation across `backend/shifts/offers.py`, `assignment.py`, `finalize.py` and `backend/billing/checkout_reservations.py`; cover late provider payments and competing attempts. Web and Expo offer and active-shift screens need corresponding states and notifications; Next coverage and exact file ownership require a separate trace. Shared-core contract changes are likely but not yet scoped.

**D.** [GM-12-Q15/Q17] “several workers accept” and the shift stays open conflicts with [D01] “acceptance reserves” (`docs/LEDGER-integration.md:19`) and the actual locks above. [GM-12-Q10] cutoff at shift start conflicts with the current 48-hour-only creation expression. [GM-12-Q24] owner wording permits more than one retry, overriding its option's “one retry window”. [Q26] end-of-day versus shift-end cutoff needs a decision.

**E.** Q07: decide whether any instant-booking flow should exist for posted shifts; the owner specifies assignment for internal roster. Q13: flexible/negotiable implementation was not completely checked. Q17: no, current acceptance locks the occurrence as above; whether interest alone prevents escalation was not fully traced. Q23: the requested verification pathway needs checking against ON-Q08 and ON-Q09.

**F.** No GM-12 entries in `remaining-by-area.txt`.

## GM-13 — payment and confirmation

**A. Rules.** For posted shifts, competing workers remain eligible during a payment attempt, first paid wins, and an unsuccessful payment does not widen the audience automatically or penalise the worker [D03, GM13-Q08, GM13-Q13]. Confirm an offer that can be filled in full, subject to the owner's requested discussion [GM-13-W01]. Require a recorded cancellation for releasing paid work [GM-13-W02]. Free trial confirmation is a separate cross-area case [GM-16-W01].

**B. Current source.** A pay-by deadline calculator exists (`backend/shifts/payment_deadlines.py:9`); checkout checks it (`backend/billing/checkout_reservations.py:84`), expiry sends a notice (`:251`), and a scheduled task is configured (`backend/core/settings.py:272`, `backend/billing/tasks.py:11`). These facts supersede the older area document's statement that no deadline or task exists. Overlapping checkout is guarded (`checkout_reservations.py:26`, `:105`), and competing accepted offers are blocked as noted under GM-12. The earlier area document reports web and Expo payment controls and no Next payment UI, but current Next parity was not independently verified.

**C.** Large: coordinate first-paid-wins across offer acceptance, checkout, payment webhook and finalisation with safe handling of late or duplicate paid sessions; update owner and worker states on web, Expo and Next, and shared API models as needed. Precise screens, shared-core contracts and separate-file milestone boundaries need further tracing.

**D.** [D03 / GM13-Q13] open during payment conflicts with [D01] acceptance reservation and current `offers.py:371`. [GM-13-W01] partial fulfilment and refund handling require discussion alongside first-paid-wins. [GM-13-W02] paid cancellation crosses GM-15/GM-17 rather than implying a refund policy.

**E.** W01: decide how partial or competing multi-occurrence offers are settled and how already-paid unavailable work is refunded. D03 and Q13: no, the current acceptance lock does not allow competing acceptances while awaiting payment.

**F.** D01, D02, F04, GM13-Q12 (input lists D01/D02 unanswered although the ledger records them as carried decisions).

## GM-06-Q01 — employment

**A.** Internal employed pharmacy staff: retain today's dated engagement/pay-agreement behaviour [GM-06-Q01].

**B–C.** The area document flags that rostering may not require an engagement (`docs/areas/GM-06-employment-leave.md:328`); verify the current `backend/workforce/roster/validation.py` and publication path before stating a gap. Platform screens and size not verified.

**D–E.** KEEP requires current behaviour, not a new mandatory agreement unless separately decided. No express confirmation request in this answer.

**F.** GM-06-Q02–Q09.

## GM-21-W01 — ordinary marketplace

**A.** Marketplace participants: goods commitments, escalation and catalogue lookup enabled; contact via chat; regular stock and S1 for users, S2 for owners; no S3 or ethical marketplace for now [GM-21-W01]. This is goods trading, not a locum booking, invoice or timesheet rule.

**B–C.** Ledger labels this an implementation gap (`docs/LEDGER-integration.md:75`); current code and web/Next/Expo surfaces were not traced, so a reliable size and file plan cannot be supplied.

**D–E.** Ledger asks whether ethical access applications also close and what S1/S2/S3 mean (`docs/LEDGER-integration.md:81`); these definitions and scope still need confirmation.

**F.** GM21-Q02–Q20.

## LAUNCH-01 and GM-01–GM-05 — limited comparison

**A.** LAUNCH-01: fix known problems first; browser card payment from mobile returns to the app; Pills remain in-app. GM-01: sign-in, verification and device security rules apply across account types; pharmacist hub requires pharmacist verification [ON-Q02, GM01-Q01–Q19]. GM-02: distinguish internal roster, chain and public/favourite booking checks; identity and cover requests may be prerequisites for a particular booking [ON-Q05–Q14, GM02-Q21–Q24]. GM-03: pharmacy details remain editable without changing confirmed terms, and documents are optional for posting [GM-03-Q06–Q12]. GM-04: scope group permissions; regions stay outside escalation; notify affected and saved-shift workers [GM-04-Q02, Q05–Q11]. GM-05: direct named invites expire after seven days; generated links use the admin-selected duration; preserve existing bookings on removal where chosen [Q-05–Q-11, Q-18, Q-19, GM-05-OD-03–06, W01].

**B.** Ledger's local implementation record documents a web first-pharmacy reminder, booking detail snapshots and notices, document links on web and Expo, membership-removal acknowledgement, invite expiry, and shift-change notices (`docs/LEDGER-integration.md:338` onward). It says app 2FA enrolment is disabled until supported sign-in screens can complete the challenge (`:331`). It does not establish that every built item has Web, Next and Expo screens. A complete item-by-item source and diff audit is outstanding; Next is `frontend_web/landing_next/`.

**D.** ON-Q07 says confirmed lapse prompts support review, while ON-P02 retains automatic cancellation (`docs/LEDGER-integration.md:119`–`:120`): decide which confirmed states trigger each outcome. The owner concept requires credential checks for posted chain shifts, while GM02-Q21-R1 records a chain exception (`docs/LEDGER-integration.md:320`–`:324`); the current concept instruction is the governing scope for this report, but reconciliation is needed before implementation. ON-Q02 says at least an AHPRA number for pharmacist-hub access; whether number entry alone equals verified status needs definition. GM01-Q18 defers overseas WhatsApp numbers; GM02-Q24 keeps the ID alternative for Explorers only (`docs/LEDGER-integration.md:104`, `:134`).

**E.** GM01-Q03 signup email correction, ON-P03 AHPRA fallback, GM-05-Q07 permissions, Q-08 link duration, Q-11 admin-first persona, GM-03-Q07 proprietor checks, Q08 claim flow and GM-04-Q07 group/favourite controls need current-source verification or owner discussion. Ledger reports configurable generated-link expiry in web, Expo and backend (`docs/LEDGER-integration.md:158`–`:164`); this review has not independently verified it. The proprietor checks and admin-first role workflow need decisions; chain membership cardinality remains open [GM-04-Q02].

## Cross-area dependencies

Offers, audience, expiry, payment and booking confirmation share `backend/shifts/offers.py`, `assignment.py`, `escalation.py`, `finalize.py` and `backend/billing/checkout_reservations.py`. Settle the reservation/first-paid rule and credential scope before parallel work on those modules. Agree how payment provider races and refunds work before changing checkout locks. Posting visibility and rates share the Web and Expo post-shift wizards; coordinate GM-10 and GM-11 edits. Cancellation and invoice rules belong to GM-15/17 and GM-09 respectively; timesheet attendance is a separate internal-record flow. The source audit, revision comparison, screen parity inventory, full per-answer confirmation audit and milestone sizing are still required.
