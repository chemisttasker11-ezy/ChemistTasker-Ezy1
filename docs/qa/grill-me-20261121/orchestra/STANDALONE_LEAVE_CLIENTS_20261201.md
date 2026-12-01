# Standalone leave administration clients — 1 December 2026

## Delivered behavior

The web route `/dashboard/workforce/leave-balances` and installed Expo route
`/workforce/leave-balances` expose the existing canonical workforce engine.
Both begin with the worker's own recorded balances and request the server's
authorized pharmacy list for administration. Payroll connection and roster
enrollment are not entry requirements. Each write form uses the operation
capabilities returned for that pharmacy; administrator designation remains
owner-only.

The clients share one command builder, controller and receipt validator. The
available operations are the national-system policy setup, dated employment
and ordinary-hours certification, single or bulk opening import, administrator
designation, completed-service accrual, source/cutover reconciliation, service
evidence revisions, exact balance adjustment, linked reversal, retained written
annual-leave advance agreement and completed-leave settlement. Legal quantity
calculations remain on the server.

An administrator can complete setup without a payroll provider:

1. Open Leave balances and select an authorized pharmacy.
2. Configure the supported account policy, explicitly certify applicable
   employment/instrument coverage and retain the source reference. Part-time
   hours come from the accepted engagement pattern; a full-time certificate
   requires a complete explicit cycle of paid intervals.
3. Enter a dated certified opening, or paste the bounded CSV template. Review
   the exact employee, account, decimal quantity and as-of timestamp before
   confirming the batch. A certified zero remains zero; missing records remain
   uninitialized.
4. Select the explicit source and cutover. Standalone accounts use the same
   canonical completed-service accrual path as the scheduled worker. External
   source mode disables forecast/accrual crediting and reconciles the certified
   posted amount through an append-only delta.
5. Review current certifications, source revisions, accrual review outcomes,
   paged ledger history and complete ledger CSV. Existing worker and manager
   leave screens show the server's request quantity and funding projection,
   distinguishing future eligible accrual from already posted credit.

The administration response also exposes minimal scoped account choices for
delegates with a write operation but no balance-reading capability. It does not
require granting them access to account quantities. Employee, administrator,
grant-history and account-history reads remain bounded. Full export uses the
existing streamed, repeatedly authorized server export.

## Interrupted writes and account boundaries

A command is cloned and frozen before any asynchronous work. A verified
session-scoped recovery record must be written before the request is dispatched.
An unknown result prevents another operation from replacing its identity. The
retry sends the exact same body, including batch/source/request keys and
expected versions.

Native recovery uses SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY` and
small Unicode-safe chunks, SHA-256 verification and a manifest published last.
The scope includes API environment, authenticated account and stable refresh
session identifier; no credential is copied into the recovery record. The
browser uses the current tab's sessionStorage, proven account storage owners
and the captured cookie-session version. The browser checks that version
synchronously on every guard, including before dispatch, so another tab's new
login cannot be adopted while its storage event is still queued.

Logout/session expiry synchronously fences queued work and then serializes
erasure before a new login can write. Route blur fences undispatched work while
retaining its exact pending identity. Current-account checks also fence late
reads and exports. A pharmacy read or history response with a different scope
is rejected before display or form construction.

Successful HTTP transport alone does not clear the pending command. All eleven
operations require the appropriate canonical receipt and matching persisted
pharmacy/account/batch/source/version/request identities. Decimal quantities
are compared exactly. Malformed or mismatched success responses stay unknown.
After a validated receipt, an interrupted cleanup is retried without another
network dispatch; a durable resolved marker prevents a restart from replaying
an already settled operation.

Recovery is deliberately scoped to the proven login. Browser tab reload is
covered; closing a tab does not promise cross-tab recovery. Server-side source
idempotency, expected revisions and canonical locks remain authoritative for
every request.

## Common integration paths

The common reachability edits are limited to:

- `frontend_web/src/main.tsx` and `frontend_web/src/navigation.tsx`.
- `frontend_mobile/components/ParityToolsCard.tsx` and
  `frontend_mobile/components/shell/useWorkerShell.ts`.
- `frontend_mobile/utils/authSession.ts`: the leave recovery store is stopped
  alongside the existing QR recovery store when the session generation changes.

The shared native claim decoder was extracted into
`frontend_mobile/utils/pendingSessionScope.ts`. It imports storage, platform and
API-environment helpers only. QR retains its own queue, epochs, erasure and
errors. Neither feature imports authentication from its cleanup adapter, and
Shared Core has no Expo dependency.

## Verification and independent review

Focused local evidence, with no skipped tests:

| Boundary | Result |
| --- | --- |
| Shared command/controller and chunked recovery | 29/29 |
| Operation-specific receipt validation | 65/65 |
| Actual web/Expo administration components, including wrong-account history | 19/19 |
| Administration plus preserved balance presentation/auth controls before the two added history cases | 81/81 |
| Actual native adapter, restart/rotation/readback/logout | 4/4 |
| Actual browser adapter, reload/cross-tab/login/dispatch races | 7/7 |
| Additive HTTP receipt/replay controls plus existing administration/standalone PostgreSQL cohort | 38/38 |
| Existing QR pending and screen behavior after neutral decoder extraction | 39/39 |

Shared Core build/typecheck and scoped Vite/Expo typechecks passed. The backend
import graph passes with 132 module-level edges, 66 delayed edges and zero
mutual pairs. The malformed-success and browser cross-tab races were reproduced
before correction and their focused controls then passed unchanged assertions.
The QR lane independently reviewed current receipt/controller/storage/client
source and approved this increment after those corrections. This is compiled
client, source and real local PostgreSQL evidence; it does not claim an
installed-device leave-administration journey or external payroll acceptance.

Earlier backend increments separately record the real concurrency, accrual,
projection, immutable ledger and scheduled-worker controls in
`STANDALONE_LEAVE_ENGINE_20261201.md` and
`STANDALONE_LEAVE_ACCRUAL_RUNNER_20261201.md`.

## Explicit limits retained

The launch catalog covers explicitly certified national-system annual and
shared personal/carer accounts. It does not infer federal coverage from
geography, invent a state-system or long-service catalog, or turn protected
leave into an ordinary accrual bank. Unsupported/missing ordinary hours,
retrospectively changed frozen service facts and unresolved time-zone/DST
evidence require review.

Generic reversal cannot release an approved commitment or taken-leave entry
while leaving the canonical leave state intact. Completed approved leave has
the dedicated atomic settlement path. A new approved-leave withdrawal/correction
workflow must coordinate the canonical leave and staffing state with its ledger
release before that operation can be exposed. Production activation and any
external provider import remain outside this local increment.
