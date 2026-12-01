# Full workforce discovery review — 1 December 2026

## Result and source boundary

The full ordinary workforce discovery is green on the combined recovery source: **564 discovered, 467 passed, 97 PostgreSQL-only skips, zero failures or errors**. Django reported **65.461 seconds** for the tests; building the real migration graph took additional time. This is ordinary SQLite contract evidence, not a substitute for the PostgreSQL concurrency gates.

The isolated checkout started at `a5a2dda92a23b216759a2ba466eae1f14c0dfde6`. The final tracked source patch, containing only the three test files below and excluding this document, has SHA-256 `3c0caf76e54d08c54e90870705e9bb99d42974a43122545d1bb58e47cf547e9a`. The runner recorded the same HEAD and patch hash before and after the entire successful run. No production code, migration, fee policy, entitlement rule, authorization gate or skip decorator changed.

## Fixture corrections

- `backend/workforce/tests/test_assignment_freeze.py`: the original paid-settlement fixture selected another slot for an already booked worker on the same post and date. The approved per-worker/post/day policy correctly treats that date as already covered. The later payable offer now belongs to a separate post at the same pharmacy, for the same worker and date, inside the same payroll period. The original accepted booking remains intact. The billing owner also has an explicitly expired trial and the synthetic billing environment is active. Checkout independently asserts **3,000 cents**; the provider webhook retains its separate hardcoded **3,000-cent** amount. All locked-period, money retention, correction replay, no-second-charge, refund and assignment assertions remain.
- `backend/workforce/tests/test_cover_vacancies.py`: public pharmacist cover fixtures now supply current synthetic proprietor evidence through the existing test helper. The real publication gate remains active. A new negative control revokes that evidence after preparing cover and proves that publication refuses atomically, retaining the draft period, unpublished slot, original assignment and unposted open vacancy.
- `backend/workforce/tests/test_timesheets.py`: annual-leave approval fixtures now contain explicit dated employee terms and use the existing scoped synthetic opening/work-evidence helper. These classification quantities make no real entitlement claim. The roster-eligibility case first verifies `LEAVE_BALANCE_SOURCE_REQUIRED` and unchanged pending/staffing state. Both overlap requests are reviewed before approval, and the losing sequential or concurrent approval must return the exact overlap refusal rather than passing through an unrelated missing-source or stale-token error.

The orchestrator independently reviewed all three files and the existing synthetic balance helper, then separately reviewed the final separate-post correction. Both reviews reported no source blocker. Existing unknown/unpaid classification, proprietor authorization, consent and payroll freeze controls remain in the full discovery.

## Preserved run history

| Frozen run | Discovered | Passed | Failures | Errors | Skips | Django test time |
|---|---:|---:|---:|---:|---:|---:|
| Clean `a5a2dda9` baseline | 563 | 455 | 5 | 6 | 97 | 80.785 s |
| First reviewed fixture patch | 564 | 462 | 5 | 0 | 97 | 106.647 s |
| Final reviewed fixture patch | 564 | **467** | **0** | **0** | 97 | **65.461 s** |

The baseline errors were four missing-proprietor cover setups and two annual-leave setups lacking scoped balance evidence. Its five failures were the paid-freeze fixture's fee-free confirmation outcome. Expiring the trial alone did not resolve those five failures: the legacy offer was already covered by its existing worker/post/date booking. The second run is retained as failed evidence. The final distinct-post fixture exercises a genuine new paid booking without bypassing aggregation. The extra discovered test is the revoked-proprietor refusal control.

All 97 skips are existing PostgreSQL-specific guards, including the two cover-freeze cases whose reason text mentions migrated cover fixtures. Their decorator explicitly checks the PostgreSQL vendor. No skipped test is counted as a pass. In particular, the shared updated fixtures used by `test_assignment_freeze_postgres` and `test_timesheets.LeaveOverlapApprovalPostgresTests` still require the orchestrator's cumulative real-PostgreSQL run.

## Command and configuration

From `backend`, with the existing synthetic CI configuration:

```text
APP_ENV=test DEBUG=true USE_REDIS_CHANNEL_LAYER=false python manage.py test workforce.tests --settings=core.contract_test_settings --noinput --verbosity=2
```

The local runner used Python 3.12 and Django 5.2.17. Required email, verification and provider settings used explicit `.test` addresses and synthetic placeholders, matching the fields in the existing serializer-contract CI environment. `core.contract_test_settings` selected the isolated in-memory SQLite database, in-memory channels, eager test tasks and nonfunctional test Stripe key. The fixture's existing invoice-provider support rejects live Stripe HTTP. The real migrations, through workforce migration `0019`, were applied; no schema shortcut was used. `worker_finance` tests were not duplicated. Patch whitespace checking passed.

Raw runtime logs remain local and are not part of this public source commit. Exact evidence identifiers:

| Local evidence filename | SHA-256 |
|---|---|
| `workforce-discovery-a5a2dda9.log` | `bbe15753687ceb9e51cbaab7c8078736cac5b0cfd0d1b32c32e4d208c41090f4` |
| `workforce-discovery-reviewed.log` | `57de6231fd5c838e76451aa08128c142598bdaa6241e3bc6c68219fea029cc40` |
| `workforce-discovery-verified.log` | `90558f375c1e1f9f4e463128472612c1cae3a336b4240861307ad1ac092b034b` |
| `run_workforce_discovery.py` | `0187ffcd0b5fde464a0ad98e85bcb28a9c3c40fa05789c892c4d7da8ae7513d7` |

The first reviewed patch was `852363143cc897905878c4d531536937c4a7b72de621c8a932782394862c721a`. The final patch identity is recorded above. Cumulative PostgreSQL acceptance, final source checks, the runtime ledger and publication remain owned by the orchestration lane.
