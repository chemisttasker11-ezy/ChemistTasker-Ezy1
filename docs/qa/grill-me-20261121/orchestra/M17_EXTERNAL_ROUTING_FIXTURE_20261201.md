# External shift routing fixture verification — 1 December 2026

Source before the correction: `2ab69e39dbc8ddef64bb56069c591df49288af51`.

The six `ExternalShiftSettlementRoutingTests` construct a `SimpleNamespace` slot for eight paid hours. The accepted-engagement snapshot intentionally reads the canonical `planned_break_minutes` field; the fixture omitted it. The correction supplies `planned_break_minutes=0` and an explanatory comment. Production defaults, break classification and all existing semantic assertions are unchanged.

## Executed evidence

| Run | Result |
| --- | --- |
| Original six routing controls, real PostgreSQL, before correction | Six errors in 0.020s, each `AttributeError: 'types.SimpleNamespace' object has no attribute 'planned_break_minutes'` |
| Original Membership, engagement and invoice stage, contract settings | 142 tests in 16.033s: 140 passed and two existing PostgreSQL-only skips |
| Current stage, adding `worker_finance.test_error_privacy` and `testing.test_package_c_native_fixture` | 157 tests in 16.945s: 155 passed and the same two skips |
| Six routing controls plus both skipped concurrency companions, real PostgreSQL with `fsync=on` | Eight passed, zero skips, in 4.835s |

The two skipped controls belong to `worker_finance.test_reminders.InvoiceReminderConcurrencyTests`: `test_concurrent_manual_and_scheduler_reservations_only_allow_one_pending_intent` and `test_two_concurrent_retries_share_one_receipt`. They require independent PostgreSQL row locks and both executed successfully in the final row above.

The original stage labels were `client_profile.test_membership_application_integrity`, `invoicing.test_integrity`, `invoicing.test_payment_notifications`, `worker_finance.test_preview_source`, `invoicing.test_smtp_protocol`, `invoicing.test_serializer_runtime`, `worker_finance.test_reminders` and `core.test_invoice_acceptance_fixture`, with `--settings=core.contract_test_settings --noinput --verbosity 2`. The PostgreSQL command used `client_profile.test_membership_application_integrity.ExternalShiftSettlementRoutingTests` and `worker_finance.test_reminders.InvoiceReminderConcurrencyTests`, with `--settings=core.postgres_test_settings --noinput --keepdb --verbosity 2`.

Raw logs are retained in the recovery workspace's `authority-evidence` directory. SHA-256 identities:

| Log | SHA-256 |
| --- | --- |
| `routing-fixture-before.log` | `fd1659248c3d251afe78b8131b8a790e955e57ab5d2e519bdac80c9142da87e7` |
| `routing-fixture-original142-after.log` | `43f56d8729cab19c1d442dc0f1d02f5ed8b1e5ea5c73f0b8aad5d84c0a2611ec` |
| `routing-fixture-current-stage-after.log` | `c85d5c3c27c4abf79e827bb7ccb46099e9728fa610cff93b0a7a5b7cecd83645` |
| `routing-fixture-postgres-companions-after.log` | `da3ee22661735e00a8c0e72be803eefcf3809b422944c6046b430c821ca08f6e` |

This evidence covers the bounded fixture correction on the stated source. Final cumulative hosted acceptance still requires the published final candidate.
