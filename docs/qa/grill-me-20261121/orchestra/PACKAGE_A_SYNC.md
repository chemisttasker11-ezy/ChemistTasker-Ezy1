# Package A upstream synchronization record — 29 November 2026

## Status and authority

**IMPLEMENTED, CI PENDING — not a stable approved or final checkpoint.** Package A remains incomplete. Owner now authorizes Package B to develop independently while A is finished. This supersedes the earlier sequential start/hold instruction only; it does not approve an integration, release, policy change, deployment, or an unverified dependency.

- Package A draft PR: https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/279
- Previous common development anchor: `15eb9431a761e7afede22b40fcf5bbd4f92403a5`
- Current immutable candidate SHA: `5caa191befb3c66bf08d99a98f4a941d1c735bb2`
- A branch: `grill/orchestra-package-a-candidate`
- B branch observed read-only: `grill/orchestra-package-b-candidate` at `c0d75c429d05e985f295b21cdbabcef8cfe3cbba`
- A/B merge base: `15eb9431a761e7afede22b40fcf5bbd4f92403a5`
- A/B changed-path intersection at this observation: none.
- Only B orchestrator performs downstream integration into B. Never merge B into A. Never rewrite either branch, merge protected refs or main, enable flags, purge documents, or deploy. No stable/final checkpoint can be claimed until exact-head required gates and owner requirements are satisfied.

## Actual change sets (since common anchor)

| SHA | Scope | Evidence |
| --- | --- | --- |
| bb0ebc84fb52dcb25ff67a4d5d99251d090e28e0 | M1 explicit no-platform-fee confirmation in Vite and Expo; synchronous browser payment lock and old-scope guard. M3 cross-lane regression preserves indemnity refusal, then supplies synthetic valid certificate to prove legitimate ABN attendance-backfill consent and finalization. | Added web/mobile regression tests; previous-head architecture, boundary, shared core, kiosk, Next, security, static and backend finalization successful. Remaining jobs were superseded or in flight. |
| 3afe496ea5a3786791014bdfff7afdba3e3458dd | M1 exact checkout return reconciliation; read-only authenticated billing status route, attempt ID/shift ID on newly created checkout return URLs; Vite/Expo status notices and retry. | Added backend endpoint tests for pending, exact booked, cancellation/missing assignment, refunds, refusal, unauthorized payer. No current-head runtime result yet. |
| 5caa191befb3c66bf08d99a98f4a941d1c735bb2 | M1 pending reduced-date proposal disables card/pills/no-fee confirmation for the selected offer, responsive date review, proposal expiry labels and expired amendment decision disablement; further read-only/foreign-shift endpoint regression and mobile pending-consent test. | Current-head CI pending. UX guard does not invent a new server policy; server exact consent remains authoritative. |

Changed paths (19):
- `backend/attendance/test_cover_terms_acceptance.py`
- `backend/billing/checkout_reservations.py`
- `backend/billing/paid_fulfillment.py`
- `backend/billing/test_checkout_reservations.py`
- `backend/billing/urls.py`
- `backend/billing/views.py`
- `frontend_mobile/roles/shared/shifts/ActiveShiftsPage/ActiveShiftCards.tsx`
- `frontend_mobile/roles/shared/shifts/ActiveShiftsPage/ReducedDatesReview.tsx`
- `frontend_mobile/roles/shared/shifts/ActiveShiftsPage/index.tsx`
- `frontend_mobile/roles/shared/shifts/BookingChanges.tsx`
- `frontend_mobile/scripts/m5-active-shifts.test.cjs`
- `frontend_web/src/pages/dashboard/shiftCenter/BookingChanges.tsx`
- `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/ActiveShiftCard.tsx`
- `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/ReducedDatesReview.tsx`
- `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/hooks/useShiftPaymentActions.ts`
- `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/index.tsx`
- `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/utils/m5Audience.test.mjs`
- `shared-core/src/api.ts`
- `shared-core/src/domains/billing/api.ts`

## API / migrations / contracts for B

- Additive authenticated GET `/api/v1/billing/charge-fulfillment/{shift_id}/checkouts/{checkout_id}/status/`, shared-core `getFulfillmentCheckoutStatus(shiftId, checkoutId)`. Response status pending/booked/expired/refunded/reconciliation plus safe message. Uses existing payer authorization and exact persisted attempt, no provider calls, no payment writes, no cache, no exposure of worker/payment identifiers. Paid is NOT equivalent to booked. Existing legacy return URLs without an attempt reference safely show unknown and instruct review; new return URLs carry reference after original request hashing to retain prior retry idempotency.
- No schema migrations, model changes, price or trial policy changes. Prior A migration 0098 and B's independent migrations remain distinct. Existing reserve/first-commit/refund/callback behavior retained.
- Confirm no-fee accepted dates with explicit user action before canonical charge, preserve agreed worker pay and server quota/eligibility enforcement. Existing owner decisions 4, 9, 13, 70 remain controlling. UI does not override payment status.
- M3 fixture correction does not loosen onboarding, AHPRA, indemnity or role eligibility.
- B has independently changed four Vite fixture files and one Expo contract-test file that also blocked A's earlier combined job; B has also changed workforce roster revisions/tests and expanded M7/M12 implementation. These are read-only observations, not verified acceptance of B's fixes. Do not reverse-merge or duplicate. B must preserve both sides in its own merge. If A-only CI still reports those exact shared fixture failures, coordinate rather than changing the same paths independently; no gate is waived.

