# M17 full PostgreSQL baseline and claim-lock probe correction

## Frozen cumulative source

The complete long `PostgreSQL concurrency contracts` command was read from
`.github/workflows/shared_core_consolidation_ci.yml` at
`1d0f80c58bbcefab296e063334c408e163759b43`. It contains **165 distinct labels**;
every label was executed unchanged, with only `--noinput --keepdb --verbosity=2`
added. The detached checkout was clean before execution and remained clean at
the same commit afterwards.

Runtime: isolated PostgreSQL 16.14, `fsync=on`, synthetic local accounts and
provider fixtures. UTC start: 2026-11-30 14:03:47.905841. UTC completion including
clean database shutdown: 2026-11-30 14:38:25.286481. Application logs use the
Australian timezone and therefore show 1 December.

**Result: 2,005 tests in 2,054.586 seconds; 2,001 passed, four failures, zero
errors and zero skips.** The process exited 1. This is a failed baseline and is
not relabelled as a pass using focused follow-up results.

| Failing test | Observed cause and follow-up |
| --- | --- |
| `BookingSafetyTests.test_bl12_accept_and_finalization_lock_the_worker_row` | The global User-lock spy counted a new legitimate post-commit recipient lock as well as the booking lock. Exact failure: two `no_key=True` calls instead of one. Scoped correction `7ee0d413b0af208b48d8a69ff8f79a1244967a2b` has a 38-test passing booking/concurrency cohort and a missing-mutex negative control; see `M17_BOOKING_MUTEX_CONTRACT_SCOPE_20261130.md`. |
| `OrganizationAdminAPIPostgresTests.test_update_refuses_previously_foreign_pharmacy_reparented_during_wait` | The synthetic admin form omitted the required reason and reviewed-history version, returning form HTTP200 instead of the expected redirect302. The parent integration lane owns the corrected form/history assertions and their separate validation. |
| `CancellationAuthorityMutationTests.test_pharmacy_claim_rejection_waits_until_the_authorized_financial_action_commits` | The old probe waited for a Pharmacy UPDATE that cannot be reached while the new, earlier canonical Shift mutex is blocked. The exact failed assertion was the five-second authority-mutation event wait. Corrected in this checkpoint as described below. |
| `CancellationAuthorityMutationTests.test_pharmacy_claim_transfer_waits_until_the_authorized_financial_action_commits` | Same obsolete observation point and five-second event-wait failure as rejection. Corrected in this checkpoint. |

The frozen run includes the provider prerequisite present at that source. Later
ON-P03 provider/draft integration, these test corrections and any other later
commits require their own exact-source acceptance. The source-owned receipt
migration rehearsal completed both backward/forward cycles with legacy records
preserved during this run.

## Claim/finance observation point

Claim decisions acquire the canonical Organization → Shift → Pharmacy scope
before Users and claim rows. The finance operation in these controls already
holds the relevant booking lock after its real authorization check. The claim
therefore waits at Shift, before a Pharmacy UPDATE is possible.

The two controls now use the helper's existing `booking_scope=True` branch,
which observes the real Shift `SELECT ... FOR UPDATE` without replacing the
query or its lock. The obsolete, now-unused Pharmacy-UPDATE probe is removed.
They retain the blocked-future check, the financial HTTP200 outcome, the claim
HTTP200 outcome, the subsequent loss of current finance authority and HTTP404
for the revoked account. No production code or commercial policy changes.

| Isolated PostgreSQL control | Result |
| --- | --- |
| Both original claim/finance tests before this correction | Two reproduced five-second observation failures, 18.457 seconds |
| Entire `CancellationAuthorityMutationTests` after this correction | **12 passed**, zero skipped, 41.146 seconds |
| Both corrected tests with a temporary no-op at `organizations.claims.lock_admin_foundations` | Two required failures, 15.293 seconds; both failed at the exact canonical-lock observation assertion, with zero errors/skips |

The negative runner verifies the exact two failure messages. It establishes
that removing the claim-side foundation mutex is detected; it does not replace
the real lock in the positive run or weaken the financial outcome assertions.
These are overlapping follow-up controls, not additional programme-wide test
totals.

## Retained evidence

The task workspace `authority-evidence` contains:

- `full-pg-1d0f80c58bbc.log` and `full-pg-1d0f80c58bbc.json` (all source-owned
  labels, command, UTC times, exact source checks and failed summary).
- `pg-claim-finance-before.log`, `pg-claim-finance-after.log` and
  `pg-claim-finance-negative.log`.

The temporary negative runner is `claim_finance_negative_control.py` at the
task root. Its only mutation is a scoped `unittest.mock.patch` replacing
`organizations.claims.lock_admin_foundations` with a no-op while running the two
named tests; the production file is unchanged. All isolated database processes
were shut down cleanly after these commands. `git diff --check` passed.

### Durable raw evidence and joined follow-up

The complete baseline log, exact command/source manifest, booking/claim negative
and positive logs are now preserved byte-for-byte in
`evidence/full-postgres-recovery-20261201/`, with per-file SHA-256 values in its
`manifest.json`. The earlier task-workspace paths above describe their original
execution location, not the only remaining copies.

The same folder preserves a joined follow-up on local
`45ca226a3ef82febaae07c549ba20554a4999603`, independently fetched as identical to
published `91fea9d9eab524b9e360810f9ce98f9b291e9e1c`, tree
`6a08a4ef2b1b75eea8efc8ae9913e8a37101b027`. That run executed the complete booking
safety/confirmation-race classes, organization-admin API module, cancellation
authority-mutation class, profile draft PostgreSQL controls and populated C
recovery controls: **79 passed, zero skips, 100.660 seconds**. The actual Next
public route command independently passed **14/14, zero skips** on that same
source. The complete final-head package remains a separate required gate.
