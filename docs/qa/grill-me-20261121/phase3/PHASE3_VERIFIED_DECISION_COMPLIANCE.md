# Phase 3 decision compliance

## Authority and inventory

Baseline: `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c`. Use the master register's precedence. The previous trace is a finding aid, not a disposition against current source.

- [Catalogue](../OWNER_GRILL.html): 430 unique area/ID pairs: 374 questions, 47 decided cards, eight engineering cards and one action.
- [Saved answers](../codex-handover/research/answers-all-379.txt): SHA-256 `54ec92dfe2bb1d745c158db70bcf06065f4fa51f75590719974620fa9fa6a76c`. All 379 match exact catalogue area and ID: all 374 questions and changes on five decided cards (ON-Q02, D03, FEES, R06, IOS). Option key and wording match for all 296 conventional selections; 78 are free-text, plus the five decided changes. Remaining catalogue cards have no saved answer row by design and still need disposition.
- Existing answer trace sets preserve the 130 + 130 + 119 ordered identifiers including aliases. This verifies inventory correspondence, not implementation. The live Space was not located through the available connector; no live selection or note equivalence claimed.

## First source-traced dispositions

| Decision | Disposition and evidence | Remaining acceptance |
|---|---|---|
| ON-R01 | Source handles approval/rejection and enqueues both photo deletions atomically, then attempts purge after commit: `backend/onboarding/services/gov_id.py`, `backend/onboarding/test_gov_id_deletion.py`. Deletion itself is not a contradiction. | Verify actual storage deletion, error/retry handling and historical document coverage. Distinguish identity images from retained financial and audit history. |
| GM-11-Q08 | Implemented in source with acceptance outstanding. `backend/shifts/pharmacy_visibility.py` and `backend/billing/test_posted_booking_policy.py` distinguish awaiting payment from ACCEPTED/assigned. Test explicitly covers paid and authorized trial completion. | Verify rendered disclosure, offline/cache and notifications. |
| GM-12-Q12/Q15 | Implemented in modern checkout, acceptance outstanding. `backend/billing/checkout_reservations.py` allows competing modern pending checkouts; `fulfillment.py` and `backend/shifts/finalize.py` lock, finalize and then expire covered competitors. Legacy exclusive holds use a different path. Existing tests cover later-started winner, late loser and refund deduplication. | Confirm sandbox callbacks/order and real UI; do not replace the owner's reservation semantics. |
| GM-06-Q05, later OP-06 | Standalone leave exists: accrual, opening balances, approvals and corrections; web and Expo administration. Exact-source hosted PostgreSQL cohort includes standalone leave and concurrency suites. Earlier engineering deferral is superseded. | Operating inputs, rendered roles and approval/ledger behavior in intended configuration. |
| GM16-Q06, later OP-05 | FT/PT upfront purchase implemented in `backend/billing/recruitment_policy.py`: 80/40 dollars, per vacancy, 30 days from successful publication, no hire fee and internal route excluded. | Sandbox lifecycle, recovery and enabled configuration. |
| FEES | Matching 0/5/10/15/20 source bands in `backend/shifts/cancellation_policy.py`; exact cutoff regressions exist. Do not reopen. | Verify cancellation/refund journeys and monetary reconciliation. |
| Trial latest approval | `backend/billing/posted_trial.py`: 10 booked dates over two calendar months; old limits superseded. | Multi-date and exhaustion scenario on candidate UI. |
| OP-04 / booking fees | `backend/billing/locum_fee_policy.py`: fixed integer-cent day pricing, exactly 50% subscriber discount. | Sandbox charging and live subscription-state behavior. |
| OP-03 / commercial minimum | Exact decimal 50 floor for relevant locum pharmacist terms; higher applicable rates preserved. | Validate representative work/engagement and agreement display. |
| Optional payroll | Defaults off; roster, attendance, timesheets and standalone leave remain usable. Contractors stay on invoices rather than payroll. | Render both configurations and verify employment differences through real user flow. |

| GM-23-24 | Booked locum communication-calendar scope is limited to the confirmed work dates. `backend/team_calendar/test_closeout.py` covers actual entitlement transitions and time zones. | Render the authorised view in the applicable clients; no physical device needed to prove the server rule. |
| GM-23-25 | Personal mobile calendar consent, private projection and exclusion of internal communications covered in `backend/talent/test_personal_calendar.py`. | Verify installed OS permission/return, account switching and physical calendar synchronisation separately. |

Unreviewed catalogue cards remain **not yet verified**. Bundled partial refunds, numeric no-show thresholds/restrictions, and the seven-year financial retention start event are not engineering decisions. Track specific cases in the owner decision register, without changing default or deployed policy.

The initial row-by-row index is [decision-disposition-index.csv](decision-disposition-index.csv); unreviewed rows are marked explicitly.
