# Independent recovery review: pricing and publication policy

Reviewed 1 December 2026 against the six approved policies in
`OWNER_APPROVED_POLICIES_20261201.md`. Backend source was
`a8d1e55bf3e2b1e91e25c72cdcecfdf3ef7503d1`, including the recovered proprietor,
regional audience and locum fee increments. The review used an isolated
worktree and a fresh synthetic PostgreSQL 16.14 cluster with fsync enabled.

## Finding and correction

The combined source exposed an integration failure in the existing web posting
calendar harness. `postingDraft.ts` now imports `commercialRates.ts`, but the
M4 executable harness had not supplied that real dependency. It terminated
with `Unmocked import: ./commercialRates` before executing its assertions.
Commit `637837df5c98294b9ec044c0aafdee56cfda1ad3` binds the actual canonical
helper. All original test assertions are unchanged. The complete web cohort
then passes 27/27, including the real owner/admin posting forms and regional
selection flow.

No blocking pricing or publication implementation defect was found in this
bounded review. Source inspection covered current proprietor evidence and
authority, optional region scope and revocation, publication lock contention,
commercial floor scope, frozen accepted terms, per-worker marginal booked-day
fees, subscription changes, paid/free confirmation history and receipt replay.
This finding does not accept the separate recruitment or standalone leave work.

## Executed evidence

Raw outputs and SHA-256 checksums are retained in
`evidence/recovery-pricing-identity-20261201/`.

| Check | Result |
| --- | --- |
| PostgreSQL publication, pricing and preservation cohort | 113 passed; zero skips; 44.578 seconds |
| Actual concurrent PostgreSQL controls included above | Four publication/region cases and four booking-fee/receipt cases |
| Shared Core contracts | 65 passed across four files |
| Expo posting/counter/confirmation components | 73 passed; zero skips |
| Web posting/calendar/confirmation components after correction | 27 passed; zero skips |
| Model/migration drift with explicit `DEBUG=true` | No changes detected |
| Strict import graph including all cycles and baseline | 132 module-level edges; 68 delayed edges; zero mutual pairs |
| Offline public-holiday reconciliation | Passed; pending local and event declarations remain explicit |
| Whitespace/diff check | Passed |

The initial backend test invocation used `core.postgres_test_settings`, which
inherits hermetic contract settings including disabled HTTP-to-HTTPS redirects,
captured providers and in-memory channels. It did not depend on ambient DEBUG
for HTTP success. The follow-up migration check set `DEBUG=true` explicitly.

The backend cohort used these exact test labels with
`--settings=core.postgres_test_settings --noinput --keepdb`:

```text
organizations.test_publication_policy
organizations.test_publication_policy_postgres
shifts.test_locum_commercial_rates
billing.test_locum_subscription_pricing
billing.test_locum_pricing_postgres
billing.test_locum_fee_schedule
billing.test_fulfillment_confirmation
billing.test_legacy_fulfillment
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

Client commands, run from their package directories:

```sh
# shared-core
./node_modules/.bin/vitest run src/domains/shifts/commercialRates.test.ts src/domains/shifts/postingDraft.test.ts src/domains/billing/api.fulfillment.test.ts src/domains/organizations/regionalEscalationClients.test.ts
# frontend_mobile
node --test scripts/m5-post-shift-components.test.cjs scripts/m5-board-counter-offer.test.cjs scripts/m5-active-shifts.test.cjs
# frontend_web
node --test shared/postShift/m4CalendarPreview.test.mjs scripts/post-shift-window.test.mjs src/pages/dashboard/sidebar/ActiveShiftsPage/utils/m5Audience.test.mjs
```

## Integration boundaries

`client_profile.0115_regional_escalation_policy` and
`billing.0015_locum_fee_confirmation` are additive migrations. The latter
depends on the existing posting-purchase migration. Later recruitment/leave
integration must preserve that graph and rerun drift checks on its final tree.
The commercial floor remains separate from statutory payroll calculations;
this increment does not change Award tables or holiday records.

The PostgreSQL checks exercise real row locks with synthetic payment/provider
boundaries. The client checks execute the actual compiled components. Neither
constitutes an installed-device journey, real Stripe acceptance, or final
cumulative release acceptance. Root integration owns those remaining gates.
