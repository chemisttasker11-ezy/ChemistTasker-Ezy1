# Exact timesheet correction context — 30 November 2026

## Owner instruction and scope

Original answer row 142 / Q4 (GM-09) permits the worker to request a correction
and the manager to decide, with the related shift details in the notice,
including the locum/ABN invoice track. This continuation uses the existing
`TimesheetCorrectionRequest`; it does not create attendance, adjust hours, alter
invoice totals, add a deadline, or introduce a financial ledger.

Own historical timesheet access is independent of current employment, payroll
activation and team membership. The regression includes an INVOICE/ABN
assignment after membership removal in a locked, subsequently dirty period.
If no timesheet exists, the product continues through the existing invoice
review (`InvoiceManagePage` / native `InvoiceList` and canonical
`FinanceWorkspace`, including the pharmacist and other-staff invoice routes).
The correction entry point says so; it does not manufacture a timesheet or make
clocking a requirement for invoicing.

## Implemented contract

- Private authenticated GET/POST
  `/api/v1/workforce/timesheets/<id>/correction-requests/`, plus the explicit
  `/<request_id>/decision/` manager command. Strict bodies and current actor,
  worker, pharmacy and manager authority checks bind every command.
- The server supplies opaque choices from the exact reviewed revision:
  pharmacy/worker, date/timezone, shift/slot/assignment/session, rostered and
  recorded times. A selected event must be captured in that choice and still
  belong to the authorized own session. Client IDs do not confer authority.
- New timesheet revisions freeze the exact already-read event timeline. This
  preserves existing calculations and fingerprints while preventing evidence
  appended between projection and revision creation from joining the choice.
  Historical revisions without that timeline retain whole-entry requests and
  exact frozen shift/session context; their event history is not guessed.
- Existing period-before-timesheet lock order follows an actor NO KEY UPDATE
  lock. Managers are rechecked after waiting. A unique actor/request UUID and
  immutable request fingerprint make lost-response retries return the same
  request; changed payloads or a stale new revision selection return conflict.
  Exact manager-response retries are idempotent, and a conflicting second
  response requires review.
- `timesheet_correction_requested` and `timesheet_correction_responded` use the
  existing optional roster catalogue/preferences, content and delivery ports.
  Their receipts bind the request, frozen context and revision snapshot.
  Current manager/worker access governs inbox, read, WebSocket, push and queued
  email. The current-recipient savepoint adapter skips only the existing typed
  recipient-unavailable case; unexpected storage errors roll back the domain
  command. Notices include the exact shift, event where selected, worker note
  and manager response.
- Actual Vite and Expo timesheet details expose the context selector, optional
  event, note, history and manager response. The older native worker correction
  entry now opens an own timesheet rather than accepting freehand session IDs
  in a generic comment. Generic period comments remain available separately.
- Controls fence account/session/selection changes, reject offline writes,
  retain the note on transient failure, retain the exact request on an uncertain
  result, reconcile an accepted request on refresh, and discard private state
  after definitive denial. Notification taps re-fetch the authenticated receipt
  and accept only the exact own-history or manager-timesheet destination.
  The Vite own-history link opens only a timesheet returned by the own-history
  API and rejects duplicate/malformed identifiers.

Migration: `workforce/0013_timesheet_correction_context.py`, dependent on 0012.
Legacy request rows are retained without invented context or request keys.

## Evidence and limits

The final PostgreSQL cohort ran at source
`ae1fb7158314751378e389c62cec556344073934` plus the complete uncommitted feature
and audit delta SHA-256
`777f1f54b1238d0ebe9328a27c3b5a6db955bace4e22b6df300745955dae8895`.
The runner verified identical opening/closing source.

| Gate | Result | Evidence under `/workspace/scratch/08e399605b90/evidence/` |
| --- | --- | --- |
| Real PostgreSQL 16 correction, own-history, timesheet state/projection, recovery, timezone, payroll export and notification regression | **135 passed, zero skips**, unchanged source | `timesheet-context-final-pg-02.log` |
| Shared transport and actual web/native correction controls, existing recovery/payroll controls | **27 passed** | `timesheet-context-shared.log` |
| Actual native attendance entry, notification inbox and cold-start gate | **54 passed** | `timesheet-context-native.log` |
| Actual Vite alerts, own-history links and manager deep-link regression | **26 passed** | `timesheet-context-web.log` |
| Shared-core build, complete Vite and Expo TypeScript checks | **Passed** | `timesheet-context-shared-build.log`, `timesheet-context-web-types.log`, `timesheet-context-native-types.log` |
| Django migration drift | **No changes detected**, unchanged source | `timesheet-context-migrations.log` |

PostgreSQL tests force same-key concurrent creation, opposite worker-create and
manager-response actors with notification foreign keys, a stale selection
waiting for the period lock during rebuild, and manager revocation committed
while a decision waits. Other tests cover foreign context/event/worker,
strict malformed payloads, newer evidence, immutable snapshot receipts,
revoked persisted delivery, optional email-only content and transaction rollback.

One initial final-cohort fixture attempted to change an append-only event's
`recorded_at`; the production guard correctly refused it. The fixture now
interleaves a real append after projection and before revision creation. The
final 135-test cohort passes with that guard intact. The earlier component
harness needed to await the deliberately void UI handler's asynchronous work;
production behavior was not weakened to satisfy it.

These are source-scoped automated/local PostgreSQL results, not installed
device, live provider, hosted browser or production acceptance. Root owns the
combined candidate, ratchets, publication and final acceptance evidence. The
owner-answer audit is a separate documentation commit, `f167d4a7`.
