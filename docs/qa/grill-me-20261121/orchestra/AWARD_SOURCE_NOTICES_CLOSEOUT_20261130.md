# Deployed Award source review/import notices — 30 November 2026

Owner source: answer row 158, GM-14-Q12, and final plan section G: ChemistTasker maintains the Award source, then notifies current owners/administrators to review and import the applicable rates into their payroll. Public other-staff pricing continues to consume its existing date-effective source.

Baseline: integrated `5f76c81a434bc242516885374e7c074b9b48b913`.

## Behavior and ownership

`workforce/award_updates.py` reads the existing `workforce.award_rates` source. A deterministic semantic fingerprint covers the maintained provenance, effective date/basis, published permanent/casual/overtime tables, junior percentages and classification mappings. Reordering dictionary entries does not create another release. A new deployed source value or provenance version creates a distinct stable key.

An hourly producer announces the current deployed source once per pharmacy/current manager, including its first run. It reuses the existing employment-lifecycle recipient selector and its workforce permissions: current owners and authorized staff or roster managers qualify; ordinary workers, communication-only administrators, removed grants, inactive accounts and foreign owners do not. Pharmacies using external payroll are included, as the owner requested.

The existing `AlertEvent` catalogue is the durable source-version receipt and delivery ledger. `award_rates_updated` is an optional `roster` notice with app/email preferences, claims and retries inherited from that catalogue. Its content contains the pharmacy, Award code/name, effective basis, existing pay-guide and Award URLs, and the instruction to review/import applicable rates into external payroll. Email-only users receive the same source details and review link.

The existing destination is `/dashboard/workforce/settings?pharmacy_id=N&tab=employment`. Native maps the same finite path to `/workforce/employment-engagements?pharmacy_id=N`. Both use the previously implemented current-pharmacy employment/preview screens; no second rate editor or settings page is introduced. Native rejects foreign origins, malformed or ambiguous IDs, destination changes and conflicting payload scope, and these notices cannot fall through to shift routing.

Current-access/content policies recheck the live source version and current workforce authority for inbox/detail/count/read, queued email, WebSocket and push. A newly deployed version supersedes an unsent older-version message; a removed manager cannot read or receive the old notice. Invalid source metadata/rates cannot claim a release is ready. Failed receipt production rolls back for the next scheduler pass.

## Light Senior Review

- The notice does not fetch new legal rates, update the maintained tables, rewrite accepted employment terms, change assignments, enable payroll, or alter a payroll/payment calculation.
- Existing source URLs/effective basis are used as maintained; no unverified future rate is introduced.
- No separate release model, duplicate email engine, external payroll integration or automatic import was added.
- Scheduler workers lock the pharmacy before selecting current recipients. The catalogue key is recipient + pharmacy + semantic source version; real PostgreSQL concurrency produces one receipt and one enqueue for each manager.
- The exact task-registry expectation was extended for the named hourly task. Equality and existing registry entries are preserved.

## Verification

`/workspace/scratch/08e399605b90/evidence/workforce-award-updates-03.log`: PostgreSQL 16, **98 passed**, opening and closing source unchanged, delta SHA-256 `b58735bafcf89df8a1b1392223da772077cf6abd336359b466438a60146accf9`.

```text
workforce.tests.test_award_updates
workforce.tests.test_employment_lifecycle
workforce.tests.test_employment
core.test_task_contracts.TaskIdentityContractTests
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

Nine new tests cover semantic version/replay, existing terms/assignments remaining unchanged, exact recipient capabilities, both channel opt-outs, email-only content, late opt-out, revoked-manager inbox and both real collection mark-read APIs, forged scope/destination, invalid source/receipt retry, and concurrent scheduler deduplication. A changed rate in the versioning test is an isolated in-memory fixture; the production source and golden fingerprints are unchanged.

`workforce-award-clients-01.log`: **six native routing/actual Expo screen/actual Vite page harness tests passed**, including the existing employment target with external payroll disabled. `workforce-award-shared-01.log`: shared-core build passed. `workforce-award-mobile-types-01.log` and `workforce-award-web-types-02.log`: full native and Vite application-project types passed with `NODE_PATH` unset. The Vite command explicitly selects `tsconfig.app.json`.

`workforce-award-holidays-01.log`: offline holiday reconciliation passed with existing pending declarations preserved. `git diff --check` passed. No migration, deployment, hosted-browser/device acceptance, SMTP or live provider activity is claimed.
