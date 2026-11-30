# Owner-answer continuation delta — 30 November 2026

This is a current-source reconciliation, not a rewrite of the 379 historical
answer rows or a release sign-off. The bounded audit started at
`ae1fb7158314751378e389c62cec556344073934`; subsequent isolated slice references
are named explicitly below. The original ordinals, exact IDs, source hashes,
and status counts remain in `ANSWER_TRACE_001_130_20261130.md`,
`ANSWER_TRACE_131_260_20261130.md`, and
`OWNER_ANSWER_TRACE_261_379_20261130.md`.

Authority remains the original `answers-all-379.txt`, the question context,
the owner decision ledger, and explicitly confirmed later decisions. A plan
author's observation or row marked **My call** is not new owner approval.
Source inspection establishes the distinctions below; it does not replace
the final integrated tests, installed devices, or provider acceptance.

## Integrated continuation status

The finite remainders below have now been implemented on the continuing branch.
Their original audit evidence is retained under the historical heading that
follows. Final cumulative acceptance must be recorded on the exact published head
in PR #280 after those runs; implementation presence alone is not release approval.

| Original rows | Integrated source / current closeout |
| --- | --- |
| 027 / 029 / 104 | Requirements backend `047ab79c`, both clients `9ca281e9`, and reviewed follow-ups; `OFFER_REQUIREMENTS_20261130.md` and client closeout. |
| 073 / 075 / 100 | Post lifecycle backend `ba2f824f`, both clients `273db4b0`, and current producer checks; post lifecycle closeouts. |
| 142 | Context-bound requests and responses `023ed9b4`; `TIMESHEET_CORRECTION_CONTEXT_CLOSEOUT_20261130.md`. |
| 171 | Both organization menus now reach the existing invoice workspace; navigation correction is published in the continuation. |
| 199 | Exact confirmed-booking notes backend `b6f0e9b8`, clients `be6613ac`; both booking-note closeouts. |
| 206 | Roster-hours warning `6359bfbf`; `ROSTER_HOURS_WARNING_CLOSEOUT_20261130.md`. |
| 207 | Frozen leave classification `ac5f2bb2`; `LEAVE_PAY_CLASSIFICATION_CLOSEOUT_20261130.md`. Row 208 remains the separate unresolved balance/accrual decision. |

See `CONTINUATION_CHECKPOINT_05_20261130.md` for integration, migration and
acceptance boundaries. No historical answer row or owner decision was silently
rewritten to mark this work complete.

## Implementation remainders found at the audit anchor

