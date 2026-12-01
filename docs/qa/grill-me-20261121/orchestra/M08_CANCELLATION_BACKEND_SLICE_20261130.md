# M8 canonical cancellation backend — first implementation slice

This is an isolated Package C implementation checkpoint, not M8 completion,
A+B acceptance, final package testing, or production release approval. Base:
`5202032c571aa193499dc800393bce617e1d2dca`. Original A+B ancestry is preserved.

## Authoritative requirements and decisions

- `codex-handover/research/answers-all-379.txt`, original **FEES** and **GM15-04**:
  use the lower fee at the 72/48/24-hour cutoffs. The original explicit
  "at or after the start" instruction still sets commencement to 20%; the
  later question about hour cutoffs does not replace that explicit instruction.
  Notice uses UTC instants; accepted shift durations retain the existing
  contractual wall-time basis. Each selected occurrence is priced separately.
- **GM15-08/09/10**: mutual cancellation requires the other party's explicit
  consent; private supporting proof is collected only for dispute/appeal;
  support reviews waivers and preserves a permanent decision history.
- **GM15-26/28/30**, corrected **GM-04-Q11**, and the current task's explicit
  policy: 48-hour no-show response, 14-day appeal, support response due in five
  days; three reviewed qualifying public incidents in six calendar months
  produce a warning that clears only after six incident-free calendar months.
  Booking origin is frozen at confirmation. No automatic restriction count
  or ban was invented.
- **GM-16-Q14 / GM-17-Q05**: cancellation pay is invoiced between the parties,
  with no super. The canonical M6 invoice service prepares a draft, retaining
  invoice revisions and the frozen cancellation calculation. The obsolete
  platform penalty charge endpoint now refuses with a canonical route.
- Current task's explicit refund/repost policy: worker cancellations use
  canonical M1/M6 payment events and same-occurrence repost credits. Pharmacy
  cancellations do not automatically trigger a platform refund. A partial
  multi-day payment allocation is held for review rather than invented.
- Final plan section 1b and **GM15-06** distinguish internal staff work from
  outside posted bookings. Ordinary internal roster work remains M11-owned.
  An accepted own-team posted STAFF-origin release needs a separate zero-fee,
  zero-incident transition in the next slice (see remaining work).

## Implemented behavior

The `shifts` domain now owns the cancellation aggregate, immutable occurrence
snapshots and permanent action records. M1 booking locks precede case locks.
The original assignment is retained with the existing inactive-history marker;
the narrow canonical release transition preserves all settlement facts and
existing payroll locks. Repeated requests reuse a UUID key and reject changed
payloads. A changed fee band or accepted terms invalidates an old preview.

Pharmacy and worker cancellation, mutual agreement/decline, post-start and
post-end no-show reporting, worker response, disputes, appeals and permissioned
support resolution are implemented. A reported no-show does not immediately
release a booking or count an incident. Support cannot uphold it before the
worker's 48-hour response window. Disputes suspend counted incidents; repeated
comments cannot extend an existing support deadline. Parties never receive
private evidence. History records actor, time, shareable explanation and minimal
before/after decision facts.

M14 durable receipts and delivery-time authorization guard case messages,
support overdue reminders and explicitly requested replacement match notices.
Support reminders are scheduled and idempotent. Urgent reposting reuses the
same shift, existing audience escalation, existing availability matching and
the existing exact-date repost credit. No parallel booking or notification
engine was introduced.

The refund request is persisted before any provider retry. Provider work is
disabled by default, gated by configured environment/key mode, idempotent and
uses canonical signed payment-event settlement. Submitted refunds are not
presented as settled. Synthetic provider objects are the only refund objects
used by the test suite.

## Verification to this checkpoint

Local isolated PostgreSQL 16, `fsync=on`, `synchronous_commit=on`, no live provider
calls. Runner records source SHA and the entire source-delta fingerprint before
and after each run, refusing an unrecorded source mutation.

Reproducible command (from the isolated m08 checkout):

```text
/workspace/scratch/08e399605b90/runtime/backend/bin/python \
 /workspace/scratch/edcae5380c29/runtime/run_pg.py \
 --repo /workspace/scratch/edcae5380c29/lanes/m08 --lane m08 -- \
 test shifts.test_booking_cancellation shifts.test_booking_cancellation_postgres \
 billing.test_cancellation_finance billing.tests billing.test_release_guards \
 billing.test_pr201_b66 billing.test_decomposition_boundaries core.test_task_contracts \
 workforce.tests.test_cover_vacancies workforce.tests.test_member_removal \
 --noinput --keepdb --verbosity=2
```

- Initial 174-test run: 171 passed, two unrefreshed invoice Decimal assertions
  failed and one assertion addressed an AlertEvent field through the wrong
  relation. Failed evidence is retained in `m08-financial-concurrency-pg.log`.
- Repeated same cohort: **174 passed**, 37.061 seconds, unchanged source.
  Base SHA above plus source delta
  `dfde737c4215422aceee154d2cda27328bbe6b1e9a97324841015c295c54ba05`.
  Evidence: `/workspace/scratch/edcae5380c29/evidence/m08-financial-concurrency-pg-retry.log`.
  These are overlapping runs, not 348 distinct tests.
- Four separate-connection PostgreSQL races cover same-key duplicate requests,
  competing cancellation attempts, changed terms while waiting on booking
  locks and revoked authority while waiting on booking locks.
- Fresh schema creation applied the new migration. `makemigrations --check
  --dry-run` reports no changes with the same source fingerprint.
- `scripts/module_import_graph.py --check --check-baseline` passes (123 module
  edges, 58 delayed imports, zero mutual/unapproved feature cycles).
- Shifts public-holiday reconciliation and `git diff --check` pass. No holiday
  source or existing migration was edited. `shifts.0001` depends on
  `client_profile.0105` and `invoicing.0004`; incoming A+B planned-break migrations
  must be reconciled by integration.

An exact committed-head repeat and independent Light Senior Review are still
required before this slice is accepted. Hosted CI evidence is not claimed here.

## Remaining implementation and integration

- Real Vite and Expo cancellation/referral journeys and M4 removal links;
  Next continues to hand authenticated operations to Vite.
- Zero-fee own-team posted releases; do not strand accepted STAFF offers and
  do not charge or count incidents for them.
- Explicit replacement candidate consent through canonical current audience
  access and M1 application/booking; waive only when the nominated worker
  actually fills the cancelled occurrences.
- Return actual spent Pills through the existing ledger, preserving the debit
  link and preventing a duplicate free repost benefit; partial bundled
  allocations need an approved disposition.
- Repost that fails to produce completed replacement work must have an
  auditable refund disposition. No automatic proration is approved.
- Public M7 reliability display, warning notification and account deletion
  composition. M13 has the read-only booking obligation preflight contract.
- Root's permanent support administration and private evidence review/export.
- Incoming A+B planned break snapshot/API changes, further negative/failure
  recovery tests and meaningful client tests; physical-device, staging and
  Full Senior Package Testing remain separate gates.

No main merge, live data mutation, real refund/charge or deployment was executed.