## Exact-head evidence on earlier common anchor

- M1 PostgreSQL triage [46231540236](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46231540236): job 141249178746 succeeded: 160 focused, 62 targeted (including M4/M9/M10/M14), migration drift no changes, 1071 broad tests. Baseline job 141249178587 succeeded.
- Serializer [46231540274](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46231540274): PG 1055 tests, job 141248224880 success; SQLite 1055 run with 62 skipped, job 141248224664 success.
- E2E smoke [46231540222](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46231540222), 3 authenticated tests incl logout; manual frontend [46231540358](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46231540358) completed success; finalization 46231540241, lint 46231540237 and security 46231540219 success. These are not native or visual signoff.
- Shared core [46231540261](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46231540261): architecture/boundary/Next/kiosk pass; 577/577 shared-core tests pass, mobile 44/44 security and 358/358 main regression pass; additional mobile contract 115/116, Vite M4 contract tests 15 failures, PG concurrency 662 run with one error (missing synthetic indemnity in existing attendance acceptance positive fixture), backend job cancelled. Error source inspected and addressed in bb0ebc84. B independently handles overlapping fixture drift. Overall shared workflow not green.
- On bb0ebc84, 46232713980 architecture, boundary, shared-core, kiosk and Next job success observed; remaining backend/PG in progress and Vite/mobile cancelled after subsequent batch. 46232713990 security, 46232714042 lint and 46232714041 finalization success. Do not transfer passes to new head.

## Current head CI (refresh independently)

| Workflow | Run | Observed |
| --- | --- | --- |
| Architecture Mainline Native Full QA | [46233159277](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159277) | pending |
| Serializer Decomposition Contracts | [46233159137](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159137) | queued |
| Full Isolated QA | [46233159148](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159148) | in_progress |
| Shared Core Consolidation | [46233159154](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159154) | queued |
| Backend Finalization Contracts | [46233159156](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159156) | queued |
| Frontend E2E Manual Verification | [46233159169](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159169) | queued |
| Frontend Static and Mobile Lint | [46233159245](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159245) | queued |
| Grill M1 PostgreSQL Triage | [46233159197](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159197) | pending |
| E2E Runner Smoke | [46233159160](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159160) | queued |
| Fixed Candidate Recovery Acceptance | [46233159152](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159152) | queued |
| Public Repository Security | [46233159146](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46233159146) | completed / success |

No full-platform suite manually invoked. Workflow scheduling/skips are not passes. Do not start another source-write batch until focused results of this batch can be inspected, unless an independently verified critical correction requires it.

## Remaining work / gate before publishing final stable checkpoint

M1: verify all new tests and exact-head PG/concurrency, UI/return journeys, legacy checkout behavior, amendment pending marker and remaining agy findings incl browse masking/count, accessibility and native parity. New endpoint conservatively reports reconciliation for incomplete/unverifiable original selection; confirm historical slotless behavior in tests before broad release. M2: full requirement trace, recovery/challenge/native and account security. M3: full attendance/offline kiosk, manager/worker and actual exports. M4: invitation, onboarding, authority, deletion/retry/restore and B62 trace; no live purge. M9: remaining authorized marketplace behavior and cross-client parity, no restricted feature release. M10: explicit disposition, employment validation, cover gap interface with M11, overnight/overlap integration; coordinate B's roster changes, do not implement its cover journey. M14: notification recipient/authorization, preferences, deduplication, deep links, reminders and native delivery. Complete all owner-decision requirement tracing, independent code review, current-head gates, external acceptance register, and final immutable stable checkpoint with B merge instructions.

Execution constraint: authenticated GitHub connector allows reads/commits/hosted CI; earlier terminal checkout failed DNS and lacks gh/Docker/PostgreSQL/Rust, so no local PostgreSQL, device runs or isolated worktree tests claimed. No real subagent launched in this session. Source review has not completed the full 379-answer trace. All code changes are actual candidate commits; tests added are not claimed executed on current head. No B writes or merges, no main/protected merge, no deploy, no flags, no live data changes. 
