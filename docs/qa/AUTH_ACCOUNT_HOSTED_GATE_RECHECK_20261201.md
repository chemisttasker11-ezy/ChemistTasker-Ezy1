# Auth and account CI gate — local recheck, 2026-12-01

## Result

**PASS: 766 tests, 60 skips, zero failures/errors, 94.982 seconds.**

The exact `Auth and account contracts` step from
`.github/workflows/shared_core_consolidation_ci.yml` completed successfully:

```sh
python backend/manage.py test users billing --settings=core.contract_test_settings
```

This was one complete local execution of the existing workflow command. The
published gate's public-link and organization query-growth controls are included
in this discovery. Their existing assertions remain intact.

## Exact source

| Item | Identity |
| --- | --- |
| Root base | `c733b06948c01c1577408593b6330f201f6e667c` |
| Reviewed suspension-race prerequisite | `7be7c96ca5b715f0c937a1bbdcac99abadeeb28b`, copied locally as `b438de17` |
| Reviewed cover positive fixtures | `ff6c6e0153a18f53d901721241fd5da57d343c07`, copied locally as `d9ad5956` |
| Tested commit | `d9ad595650e02f8c4bab66c417a23eebb71b7cc1` |
| Tested repository tree | `692eb6135e202fd707a1c4874f36c23b631e0e9e` |
| Tested backend tree | `af1564572c2777f4234823366b66cc6fe8cc3b1e` |

The backend tree matches root's contemporaneous final PostgreSQL freeze. The two
local cherry-picks reproduce already reviewed changes; only this evidence commit
needs to be copied from this branch. No source or assertion edits were made during
this gate check.

## Runtime and retained proof

- Python 3.12.14, Django 5.2.17 and Django REST Framework 3.18.2.
- Existing hermetic synthetic test environment with `APP_ENV=test`, `DEBUG=true`
  and `core.contract_test_settings` using SQLite.
- Discovery and Django's final report both counted 766 tests. The 60 skips are
  retained as reported; root owns the separate PostgreSQL aggregate.
- Raw local log: `auth-account-gate-candidate.log`.
- Log SHA-256: `f1bbfc2142ce815c9246ba3ea7fab0d1bdee85e5d46f7186f9766271d2b7f0e2`.

The first launch was prevented before any test began by shared-filesystem inode
exhaustion. Only two completed, stopped, reproducible synthetic PostgreSQL clusters
owned by this reviewer were removed, after checking that their postmaster PID files
were absent. Source worktrees and all logs/evidence were retained. The command above
then ran to completion with recovered inode headroom. No additional PostgreSQL
cluster or broader test cohort was run for this check.

Raw logs remain local. This commit contains concise evidence only.
