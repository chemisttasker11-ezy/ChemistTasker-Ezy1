# M17 booking mutex contract scope

The full Shared Core PostgreSQL command at source
`1d0f80c58bbcefab296e063334c408e163759b43` exposed a failure in
`BookingSafetyTests.test_bl12_accept_and_finalization_lock_the_worker_row`.
That test counted every `User.objects.select_for_update` call across acceptance
and eagerly executed on-commit work. The composed alert email worker now also
locks its current recipient before delivery, so acceptance legitimately made
two `no_key=True` calls instead of the previously expected single call.

An isolated PostgreSQL reproduction failed with exactly that assertion:
`Expected 'select_for_update' to be called once. Called 2 times.`

The corrected test scopes its original exact `no_key=True` assertion to the
actual canonical `lock_booking_workers` function. It also verifies that both
acceptance and finalization call that function once with the posting owner and
worker together. The function and database query execute normally, as does the
post-commit notification worker. Thus a recipient mutex cannot accidentally
satisfy a missing booking-participant mutex.

## Validation

All runtime controls used isolated PostgreSQL 16.14 with `fsync=on`.

| Control | Result |
| --- | --- |
| Original single test at the cumulative source base | Reproduced the two-call assertion failure |
| Corrected test with an injected no-op booking mutex | Failed as required: expected one locking query, observed zero |
| `BookingSafetyTests` plus `OfferConfirmationRaceTests` | **38 passed**, zero skipped, 30.934 seconds |

The 38-test cohort retains real simultaneous acceptance/confirmation, manual
assignment and roster-edit locking controls. The injected no-op is a temporary
test-run patch only. Production code, locking order, booking permissions and
notification delivery were not changed.

Logs are `authority-evidence/pg-booking-lock-before.log`,
`pg-booking-lock-negative.log` and `pg-booking-lock-after.log` in the task
workspace. The original full 165-label run continues separately against its
unchanged frozen source; its outcome must be reported with this known failure,
not relabelled as a pass based on the focused follow-up.
