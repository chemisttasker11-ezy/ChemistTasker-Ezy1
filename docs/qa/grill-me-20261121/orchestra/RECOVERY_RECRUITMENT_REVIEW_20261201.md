# Independent recruitment recovery review — 1 December 2026

## Reviewed source and outcome

The recovery reviewer independently inspected the preserved recruitment work
(`f4697f81`, `f6a149e7`, and preserved dirty-file checkpoint `b6ca58d4`), the
slotless internal-recruitment correction `474bb806`, and the replay correction
`6752689b177888218442624e2e23e653986b9493`. The review checkout contains the latter
as patch-identical cherry-pick `56915d8a`; it includes the previously reviewed
pricing and identity policies. The tests below do not represent a test of the
root's later cumulative leave, native, or security integrations.

The replay correction passes the independent regressions without weakening
their assertions. No remaining blocker was identified in this bounded review.

## Reproduced defects and correction

The regression commit `cc585493` reproduced two defects after the slotless fix:
an internal hire returned HTTP 400 on an exact retry after a lost confirmation
response, and a purchased-vacancy retry returned its original result despite a
conflicting candidate, slot, or occurrence selector. The clean baseline ran
three tests and failed four assertions in 2.724 seconds. The existing-account
authorization control passed.

The corrected code retrieves an already accepted internal outcome under the
same Shift, offer, and participant lock order, reloads the current manager,
checks current payer authority and canonical recruitment policy, and validates
the supplied selection. It returns the existing minimal outcome without a new
payment, checkout, vacancy claim, trial usage, locum receipt, assignment, or
notification. Purchased-vacancy replay now validates the same selectors. No
schema or migration changes are introduced.

The independent concurrency test starts two HTTP confirmations on separate
PostgreSQL connections while the parent holds the Shift row lock, observes
both workers waiting on that lock, then releases them. Both responses must be
HTTP 200, exactly one must be marked as a replay, and only one finalization
notification may run. The test rejects a deadlock and checks that no financial
or assignment records were introduced.

## Observed execution

Environment: disposable PostgreSQL 16.14 with `fsync=on`, the existing migrated
test schema, synthetic provider capture, `DEBUG=true`, and
`core.postgres_test_settings`. The production source is the exact replay patch
above; the only additional source changes are the new concurrency test and
the test-class vendor guard subsequently committed as `9f39f8d9`.

```text
python manage.py test organizations.test_publication_policy_postgres \
  billing.test_recruitment_replay_review \
  --settings=core.postgres_test_settings --noinput --keepdb
```

Result: **8 tests passed, zero skips, 16.953 seconds**. This includes all four
publication/identity row-lock tests, the three unchanged replay regressions,
and the new simultaneous-retry test.

Ordinary SQLite discovery was also checked:

```text
python manage.py test organizations.test_publication_policy_postgres \
  --settings=core.contract_test_settings --noinput
```

Result: four PostgreSQL-only tests discovered and correctly skipped. The
canonical vendor guard retains the existing explicit PostgreSQL assertion and
all behavioral assertions. The same four tests executed and passed on
PostgreSQL above; they also passed in the earlier 113-test independent pricing
and identity cohort recorded in `RECOVERY_PRICING_IDENTITY_REVIEW_20261201.md`.

## CI review and limits

The additive policy-test wiring in `05d7b7d535cc770885417bd4d88dcfb4d7b84b0d`
retains existing discovery and explicitly schedules the PostgreSQL policy
modules. The missing publication-test vendor guard would have broken its
ordinary organizations SQLite discovery; `9f39f8d9` fixes that test-runner
boundary. The new replay module must also remain explicitly registered in the
PostgreSQL cohort so its simultaneous-retry assertion executes there.

This evidence covers local HTTP behavior and actual PostgreSQL contention. It
does not claim external-provider acceptance, hosted CI success, installed
native acceptance, a merged branch, or deployment. Final cumulative integration
verification remains the root orchestrator's separate gate.

Raw baseline, PostgreSQL, and SQLite logs and their SHA-256 hashes are retained
in `evidence/recovery-recruitment-review-20261201/`.
