# Ordinary marketplace notification producers — 30 November 2026

## Scope and status

This is the backend implementation slice for owner answers 302 / GM21-Q06
(email earlier acceptors when marketplace terms change) and 312 / GM21-Q16
(marketplace updates in the app and by email). It continues local recovery
`2a53dc91ba16dd23e9a3093129e6c33020cf1e64`, published with the identical tree as
`ca77963ccc344bc5b9b3b79d8c3cd7b51c3b6805`.

This checkpoint does not close either owner row on its own. Integration must
include the separately assigned native/Vite notification navigation, the
catalogue review hook, and combined acceptance evidence. Ethical marketplace
and Package C remain excluded.

## Persisted producer coverage

| Existing write boundary | Receipt events |
| --- | --- |
| Listing create, draft edit, immediate publication, price edit, withdrawal | `listing_created`, `listing_updated`, `listing_published`, `listing_price_changed`, `listing_withdrawn` |
| Image upload/delete and administrator review | `image_added`, `image_removed`, `image_moderated` |
| Manual audience change and scheduled widening | `audience_changed`, `audience_expanded` |
| Enquiry, message, proposed terms, acceptance, decline, cancellation, completion confirmations | `exchange_created`, `exchange_message`, `exchange_terms_proposed`, `exchange_accepted`, `exchange_declined`, `exchange_cancelled`, `exchange_confirmation`, `exchange_completed` |
| Internal transfer proposal, destination consent/decline, dispatch, receiving, cancellation | `transfer_proposed`, `transfer_authorised`, `transfer_declined`, `transfer_dispatched`, `transfer_received`, `transfer_cancelled` |
| Public report, administrator report review, listing moderation and restriction changes | `report_created`, `report_reviewed`, `listing_moderated`, `restriction_changed` |
| Deployed terms version change | `terms_changed` to active earlier acceptors, including people who have also accepted the newest version |
| Catalogue review integration contract | `catalogue_reviewed`, to the current original proposer at the exact reviewed version; root adds the actual call when merging the catalogue slice |

The existing listing action API has no relist action. No relist producer is
claimed by this slice; that business behavior needs separate reconciliation.

## Delivery and current authority

The producer writes `MarketplaceNotificationOutbox` in the source transaction.
The deduplication key includes event, target, persisted version and recipient.
Only target references and versions are stored, with no listing title, private
pickup details, exchange text, report evidence or historic email address.

An on-commit task claims the row and creates the existing `AlertEvent` and
in-app `Notification`; the existing alert email task owns SMTP delivery. A
minute recovery task drains pending marketplace rows and performs bounded,
resumable terms-version fanout. A broker failure does not discard the committed
outbox. Transient preparation failures are retryable. An uncertain SMTP result
remains uncertain and is never automatically resent.

Current domain authority is checked at record creation, outbox dispatch, email,
WebSocket/push, and inbox/detail reads before counts and pagination. Revoked
exchange participants, former pharmacy owners and former receiving managers
cannot use stale receipts. Private listing and exchange destinations apply the
same current-party rules. Mandatory app/email delivery follows GM21-Q16; the
existing independent push preference still applies.

## Client and catalogue contracts

Kinds are `marketplace_update`, `marketplace_terms_changed`, and
`marketplace_moderation`; payload category is `marketplace`, with
`important: true`. Push adds the positive integer `notification_id` and the
stored `action_url`. The finite action URLs are `/marketplace`,
`/marketplace/mine`, `/marketplace/exchanges`, `/marketplace/transfers`,
`/marketplace/catalogue`, and `/terms-of-service`.

Clients must re-fetch `getAlertById(notification_id)` and retain their current
account/session guard before navigation. A revoked or mismatched receipt is
404. Native terms navigation maps to the existing marketplace terms-acceptance
UI. Vite must use full document navigation for Next-owned marketplace routes.

Catalogue review calls, inside its persisted review transaction:

```python
record_marketplace_update(
    event_type='catalogue_reviewed', target_type='catalogue',
    target_id=product.pk, version=product.version,
    recipient_ids=[product.proposed_by_id],
)
```

An explicit `[None]` or empty iterable creates zero rows and never broadcasts.
Omitting `recipient_ids` selects the event's current domain audience.

## Verification

The initial red test proved a real successful listing create produced zero
outbox rows. It now proves one owner-scoped receipt and stable request replay.

PostgreSQL 16 runs used isolated lane `notifications` and the source-immutability
runner. Logs are in `/workspace/scratch/08e399605b90/ci-recovery-evidence/`:

- `marketplace-notification-before.log`: genuine initial missing-producer failure.
- `marketplace-notification-regression.log`: **195 tests passed**, including
  new actual API/admin producers, current-scope denial across channels,
  duplicate worker/SMTP claim races, existing replay/transfer regressions,
  all notifications, and Celery contracts.
- `marketplace-notification-destinations.log`: **70 tests passed** after the
  final private listing destination alignment, including the new notification
  module and the existing listing policy/publication/submission suites.

The two green groups overlap; their counts are not a distinct-test total.
Both completed with `unchanged=True`. The strict app import graph reports zero
unapproved cycles. No guard or assertion was relaxed. The counter database
failure unit test now mocks the separately tested authorization precondition,
while preserving its original database-error and no-push assertions. The exact
Celery schedule contract includes the new recovery task. Root regenerates the
combined source-derived cycle ledger after all feature lanes are merged.
