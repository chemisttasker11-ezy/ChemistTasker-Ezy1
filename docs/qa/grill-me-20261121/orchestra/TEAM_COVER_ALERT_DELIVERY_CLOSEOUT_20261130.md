# Team cover persisted-alert delivery follow-up — 30 November 2026

Baseline: integrated `a5bfa7863cb272424186278f47a067e84883d6ac`.

## Finding and change

The integrated notification service already rechecked the current cover request and team membership before inbox list/detail/count, read updates, email, initial WebSocket broadcast and push. A channel-layer message captured before membership removal could nevertheless reach the WebSocket consumer afterwards: the consumer checked only the account/session at that final delivery step.

`NotificationConsumer.send_json` now resolves guarded created/updated messages through the persisted notification for the connected user and the existing domain authorization policy immediately before sending. Missing, revoked or incorrectly scoped receipts are dropped. Authorized messages use current persisted content. Existing account/session revocation checks remain first, and existing unguarded notification transports retain their behavior.

This uses the existing `CURRENT_ACCESS_KINDS` and composition-bound domain policy. It also covers the marketplace kinds already in that registry, without a second notification producer or permission engine.

## Light Senior Review

- Both invitation receipts for the target and response receipts for the requester have positive and revoked-membership tests.
- Both alert and legacy notification endpoints refuse revoked detail access, omit the row from pagination and counts, and refuse explicit or mark-all read writes. The durable row remains unread for audit.
- A retained pre-removal notification instance cannot broadcast or push after removal. The positive push uses the persisted notification ID and exact action URL.
- Actual ASGI WebSocket tests deliver both created and updated messages while authorized, then enqueue the captured payload after removal. A following counter message is received without either revoked message leaking.
- The permission change does not alter invitations, assignment history, consent, manager approval, payment or audience decisions.

## Source-scoped validation

`/workspace/scratch/08e399605b90/evidence/workforce-cover-alerts-01.log`:

```text
workforce.tests.test_team_cover_alert_delivery
workforce.tests.test_team_cover
notifications.test_websocket
notifications.test_session_revocation
notifications.test_logout_delivery
notifications.test_delivery_isolation
```

All 48 tests passed on the isolated PostgreSQL 16 runner. The runner recorded identical opening and closing source for the tested changes (`unchanged=True`, exit 0). This includes four new persisted/queued delivery contracts and the existing cover concurrency, WebSocket session/logout and transport-failure contracts. No live notification provider was contacted.

## Opposing-recipient transaction follow-up

A further forced race holds two different responding workers' actor locks at a barrier, then writes a response receipt for each other. The first PostgreSQL run reproduced a deadlock at deferred User foreign-key checks even though the canonical worker lock already used `FOR NO KEY UPDATE`.

The membership authorization lookup used `select_for_update(of=('self',)).exists()` on a queryset joined to User. The existence projection did not retain a selected Membership column for the `OF` target, allowing a stronger lock on the joined User row. Response and approval now select the Membership primary key with `.only('pk').first()`, preserving both the membership revocation lock and the intended worker lock strength.

`workforce-cover-alerts-opposing-01.log` records the reproduced PostgreSQL deadlock. With the two membership lookups corrected, `workforce-cover-alerts-opposing-02.log` passed all 19 cover and delivery tests with unchanged source. Both opposing responses commit, producing their four requester/manager response receipts. The prior forced response-versus-approval lock-order race and competing approval winner test also remain green.
