# Integrated backend policy review — 1 December 2026

## Result and tested source

The complete `billing` and `shifts organizations` discovery cohorts pass on the
immutable source checkpoints below. Every run used a fresh database under
`core.contract_test_settings`; no test label filters or weakened assertions were
used to obtain these results.

| Cohort | Source checkpoint | Tests | Failures | Errors | Skipped | Test execution time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Billing before integration repairs | `e4786e8b4c700a1641408f3222b16d8c7b8ca1f0` | 507 | 54 | 18 | 44 | 42.533 s |
| Billing after initial fixtures and ownership repair | `6f8032c0d6fc8d3df384bd029def7af1151e975d` | 508 | 7 | 0 | 45 | 63.699 s |
| Billing final reviewed cohort | `402400db314d546b47481986bbb6d90486ee2b77` | 508 | 0 | 0 | 45 | 66.328 s |
| Shifts and organizations before integration repairs | `ac4fe541a1436f45feebf708232b7f29cddf49a9` | 1,089 | 53 | 2 | 135 | 188.895 s |
| Shifts and organizations final reviewed cohort | `13624fe52ef9889c53109a2a32c237ec3edbe1cc` | 1,090 | 0 | 0 | 135 | 241.974 s |

The final billing run includes the additional independent recruitment replay
concurrency control integrated by the parent branch. The shifts count increased
by one explicit commercial-zero rejection control. Skip counts are the runner's
reported results under SQLite. PostgreSQL race execution and installed native
release acceptance remain separate gates.

The final runs took 281.491 seconds for billing and 442.849 seconds for shifts and
organizations including fresh database setup. Their source was left unchanged
through execution.

## Reviewed changes

| Commit | Change | Preserved controls |
| --- | --- | --- |
| `42730add50d78b4e662a32cfcc7f28745adc2b0a` | Give the legacy positive checkout fixture an explicit AUD 70 fixed rate; certify the proprietor only for the public talent-reference positive case. | All original assertions, provider mocks, selection boundaries and checkout recovery cases. |
| `6f8032c0d6fc8d3df384bd029def7af1151e975d` | Move reusable vacancy reads and selection checks to `billing.recruitment_vacancies`, allowing posting operations and checkout reservations to call that lower-level module directly. | Existing transaction, lock, candidate, payment and authority checks; existing public entitlement function names. |
| `570d8294842a05ef7a0d26a66bec032bae3237c7` | Add current proprietor facts to public shift fixtures that exercise other behavior. | Worker AHPRA refusals, ABN destination checks, anonymity, audience restrictions, cancellation boundaries and notification eligibility. |
| `13624fe52ef9889c53109a2a32c237ec3edbe1cc` | Exercise intentional zero-rate timesheet finalization with an actual direct staff member and staff engagement. Add a commercial booking control showing that a pricing reason cannot create staff authority. | The original exact zero/rate-reason assertion, with additional engagement and settlement assertions; commercial zero remains refused without assignment. |
| `402400db314d546b47481986bbb6d90486ee2b77` | Update historical checkout expectations to the approved per-worker unique booked-day policy and supply the remaining positive fixture's agreed rate. | Exact offer/candidate selection, idempotency, overlap reservations, currency, independent expected amounts and the existing same-worker checkout contention control. |

### Billing ownership

The existing ownership test exposed two dependency cycles:
`posting_purchase_operations` and `recruitment_entitlements` imported each other;
`checkout_reservations` and `recruitment_entitlements` also imported each other.
The new lower-level vacancy module contains five existing functions. All 14
original recruitment-entitlement function ASTs are identical across the two
resulting modules; no function or authority condition was added or removed by
the extraction. Independent review confirmed that property.

The unchanged `billing.test_workflow_ownership` suite passes all three tests.
All 55 billing runtime modules form an acyclic import graph. The existing
backend application import gate also passes with 132 module-level edges,
68 delayed edges and zero mutual pairs. Final source-derived runtime-ledger
regeneration belongs to the integrated release checkpoint.

