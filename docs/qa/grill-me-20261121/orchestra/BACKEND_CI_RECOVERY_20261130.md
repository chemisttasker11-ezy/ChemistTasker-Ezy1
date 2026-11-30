# Backend CI regression recovery — 30 November 2026

Mode: Light Senior Review. Continuation baseline: `30facc8bf663f983959ac373a7c3810d45ff3473`.

## Confirmed failures and correction

The independently retrieved [backend job 141421903671](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46286993169/job/141421903671)
completed the large Django groups before failing the isolated attendance/security step.
Two anonymity subtests used unsaved explorer objects without `created_at`; the expiry
projection failed before the original privacy assertions. The fixture now supplies the
timestamp that every saved API object has. All original identity assertions remain.

The old deletion test mocked the pre-transaction view implementation. It now checks the
view's delegation to the canonical service. Its behavior assertions have been replaced
by stronger `chat.test_message_deletion.MessageDeletionTransactionTests` coverage using
real database rows, real transaction commits/rollbacks and synthetic private local files:

- Tombstone and deletion intent are persisted together before any storage deletion or event.
- Storage cleanup and the exact scrubbed room event occur only after commit; retry is idempotent.
- Outer rollback restores message/file access and removes the uncommitted intent/event.
- Failure to persist the cleanup intent rolls back the message mutation.
- Storage outage retains durable retry state while attachment access stays denied.
- Another member, an outsider and a revoked author cannot remove the message.

The missing `notifications_notificationpushpreference` table came from the explicit
isolated PIN-test schema, not a missing production migration. The fixture now creates
and clears the actual preference model. A positive transport assertion and a saved
opt-out assertion ensure that a caught database error cannot masquerade as success.
The unrelated email-delivery notice and setup notice are deliberately distinguished.

No production permission, transaction or release-gate code was relaxed.

## Local evidence

All commands use Python 3.12 and the repository's pinned `backend/requirements.txt`.
Production environments and storage were not accessed. Counts overlap and must not be added.

| Command/scope | Result |
| --- | --- |
| Every command in `shared_core_consolidation_ci.yml` → `backend` → `Attendance and kiosk contracts`, each in its own Python process | **160 tests, 14 commands, all passed**, no missing-table errors |
| `python -m unittest attendance_tests.test_security_boundaries attendance_tests.test_worker_pin_setup -v` from `backend/` | **16 passed** |
| `python backend/manage.py test chat.test_message_deletion --settings=core.contract_test_settings --noinput -v 2` | **5 passed**, actual commit/rollback and local storage |
| `python backend/manage.py test worker_finance.tests --settings=worker_finance.tests.settings --noinput` | **57 run, 49 passed, 8 skipped**; skipped tests require the full project model/settings surface |
| Previously unreachable full workforce/finance plus `core.test_signal_registry_contract` and `talent.test_explorer_api.ExplorerAnonymityTests` | **349 run, 299 passed, 50 explicit skips**, zero failures/errors |

The latter command is the workflow's complete `Workforce and finance contracts`
command with those two additional modules. Its 50 skips comprise 29 cases requiring
isolated finance settings (run separately above), 19 PostgreSQL concurrency cases and
2 cases requiring the migrated cover-acceptance fixture settings. The unchanged
canonical suites remain responsible for those database-specific cases; SQLite is not
claimed as row-lock evidence. Both downstream startup and persisted anonymity tests
executed successfully.

The first new PIN assertion wrongly counted the separate email-delivery notification;
that test-fixture mistake was corrected to match the setup-notice title. An initial
command also supplied a nonexistent anonymity test class; the actual class is
`talent.test_explorer_api.ExplorerAnonymityTests`. Neither failed attempt is pass evidence.

For fresh reproduction, use the synthetic environment variables in the existing backend
workflow and its exact commands. The isolated unit suites deliberately use their own
in-memory settings; the transaction suite uses `core.contract_test_settings` and migrates
a disposable database. Raw logs in this session's scratch directory are supplemental,
not a prerequisite for reproducing the committed tests.

| Supplemental log | SHA-256 |
| --- | --- |
| `backend-attendance-workflow.log` | `890b90e11095537598a0c36af5b0eaececa8276ebadbe7c7f17a49a5178ac202` |
| `backend-chat-transactions.log` | `b763b312b8544d470119887383520752aeb0c465943b8855ed170342fd901b23` |
| `backend-isolated-finance-recovery.log` | `0e78a1d724f40f9e080cb5e5acbbc35c468ddf640162dcea38dfed04e3a67825` |

The new chat module is included by the existing `chat` discovery command in the same
workflow. Hosted exact-head CI, PostgreSQL locking acceptance, physical devices and
provider acceptance remain separate gates. A+B completion is not asserted here.
