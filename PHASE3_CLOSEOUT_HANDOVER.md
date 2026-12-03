# ChemistTasker Phase 3 closeout: Windows continuation

**Status: focused local closeout tests passed. Independent review and full acceptance are still open. Nothing was merged or deployed.**

## Resume point

- Repository: `chemisttasker11-ezy/ChemistTasker-Ezy1`. [Draft PR #287](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/287) is unchanged at `3a20cda85026d9940505b4589e3ba1231c405126` (tree `c5cc3ec4fbb8325f120dd0c566616d3bc454bd21`).
- Windows checkout: `C:\dev\worktrees\ct-phase3-closeout-287`, branch `closeout/phase3-pr287-local`. Resume from `6f173cdf31726acd605cf998a3e4d57b4d9cf14c`, tree `d11cde39923d549ffce027abd2bab1354fed701a`. The existing Windows checkout and Codex session were not modified.
- First closeout commit `ed3acac50424882ae1f75848ec557c1fca9ea830` fixes test expectations and fixtures. Second commit `6f173cdf31726acd605cf998a3e4d57b4d9cf14c` makes the serializer tests use UTF-8 on Windows. There are no unresolved merge conflicts.
- The closeout diff changes four test files only. Original parent tips `81b59bcc300e472203e359b3f5424f437741d1fb` and `0bc74f3926df990b971a3788e1ad8547feb84497`, and Expo remediation head `c61fca62da32085bcaa16bcc42f115207cdbc0ad`, are verified ancestors. Both frontends, Shared Core, workflows and original reconciliation documents are unchanged by the closeout patch. Continue to use `docs/qa/phase3-unified-20261203/INTEGRATION_HANDOVER.md`, `SOURCE_RECONCILIATION.csv` and `DECISION_TRACE.csv` for the broader review.

## What failed and what changed

| Finding on the original PR | Closeout correction |
| --- | --- |
| Refund-alert transport test expected push without a registered owner device. | Register a synthetic owner device. Keep the original after-commit, push-count and durable-notification assertions. |
| Hub removed-author test had no active test device, so its positive push control never sent. | Register a synthetic author device. Preserve both the positive pre-removal control and the negative post-removal inbox, broadcast and push assertions. |
| A cancellation test expected the discarded `cancellation_policy` field. | Exercise the actual default-off consent feature under a test-only override: verify the notice bands, reject a stale terms version, accept only the exact review, and confirm manager review and agreed rate. Production flags and money rules were not changed. |
| The serializer contract test saw the new read-only `widening_notice_choices` projection as a change to its old baseline. | Assert its exact direct and nested field contract explicitly, retaining all original keys and digests. |
| Windows CP1252 decoding failed when the serializer test read UTF-8 source. | Use explicit UTF-8 for the test's source and JSON reads. |

The original failures were reproduced on the Windows machine. Hosted runs: [Shared Core Consolidation](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/47098624368) and [Serializer Decomposition Contracts](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/47098624469). The Shared Core unit job itself passed; backend jobs failed within that workflow. Do not read those red results as results for the closeout SHA.

## Verified on the latest exact closeout commit

- Windows + pinned Python 3.12 requirements: focused SQLite cohort **41 passed, 6 PostgreSQL-only skips**; standalone serializer cohort **4 passed**, included in the same scope.
- Windows + disposable, loopback-only PostgreSQL 16: **47 passed, 0 skipped**. `makemigrations --check --dry-run` reported **No changes detected**. Synthetic DB only; no live service, payment or notification deliveries. The test session owns and cleans up only its temporary container.
- The 47-case selection was `core.test_serializer_decomposition shifts.test_offer_requirements shifts.test_worker_cancellation_agreement billing.tests.PaidOfferLosingOccurrenceContracts pharmacy_hub.test_hub_scope_contract.PostingAcrossScopesTests`. Use `backend/manage.py test --noinput` with `core.contract_test_settings` for SQLite or `core.postgres_test_settings` for disposable PostgreSQL. The isolated interpreter is `.closeout-venv\Scripts\python.exe` in the Windows checkout. Use test-only environment and dummy settings from `.github/workflows/serializer_decomposition_contracts.yml`; never load staging or production environment variables. The latest PostgreSQL log is `.git\closeout-postgres-6f173cdf.log` in that dedicated checkout. A missing local log does not supersede these exact results.

## Recovery and next action

1. Use the checkout above if it is clean and still pinned to the exact candidate. If rebuilding, fetch `refs/heads/backup/phase3-integration-20261203` and base #287. The workflow-free backup contains `closeout-287-checkpoint-02.patch`, a cumulative binary Git diff from the exact PR base, and this handover. Extract the patch as bytes, apply it on a fresh copy of the exact base, stage only the four changed test files, and confirm `git write-tree` equals `d11cde39923d549ffce027abd2bab1354fed701a`. That recovery was independently rehearsed from the fetched backup. Do not apply this patch to main, Phase 4, or a moved PR head without reconciling first.
2. Check for new independent review and PR activity. Give the reviewer the exact local candidate, this diff, both source parents and the existing reconciliation. Do not repeat the 47 known passing focused tests without a source or environment reason. If no one else is writing and the reviewer accepts the candidate, publish the authorized draft update and fetch back its exact SHA/tree. Keep the original source branches and Phase 4 separate.
3. Only then run the agreed full acceptance against that frozen remote head: rerun the failing hosted contracts, Full Isolated QA and the fixed-candidate checks as prescribed, with one final combined installed Android/iOS run on suitable runners. Check the required signed Windows evidence separately. Report actual job results and any remaining gaps. A skipped workflow, a passing focused test or a Windows review cannot substitute for installed iOS evidence. **Do not mark Phase 3 accepted, merge main, deploy, enable live providers or touch staging without the existing approvals and evidence.**
4. Phase 4 is a separate worktree and [verified backup](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/tree/d6eba4ddef9533f619ddc2163dff58b47775ffc4). Its next scope is roster cover and attendance corrections; none of these Windows test changes was applied to it.
