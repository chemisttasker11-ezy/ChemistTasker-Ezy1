# Standalone leave administration — first implementation increment

Owner instruction: `Pasted text(20261201-042925).txt`, decision 6. This supersedes the earlier proposal's pending-owner posture. Pharmacy payroll adoption and external-provider credentials are not prerequisites.

This increment adds explicit owner/designated-administrator authority to the prepared canonical leave ledger. The pharmacy owner can append a capability-specific designation or revocation for an existing active pharmacy staff member/administrator. A designation cannot delegate further, cross pharmacy boundaries, survive a current ownership change, or survive removal of its active pharmacy relationship. Roster permission and superuser status alone do not certify balances. Historical designation facts are immutable.

Strict authenticated, no-store administration endpoints expose certified opening preview/import, exact adjustments, linked reversals, designation history and complete streamed CSV export. The original source-idempotent posting services and participant/foundation/policy/account lock order remain authoritative. Unknown openings remain null; an expressly certified zero is known zero. Account history reads have a bounded cursor, administration member/grant pages are capped at 100, and the full CSV ledger streams in bounded chunks. Formula-like CSV cells are quoted even after leading whitespace or control characters; exact signed decimal quantities retain their numeric representation.

The authorization adapter orchestration is separate from model validation and exact arithmetic, so the built-in adapter does not introduce a dependency back into model policy validation. Explicitly disabling the adapter still fails closed.

## Evidence

- PostgreSQL 16.14, TCP 55447, isolated database `test_ct_leave`, fsync enabled.
- Targeted cohort: 29 tests passed, zero skips: 9 administration HTTP/contract tests, 2 separate-connection lock tests, 18 prepared balance-engine contracts.
- Separate-connection tests prove duplicate certification returns one receipt and an import actually waiting on a PostgreSQL foundation lock observes the owner's committed revocation without partially creating accounts or entries.
- Local execution log: `/workspace/scratch/56f2a681d560/leave-admin-pg.log`.
- Independent parent review requested bounded reads and CSV whitespace protection; both were implemented and covered before this commit.

## Remaining decision-6 delivery

This is an authority/API increment, not completion of standalone leave. Dated legal coverage and ordinary-hours certification, actual accrual and residual accounting, chronological future commitments, source cutover/reconciliation, protected/advance handling, taken settlement, complete web/Expo controls and their focused evidence remain in progress. No production activation, external payroll synchronization, main merge or deployment occurred.
