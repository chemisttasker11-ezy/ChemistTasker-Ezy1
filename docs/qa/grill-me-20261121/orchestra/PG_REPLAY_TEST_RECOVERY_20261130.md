# PostgreSQL replay and patch-scope recovery — 30 November 2026

## Source and conclusions

This isolated lane starts from `40694688bce42a67a32db0b40791768c40562fa4`. It investigates two failures observed in the broad PostgreSQL run at `3a9a9b37e63619c22e06cc73de13e56180f26c11`. Both reproduce independently on a clean private PostgreSQL 17.12 server seeded from the preserved schema and migration records. Neither requires a product lock, authorization, schema or notification-policy change.

### Counter-offer versus leave barrier

`SubmissionReplayPostgresTests.test_leave_creation_and_keyed_counter_offer_both_finish` failed in isolation with `BrokenBarrierError` after 10.826 seconds. The production counter-offer path now takes the Shift lock before calculating the receipt fingerprint. Leave creation takes an assignment/Shift/slot join lock before calculating its interval. The old test placed its two-party barrier after both operations had acquired the same mutually exclusive Shift lock. The first party therefore waited for another party that could not yet reach the barrier. The failure is not caused by fingerprinting twice during replay, and is independent of the broad run's later inode exhaustion.

The correction keeps the two-party barrier, ten-second barrier limit, independent database connections, real keyed API call and real leave service. A connection-local SQL execution wrapper pauses the offer immediately before its first actual Shift `FOR UPDATE`, while the leave-side interval hook holds its assignment/Shift lock. After the barrier both operations execute their normal SQL and must finish. The original one-offer/one-leave assertions remain, with an added assertion that the contended Shift lock was reached. No query result or lock is mocked.

**Negative control:** temporarily inserting the former strong worker `FOR UPDATE` before the Shift lock makes the corrected test fail in 1.827 seconds with a genuine PostgreSQL deadlock. The server records the counter-offer waiting on Shift while leave COMMIT waits on the worker foreign-key lock. The temporary product edit was restored byte-for-byte in a `finally` block before the final verification. This demonstrates that the relocated synchronization still detects the lock inversion; it is not an unsynchronized smoke test.

### Concurrent cover approval leaked a global mock

Running `UnlinkedCoverApprovalPostgresTests` followed by `core.test_serializer_values_boundary` reproduced the second failure separately: 10 tests ran, and the dispatch ownership assertion found `shifts.worker_requests.async_task` still bound to a MagicMock. Each worker thread previously patched the same process-wide dispatch and permission attributes. Overlapping patch scopes could restore another thread's temporary mock, rather than the canonical function. One observed execution also restored the real adapter while the other thread was still working.

One outer scope now owns both patches until both ThreadPoolExecutor futures finish. The permission wrapper calls the real permission check before meeting the existing barrier. The test still requires one successful approval, one refusal, one vacancy and the final `AUTO_PUBLISHED` state. It additionally requires exactly one dispatch and restoration of both original attributes. Thread exceptions are propagated through the futures and connections close in `finally`; daemon-thread patch lifetime no longer affects later tests.

## Reproduction and evidence

The root-owned helper `/workspace/scratch/54e19c3ff692/evidence/run_pg.py` starts a private PostgreSQL 17.12 process with synthetic settings. The initial seed is `/workspace/scratch/54e19c3ff692/evidence/postgres-contract-gzikite7/schema.sql` plus `migration-records.sql`; it contains schema/migration metadata, not production business data. The runner's checkpoint settings are 30 seconds, completion target 0.1 and max WAL 128 MB. Normal fsync/durability settings were not disabled. Seed loading succeeds and Django reports no unapplied migrations.

From this worktree, the first run uses `ORCHESTRA_PG_SEED_DIR` as above and `ORCHESTRA_PG_ROOT` pointing to its own `evidence-pg/database`; subsequent runs reuse that private database with `--keepdb`.

```sh
python /workspace/scratch/54e19c3ff692/evidence/run_pg.py test \
  shifts.test_submission_replay \
  shifts.test_submission_replay_postgres \
  shifts.test_shift_actions_contract.CoverRequestScopeTests \
  shifts.test_shift_actions_contract.UnlinkedCoverApprovalTests \
  shifts.test_shift_actions_contract.UnlinkedCoverApprovalPostgresTests \
  workforce.tests.test_leave_roster_concurrency \
  core.test_serializer_values_boundary \
  shifts.test_dependency_boundary \
  --verbosity=2 --noinput --keepdb
```

Evidence files are retained at `/workspace/scratch/54e19c3ff692/lanes/pg-replay/evidence-pg/`:

| File | Observation |
| --- | --- |
| `before.log` | Original barrier failure: 1 test, 1 error, 10.826 seconds. |
| `adapter-before.log` | Original independent mock leak: 10 tests, 1 ownership failure, 1.932 seconds. |
| `after.log` | Corrected focused replay/approval/ownership set: 14/14 passed in 3.879 seconds. |
| `legacy-lock-witness.log` | Corrected test detects temporary worker-before-Shift mutation: genuine deadlock, 1 test fails in 1.827 seconds. |
| `legacy-lock-witness-server.log` | PostgreSQL's two-process deadlock record, retained separately before the next server run. |
| `verified.log` | Final related suites after byte-for-byte product restoration: **52/52 passed, zero skips, in 27.366 seconds**; no disk-full, broken-barrier or deadlock error. |

This change is test-only plus this evidence note. Existing production lock order, receipt replay semantics, cover permissions and runtime dispatch remain unchanged. No runtime module-size or architecture allowance changes are required. It does not certify unrelated broad-run failures, hosted PostgreSQL 16, release/provider/device acceptance, or a published combined SHA. No remote publication or deployment occurred.
