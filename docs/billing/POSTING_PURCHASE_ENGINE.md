# Prepared FT/PT upfront posting purchase engine

This engine implements the previously requested direction for purchasing a new
full-time or part-time vacancy. Collection is disabled by default. It does not
select a launch price, refund entitlement, subscription waiver, credit, later
booking fee, or permission to edit, reopen or widen a purchased advertisement.
Those decisions must be supplied through reviewed server adapters.

## Authority and activation

`BILLING_POSTING_PURCHASE_ENABLED` controls new purchase preparation and the
canonical new-vacancy requirement. It defaults to false. The existing live
collection preflight separately requires `BILLING_LIVE_POSTING_PURCHASE_ENABLED`
for live credentials. Staging continues to reject live credentials.

Two independent, empty-by-default settings identify trusted server callables:

- `BILLING_POSTING_PURCHASE_POLICY_RESOLVER`: returns every field accepted by
  `validate_policy`, including the integer AUD price, charging unit, entitlement,
  version, publication/refund/lifecycle terms and subscriber/later-fee disclosures.
- `BILLING_POSTING_PURCHASE_OPERATION_RESOLVER`: receives the frozen policy and
  actual operation, actor, account context, purchase, posting and proposed changes.
  It must return `operation`, the exact `policy_hash`, and an explicit boolean
  `allowed` decision. Missing, malformed or denied decisions do not grant authority.

Both callables must be deterministic server policy evaluation, with no provider
I/O or client-controlled executable configuration. A disclosure and price alone
cannot enable the feature. There is no production implementation of either
adapter in this change. Synthetic fixtures are test inputs, not pricing proposals.

The prepared later-booking adapter recognizes an explicit choice of
`fee_mode=existing_accepted_offer_fees` together with
`benefit_mode=existing_booking_benefits`. Credit, replacement and other economics
require their approved allocation implementation before activation. Unknown modes
cannot fall through to an additive accepted-offer fee or free trial path.

## New purchase and recovery

The authenticated `/api/v1/billing/posting-purchases/` endpoints use the current
pharmacy authority and frozen billing account. Knowing a purchase, draft, request
or cursor UUID grants no access. Responses are non-cacheable.

| Endpoint | Purpose |
| --- | --- |
| `GET capability/` | Explicit feature state; a failed check is not permission to use a legacy FT/PT publication path. |
| `POST quote/` | Validate a current private draft and canonical posting; return a finite signed review with all terms. No post, charge or receipt is created. |
| `POST /` | Persist the exact reviewed purchase, attempt and request receipt. This call does not open provider checkout. |
| `GET requests/{request_key}/` | Recover a create/replacement outcome using its original actor-scoped idempotency receipt. |
| `POST requests/{request_key}/resolve/` | Resolve an exact saved create body. An existing matching receipt wins; absence is final only after the signed explicit quote expiry under the same scope/actor locks as preparation. |
| `GET /?pharmacy_id=...` | Discover the current actor's existing purchases after local device records are cleared. Returns at most 25 summaries and `next_before`; an optional `draft_id` narrows discovery. |
| `GET {purchase_id}/` | Read authoritative payment/publication state and the immutable posting snapshot. No checkout URL is exposed. |
| `POST {purchase_id}/resume/` | Explicitly resume the identified attempt after current authorization and term checks. |
| `POST {purchase_id}/expire/` | Ask the provider to confirm the exact session expired and unpaid; a browser cancellation flag is insufficient. |
| `POST {purchase_id}/attempts/` | Explicit replacement with a stable request key and reviewed policy hash, only after confirmed unpaid expiry. |

Create requires the unchanged quote fields, `quote_token`, UUID `request_key`,
`platform` (`web` or `mobile`) and an authorized `surface` (`owner`,
`organization` or `admin`). Finite return routes are built by the server. URL
return/cancel flags locate a receipt and never establish payment success.

Exact request replays retain the original receipt even if the draft is later
edited, removed, or its quote has expired. Different request keys for the same
draft revision share one entitlement. A changed body cannot reuse an old key.
List summaries omit the potentially large posting payload; selecting an
authorized detail receipt returns the exact retained role, dates and description.

An expired create request can be resolved without calling the payment provider.
The client sends its exact original create body, including the original quote
token and request key. A matching committed receipt returns `resolution=committed`,
the `request_key`, the exact `request_fingerprint` and the current `purchase` status.
Only a verified, timezone-aware signed explicit expiry at or before server time
permits `resolution=not_committed`, with the same key/fingerprint,
`reason=POSTING_QUOTE_EXPIRED` and `expires_at`. A still-valid, malformed, mismatched
or unverifiable request remains unresolved; an HTTP404 or missing receipt alone
never permits dropping it. Current pharmacy authority is required for both results.

Resolution uses the same foundation and actor mutex as preparation. A prepare
that commits first is therefore returned as committed. A prepare that waits
behind an expired negative resolution rechecks that same explicit expiry under
the mutex and cannot commit. The old draft may have changed or been deleted;
resolution does not rerun mutable posting validation or issue another quote.
This proof is about the exact original body and is not a global cancellation or
tombstone for a request key reused with a different body. The client must compare
the response with its unchanged saved request before clearing that pending create,
retain the draft and require a new deliberate quote review. No purchase, attempt,
receipt, payment or draft is created, removed or changed by resolution.

The attempt and original provider parameters commit before external mutation.
An uncertain response retries only the same attempt and provider idempotency key
within the conservative retained-key window. It never fabricates a replacement
after uncertainty. Provider identity is preserved if authority changes during an
outbound call; a fresh check prevents returning its URL to the former actor.

## Money and publication

Signed callbacks bind session, intent, account, policy, payload, amount, AUD
currency and provider mode to the persisted attempt. Recording verified money
commits before a separate publication transaction. Canonical shift validation is
used again at publication; a receipt does not assign a worker, consume a trial,
reserve an occurrence or write payroll.

The durable recovery task selects at most 100 unpaid-publication records per
invocation. Current authority and a single eligible payment are required.
Repeated callbacks and competing recovery workers use the same entitlement.
Deleting a published shift does not erase its original publication identity and
cannot grant another post.

Conflicting payments, payment after verified expiry and refunds retain the
provider's factual money records and a hard reconciliation state. A later
publication failure cannot replace that state with a generic retry reason.
Recovery never invents a refund or credit. Refund callbacks record confirmed
amounts only; no refund issuance API is added.

Purchased posts retain the frozen-policy operation guard even if new collection
is disabled. Edits, pharmacy moves, reopening, manual/automatic audience changes
and later booking confirmations require an explicit executable decision.
Converting an existing LOCUM/CASUAL post to FT/PT cannot bypass the enabled new
purchase requirement. Historical records without a purchase retain their existing
behavior.

## Remaining release obligations

Supply and review the outstanding owner rules; implement any selected economics
outside the prepared adapter; verify the configured provider in test mode; and
exercise the enabled web/native journey against the resulting exact source.
Default-disabled source integration is not commercial activation or release
acceptance. Existing billing, native and deployment gates remain mandatory.
