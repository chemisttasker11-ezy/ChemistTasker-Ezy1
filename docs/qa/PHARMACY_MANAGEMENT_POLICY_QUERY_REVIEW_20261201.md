# Pharmacy management policy projection review — 2026-12-01

## Reviewed source

- Fix: `82cea5fd390be4c713bba0627885b33d666ca74c`.
- Diff base: `7f74a958e2dc045c514ca14ede4760468f287389`.
- Production change: `backend/organizations/serializers.py`.
- Additive controls: `backend/users/test_org_role_scope.py`.

The public pharmacist advertising and regional escalation projections repeated organization membership checks for every pharmacy. The existing query-growth test failed with 9 matching queries for one pharmacy and 17 for three in the independently reproduced baseline.

The serializer now reuses its existing request-scoped edit-authority lookup for owners and organization-wide administrators. Those actors already have canonical roster-management authority. Scoped roster managers still pass through the unchanged `user_can_manage_pharmacy` check. There is no new cache, no cache shared between requests, and no change to mutation authorization.

All 13 pre-existing test/helper methods in `users.test_org_role_scope` remain AST-identical. Four new controls cover the organization role/capability matrix, pharmacy roster managers, next-request revocation/account replacement, and inactive/Explorer/deleted actors after an edit-scope lookup. Independent read-only review found no blocker.

## Verification

The following command ran from `backend`, using `APP_ENV=test`, `DEBUG=true`, synthetic provider configuration, and a fresh in-memory SQLite database:

```sh
python manage.py test users.test_org_role_scope organizations.test_pr201_scoped_roles organizations.test_explorer_runtime_authority organizations.test_publication_policy --settings=core.contract_test_settings --noinput --verbosity=2
```

Result: **49 tests passed, zero failures/errors, zero skips**. This includes the unchanged query-growth assertion, existing cross-organization/scoped-role and legacy Explorer controls, and publication policy tests. Test execution took 4.435 seconds after fresh schema setup.

Local raw log SHA-256: `3a0af99bbfdf5a8067693088bbcaa3aae9ab1e524961ea97740f89d9083dc50e`.

This is a read-projection and permission-query check on SQLite. It does not claim a PostgreSQL concurrency run or hosted CI acceptance. Raw logs remain local.
