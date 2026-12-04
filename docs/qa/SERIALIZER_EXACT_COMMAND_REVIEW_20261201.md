# Exact serializer workflow command review — 1 December 2026

## Result and immutable source

The unchanged SQLite **Serializer contracts and affected domain suites** command
completed with **2,034 discovered, 1,789 passed, 245 skipped, zero failures and
zero errors**. Test execution took 341.275 seconds; fresh setup and execution
together took 529.803 seconds. The process exited zero.

Source was frozen at `bac96153f44d0d1b27323ec847512f26b9b83889`, tree
`692eb6135e202fd707a1c4874f36c23b631e0e9e`. This is root candidate
`c733b06948c01c1577408593b6330f201f6e667c` plus the independently reviewed fixture
commits `7be7c96ca5b715f0c937a1bbdcac99abadeeb28b` and
`ff6c6e0153a18f53d901721241fd5da57d343c07`, applied locally as `6dd30197` and
`bac96153`. Those six fixture lines supply existing public-proprietor and
historical accepted-invoice price prerequisites; their authority, race,
consent, refusal and financial assertions remain unchanged.

The backend tree is `af1564572c2777f4234823366b66cc6fe8cc3b1e`, identical to the
integrated root backend at `c4c10f56f9744a6f19110bff525ba1483ab228f1`. HEAD, tree,
empty tracked patch and clean tracked status were identical before and after
the run. No source was edited during execution.

## Exact command and configuration

The runner read the command directly from
`.github/workflows/serializer_decomposition_contracts.yml` and substituted only
the matrix setting with `core.contract_test_settings`. The installed Python
3.12.14 backend environment supplied the interpreter. Required provider values
were explicitly synthetic, with `APP_ENV=test`, `DEBUG=true`, `USE_PROD_DB=False`
and the existing hermetic contract settings. The database was fresh in-memory
SQLite. The command ran from repository root:

```sh
python backend/manage.py test \
  core.test_serializer_decomposition core.test_runtime_contract \
  core.test_promoted_model_import_ownership core.test_module_size_ratchet \
  core.test_backend_ownership_boundaries core.test_upload_infrastructure_contract \
  core.test_serializer_values_boundary core.test_encrypted_field_boundary \
  core.test_runtime_ownership_cleanup core.test_serializer_runtime_boundary \
  users.test_cross_client_authority_contract users.test_worker_organization_boundary \
  core.test_public_error_surface core.test_serializer_lifecycle_ownership \
  chat.test_api.ChatAttachmentTests users.test_task_dispatch_boundary \
  users.test_membership_read_boundary users.test_organization_boundary \
  organizations memberships client_profile.test_admin_invitations \
  client_profile.test_characterization_chains client_profile.test_characterization_claims \
  shifts pharmacy_hub dashboards workforce.tests \
  --settings=core.contract_test_settings --verbosity=1 --noinput
```

No labels were removed, added or filtered. This review ran no PostgreSQL matrix
or additional test cohort and made no test or production-code correction.

## Scope and retained acceptance obligations

The 245 SQLite skips are retained as skips, not included in the 1,789 passes.
Their applicable PostgreSQL evidence belongs to the separate final aggregate.
The earlier published `16dfed7d` serializer job `142459494244` remains a failed
historical run; this local result does not change its conclusion or establish
fresh hosted acceptance. Final published-source workflow execution remains
required. Other overlapping discovery cohorts must not be added to this count.

## Local evidence integrity

Raw output, the exact-command/source manifest and the synthetic runner remain
outside the repository under `/workspace/scratch/329b5223d4bc/`. Only this reviewed
summary is committed. The manifest records the actual command, interpreter,
return code and unchanged before/after source identities.

| Local filename | SHA-256 |
| --- | --- |
| `serializer-command-bac96153.log` | `4f216ddf14a80c53f8d88bee1ae1a521ddfb7d888ac76e0016d376c50e06d2a9` |
| `serializer-command-bac96153-result.json` | `71e4f02b309c278027f17fff09bc8519d6599226311528a7acfc2a503239040e` |
| `run_serializer_command_review.py` | `1fbee8714f4eccd41cbbde5ffc107036fcdafba48fed680ae7fd6abb4d0cefd5` |

The source workflow SHA-256 is
`7c729b97b3e7f5e65dd473ac246d8873f7dd576e4e4bab84a99ac6731837e71a`.
