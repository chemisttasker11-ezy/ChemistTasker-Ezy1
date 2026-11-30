# Ordinary marketplace agreement terms parity — 2026-11-30

Continues relist/cancellation commit 534d45a1746236542a3327c0c309381b63d515df. Owner rows GM21-Q10/Q11/Q12/Q19 retain the exchange, private settlement, pickup/postage/both and client parity behavior.

## Completed

Both Next and native now render the actual proposed terms and the immutable accepted snapshot. Both have a real validated proposal editor for goods amount or swap description, pickup/postage/both, independent postage payer and organiser, known postage cost or quote-required, and private delivery/agreement notes. Mode and exchange quantity remain fixed; the existing whole-listing hold is unchanged. Settlement remains between the parties without a platform goods fee.

A shared client contract/validator sends the edited proposal with the current exchange version and a stable request UUID. Double taps are suppressed; an uncertain retry retains its exact key/body; changing the body produces a new key. Late responses cannot reload an old account. The server remains authoritative for the allowed actions, validation, current participant access and version.

The backend stores versioned structured data in the existing `proposed_terms`/`agreed_terms` JSON. A new enquiry snapshots the listing's current valid goods/delivery defaults, so later listing price changes do not silently rewrite a buyer's pending offer. Missing, empty, malformed, contradictory, unsupported and oversized proposals fail without a committed effect. Old unstructured proposals remain readable but need an explicit complete proposal before acceptance. Accepted history is never backfilled with current listing terms.

A quote may be proposed, but acceptance requires the known postage cost. This follows the existing native label “Quote required before agreement” and the retained Q12 rule that postage belongs in agreed terms. Acceptance validates and copies the stored proposal under the listing/exchange lock; it creates the existing delivery-leg record in the same transaction as the reservation, receipt and notification. The existing buyer/seller completion actions confirm that saved leg independently. There is no new payment, refund, expiry, dispute, redelivery or accepted-deal cancellation policy.

## Verification

- **118 PostgreSQL tests passed** on an immutable source snapshot (`unchanged=True`, exit 0), including **12 new agreement tests**, relist, notification producers, publication/price, replay, receiving managers, completion integrity and existing marketplace API checks.
- New genuine races prove counterproposal versus acceptance has one winner and the exact accepted snapshot, duplicate proposal requests commit one version, and concurrent acceptance retries create one reservation and delivery leg.
- Regressions cover validation/rollback, private content exclusion from notification payloads, stale versions, request reuse, current participant revocation, postage quote resolution, explicit legacy conversion, swap price rules and dual delivery confirmation.
- **26 Next** and **33 native** runtime tests passed, including the actual editors, proposal payloads, validation, retries, accepted display, account replacement and existing listing/review/receiving flows.
- Shared-core build and full Next/native TypeScript checks passed. Existing direct exchange test fixtures now carry real structured proposals; the earlier eligibility test uses an agreed postage cost so it continues testing eligibility rather than accepting an unresolved quote. No assertions were relaxed.
- Backend log: `/workspace/scratch/08e399605b90/ci-recovery-evidence/marketplace-agreement-backend.log`.

## Remaining assigned follow-on

Explicit identity rejection/revocation must override legacy verified flags, and pharmacy-scoped restrictions must block new trade while preserving authorised historical records and restriction notices. These are the next separately reviewable policy commit. Wider missed-pickup/damage/refund or accepted-hold release policy remains unspecified and is not invented here. Ethical marketplace remains held.
