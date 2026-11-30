# Ordinary marketplace relisting and pending-offer cancellation — 2026-11-30

Owner decision: answer row 306, GM21-Q10, retains the exchange/hold flow and adds seller relisting and buyer cancellation of interest/offers. This work continues the notification integration at e77aca1bd66039bb6437c4503e5400e5e5aa3298.

## Implemented behavior

- `relist` is a canonical listing action with current seller authority, policy, flags, version and request-receipt checks. It republishes only withdrawn/expired uncommitted stock; it preserves audience scope and cancels old pending widening schedules so the owner must reconfirm them.
- An active reservation, accepted/awaiting/completed exchange, authorised/in-transit/received transfer, or completed listing blocks relisting and withdrawal. Hidden, archived, rejected and draft publication states do not bypass moderation through relisting.
- Buyers cancel their pending enquiry/offer; sellers decline it. An accepted exchange cannot be cancelled, declined or have its agreed terms replaced through those actions. Cancelling a competing unaccepted offer cannot release somebody else's reservation.
- Server capabilities drive the live Next and native listing/exchange controls. Both clients send current versions and stable request identifiers, fence late account responses, and suppress duplicate taps. Native acceptance now sends its required request identifier; messages use their actual endpoint.
- Successful relisting and exchange transitions produce the existing durable app/email notification receipt in the same transaction.
- PostgreSQL race testing found actor `FOR UPDATE` locks could deadlock cross-party notification foreign keys. Marketplace actor/receipt locks now use `FOR NO KEY UPDATE`, retaining actor serialization and status-update exclusion while permitting foreign-key references. Listing and exchange locks retain their existing strength/order.

## Verification

- Red baseline: real withdrawn listing returned 409 for relist.
- First combined PostgreSQL run found an actual buyer-cancel/seller-accept deadlock (500). The corrected immutable-source run passed **86 tests**: relist, notification producers, owner publication/price, replay, receiving-manager transfers, and completion integrity. It includes genuine PostgreSQL cancel/accept, same-key relist, relist/accept, and relist/receiving-authorisation races. Source runner reported `unchanged=True` and exit 0.
- Next focused runtime tests: **21/21** (relist/cancellation, receiving transfers, marketplace review).
- Native focused runtime tests: **28/28** (relist/cancellation, price, transfers, review and step races).
- Full Next and native TypeScript checks and shared-core build passed; `git diff --check` passed.
- Logs: `/workspace/scratch/08e399605b90/ci-recovery-evidence/marketplace-relist-before.log`, `marketplace-relist-backend.log` (red concurrency), `marketplace-relist-backend-fixed.log` (green).

## Boundaries and follow-on work

This change does not invent accepted-deal cancellation, automatic reservation expiry, refunds, or release after a missed pickup. The owner decisions retain the existing accepted hold and dual completion policy; any new release/dispute policy needs an explicit rule. Proposed/current agreed-terms display and validated editing on both clients are the next separately reviewable implementation slice. Current identity revocation and pharmacy-scoped new-trade restriction gaps are also assigned as separate follow-on work. Ethical marketplace remains held.
