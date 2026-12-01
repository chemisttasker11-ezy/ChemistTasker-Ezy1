# Supplementary native PostgreSQL recovery rehearsal — 1 December 2026

**PASS: all 15 phases exited zero in 208.428 seconds.** This is an executed
synthetic local migration, archive, restore and historical-code rollback
rehearsal. It does not replace the canonical hosted Docker recovery job,
authorized staging/production recovery or final release acceptance.

## Exact source and preserved acceptance

| Identity | Value |
| --- | --- |
| Candidate | `d498db2f7ad2394d4f8c16bbd60699ae14f2d69c` |
| Candidate tree | `eeb6821271cd3c970abd5d1d59afcb6993f30948` |
| Reviewed/final-aggregate backend tree | `af1564572c2777f4234823366b66cc6fe8cc3b1e` |
| Public main, fetched read-only before preparation | `1f00f6b4c8e9f9d85f94110741211998b38c7465` |
| Baseline tree | `386ba5f0e69e15da0a133da2c55bbd21c52758fd` |
| Execution UTC | `2026-12-01T07:51:33.603194+00:00` to `2026-12-01T07:55:02.031428+00:00` |

The fetched baseline is an ancestor of the candidate. Both isolated source
worktrees were clean before and after execution, with identical source and
fixture/comparator identities. Later root `6f081f61681e4d7f47be1c4a5d20151d3d1faa26`
has the identical backend, recovery fixture, engine fixture, comparator,
canonical recovery script and recovery workflow; its intervening changes are
documentation and the separate iOS driver helper/tests.

The canonical `scripts/rehearse-candidate-recovery.sh` still requires real
Docker transport and was not changed or emulated. Root independently reviewed
the scratch native runner's phase sequence against that script. The same
candidate fixture was copied unchanged for the historical baseline operations;
the candidate semantic checks and inventory comparator were used unchanged.
Native `pg_dump`/`pg_restore` replaced only Docker's client transport, and
`psycopg` issued real `CREATE DATABASE` statements for the named fresh databases.
No application assertion, migration, test fixture, comparison allowance or
provider behavior was altered for this execution.

## Toolchain preparation, including the failed attempt

The existing PostgreSQL 16.14 package had server tools but no dump/restore
clients. Docker, cached PostgreSQL client packages, Bison and Flex were absent.
The first authorized official Git-source retrieval succeeded at PostgreSQL tag
`REL_16_14`, commit `0d1c00c624fa7367d4a895f44381887757289682`.
Configure passed; the bounded client build exited 2. Parallel compilation first
encountered a not-yet-generated catalog header, and its generated-header
prerequisite then stopped because Bison was unavailable. That failed attempt
and its logs remain preserved; no database was started by it.

