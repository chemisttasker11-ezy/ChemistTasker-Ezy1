# Completed-shift private review closeout — 30 November 2026

Owner decision GM-09-Q01 (answer row139) asks for a short end-of-shift survey, confirmation the shift was filled and an invoice reminder. This continues Package A+B; cancellation/refund policy M8 remains HOLD.

## Implemented contract

- Uses the existing completed, confirmed posted-work eligibility and pharmacy-local scheduled end, including overnight work. Internal staff, future, released, unpaid and unknown legacy assignments do not produce surveys.
- Managers choose the explicit pharmacy and record an explicit worked/cannot-confirm answer and optional private note. A negative answer does not alter attendance, payroll, invoices, public ratings or no-show state.
- Each immutable review binds to assignment, worker, occurrence, pharmacy, engagement kind, frozen terms and scheduled end. Changed work cannot inherit an old review; earlier version records remain intact. Identical replay returns the existing result; a different second response conflicts.
- Manager authorization is checked after canonical user/offer/assignment locks. The API is private/no-store and paginated. Both clients fence account, pharmacy and session changes, retain exact uncertain-write payloads, block duplicate submissions, preserve drafts on recoverable failures and reauthorize even when dirty on focus. Denied access clears private content.
- Existing AlertEvent preferences and delivery are reused. A five-minute producer catches up seven days without emailing the full historical book; older eligible work remains in the review screen. Only independent-contractor work receives the invoice phrase. Queued alerts are reauthorized on every channel and suppressed after the exact review is recorded.
- Finite destinations: web `/dashboard/shift-reviews?pharmacy_id=N`; native `/shift-reviews?pharmacy_id=N`.

## Evidence

- Real PostgreSQL: 120 tests passed, zero failures/skips, source unchanged. Includes 15 new review tests, concurrent duplicate reviews/producers, altered-worker/occurrence versions, private/current manager access, queued-after-review suppression, catch-up bounds and existing ratings/task contracts. Evidence: `evidence/completion-pg-02.log` in the continuation workspace. Diagnostic run01 exposed a test fixture outside the new seven-day catch-up window; fixtures were corrected to an explicit recent day, without weakening production eligibility.
- Ten actual Vite/Expo handler tests passed: `evidence/completion-clients-01.log`. Expo TypeScript and shared build passed. The initial default Vite project check did not compile the actual application project. The explicit `tsc -p tsconfig.app.json --noEmit` integration check found two missing saved-state arguments to the unsaved-form guard; the follow-up supplies those arguments and adds a handler assertion. Acceptance uses the explicit application project check.
- Additive migration `ratings.0006_shiftcompletionreview`; no existing completion, money or attendance records are rewritten. Integrated migration drift and package acceptance are still required on the final combined source.

## Independent review fixes

Review identified incomplete source identity, an older review inherited after changed work, skipped authorization while a form was dirty, and delivery after a completed response. All four were corrected and have targeted regression coverage. No external messages or provider transactions were sent by verification.
