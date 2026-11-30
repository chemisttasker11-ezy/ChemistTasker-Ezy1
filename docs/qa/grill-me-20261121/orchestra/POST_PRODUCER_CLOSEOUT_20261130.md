# Withdrawn-post producer review and acceptance registration

Date: 2026-11-30. Starting source: post-lifecycle backend `6cd1dc3a64a2051a7a98bad26d3022a329763881`.

## Findings and bounded changes

The only `Shift` model `post_save` receiver is `workforce.signals.roster_shift_changed`, which updates roster revisions. It does not publish opportunities. Existing manual/automatic escalation, unfilled reminders and queued new-opportunity email already use the open-post eligibility guard, which rejects withdrawn work.

The remaining Share control could still rotate a Platform post's public token after withdrawal because `issue_share_token` only checked visibility. The helper now reloads and locks the Shift before checking withdrawal and visibility. A withdrawn post returns 409 without rotating its token; explicit reopening permits sharing again. Existing shared-link reads continue to deny withdrawn work.

Authorized date and description editing remains available while withdrawn. The old edit-notice callback still included historical counter offers and followers, so editing could invite those workers back to unavailable work. `send_shift_updated_notifications` now reloads persisted lifecycle state and returns for a withdrawn or deleted post. Both initial-opportunity announcement functions perform the same fresh check before the existing email adapter can create an in-app notice. Availability recommendations also exclude withdrawn posts.

The existing email-delivery policy registry now includes `emails/shift_updated.html`. Its owning-domain check suppresses queued edit email when the post has since been withdrawn or deleted, immediately before SMTP. Existing open and confirmed booking recipients retain their established behavior. There is no new delivery engine, signal receiver, API payload, migration, calendar/rate decision or payment action in this producer change.

Root independently reviewed the runtime patch and all nine new tests and found no concrete blocker.

## Exact signal registry reconciliation

The surrounding gate exposed an existing omission in both the starting source and main `e7f796e3`: `rewards.PillLedgerEntry` already registered `rewards.signals.record_pill_movement_notice`, but the strict expected receiver list omitted it. Separate commit `a814640902b95776b2afd6731f39d3f08ab2e8f5` adds that exact entry. The equality check and duplicate/import-time protections are unchanged. The initial 136-test run had this one failure; the final identical cohort passed after the intentional registration was recorded.

## Verification

| Check | Result |
| --- | --- |
| Initial focused actual API/queue tests, PostgreSQL 16 | 9 passed |
| Final surrounding cohort, PostgreSQL 16 | 136 passed, no skips |
| Exact new normal CI contract-test invocation, SQLite | 9 passed, no skips |
| Module import/cycle/baseline gate | Passed; no mutual pairs |

The frozen PostgreSQL run used HEAD `a814640902b95776b2afd6731f39d3f08ab2e8f5` plus the recorded tracked/untracked patch hash:

`18f0098fefaa05cef249109166beef7ca23ed5a5407112c0c6b187d6c1506298`

Its closing check reported `unchanged=True`; the same HEAD and patch fingerprint were checked again after the SQLite run. This report was added after verification.

The actual tests cover current share permission after withdrawal/reopening, a stale captured Shift object, preserved future date/description edits without new worker notices, positive open-post update delivery, queued edit/new-opportunity delivery after withdrawal, a missing update-email policy binding, current availability recommendations, positive reopened announcements, and existing manual/due escalation refusal. Surrounding tests preserve confirmed-booking text edits, existing posting and privacy behavior, notification transport isolation, startup wiring and module ownership/size constraints.

Final PostgreSQL labels:

```text
shifts.test_post_lifecycle_producers
shifts.test_post_lifecycle
shifts.test_shift_posting_contract
shifts.test_opportunity_delivery
shifts.test_access_escalation_contract
shifts.test_shift_actions_contract.ShareAndEscalateTests
notifications.test_delivery_isolation
core.test_signal_registry_contract
core.test_foundation_startup
core.test_foundation_dependencies
core.test_module_size_ratchet
```

The new module also passed `python backend/manage.py test shifts.test_post_lifecycle_producers --settings=core.contract_test_settings`. The import gate was `python scripts/module_import_graph.py --check --check-all-cycles --check-baseline`.

Local evidence: `/workspace/scratch/08e399605b90/evidence/post-producers-first.log`, `post-producers-final.log` (the initial registry failure), `post-producers-final-2.log`, `post-producers-sqlite.log`, and `post-producers-import-graph.log`.

## Final A+B registration checklist handoff

The read-only inventory compares takeover base `040b466231cae8d44e4aec479150c173822a5fc7` with immutable main `e7f796e34ac63ee2b3395b0b29b70e17fcbb2020`: 129 changed test files, including 79 new files. Every new file was present in the Shared Core Consolidation workflow, including automatic shared-core Vitest discovery. The inventory records exact paths/module labels and per-entry-point coverage in `/workspace/scratch/08e399605b90/evidence/ab-final-test-registration-e7f796e3.json`.

The `full-qa` entry point `scripts/run-staging-qa.sh` had not inherited those feature cohorts: it ran only the web auth-flow test, no native behavior cohort, the default Vite type-check project and a small historical PostgreSQL set. The root owner assigned the workforce lane to preserve the existing checks, add the deduplicated Vite/Next/native and PostgreSQL cohorts, and use `tsconfig.app.json` for Vite. That lane also identified the two changed existing native files `m4-attendance.test.cjs` and `my-roster-global-scope.test.cjs` for additive registration.

This producer commit adds separately named normal and PostgreSQL Shared Core steps for `shifts.test_post_lifecycle_producers`. Preserve the workforce lane's mobile registrations when integrating; there is no overlapping `run-staging-qa.sh` edit here. The release-acceptance recovery workflow remains migration/recovery/security evidence; cumulative A+B behavior requires the separate feature and full-QA gates on the final integrated SHA.