[PostgreSQL 16's primary build requirements](https://www.postgresql.org/docs/16/install-requirements.html)
distinguish Git checkouts from released source packages: parser generators are
needed for Git or changed parser/scanner definitions. The subsequent authorized
request used the [official v16.14 release directory](https://www.postgresql.org/ftp/source/v16.14/)
and its published SHA-256 file. The archive's observed and official SHA-256 both
equaled `f6d077142737920858ce958ccdb75c6ee137a63b5b0853c70693d401ac7e3471`.
Inspection confirmed the generated `gram`, `jsonpath_gram` and `psqlscan` files.

The release-source build used existing GCC 14.2.0 and GNU make 4.4.1:

```sh
./configure --prefix=/workspace/scratch/329b5223d4bc/postgres-release-client-tools --without-readline --without-icu
make -C src/bin/pg_dump -j1 pg_dump pg_restore
make -C src/interfaces/libpq install
```

All three commands exited zero. Only the two real compiled executables were
copied to the scratch prefix's `bin` directory. Both reported PostgreSQL 16.14.
No additional dependency, parser generator or alternate binary was acquired.
The existing embedded PostgreSQL 16.14 server and existing Python 3.12 virtual
environment were reused.

## Environment and scheduling

The fresh owned cluster was `/tmp/ct-native-recovery-d498db2f-20261201`, on
loopback port `55478`. Runtime checks confirmed PostgreSQL 16.14, `fsync=on`,
`synchronous_commit=on` and a one-minute checkpoint interval. Only
`ct_release_candidate`, `ct_release_candidate_restore` and
`ct_release_baseline_restore` were created. Existing application databases and
the root aggregate's cluster were not used.

The environment explicitly selected `APP_ENV=test`, `DEBUG=true`,
`USE_PROD_DB=False`, synthetic provider values and the contract PostgreSQL
settings. Arbitrary inherited database/provider credentials were excluded.
The unchanged populated engine fixture forbids outbound HTTP/Stripe requests.
This does not establish any real-provider journey.

The initial instruction was to wait for the root PostgreSQL aggregate's
terminal result. After independent review and resource inspection, root
explicitly released that scheduling hold and authorized this isolated
rehearsal in parallel. The execution plan records that update; it does not
claim that the aggregate had already completed.

Forty-two five-second capacity samples recorded minimum available RAM of
5,635,457,024 bytes, minimum free `/tmp` space of 4,584,554,496 bytes and
1,000,751 free `/tmp` inodes. The workspace retained at least 2,093,473,792
bytes and 228,381 free inodes. PostgreSQL stopped cleanly with exit zero.
Source worktrees, stopped synthetic data and evidence were retained.

## Executed phases

Every Django command used `--settings=core.postgres_test_settings`; migration
commands retained `--noinput`, and drift detection retained `--check --dry-run`.
Both archives used real `pg_dump -Fc`. Both restores used real
`pg_restore --exit-on-error`, with their archive bytes supplied on stdin.

| Phase | Result | Seconds |
| --- | --- | ---: |
| Baseline migration under historical source | Exit 0 | 121.440 |
| Baseline seed, encrypted-identity check and inventory | Exit 0 | 1.894 |
| Pre-upgrade custom-format archive | Exit 0 | 0.215 |
| Candidate upgrade of the populated baseline | Exit 0 | 63.754 |
| Candidate migration drift | Exit 0; no changes detected | 4.601 |
| Candidate identity check, original-column inventory, populated candidate seed and inventory | Exit 0 | 5.654 |
| Candidate custom-format archive | Exit 0 | 0.281 |
| Create the two fresh restore databases | Exit 0 | 0.115 |
| Restore candidate archive | Exit 0 | 1.502 |
| Restored candidate semantic checks and inventory | Exit 0 | 3.730 |
| Compare candidate and restored inventories | Exit 0 | 0.055 |
| Restore pre-upgrade archive | Exit 0 | 1.106 |
| Inventory restored baseline under historical code | Exit 0 | 2.666 |
| Compare baseline and restored inventories | Exit 0 | 0.046 |
| Compare original data/columns across upgrade | Exit 0 | 0.070 |

These are fifteen execution phases, not an additional unit-test cohort.
There were no phase retries, omissions or comparison changes.

| Inventory | Tables | Columns | Constraints | Sequences |
| --- | ---: | ---: | ---: | ---: |
| Baseline and restored baseline | 199 | 2,215 | 870 | 191 |
| Candidate and restored candidate | 277 | 3,079 | 1,314 | 251 |

The unchanged comparator accepted the existing finite PostgreSQL text-array
deparse equivalents for `provisional_decision_timestamp_matches_status` and,
in the candidate, `wf_lb_credit_nonnegative`. These are the pre-existing exact
table/constraint/predicate exceptions, not new normalization or omitted
constraints. Inventory JSON files are therefore not claimed byte-identical.
The original-data upgrade comparison preserved the existing treatment of
Django's three migration/permission metadata tables.

## Retained local evidence

Raw logs, complete argv/environment plans, inventories and archives remain
outside Git under
`/workspace/scratch/329b5223d4bc/native-recovery-d498db2f`.
This document contains reviewed outcomes and hashes only.

| Artifact | SHA-256 |
| --- | --- |
| `terminal-summary.json` | `74b97b27ec2dfa68f6acea38da4f17c455b0cf6c8c8a35a575cca1df5fef9087` |
| `terminal-artifact-index.json` | `0828561d31675e3daa982e3a801cf892aa5db09d69508e7f3fa0334b9653c9d8` |
| `executed-plan.json` | `3d48c3a4d0e5e48b9b94140f422b4f35a5aa71c060a59a9ec75b19a93e3f10d0` |
| `result.json` | `cdf271dd6023bb12961849e9e195e9349cf7facddb0e0a8f5cba71fe36959822` |
| `launcher.log` | `826ec8d9b9cc2c00cf0b533d523cec196f7259ad8281f4a3e9862d5443aab30e` |
| `capacity.jsonl` | `796f36bb5c9ec8b07725af7fa483f1807a46f6e04f2aa4ced712491439a5fa79` |
| `before-upgrade.dump` — 2,007,683 bytes | `ffce7d8572a07a93ba31e895d9067862fc132447ba63ad38c20e74a9a4fe7b80` |
| `candidate.dump` — 2,807,873 bytes | `bbec8dc9ff32c72c3c0e68ed1fd3f97b245e037ae941ebf67cb89a6e7c21dbf9` |
| Preserved first `blocked-manifest.json` | `92453b647e525290560cda3471ee209f9080473ba87f989cd3f216b15f6d3c93` |
| `official-release-archive-attempt.json` | `d4baeacfb774c97f4ef8be3ca18907885d113a2199843690aa0670fc7c2646b0` |
| `release-client-build.json` | `500abd0124985611e092a82419f4a321aec29d4bc594635ab646e9276f195220` |
| Unchanged canonical recovery script | `6d3efbcd9755f4224ec35c584d7a41d7087699a592e390ceac587f6fe6dd8f10` |
| Unchanged historical/candidate fixture | `5a95735374df78f2740b47a20e38ef91606eceeefceaecf3983f9e79fdc383f3` |
| Unchanged candidate engine fixture | `ef9d0d24cbdb4e275701d11810d4e8fdd2475d1b250db64c0ab1e86917f36155` |
| Unchanged inventory comparator | `855d9500c122e94503a43e2de7ecc52da172febf11c63bfab58dc8f547aad5d3` |

The terminal artifact index was computed after launcher exit and supplies the
final streaming-log hashes. The earlier `result.json` retained-files field is
an in-run snapshot; its original bytes remain preserved.

The old hosted `16dfed7d` recovery run remains failed: its startup abort meant
that hosted restore/rollback did not execute. This successful native supplement
does not change that result or waive the fresh hosted Docker rehearsal,
production-security, provider, device or final-candidate acceptance gates.
