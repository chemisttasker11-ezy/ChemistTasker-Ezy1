# D02 dated payment window: controlled activation and recovery

New dated posted acceptances preserve the existing offer-response and generic confirmation windows. The separately recorded D02 payment cutoff applies only to positive card and Pills. A closed paid window is not a guarantee that any fee-waived route remains; eligibility is rechecked for the exact current selection. Existing checkout attempts and null-cutoff offers keep their original rule. Internal roster and true slotless recruitment are unchanged.

New positive card attempts record the exact selection's paid cutoff and exclusive first-dispatch claim internally. These fields are not sent to the payment provider and do not alter hashes or paid-selection identity. Only a positively proven local pre-send discard can deactivate unsent reservations; this is not provider expiry. Unknown or interrupted sends retain their existing reconciliation obligation. A signed in-window payment may still win when delivered late if a rival has not already committed; a paid booking is not undone by this cutoff.

## Non-live verification prerequisites

- Verify the exact combined source and client state in an authorized, isolated test environment. Apply additive client_profile migration 0120 before enabling any application writer. No historical backfill or operational action is implied.
- Stop or drain old API and scheduler/worker writers before bringing up any writer that can create D02-marked attempts. A mixed-version rolling activation is not safe: older code does not check the claim or understand private checkout parameters. Restart all relevant writers with the same reviewed build and keep actual provider payment collection disabled.
- Confirm both clients use the tender-specific server deadline. Near either cutoff an older client's generic countdown cannot be trusted as payment advice. Check worker acceptance, card review and retry, fee-waived review, signed callbacks, first-wins and queued expiry only with controlled synthetic identities and provider doubles. Verify unchanged legacy/null rows and exact retained reservations on uncertainty.

## Rollback boundary

Before any marked acceptance or checkout exists, standard coordinated code rollback is possible with the nullable migration retained. After any marked row exists, do not revert to software unable to interpret it, drop the column, remove markers, replay a provider request, or clear an ambiguous claim to unblock a UI. Pause new payment creation and keep a compatible recovery path for authorized in-flight work. Reconcile using existing exact provider proof and established support controls; review scope and disposition before resuming or rolling back. This note does not authorize deployment, provider operations, or a production rollback.
