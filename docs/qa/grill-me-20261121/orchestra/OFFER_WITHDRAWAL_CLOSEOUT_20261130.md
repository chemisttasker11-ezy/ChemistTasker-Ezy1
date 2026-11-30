# A+B manager offer withdrawal with a recorded reason

Continuation of draft PR #280 from `30facc8bf663f983959ac373a7c3810d45ff3473`. This is a focused implementation and verification addendum for Light Senior Review. A+B acceptance remains incomplete; Package C remains on HOLD. No merge, deployment or real email-provider acceptance is implied.

## Owner-answer reconciliation

Owner answer **099 / GM-12-Q16** requires a manager to be able to withdraw a pending offer and tell the worker why in the app and by email. The original trace found the withdrawal state transition and generic notice, but no stored, validated reason or complete client journey.

This slice supplies the missing reason, audit and web/mobile controls. It continues to refuse withdrawal of confirmed bookings or internal roster allocations. Existing cancellation, explicit leave staffing choices, pricing and proprietor decisions remain separate. The original trace classifications are retained as historical records.

## Recorded decision and authority

The existing `POST /shift-offers/<id>/withdraw/` action now requires a trimmed, plain-text reason of 1 to 2,000 characters. Invalid values and control bytes are refused before any decision or notification is saved. The current pharmacy-management capability controls access independently of the actor's worker persona; a pharmacist who is also a roster manager can act, while a communications-only manager, worker or unrelated owner cannot.

`ShiftOfferWithdrawal` records the offer, original offer/shift/pharmacy references, worker, acting manager, reason and timestamp. Migration `client_profile/0103_shift_offer_withdrawal.py` follows the agreed-terms migration. The audit survives later deletion of an unfilled posting; its nullable offer link does not block that existing deletion journey. There is no endpoint for rewriting a recorded reason.

The decision follows the existing shift/profile/offer lock order. A retry with the same reason returns the original decision and stable timestamp. A different reason receives a conflict and cannot overwrite the first manager's message. A withdrawal waiting behind real booking confirmation rechecks the committed offer and refuses; confirmation waiting behind withdrawal cannot book the lost offer.

For an accepted but unpaid offer, the existing checkout cancellation signal runs after commit. An unknown provider expiry retains its active reservation, and a later signed payment is recorded for reconciliation without making an assignment. The existing deletion and payment ownership gates remain enforced.

Primary sources: `backend/shifts/withdrawal_models.py`, `offer_withdrawals.py`, `withdrawal_views.py`, the `ShiftOfferViewSet.withdraw` action and the compatibility delegation in `reduced_dates.py`.

## Worker notices and privacy

The worker's app receipt and email intent are persisted in the same transaction as withdrawal. Receipt failure rolls back the state change; transport starts only after commit. Replaying the decision reuses the stable event key and cannot create another notice.

Notifications owns channel preferences and delivery claims. A small typed `notifications/content_port.py` allows only the registered `offer_withdrawn` source to supply this message; callers cannot pass arbitrary notification bodies. The shifts domain authorizes the exact audit recipient and supplies its saved reason. Email resolves that reason after the current delivery guard, independently of the optional app receipt. App opt-out therefore does not erase the explanation from an otherwise enabled email channel.

The generated text adds no pharmacy identity, manager address or live profile data. It contains the manager's exact explanation for that worker. Both clients remind the manager to keep anonymous pharmacy details private. Wrong recipients, inactive accounts, missing policy bindings and newly disabled email preferences fail closed. Historical queued withdrawal events without a source audit do not gain access to a reason. A content-read failure before SMTP stays retryable; existing uncertain SMTP handling is unchanged.

Primary sources: `backend/notifications/content_port.py`, the small guarded hooks in `alerts.py` and `delivery_port.py`, and composition bindings in `backend/composition/foundation_services.py`.

## Vite and Expo journey

Managers open **Withdraw an offer** from an expanded active-shift card, choose from the current unconfirmed offers, enter a reason and explicitly confirm. The list is fetched from a manager-only endpoint rather than inferred from stale candidate cards. Confirmation removes the decision panel and refreshes the candidate and shift data.

After an unknown network outcome, the control retains the exact offer and reason, disables reason editing and offers an explicit retry. Closing and reopening the panel preserves that pending request. Account/session changes immediately hide previous-account names and discard their local pending controls. A stale event handler cannot submit using a later account's session, and late mutation results cannot report success or refresh another account. Revoked authority clears the private list.

Primary sources: `shared-core/src/domains/shifts/offerWithdrawals.ts`, both `OfferWithdrawals.tsx` components and their active-shift card integrations.

## Verification

The following runs overlap and must not be added into a project-wide total.