| Original rows / exact IDs | Owner instruction and current evidence | Continuation owner / boundary |
| --- | --- | --- |
| 142 / Q4, GM-09 | Workers request a fix and the manager decides; the note must carry details of the related shift, including the locum/ABN invoice track. At the audit anchor `workforce/timesheet_transitions.py::add_comment` accepts a period comment, and its notice has period dates and timesheet/comment IDs only. The existing `TimesheetCorrectionRequest` model is unused. | Workforce continuation implements revision-bound own historical shift/session/event requests and manager responses. Attendance, payroll and invoice amounts remain owned by their existing workflows. A missing timesheet is not authority to invent worked hours or a second ledger. |
| 027 / ON-Q08; 029 / ON-Q09; 104 / GM-12-Q23 | ID/indemnity are optional globally; a manager can request profile completion before payment, or the worker can decline. Q23 extends requests to vaccination. `ShiftOffer` has no per-offer requested-requirement/version/decision. `shifts/booking.py::ensure_worker_booking_available` instead enforces ID and indemnity globally on relevant public posted offers. Whole-post `must_have` skills are a different feature. | Independently confirmed by the CI lane. Root assigns the booking/onboarding correction; retain current AHPRA, payment and finalization safeguards. This is A+B, not C or provider-only acceptance. |
| 073 / GM-10-Q07; 075 / GM-10-Q10 | Withdraw an unconfirmed post and tell affected workers; reopen the post and tell still-interested workers. `BaseShiftViewSet.destroy` protects paid/assigned work and then hard-deletes, without a withdrawal notice. Both active-shift controls describe deletion; no retained post withdrawal/reopen lifecycle was located. | Root owns source review and completion. The completed **offer** withdrawal slice for row 099 is distinct. Do not cancel confirmed bookings, release uncertain provider ownership, or erase history. |
| 100 / GM-12-Q17 | Tell the manager when interest is withdrawn while the post remains open. Open-until-confirmed behavior is present; `ShiftInterestViewSet` still uses the default DELETE without a manager notice. | Root owns the narrow application-withdrawal notice. Preserve actual pending intent scope and confirmed/payment-owned work. |
| 199 / GM15-39 | Owner says notes about a shift need to be built, while chat remains available. `booking_amendments.py` has consent-bound amendment notes. `team_calendar.WorkNote` is date/pharmacy scoped; private assignees require Membership. General work notes can reach booked outside workers on working dates. An informational note attached to a particular posted booking/outside worker was not located. | Root reviews the exact booking-note slice. Existing general calendar notes are credited, but do not establish booking-specific private delivery. No amendment or acceptance is implied by an informational note. |
| 206 / GM-06-Q03 | Show the contracted/agreed-hours difference and warn only for pharmacies using ChemistTasker payroll. `MembershipWorkSettings` and `_contracted_minutes` preserve/display totals, but no ordinary/contracted-hours difference warning exists in the roster or timesheet check pipeline. | Workforce continuation follows the context slice with a separate warning-only change. No blocking validation, wage change, or warning for invoice-only/non-payroll work. |
| 207 / GM-06-Q04 | Keep seven leave types and their pay treatment. The question's recommended classification distinguishes full/part-time annual/sick/compassionate/carer's leave from casual and study/other/unpaid treatment. Current leave rows and LEAVE segments retain type and minutes, with an explicit non-payroll-phase note, but no paid/unpaid classification/display. | Root assigned workforce a separate bounded classification change after 142/206, from frozen applicable employment evidence. Preserve historical unknowns and distinguish classification from payment calculation/export. Separate from balances/accrual in row 208; no invented entitlement, deduction, balance or ABN payment. |
| 171 / GM-17-OD-12 | Invoices in both organization menus. Expo already routes `/organization/invoice` to the canonical received-invoice workspace. Vite's authorized route and current-managed-pharmacy API exist, but `getOrganizationNav` lacks its item. | Handover lane completed the additive menu correction in `4275a472b116cf9756cb8be068f94621794e5360`, with 36 actual navigation/auth tests. Root records integration. No new invoice API is required. |

The workforce context change does not authorize a new financial correction,
deadline, or worker ability to write attendance. A worker's existing own
historical timesheet remains accessible after team membership ends; an unrelated
manager or worker receives no access.

## Historical missing/partial slices already implemented

The following rows must not be described as unimplemented solely because their
original trace predates the continuation. Each closeout records its own source
and tests; those separate test totals must not be added into a project total.

