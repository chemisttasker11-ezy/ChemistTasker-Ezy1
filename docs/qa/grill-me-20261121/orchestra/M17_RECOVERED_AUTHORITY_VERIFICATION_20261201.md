# Recovered authority chain: executed verification

## Immutable source and recovery

The original reviewed authority chain is available through
`213cdc41788acec14acca1bdef0440cce97167f9`, descending from recovered
`577452e97e7df83b1a352da6317d17f52e2727a8`. Its original commits have been
preserved rather than rewritten as replacement implementation. This record
reports fresh execution of that exact source, not the historical outage-era
authored test counts.

A separate independent correction at `6de25cb62` first reproduced six failures
against `577452`: three API/API last-admin interleavings, two stale-holder/admin
set controls, and the strict PharmacyAdmin registry contract. Its repaired
117-test cohort passed. The recovered `213cdc` chain supplies broader canonical
parent scope protection and was selected instead of duplicating that correction.
The independent branch remains a recovery/evidence checkpoint, not the selected
cumulative implementation.

## PostgreSQL execution

On 30 November 2026 UTC (1 December in the test log timezone), PostgreSQL 16.14 with durable data and `fsync=on` ran:

```sh
python backend/manage.py test \
  organizations.test_admin_authority \
  organizations.test_admin_authority_postgres \
  organizations.test_org_admin_api_postgres \
  organizations.test_authority_mutation_postgres \
  organizations.test_membership_boundary users.test_organization_boundary \
  users.test_org_role_scope core.test_admin_registry_contract \
  support.test_domain_history support.test_domain_admin_routes \
  core.test_admin_route_security core.test_backend_ownership_boundaries \
  core.test_module_size_ratchet worker_finance.test_cancellation_access \
  --settings=core.postgres_test_settings --noinput --keepdb
```

Result: **162 tests passed in 163.343 seconds; no skips or errors reported**.
The cohort includes the original nine PostgreSQL grant interleavings, twelve
organization API interleavings plus four ordinary API controls, thirty-three
grant HTTP/contract methods, and twenty-eight financial cancellation-access
controls. These counts overlap the total and are not additional passes.

The tests exercised actual OTP/CSRF administration routes, actual API writes,
independent database connections and observed row-lock SQL. Provider delivery
was synthetic. Parent-before-User waits, stale proposed pharmacy scope,
retention of an Org Admin, creator provenance and private regional history all
passed on the recovered source. Existing financial tests retain their mutation,
wait and subsequent access-denial assertions.

Both architecture checks passed on the same source:

```sh
python scripts/runtime_cycle_ledger.py --check
python scripts/module_import_graph.py --check --check-baseline
```

The ledger reports **zero direct cyclic edges and thirty-six combined cyclic
edges**. No baseline, threshold or allowlist was relaxed.

## Acceptance boundary

This closes fresh verification of the recovered grant and organization API
correction. It does not establish broader pharmacy/organization administration
history, complete personal-data erasure, the final cumulative candidate, native
device/provider acceptance, or release acceptance. Those remain separate
integration and final-source gates.
