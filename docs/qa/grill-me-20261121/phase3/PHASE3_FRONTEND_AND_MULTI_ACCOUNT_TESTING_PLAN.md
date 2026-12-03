# Phase 3 controlled five-site trial and frontend acceptance

## Run boundaries

The CSV is an inert role manifest, not a seed command or an authorization to create accounts. Use five fictional sites and 35 distinct synthetic identities with per-run data and disposable secrets. Keep the same isolated database for the week; keep the time-advanced cases in a separate test run. Verify exact running full-stack SHA, synthetic-only PostgreSQL provenance, worker/beat, storage and scanner, sandbox payments, notification/OTP sinks, and reset/rollback with the staging owner. Do not use the permanent stage if it contains copied production records or if provenance is unknown. Do not alter or run the eight-person staging bootstrap for this trial. It pre-verifies OTP and cannot exercise fresh registration. A35 remains unseeded until registration. Support/system labels represent existing grant types, not proposed user enum members.

Sites: P01 and P02 QLD share a direct owner, but not organisation membership. P03 QLD is independent. P04 NSW and P05 QLD share an organisation, with differing region and site scope. Test payroll off at P01/P03/P04, on at P02/P05. P03 starts without known paid-leave opening; P05 uses a separate external entitlement source. The rest use standalone leave. Do not substitute real staff, identifiers, sites, payment methods or GPS evidence.

| Day | Journeys | Expected evidence |
|---|---|---|
| 1 | Fresh OTP registration, invites, scoped roles, QLD proprietor transfer | Test-sink delivery; withdrawn invite does not grant membership; registration happens as distinct roles; ambiguous or future regulator entry does not establish current authority. |
| 2 | Internal roster, cross-site cover, employee leave, contracted hours | Day and timezone correct; payroll flag only affects authorised payroll comparison; independent site remains separate. |
| 3 | Public shift, overlapping offers, payment interrupted, credential recheck | Unpaid reservation differs from confirmation; anonymity stage respected; a single assignment/payment; correct eligible trial or fee choice. |
| 4 | PIN/QR time entry, offline reconnect, location permission and contractor invoice | Reconciliation creates no duplicate; errors recover visibly; no payroll payout for invoice-only worker; emulator results separate from physical. |
| 5 | Opening balances, approved/unpaid leave, timesheet lock and export | Correct exact balance and non-payroll behavior; retained attendance/pricing evidence, approved requirements only. |
| 6 | Cancellation and refund, marketplace, chat membership removal, calendar and scheduled delivery | Reconcile exact money; support cases respect owner decisions; unrelated account/site unaffected; qualified actors only. |
| 7 | End-to-end ledger reconciliation, test recovery and scoped cleanup | Record actual results with run ID, commit, role, UI, test IDs, expected/actual and pass/fail/blocked/not-tested. Verify pre-cleanup evidence and owned-fixture cleanup only. |

Track browser widths and keyboard/accessibility checks independently for Vite/Next, native Android/iOS and Windows. Before installed/device/provider sign-off, record hardware or sandbox identity and failure evidence. Fixture runner, approved staging environment and actual seven-day run remain outstanding.

### Local plan preflight (not staging readiness)

Run `python scripts/phase3_synthetic_trial_preflight.py` to validate the five-site topology and 35 identities in the checked-in manifest. A35 is a true registration journey and is excluded from initial provisioning. A07–A09 are delegated pharmacy roles, not literal `User` roles; A33/A34 require existing test-only Django staff/admin grants scoped as specified. The optional `--print-runtime-template` and `--runtime-contract` switches validate only a declaration of synthetic memory-backed tests with fake or disabled outbound integrations. The script never seeds, connects or verifies runtime settings. Six offline tests cover manifest and contract rejection paths.

For P03 standalone leave test the independent cases separately: a configured standalone category with unknown certified opening or missing applicable policy must refuse paid approval; an explicitly unconfigured category must not gain an invented balance gate. The isolated PostgreSQL workforce cohort and targeted browser/component acceptance do not substitute for a staged deployment attestation, actual five-site provisioning or the seven-day programme.
