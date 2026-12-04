# My own cross-check of part-1 answers (orchestrator notes, before the Codex reports)

## Possible clashes between answers
1. Changes after confirmation: GM-10-Q06 ("if booked and confirmed will need agree from the other part") vs GM14-Q10 ("can happen before the final confirmation and payment, cannot happen after confirmation").
2. Reliability warning removal: GM15-29 says "three clear months" and "6 months without another incident" in the same answer; GM15-28 counts the last six months.
3. Platform fee when the pharmacy cancels: GM15-19 (pharmacy cancels = no fee back, contact support; fee back only when the worker cancels) vs GM17-Q01 C (refund early cancellations, credit late ones). Depends on whose cancellation GM17-Q01 asks about.
4. Invoice reminders: GM-08-Q02 (ChemistTasker reminds after 4 days unpaid) vs GM17-Q13 (rely on Sara; she sends the reminder herself).
5. Escalation notices: GM-11-Q01 A "tell each new group until someone reserves" plus "keep the rule that group not getting note".
6. Public posting: ON-Q11 (Tom posts public as soon as the ABN is confirmed, no person review) vs GM-03-Q12 D (named reviewer checks ID, approval number, ABN, email, phone, address and tells Tom). Probably reviewer runs after, non-blocking: confirm.
7. Ratings: GM15-36 "rating should be for unknown first time parties" vs GM15-35/42 ratings after every shift + "would you work again". Does a favourite locum (worked before) get rated?
8. Reliability scope: GM-04-Q11 "count only incidents from public bookings": does a favourite locum's or chain staff's late cancellation count?
9. "Until someone reserves" (GM-11-Q01) vs "first payment wins, shift open until paid" (GM-12-Q12/Q15/Q17, D03, GM13-Q13).

## Big model changes (not clashes, but they reverse built code)
- First payment wins: several workers can accept; shift stays open until one is paid (or confirmed in trial). Built today: one checkout reservation blocks a second (409). Losing checkouts must be expired; no double charge for the same day/shift (GM17-Q02).
- One generic "requirement request" before final confirmation: ID (ON-Q08), cover/insurance (ON-Q09), other requirements e.g. vaccination (GM-12-Q23).
- Trial: final confirmation replaces payment (GM-16-W01), so every "before payment" rule means "before payment or trial confirmation".

## Open calls answered by part 1
- Open call #1 (suspended worker on chain shift): GM02-Q21 says group/chain staff stay bookable on group/chain posts with a notice to the owner; "only not public". Matches what was built.
- Open call #19 (own staff on anonymous public post skip the check): GM02-Q21 "only not public" means own staff on a PUBLIC post should get the full check. Reverse the #19 exemption.

## The 19 open calls against part 1
- #1 answered by GM02-Q21: yes, with a notice (group/chain posts only).
- #19 reversed by GM02-Q21 "only not public": own staff on a public post get the full check.
- #12 CLASH: built code auto-cancels bookings on a confirmed suspension; ON-Q07 says block new applications and have support review existing bookings and contact both sides.
- #13 CHANGE: ID/cover request now holds the final confirmation step (payment, or trial confirmation), not acceptance (ON-Q08, ON-Q09, GM-12-Q23).
- #9 matches GM-11-Q08 (name shown after payment confirmed); in trial, after final confirmation.
- #5 late payment after the deadline: with "first payment wins" a late or losing payment needs an automatic void/refund (GM17-Q02 "no payments again for the same exact day and shift"). Decide: automatic refund at launch?
- #6, #10, #11, #14, #15, #17 match part 1. #2, #3, #4, #7, #8, #16, #18 not touched by part 1.
