# Serializer PostgreSQL continued-progress budget

## Source and terminal outcome

The [Serializer run 46624230161](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230161)
tested published commit `fab572310716aa612ff058035295442371ef445b`, tree
`a3a6d3d8172fe9a4a0c55d1d718e6de45e006d00`. The complete PostgreSQL job log
confirms a direct checkout of that commit.

The [PostgreSQL job 142561603780](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230161/job/142561603780)
was cancelled, not passed. Its relevant timestamps on 1 December 2026 were:

| Event | UTC |
| --- | --- |
| Job started | 10:12:29 |
| Pinned dependencies installed | 10:13:31 |
| Migration-drift check passed; required test step started | 10:13:36 |
| Last retained application-test output | 10:57:37.1679615 |
| Runner reported cancellation | 10:57:42.3766862 |
| Job completed with `cancelled` conclusion | 10:57:45 |

This is approximately 45 minutes of job time, with 44 minutes in the required
test step. The log contains no `Ran ... tests`, `OK`, `FAILED`, or formatted
unittest `FAIL:`/`ERROR:` completion report. It therefore does not establish a
passing test count or exclude failures that an unfinished report might contain.
The two annotated traceback lines originate in explicit fault injections:
`first recipient unavailable` in `shifts.test_operational_outages` and
`Synthetic permanent-history failure` in
`organizations.test_claim_foundation_postgres`. The latter is explicitly
wrapped by `assertRaisesMessage`. These lines are not unittest failure headers;
the unfinished job is not relabelled as green.

Application-test traffic continued every few seconds in the final minute:
membership and profile-QR requests, cancellation controls, booking-note
conflicts through 10:57:35, then a charge-fulfillment refusal at 10:57:37.
That last output was only 5.2 seconds before cancellation. The near-exact budget
boundary and continued progress strongly support budget exhaustion. No
retrieved annotation directly names the timeout setting, so the cause remains
an evidence-based inference rather than a quoted GitHub timeout diagnosis.

## Finite correction and its basis

The PostgreSQL matrix budget changes from **45 to 75 minutes**. SQLite retains
**25 minutes**. Every other parsed workflow field is unchanged, including the
PostgreSQL service, settings, migration check and exact 27-label command with
its existing verbosity and assertions.

A bounded discovery-only check loaded those exact labels on the published
backend. PostgreSQL discovery refused all database connections before Django
setup; it did not start a database or execute tests. Its ordered 2,034 method
identities exactly match an independent SQLite discovery inventory.

The uniquely logged claim-history injection is method 1,677 in that order. The
later booking-note traffic is consistent with the concurrency class at
positions 1,769–1,775, followed by cancellation-replacement tests. This locates
the interrupted run near a late part of the suite, with roughly 260 methods
after that class, including workforce concurrency and migration controls. It
is an ordering estimate, not a count of completed or passing tests.

A simple projection from that position suggests about 52 minutes for the whole
job. The remaining methods have unequal transaction and migration costs, so
the finite 75-minute budget provides headroom beyond that estimate. Seventy-five
minutes is a capacity choice, not a measured completion duration or a guarantee
of success. A fresh terminal PostgreSQL result remains required.

## Validation and retained evidence

Parsed YAML comparison proves that changing the new PostgreSQL matrix value
back to 45 restores the complete original configuration. The raw test-step
command and all service/step definitions are identical to the published file.
No production source, test assertion, test selection or database setting is
changed. No local execution cohort or hosted rerun was started for this change.

The same published run's [SQLite job 142561603152](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230161/job/142561603152)
ran 2,034 tests with 245 existing skips, zero failures/errors, in 192.836 seconds.
Its success remains separate from the incomplete PostgreSQL run.

Raw logs and ordered discovery inventories remain local. Their SHA-256 values:

| Evidence | SHA-256 |
| --- | --- |
| Cancelled PostgreSQL complete job log | `60a86ab4f7bd1b434a7ba438ec15a224162c90909f26847cffe4af7074f4e97e` |
| Completed SQLite job log | `21fae3979d5ed0c7f5d50ee74933b6e510f97e950b7844ee6afe8d79ec292fa3` |
| Exact PostgreSQL ordered discovery inventory | `4cbc035e03483f9904c01dce2934f18c54175cf6a087fd49b1815fdd6ab66103` |

The previous published-source cancellation and the earlier 25-to-45-minute
correction remain recorded in
[the prior budget review](SERIALIZER_POSTGRES_JOB_BUDGET_20261201.md).
