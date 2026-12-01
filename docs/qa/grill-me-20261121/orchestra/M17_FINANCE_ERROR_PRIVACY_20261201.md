# M17 finance calculation error privacy

## Observed finding and source

The public CodeQL check for `91fea9d9eab524b9e360810f9ce98f9b291e9e1c`
reported three medium-severity **Information exposure through an exception**
alerts at `backend/worker_finance/services.py:83`, `services.py:1049`, and
`backend/worker_finance/views.py:647`.

- [Actual CodeQL annotations](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/runs/141931811165)
- [Completed analysis workflow](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46442373925)

Analysis and upload succeeded, but that workflow retained SARIF only for a private
repository. Its green status does not establish zero findings. This assessment
read the actual public annotations. A subsequent exact-source CodeQL analysis
with retained SARIF is still required to establish scanner clearance.

The isolated correction starts from `45ca226a3ef82febaae07c549ba20554a4999603`.
Its tree and the published `91fea9d9` tree are both
`6a08a4ef2b1b75eea8efc8ae9913e8a37101b027`.
The three exception adapters were inherited unchanged from Package B
`e888d4154a0faf85431237aa54387886eb74601f`; recovered C did not introduce them.
The first service adapter's current line originates in
`8001d39e21200733d6dd15bcd567be1e8b922c7e` (19 September), and the payment and hours
adapters originate in `47e7568f2864bbf3756ff7fb094dbe3e1fc4cd43` (18 September).

The current pure calculator deliberately authors useful input-validation
messages. These are distinct from arbitrary diagnostic text. The actual hours
API echoed an invalid date string inside Python's parser exception. Synthetic
sensitive exceptions injected at the invoice preview, invoice save and payment
allocation boundaries also reached HTTP responses before the correction. Those
fault injections establish an unsafe error boundary; they do not assert that the
existing pure calculator routinely emits private financial data.

## Correction

`CalculationError` now supplies a fixed public fallback independently of its
diagnostic arguments. The pure calculator uses an internal input-validation
subclass for its 27 existing authored messages. Each message and calculation
formula remains unchanged, including bounded decimal guidance, GST validation,
overpayment, timezone and unpaid-break errors.

The two service adapters and hours adapter emit only `public_detail`. Hours
parsing handles `ValueError` and `TypeError` separately with fixed input guidance.
Raw caught exceptions are not copied into responses, chained into their displayed
tracebacks, or newly logged. Existing invoice/payment transactions, authorization,
versions, immutable revisions, financial amounts and policy are unchanged.

This is a bounded correction of the three observed adapters. It does not claim
that every unrelated exception handler or all security findings have been audited.

## Executed controls

All new API controls use production application models and routes with synthetic
accounts and local PostgreSQL, with `fsync=on`. They do not contact a provider or
perform a real financial operation.

| Execution | Observed result |
| --- | --- |
| Eight new controls before production edits | 8 tests ran in 0.182s; 8 failed assertions across five test methods reproduced raw response disclosure. The three known-validation controls already passed. |
| Joined corrected cohort | 36 passed, zero skipped, 1.322s. |
| Existing isolated finance API cohort | Blocked before its 29 discovered tests executed by the pre-existing notifications fixture bootstrap incompatibility described below. No passing result is claimed. |

The joined cohort includes all eight new API controls, existing pure calculation
tests, production mark-paid receipts, worksheet boundaries, invoice bridge and
internal preview/save controls. The new tests assert exact response shapes,
absence of the synthetic private marker from responses and captured application
logs, rollback of invoice/revision/payment writes, unchanged payment balance and
status, preserved known validation, and successful hours calculation.

The new module is registered in both the normal finance contract command and the
cumulative PostgreSQL command in Shared Core CI. Independent source/API review by
the client lane found no weakened validation, formula change, transaction change
or scanner suppression. Fresh cumulative and CodeQL evidence remains necessary.

### Separate isolated fixture blocker

Both the corrected worktree and an untouched detached `45ca226a3` worktree fail
the existing `worker_finance.tests.settings` startup identically:

`worker_finance.views` imports `notifications.services`, which imports the
canonical `notifications.models.Notification`; the isolated settings install
the minimal finance notifications fixture app instead. Django refuses the
unregistered canonical model before the API cohort begins. The disclosure
correction does not change this import. This concrete cumulative integration
blocker is reported separately for repair; the established isolated gate remains
registered and is not skipped or weakened.

### Validated follow-up: preserve isolated finance startup

The separate follow-up moves the unchanged canonical `notify_users` import into
the two received-invoice actions that actually produce those receipts:
`request_revision` and `approve_payment`. It changes no notification call,
recipient, payload, `deliver=False` setting, transaction or lifecycle guard. The
minimal fixture app remains unchanged, and no substitute producer is introduced.

The original isolated command now completes **57 tests in 1.577s: 49 passed and
eight expected full-app-only skips**. Those eight companions are the three
`MarkPaidReceiptTests` and five `StaleInvoiceRecordContentTypeTests`; the same
follow-up source then executes all eight with the full applications on PostgreSQL,
**eight passed, zero skips, 0.741s**.

A separate full-app PostgreSQL cohort of
`invoicing.test_integrity.AcceptedShiftInvoiceIntegrityTests`,
`invoicing.test_payment_notifications`, `notifications.test_account_erasure_postgres`
and `worker_finance.test_error_privacy` completes **63 passed, zero skips, 26.400s**.
This exercises the real received-invoice actions, exact revision history and
canonical private inbox/erasure guards with the new import placement.

The runtime ledger is regenerated from source and passes its exact comparator.
The strict direct/combined/baseline graph checks pass with zero direct cyclic
edges and the unchanged 36 combined cyclic edges. The import moves one module
edge to a delayed edge: 132 module edges and 66 delayed edges. There is no claim
that the approved combined-cycle baseline is zero.

## Reproduction and retained logs

The baseline and corrected runs use the same
`worker_finance.test_error_privacy` assertions. The corrected PostgreSQL labels are:

```text
worker_finance.test_error_privacy
worker_finance.tests.test_calculations
worker_finance.tests.test_api.MarkPaidReceiptTests
worker_finance.tests.test_worksheet
worker_finance.tests.test_invoice_bridge
worker_finance.test_preview_source
```

Run with `--settings=core.postgres_test_settings --noinput --keepdb --verbosity 2`
against a disposable, correctly configured PostgreSQL database. The separately
blocked command is
`worker_finance.tests.test_api.FinanceApiTests --settings=worker_finance.tests.settings`.

Raw local evidence is retained in the recovery workspace's `authority-evidence`
directory, with these SHA-256 hashes:

| Log | SHA-256 |
| --- | --- |
| `finance-error-before.log` | `00fc4183b9c7a9d2c61a76a898a2a6b58bd7dc86018fb31f7cfe722cfcc851eb` |
| `finance-error-after-postgres.log` | `c98dc2060096ecaf7741c13028e8adee822a5f86f0f110631b9b4eed2f9bd535` |
| `finance-error-after-isolated.log` | `e1ed24777b776459d0ad2f44433bd5eaa0f79eac09ee7a8e1b4c208fe7185e27` |
| `finance-isolated-45ca-baseline.log` | `67e41f975989806ae1d2bc8912d8b6f93d55d344e9e06178eb746fd49931e98d` |
| `finance-isolated-import-after.log` | `1d730fd269f8ecbec14eb847c358b4cb31a77e6d884f23732043480ea5395051` |
| `finance-import-receipts-postgres.log` | `f5f8093e400100b7886d9f1eefe7b09fbf280aba232d445510a7c7b05ee441de` |
| `finance-import-isolated-companions-postgres.log` | `9ff7fb18854ad2436fd6ef72ab9c7ffd0eb7322799a2d668f17c1adfc14faa69` |
| `finance-import-architecture.log` | `05de111d886e3f1663347f1f8bb5903ebbdf12987b8deb1dc90232c1afac0faf` |