| Check | Observed result |
| --- | --- |
| PostgreSQL withdrawal, three separate-connection races, signed-payment/checkout contracts, notification foundation, ownership/module boundaries and required holiday/pricing guards | **127 passed, no failures/errors/skips** |
| New withdrawal transport and real web/native controls, plus existing agreement/draft/payroll client controls | **36 passed across six files** |
| Existing native active/assigned shift board contracts | **50 passed** |
| Shared-core build; full Expo TypeScript; full Vite application TypeScript | Passed |
| Migration drift; whitespace; offline holiday reconciliation | Passed |

The PostgreSQL runner recorded source parent `79f8d43786bf4d2f8e0396fe4b99f80a2c2af7b5` and complete worktree SHA-256 `8db47eb3ff5d369c1e0778d4d4dc90e2b09a62172726a5a69acee5d9d0f5ee49`. Runtime source and tests stayed stable during the run. All 127 tests completed in 53.597 seconds. This evidence document was added afterwards. Provider responses and SMTP were synthetic; no real payment or email was sent.

An earlier SQLite check passed 39 of 40 cases and failed on the test fixture's non-existent `COMMUNICATIONS` enum. The fixture was corrected to the existing `COMMUNICATION_MANAGER` value. The final PostgreSQL run includes that positive roster-manager and negative communications-only case; no authorization assertion was removed.

### Reproduce from a fresh integrated checkout

Use pinned dependencies and the repository-owned disposable runner. Replace the PostgreSQL binary directory and choose a writable disposable cluster location:

```bash
python scripts/run-disposable-postgres.py --postgres-bin /path/to/postgresql/bin --repo-root "$PWD" --cluster-dir /tmp/chemisttasker-withdrawal-pg -- test shifts.test_offer_withdrawals shifts.test_offer_withdrawals_postgres shifts.test_withdrawal_checkout notifications.test_alert_foundation billing.test_checkout_reservations core.test_backend_ownership_boundaries core.test_module_size_ratchet shifts.test_pr201_holidays shifts.test_pr201_award_floor shifts.test_pricing_contract --verbosity=2 --keepdb --noinput
env -u NODE_PATH npm run test:ci --prefix shared-core -- src/domains/shifts/offerWithdrawals.test.ts src/domains/shifts/offerWithdrawalClients.test.ts src/domains/shifts/agreements.test.ts src/domains/shifts/agreementClients.test.ts src/domains/shifts/privateDrafts.test.ts src/domains/workforce/payrollClients.test.ts
env -u NODE_PATH npm run build --prefix shared-core
env -u NODE_PATH npm exec --prefix frontend_mobile -- tsc --noEmit -p frontend_mobile/tsconfig.json
env -u NODE_PATH npm exec --prefix frontend_web -- tsc --noEmit -p frontend_web/tsconfig.app.json
node --test frontend_mobile/scripts/m5-active-shifts.test.cjs frontend_mobile/scripts/m5-assigned-boards.test.cjs
python backend/shifts/data/reconcile_public_holidays.py --check
```

Migration drift uses `python backend/manage.py makemigrations --check --dry-run --settings=core.contract_test_settings` with the existing CI synthetic environment. The portable PostgreSQL runner was introduced on the integration branch in `c498b6ec`; before integration it can inspect this isolated checkout through `--repo-root`. No retained workspace helper or raw log is needed to reproduce these checks.

The new PostgreSQL-specific label is `shifts.test_offer_withdrawals_postgres`; general regression labels are `shifts.test_offer_withdrawals` and `shifts.test_withdrawal_checkout`. Integrated browser journeys, installed-device behavior and configured email-provider delivery remain acceptance work.

### Light Senior Review: actor deactivation during a lock wait

Review identified that the authenticated actor object could retain `is_active=True` while waiting for the booking lock. Withdrawal now reloads the actor after that wait, before capability checks or replay, without adding an actor row lock out of order. New tests prove both a stale deactivated request object and an actual separate-connection deactivation while withdrawal waits on the shift row; neither writes a decision or changes the accepted-but-unconfirmed offer.

The checkout test was also tightened so the synthetic provider mock remains active while commit callbacks execute, and it explicitly asserts the provider read was reached. In the earlier run the synthetic transport guard, rather than the configured timeout, supplied the safe expiry failure. Both cases preserved the hold, but only the tightened test proves the intended provider-timeout branch.

The final focused PostgreSQL rerun of all three new withdrawal modules passed **16/16 with no skips** in 23.765 seconds, including four separate-connection tests. The runner recorded parent `02fb6b877b67b61de1dc1dafe04e8cb2eb9648d8` and worktree digest `7b6c68dcbb7848c63d6d9241fc2341ca8aa5ac132c35bfda745285887631474b`. This documentation follow-up was written afterwards. The earlier 127-case integrated run and 36/50 client counts remain separately recorded above.
