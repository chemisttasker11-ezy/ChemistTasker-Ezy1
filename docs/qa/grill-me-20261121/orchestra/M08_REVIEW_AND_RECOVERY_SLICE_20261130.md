# M8 review fixes, recovery and replacement — second backend slice

Scope: isolated Package C branch, preserving first slice
`5512730dae696afe5d601853a80e86cc3b54bc45` and all published A+B ancestry.
The first slice's clean-head PostgreSQL repeat passed **174 tests in 33.204s**;
evidence is `m08-5512730d-exact-head-pg.log` under the session evidence directory.
These are local tests, not hosted CI or final package acceptance.

## Light Senior Review dispositions

Root independently reviewed the canonical cancellation/financial/reliability
service and identified four issues. This slice addresses them:

1. A stale authenticated object could take the early idempotent-case return.
   Every retry now reacquires canonical booking/user locks and refreshes current
   account authority before returning an existing result. Added a revoked-user
   replay regression alongside the existing separate-connection revocation race.
2. Model-only audit immutability could be bypassed with queryset writes. Added
   queryset guards and PostgreSQL migration `shifts.0002` with a trigger that
   rejects decision-history updates/deletes. It permits only nullable actor
   removal and one-way private-proof erasure. The explicit retention service
   appends a separate redaction action and preserves original actor, reason,
   timestamp and before/after decision facts. No ordinary participant API can
   invoke retention erasure. A real SQL regression verifies enforcement and
   account-FK anonymization without rewriting permanent history.
3. The board omitted ended occurrences even though reporting after a shift is
   valid. Current pharmacy managers can now select ended posted occurrences for
   a no-show report; workers cannot cancel completed work. Ordinary roster rows
   remain outside this workflow.
4. Accepted breaks remain frozen. Incoming A+B planned-break additions still
   need integrated reconciliation; no live roster template is used to silently
   reprice an accepted booking.

## Additional implemented requirements

- **Final plan section 1b, GM15-06, GM-04-Q11:** accepted own-team posted
  STAFF-origin assignments have a recorded zero-fee, zero-incident release for
  either party and mutual cancellation. Ordinary roster containers remain M11.
  Original booking source survives membership changes.
- **GM16-Q17:** actual Pills SPEND entries are returned through the existing
  append-only ledger, linked to the original debit and cancellation. Changing
  today's reward rule cannot change the refund. Sorted M1 payer/worker locking
  prevents inversion; retries reuse the original debit key. Partial multi-day
  offers wait for all covered dates to be cancelled or support policy review.
  A returned debit cannot also create an extra free repost credit.
- **GM17-Q02 and GM15-19** are the precise original sources for the platform
  refund/repost policy previously paraphrased as a current-task requirement.
  The original fee is retained only when replacement work completes; optional
  attendance is not mandatory proof. An unresolved no-show or partial replacement
  enters support review. An unfilled expired repost creates a durable full-refund
  request when the original payment is unambiguous; unused credit cannot later
  be redeemed after a refund request. This does not execute a provider operation.
- **GM15-16/13:** a separate manager-attested release allows operational cover
  while preserving the worker's 48-hour response and support decision. It does
  not approve a worker fee, invoice, incident, provider refund or Pills return.
  A later rejected report preserves the released booking history and requires
  explicit financial review; it cannot silently recreate conflicting work.
- **GM15-17:** signed colleague links are locators. The candidate must have
  current audience access, use an existing M1 application or offer, and explicitly
  consent. Consent creates no booking. The pharmacy sees the canonical booking
  profile route. Waiver requires the nominated colleague to be confirmed for
  every cancelled occurrence with coverage of its accepted time interval. A
  declined suggestion revokes old links. Original history remains; the waived
  incident does not count.
- **GM15-42:** ratings retain stars and repeat-work counts separately from
  reviewed public reliability and completed posted-occurrence totals. Private
  evidence and pending review details never enter public aggregates. A private
  warning receipt uses M14 and current account/reliability authorization.
- Account-deletion preflight now honors accepted time amendments and overnight
  ends. Case list filters support the M4 pharmacy/member handoff. Paid reservation
  release uses M1 on every actual cancellation, including pharmacy cancellation.

## Evidence

Real isolated PostgreSQL 16, fsync and synchronous_commit enabled. No live charges
or refunds. The following overlapping cohorts must not be added into a total:

- Own-team/audit review cohort: **35 passed**, 30.273s.
- Pills/repost/no-show cohort: 144 of 145 passed. The remaining older B test
  omitted the now-required `pharmacy_id` in the scoped suspension notice result.
  Its complete prior assertions are preserved with that field added; upstream
  B also carries this fixture correction. Failed evidence retained.
- Replacement/reliability cohort: first run 186 of 187 passed. The remaining
  exact rating-summary assertion required the approved GM15-42 aggregate. It
  now explicitly verifies completed count and zero reviewed incidents while
  keeping all original privacy assertions. Failed evidence retained.
- Repeated full cohort: **187 passed**, 46.842s. Base SHA first slice plus delta
  `6973afe7bdd8bf248706d252a9254a0ff47edcb33059a9c33c7c176ebaffbbe9`, source
  unchanged throughout. Log: `m08-replacement-reliability-pg-retry.log`.
- Architecture import gate: 123 module-level edges, 59 delayed edges, zero
  mutual/unapproved cycles. No architecture baseline was weakened.

Reproducible labels for the 187-test cohort:

```text
shifts.test_booking_cancellation shifts.test_booking_cancellation_postgres
shifts.test_cancellation_referrals billing.test_cancellation_finance
billing.test_posted_booking_policy rewards.test_rewards rewards.test_ledger_alerts
ratings.test_api ratings.test_notifications core.test_task_contracts
```

Use the isolated PG runner and `--noinput --keepdb --verbosity=2` as recorded in
the first slice. Exact committed-head follow-up and independent review remain
required before this slice is accepted.

## Explicit integration and policy gates

1. **Same-day no-show replacement:** canonical M1 currently excludes a slot once
   its original start passes. Do not weaken that rule. Making remaining work
   discoverable requires an explicit future replacement start through the
   canonical occurrence/offer projection, with the original accepted assignment
   snapshot retained and the same shift/date credit. Attested release alone
   does not complete this requirement; repost refuses when no future work exists.
2. **Automatic no-show line:** GM15-16 refers to a cutoff while GM-08-Q03 confirms
   clock stamps are optional and supplies no numeric line. No 15/30-minute rule
   was invented. The manual attestation is not a resolution of that policy gap.
3. Bind `CancellationServices.referral_visible` to M13's
   `shifts.shared_access.shared_shift_visible_to_user`. The isolated lane defaults
   to refusal until that canonical dependency is integrated. Its standalone
   tests replace only that dependency; integrated current-audience testing is
   still required.
4. Partial bundled financial allocation, uncertain/false no-show financial
   outcomes, and original provider settlement gaps remain explicit support or
   owner decisions. They do not trigger an inferred charge or refund amount.
5. Vite and Expo workflows, M4 entry links, screenshots, provider staging and
   the final frozen-candidate Full Senior Package Testing are outstanding.

No main merge, deployment, production data mutation or live payment operation.
