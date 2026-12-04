# Recovery startup contract correction — 1 December 2026

The recovery workflow at published candidate `78220c643b55e69faf63715ae5e4c402bc6be257` stopped before dump/restore: its historical startup cohort ran 94 tests with five failures. The same five failures were reproduced locally on that unchanged source.

Three provider tests dispatched registration `1234567` against a profile fixture with an empty current number. The current-number guard correctly refused stale work before reaching their intended provider branch. The fixtures now use the matching current number and explicitly select `scrapingbee`. The tests retain the missing-credential error, sanitized result, temporary-file cleanup and parsed-result assertions. An adjacent log-redaction test now also proves that lookup, parsing and result handling actually execute.

Two startup tests expected the earlier registration structure. They now pin the exact approved `support_history` and `account_lifecycle` composition bindings and onboarding's deployment-check import. The import-time scanner inspects `onboarding/checks.py` and permits only the exact `register(Tags.security, deploy=True)` declaration. Additional executable calls, nested calls and unexpected ready-hook statements remain refused. Production code and the strict recovery inventory comparator are unchanged.

## Executed evidence

| Control | Result |
| --- | --- |
| Exact recovery startup cohort before correction, real PostgreSQL | 94 tests, five failures, zero skips, 20.630s |
| Same cohort after correction, real PostgreSQL | 94 passed, zero skips, 21.563s |
| Unchanged strict inventory comparison controls | 12 passed, 0.001s |
| Populated Package C recovery fixture and existing cold-start/no-I/O controls, real PostgreSQL | Nine passed, zero skips, 6.515s |

The exact startup labels are `core.test_encrypted_field_boundary`, `core.test_task_dispatch_registration`, `core.test_task_contracts`, `core.test_client_profile_api_composition` and `core.test_signal_registry_contract`, with `--settings=core.postgres_test_settings`. The downstream labels are `core.test_recovery_package_c` and `core.test_foundation_startup`. Local PostgreSQL runs used `fsync=on`, `--noinput --keepdb`; the comparator ran `python -m unittest discover -s scripts -p test_recovery_inventory_comparison.py -v`.

These controls establish the startup correction and the populated fixture behavior. The actual candidate dump/restore and pre-upgrade rollback still require the next hosted recovery run and its retained artifacts.

Raw logs are retained in the recovery workspace's `authority-evidence` directory:

| Log | SHA-256 |
| --- | --- |
| `recovery-gate-78220c-before.log` | `76dc99060c5dc55c01ba4007b1b876897ecc700c2e4c2caf67d24540282af549` |
| `recovery-gate-78220c-after.log` | `240b381a055568c2adb479adb132b5aed3c50eb490b357703e521c2969cd490c` |
| `recovery-comparator-controls-after.log` | `8de935d1ad6eab6a8a25bc907dba59c131cebd4645caa20f3a69157ef42154a0` |
| `recovery-fixture-startup-after.log` | `466eff693fcb87637df3ea6b0e5d4ff519b570e89cd5c429631ab2b6bc4408b5` |
