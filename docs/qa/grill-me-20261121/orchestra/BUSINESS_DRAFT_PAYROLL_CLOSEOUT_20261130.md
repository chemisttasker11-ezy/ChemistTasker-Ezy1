# A+B booking and workforce continuation: private drafts and payroll files

Continuation baseline: `30facc8bf663f983959ac373a7c3810d45ff3473` (draft PR #280). This is an implementation and focused verification addendum, not A+B or production acceptance. Package C remains on HOLD.

## Owner-answer reconciliation

| Original answer | Previous trace | This change and evidence | Remaining acceptance |
| --- | --- | --- | --- |
| 074 / GM-10-Q09: retain private posting drafts until explicit deletion | Not located | Durable creator-and-pharmacy scoped drafts, list/load/save/delete in Vite and Expo; optimistic revisions, exact retry payloads, deletion tombstones, current management authority, scope/session guards. `shifts/test_posting_drafts.py` and `shared-core/src/domains/shifts/privateDrafts.test.ts` exercise positive and negative behavior. PostgreSQL create/save/delete races subsequently passed; see follow-up below. | Integrated browser/native acceptance. |
| 143 / GM09-Q6: downloadable payroll spreadsheet | Partial | CSV from the current locked `TimesheetManifest`, with frozen revision worker identity and payroll-only assignment rows. Vite download and Expo share both use the same authenticated server response. `workforce/tests/test_payroll_export.py`, `payrollExport.test.ts`, and `payrollClients.test.ts` cover freeze, authority, settlement exclusions, formula-prefix handling and stale client response refusal. The six backend cases subsequently passed on PostgreSQL. | Integrated device/file-sharing acceptance. No external payroll provider claim. |

Original answer classifications remain in the three historical trace documents; this addendum records the changed evidence without rewriting their historical counts. Agreed-terms PDF/email, withdrawal reasons and other rows are not closed by these two features.

## Private posting draft behavior

`ShiftPostingDraft` is a separate record, not a published `Shift` and not an offline submission receipt. Migration `client_profile/0101_shiftpostingdraft.py` follows the existing promoted-model migration ownership. An active manager can save their own drafts for a currently manageable pharmacy, including unfinished blank dates. Another manager of the same pharmacy cannot read, modify or delete the creator's drafts. Drafts persist after posting until explicitly deleted.

Only supported editable form inputs are captured. Saved pharmacy IDs, editing IDs, permissions and computed occurrences cannot become client authority. Reloading is explicit, asks before replacing the current form, and retains manually entered rates, software requirements and deliberately blank descriptions. On Expo, an unresolved earlier posting attempt must be resolved before a saved draft can replace the form; receipt bytes and submission recovery are not overwritten.

Writes use a stable UUID and expected revision. A retry after an unknown result replays the exact captured payload. A later edit from another device produces a conflict, and deletion clears the payload while retaining the consumed UUID so a delayed create cannot resurrect the deleted draft. Client UI writes and loads are fenced by account session and mounted pharmacy/persona scope.

Primary sources: `backend/shifts/posting_drafts.py`, `backend/shifts/models.py`, `shared-core/src/domains/shifts/privateDrafts.ts`, the web and mobile `PrivatePostingDrafts.tsx` components and their existing shared posting-form integrations.

## Payroll file behavior

The old Expo exporter serialized live aggregate timesheet totals, including potential non-payroll work. The new endpoint locks the period using the existing correction/relock order and exports only its current frozen manifest. Unlocked or reopened periods, missing frozen revisions, corrupt routing and manifests with payroll disabled are refused. A relocked adjustment includes the superseded manifest hash.

Each row identifies the frozen manifest, period, worker revision and assignment, and carries the recorded work and break times. Invoice and timesheet-only assignments are excluded. Identity and minutes do not change when a live user or assignment changes after locking. CSV cells that could be interpreted as formulas are prefixed with an apostrophe. The authenticated response is private/no-store and has a constrained manifest-bound filename.

The file is reviewed time for a payroll processor. It does not invent gross pay, overtime, tax or leave entitlements, and does not certify payroll amounts for uncertain holiday regions/years. Existing pricing, holiday and settlement calculations are unchanged.

Primary sources: `backend/workforce/payroll_export.py`, `shared-core/src/domains/workforce/payrollExport.ts`, `frontend_web/src/features/workforce/PayrollExportButton.tsx`, `frontend_mobile/features/parity/workforce.tsx`.

## Focused verification

All counts below describe separate runs; do not add overlapping runs into a single project test total.

| Check | Result |
| --- | --- |
| New backend draft and payroll modules | 12 passed, no failures or skips |
| New backend modules plus mandatory existing holiday/pricing guards | 55 passed, no failures or skips |
| Backend ownership and module-size ratchet | 18 passed |
| Migration drift | No changes detected |
| Shared draft/slot/posting and payroll transport/client groups | 38 passed across five files |
| Native invoice-download/session/workforce/posting guards | 41 passed |
| Web posting date/time/window guards | 7 passed |
| Shared package build, full mobile TypeScript, full web TypeScript | Passed |
| Holiday reconciliation | Passed; declared pending 2027 regions/dates remain explicit |

Backend behavior was tested with the repository's SQLite contract settings (a disposable persistent test database was used only to avoid repeating schema setup); it is not PostgreSQL locking proof. Client tests execute the real component/control code with transport and platform adapters; they are not installed-device or full browser acceptance. Hosted checks have not been replaced by these local runs.

### Reproduction from a fresh checkout

Use the pinned Python requirements and the synthetic environment variables documented in `.github/workflows/shared_core_consolidation_ci.yml`; no real provider credentials are needed. The following repository-owned commands do not depend on previous workspace helpers or log files:

```bash
python backend/manage.py test workforce.tests.test_payroll_export shifts.test_posting_drafts shifts.test_pr201_b14 shifts.test_pr201_holidays shifts.test_pr201_award_floor shifts.test_pr201_employee_work_base shifts.test_pricing_contract --settings=core.contract_test_settings --noinput
python backend/manage.py test core.test_backend_ownership_boundaries core.test_module_size_ratchet --settings=core.contract_test_settings --noinput
python backend/manage.py makemigrations --check --dry-run --settings=core.contract_test_settings
python backend/shifts/data/reconcile_public_holidays.py --check
npm run test:ci --prefix shared-core -- src/domains/shifts/privateDrafts.test.ts src/domains/shifts/postingDraft.test.ts src/domains/shifts/draftSlots.test.ts src/domains/workforce/payrollExport.test.ts src/domains/workforce/payrollClients.test.ts
npm run build --prefix shared-core
npm exec --prefix frontend_mobile -- tsc --noEmit -p frontend_mobile/tsconfig.json
npm exec --prefix frontend_web -- tsc --noEmit -p frontend_web/tsconfig.app.json
node --test frontend_mobile/scripts/invoice-pdf-auth.test.cjs frontend_mobile/scripts/workforce-settings-parity.test.cjs frontend_mobile/scripts/receipt-session-race.test.cjs frontend_mobile/scripts/post-shift-time-validation.test.cjs frontend_mobile/roles/shared/shifts/postShiftTemplateRecovery.test.mjs frontend_mobile/roles/shared/shifts/postShiftLogic.test.mjs
node --test frontend_web/scripts/post-shift-time-validation.test.mjs frontend_web/scripts/post-shift-window.test.mjs
```

The isolated work environment had an ambient `NODE_PATH` pointing to unrelated global modules. Package commands were run with `env -u NODE_PATH` so checks inspect the pinned dependency graph. No dependency gate, security baseline or package lock was weakened.

### Light Senior Review follow-up

Review identified two client states needing clarification. A recovered earlier save now explicitly says that newer form edits are still unsaved, and checks the current form callback even if typing occurred during the network request. The web payroll exporter resets busy state on an account/pharmacy/period change while an operation token prevents an old completion from unlocking a newer request. Native saved-draft load confirmations are invalidated by a newer draft operation. The updated real-control tests cover these behaviors (16 passed across the two changed test files).

### Failed-run history

Initial backend setup attempts lacked the full synthetic settings environment. Another attempt began loading the application while its new model was being edited, so it failed on import before running tests; source was then held stable. The first completed focused run had 11 passes and one test-fixture error: a cached reverse relation prevented reopening a period between two settlement cases. The fixture now explicitly reopens before the second case. The final 12-test and 55-test runs passed with the production refusal of locked-period recalculation intact.

### PostgreSQL concurrency follow-up

The later agreement slice added `shifts/test_posting_drafts_postgres.py`. Separate database connections and explicit synchronization prove that concurrent identical creates retain one private record; a stale save waits for an uncommitted newer revision and then refuses it; and delayed creates and saves wait for deletion and cannot restore the cleared payload. These three tests and all twelve draft/payroll backend cases passed on PostgreSQL in the final 32-case business run. The command, complete run boundary and source digest are recorded in `BOOKING_AGREEMENT_CLOSEOUT_20261130.md`. The original SQLite counts above remain historical and are not relabeled as PostgreSQL results.
