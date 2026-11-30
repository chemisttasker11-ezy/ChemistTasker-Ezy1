# Current marketplace identity and pharmacy restrictions — 2026-11-30

Continues terms-parity commit 7f8408cbfebb87a32ab9c9053ef8aed799cbb595. This closes two concrete current-policy gaps in the retained marketplace identity/restriction requirements, using the existing marketplace policy and action boundaries.

## Behavior

- A current explicit identity `REVOKED` or `REJECTED` decision overrides an older onboarding `gov_id_verified` flag. Explicit verification and previously verified legacy profiles without an adverse decision retain their existing positive path.
- Active, dated pharmacy restrictions remove only that pharmacy from new-trade options and block its listing mutations, new enquiries, negotiations, acceptance and new transfer creation/receiving consent. Personal trading and another eligible owned pharmacy remain independent. Future, expired and explicitly ended restrictions do not block current trade.
- New enquiries and acceptance recheck both parties' current trading eligibility; an optional buying pharmacy must actually belong to the buyer and be eligible. Client action capabilities reflect those checks. Pending interest may still be cancelled/declined.
- Current ownership, participant grants and receiving-management scope still govern private historical records. Pharmacy restrictions do not remove existing exchange/transfer records or the notice explaining the restriction. Lost ownership or revoked participant scope still denies them.
- Existing accepted exchanges can complete their dual handover confirmation after a later trading restriction. Their custody-only listing update uses the same existing pattern as receiving committed transfers, avoiding the new-listing pre-save policy. No reservation is reopened. Receiving goods already in transit remains possible for the currently authorised manager.
- New-opportunity notification delivery rechecks the pharmacy restriction and suppresses the queued notice when the recipient can no longer trade in that context.

## Evidence

Two real API red probes reproduced the original defects: explicitly revoked identity still returned `can_trade_personally=true`, and a restricted pharmacy remained in `eligible_pharmacies`.

The final immutable PostgreSQL run passed **134 tests**, including **16 new policy/API regressions** plus all terms, relist, notification, price, replay, receiving-transfer, completion and existing marketplace tests. It reported `unchanged=True` and exit 0. The first combined run passed the behavior but one new test used the wrong name for the existing outbox terminal state; its assertion now correctly requires the existing `SUPPRESSED` state and still requires no AlertEvent to be emitted. No product guard or assertion was relaxed.

Evidence logs:

- `/workspace/scratch/08e399605b90/ci-recovery-evidence/marketplace-current-policy-before.log`
- `/workspace/scratch/08e399605b90/ci-recovery-evidence/marketplace-current-policy-backend-fixed.log`

This commit makes no client/schema changes. Client controls consume the existing server capability and eligible-pharmacy fields. Ethical marketplace and Package C remain held. No new hold expiry, accepted-deal cancellation, dispute, refund or arbitration policy is introduced.
