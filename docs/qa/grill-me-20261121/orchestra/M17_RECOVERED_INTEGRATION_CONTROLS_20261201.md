# Recovered C integration controls — 1 December 2026 (Brisbane)

## Observed hosted regression and bounded correction

The published `be523531218a886ba662c6288d4f1019de3c8a30` candidate's
[serializer PostgreSQL job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46435471562/job/141906174209)
ran 1,835 tests and failed two assertions. One was the separately reviewed
booking-mutex spy scope described in `M17_BOOKING_MUTEX_CONTRACT_SCOPE_20261130.md`.
The second was the actual admin POST in
`test_update_refuses_previously_foreign_pharmacy_reparented_during_wait`.

That fixture omitted the reason and version fields now required by the recovered
foundation-history form. The real form correctly returned 200 with validation
errors, so the intended concurrent reparenting never occurred. This correction
reads the version from the actual OTP-authenticated GET, submits the finite
`SUPPORT_CORRECTION` reason, and retains both the 302 successful admin mutation
and 409 stale API-scope refusal assertions. It additionally checks the permanent
foundation action's exact old/new organization references and reason. No
production authorization or concurrency code changes in this correction.

## Executed joined PostgreSQL evidence

Source: cumulative `b50024659b3ddb94d6d38da3b3724b269be24318` plus the above
fixture correction. This includes the canonical provider integration and
`client_profile.0114_ahpra_provider_stages` migration. The independently installed
pinned provider environment was used against a disposable local PostgreSQL 16
database with `fsync=on`.

```text
python backend/manage.py test organizations.test_org_admin_api_postgres organizations.test_foundation_admin organizations.test_foundation_admin_postgres core.test_recovery_package_c --keepdb --noinput --settings=core.postgres_test_settings
Ran 57 tests in 95.569s
OK
```

There were no skipped tests. The raw local execution log's SHA-256 is
`32abe47807e7bbbc6e90fef5ec653750e8d490fff7ace71ba7074a6889ba1e93`.
This is targeted joined evidence, not a full-package or production result.

## Cumulative gate registration

Both the shared-core workflow's PostgreSQL cohort and the isolated staging-QA
script now include `core.test_recovery_package_c` and
`organizations.test_proprietor_verification`. The latter provides the actual
proprietor concurrency companions in Package C, whose stacked PR does not
activate the historical A/B-only M1 workflow. Existing test labels are retained.

The populated C recovery fixture is additive to the existing candidate phase.
Historical baseline startup, data comparison and restore/rollback assertions are
unchanged. The dedicated hosted recovery job must still prove actual dump and
restore on the final published source; these seven fixture controls alone do not
prove a completed restore rehearsal.

The backend import graph retains 133 module-level edges and 65 delayed edges;
the existing cycle allowance remains zero direct and 36 combined cyclic edges.
The runtime ledger records the new source locations without increasing that
allowance. All final published-head acceptance remains pending.

The explicit provider handover cohort is also registered in both PostgreSQL
gates. Both production and development container runtime jobs additionally run
the existing two real SDK/browser controls with `CT_AHPRA_BROWSER_TEST=1`.
Those controls intercept every request with synthetic HTML and exercise the
installed browser path, operating-system dependencies and container user's
permissions. They do not query a real practitioner or establish live-register
acceptance. Hosted execution remains required; the local environment could not
download the official browser archive because its CDN returned 403.

Full Senior Package Testing also requires CodeQL analysis. Its existing workflow
previously ran only for PRs targeting `main`, so the stacked Package C PR was
outside its trigger. The workflow now includes C's actual B base branch and
checks out and records the PR head explicitly. Both existing languages, findings
reporting and SARIF retention remain unchanged. This enables the required
analysis; it is not a claim that a queued or successful workflow has no findings.

The first applicable public-repository analysis uploaded its findings but did
not retain a downloadable SARIF artifact, because the original retention step
was conditional on a private repository. SARIF retention now runs for both
repository visibilities, including failed attempts where output is available.
Analysis, upload behavior, queries and severity handling are unchanged. The
observed check summary reported three medium alerts; their actual source paths
and disposition require review and are not cleared by a green workflow badge.