### Public advertisement fixtures

The recovered proprietor policy correctly prevents uncertified public
pharmacist advertisements from reaching later actions. Several older positive
fixtures omitted that prerequisite, so worker registration, cancellation,
rolling-start discovery and anonymity controls were stopping at an earlier
visibility check.

The changes create provider facts through the existing synthetic
`verified_publication_proprietor` helper. They do not patch the publication gate.
Removing only the added prerequisite imports and calls from the eight modified
modules yields ASTs identical to their predecessors. Existing negative tests
therefore retain their behavior assertions.

### Timesheet zero and commercial pricing

The original zero test used a locum-favorite offer while a mocked pricing result
claimed `StaffEmployment` and `TIMESHEET_ONLY`. Production already exempts real
staff assignments using `staff_assignment_defaults`. The repaired test creates
the corresponding full-time member, roster container and staff engagement, and
checks that the pricing call receives the real timesheet-only staff terms.
Production pricing behavior was unchanged.

The additional negative test keeps the original commercial fixture and refuses
the same zero result, even when its reason says staff. It checks the commercial
floor error, absence of an assignment and unchanged pending offer status.

### Approved worker/day fee expectations

The revised billing assertions use independently stated expected amounts:

- One worker on one date: AUD 3,000 cents, including two selected offers on that
  same date.
- Two workers on one date: two AUD 3,000-cent lines, totaling 6,000 cents.
- One worker across three dates: AUD 7,000 cents, comprising 3,000 for the first
  date and 2,000 for each additional date. The simulated paid event supplies
  that exact amount.

The disjoint-checkout positive case now uses different workers. The existing
same-worker pending-checkout refusal remains unchanged, preventing two open
checkouts from charging the same worker's first-day fee twice. The legacy
selection, recurrence cancellation and reservation assertions remain exercised.

## Reproduction

From `backend`, using the project's installed Python environment:

```sh
APP_ENV=test USE_PROD_DB=False python manage.py test billing --settings=core.contract_test_settings --noinput -v 1
APP_ENV=test USE_PROD_DB=False python manage.py test shifts organizations --settings=core.contract_test_settings --noinput -v 1
APP_ENV=test USE_PROD_DB=False python manage.py test billing.test_workflow_ownership --settings=core.contract_test_settings --noinput -v 2
```

The runner supplied explicit synthetic values for required secret, mail, OCR,
recaptcha, scraping and SMS configuration. Contract settings select SQLite,
local caches and test provider configuration. From repository root:

```sh
python scripts/module_import_graph.py --check --check-all-cycles --check-baseline
```

## Local evidence integrity

Complete runner outputs and JSON command/source manifests are retained locally.
The committed evidence contains reviewed summaries and integrity hashes.

| Local output filename | SHA-256 |
| --- | --- |
| `billing-discovery-e478.log` | `abd4b4324b7379b317aaa791ae4fcb3a583b0a4ee0fc9a0fe83dd464999ab9ee` |
| `billing-discovery-after-6f8032c0.log` | `986c0fb5546b55393d9f455859a5a35dd4333647401c4d38c560b7ce0ce6df14` |
| `billing-discovery-after-402400db.log` | `cc068e35ad33ae5254431c55b10938b1ceb9f02ed4e8ae6ccd472b515a147d97` |
| `shifts-organizations-discovery-review.log` | `38bbc7091d3a249ba3398d713b5f797333dd0edb1f785c0a8347a5c02359d48b` |
| `shifts-organizations-discovery-after.log` | `a496b44fa23c55375a9c49741482f233ab25b89c88dbe0381a8bdd86838890d4` |
| `billing-ownership-after.log` | `234b091b3d0632dcd869d5d8cf71375501bf5b7f0f1f950554845728b60dc177` |