| Original rows | Current implementation / closeout evidence |
| --- | --- |
| 074 / GM-10-Q09 | Private persisted posting drafts, exact retry/revision handling, explicit deletion and both clients: `BUSINESS_DRAFT_PAYROLL_CLOSEOUT_20261130.md`, `shifts/posting_drafts.py`. |
| 143 / Q6, GM-09 | Frozen locked-manifest payroll CSV, formula-prefix protection, web download/native share: `workforce/payroll_export.py`, `BUSINESS_DRAFT_PAYROLL_CLOSEOUT_20261130.md`. External payroll connection remains deferred. |
| 153 / GM14-Q06 | Immutable consent-version agreement, authenticated PDF/history, current-authority durable email delivery and both clients: `BOOKING_AGREEMENT_CLOSEOUT_20261130.md`, `shifts/agreements.py`, `agreement_views.py`, `agreement_delivery.py`. |
| 126 / GM-16-OD-11 | Single native Pills menu preserving wallet/referral routes: `M6_PILLS_NAVIGATION_20261130.md`. This is not the organization invoice-menu row. |
| 130, 134, 137 / GM-08 | Greater-than-15-minute display, optional clock-out note, and audited rostered-time recovery across both clients: attendance continuation source/tests, `workforce/rostered_recovery.py`, actual timesheet controls. |
| 135 / GM-08-Q09 | Planned paid/unpaid breaks and explicit actual evidence are complete in isolated slice `44893636`, including correction-overlap blockers, frozen timezone and legacy signed-v1 omission. Root owns integration/final gates. Peer review found and verified the double-credit correction before freeze. |
| 139 / Q1, GM-09 | Private completed-shift feedback/acknowledgement and expect-invoice notice: `COMPLETION_REVIEW_CLOSEOUT_20261130.md`. No invoice/payment is automatically created. |
| 087, 088, 092, 099, 102 | Rolling next-24-hour filter, unfilled 48-hour owner reminder, oldest-first applicant pagination, reasoned pending-offer withdrawal, and post-confirmation clashing-intent cleanup are present in current source and their continuation closeouts. |
| 158 / GM14-Q12 | Current versioned deployed Award-source review/import notice: `AWARD_SOURCE_NOTICES_CLOSEOUT_20261130.md`. No future rate source or new payroll calculation was invented. |
| 205, 211, 217–218, 329 | Dated employment expiry warnings/eligibility, explicit member-removal work review, owner-controlled team cover, consent and D29 request timing are implemented. Existing booked work and revised R06 survive. See employment/member-removal source and team-cover/timing closeouts. |
| 237–248 | Global exceptional dates, per-pharmacy unavailable windows, availability review/refresh, past-date refusal, and booked-conflict discovery/queued-alert checks are present in their dedicated talent/workforce closeouts and current canonical source. |
| 292 / GM22-24 | Canonical rating/repeat feedback app notices and verified receipt UI: ratings notice/receipt closeouts. Private blocks remain private; M8 sanctions are separate. |
| 286–293 | Producer inventory now identifies actual marketplace, credential/Pills, billing and invoice adapters. `M14_PRODUCER_INVENTORY_20261130.md`, `M14_BILLING_RECEIPTS_CLOSEOUT_20261130.md`, `INVOICE_MONEY_NOTICES_CLOSEOUT_20261130.md` distinguish current durable events from deliberate legacy transports and C-deferred returns. |
| 302, 306, 308, 310, 312, 314 | Marketplace terms/update notices, relist/cancel, frozen delivery terms, moderation/current-access checks and approved catalogue proposals are implemented in the marketplace continuation, including finite client receipt routes. S3/ethical and unapproved S2 gates stay off. |
| 324, 325, 330 | Scoped daily overview, working-day outside-worker calendar access and complete calendar history, plus corresponding client controls: `CALENDAR_CLOSEOUT_20261130.md`, `CALENDAR_UI_CLOSEOUT_20261130.md`. |

## Explicit decisions and scope boundaries

| Original rows / plan decision | Current conclusion |
| --- | --- |
| 166 / GM17-Q12 | Original owner wording asks to confirm the existing review/check/mark-paid pathway. That pathway, revision history, payment attestation and new private money notices exist. The plan author's observation that a paid invoice lacks a credit note does not itself approve a new credit-note/reversal policy. Keep paid-total safeguards; do not silently alter paid money to close a historical label. |
| 208 / GM-06-Q05; D26 | Raw answer selects launch balances/enforcement but asks to discuss the work first. D26 proposes payroll-only after launch and is explicitly **My call**. No balance/accrual/entitlement ledger exists. This remains an owner decision conflict, distinct from preserving seven leave types or approved leave history. |
| 041, 053, 059/065, 068/069/077, 085 | Retained decisions concern the exact admin capability matrix, mandatory proprietor/contact creation gate, region escalation tier, the discussed locum minimum-pay floor, and the literal anonymous-post field scope. Existing approved permissions/privacy/rates remain in force until the specific conflict is settled. |
| 113, 115 | Subscriber interaction with per-worker/day pricing and FT/PT upfront-payment disposition remain explicit commercial decisions. They are not merely provider configuration work. |
| Package C: M8, M13, M16, M17 | HOLD remains. General paid cancellation/no-show adjudication and compensation, reliability restrictions, deferred Explorer/public ownership, external personal-calendar sync and final launch sign-off are not smuggled into A+B closeouts. Existing safe refusal/history paths remain necessary. |

## Acceptance still separate from implementation

The remaining source-present partial rows mainly require the final combined
candidate's role/task/client journeys: session expiry/account switches, actual
offline/reconnect storage, current authorization and private delivery, calendar
and invoice downloads, accessibility/large text, and the required visual gate.
Provider gates include actual verifier/OCR retention, email/SMS/push delivery,
scanner/private attachments, approved legal issuer/tax settings, configured
payment/refund/subscription test objects and real app/browser return. Installed
iOS/Android, Windows kiosk/Rust, and final hosted CI evidence remain named gates.
No source check or synthetic provider test is relabeled as production or device
acceptance. The final integration owner records the exact accepted source and
any explicit user-approved exception.
