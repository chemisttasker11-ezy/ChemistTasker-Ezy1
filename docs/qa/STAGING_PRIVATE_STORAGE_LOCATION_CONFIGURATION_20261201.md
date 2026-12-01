# Staging private storage and optional location configuration

## Scope and source

Prepared in an isolated worktree from approved snapshot
`fd87c5d1218c26af7d40a07a190d4504630a856e`, tree
`d9a3572e658815b6f22edcd29a9a3a534558468f`. The recovery owner independently
verified the published `edb52d657308e2d64079cd9d819fa513f4a5bfe2` has that same
tree. This is a separate follow-up to that publication.

The staging deployment supplied four CLI env files to an explicit Compose
environment mapping, but the mapping omitted the existing chat scanner,
private storage and location settings. The private filesystem root also lacked
a persistent mount. These are configuration prerequisites found in source;
no deployed fault was inferred from them.

The change:

- Forwards existing scanner and private Azure settings, retaining scanner
  defaults of port `3310` and timeout `20`. No endpoint or provider is selected.
- Keeps location attendance disabled by default. Optional numeric limits use
  unresolved passthrough entries, preserving the application's `None` defaults.
  No operational GPS values are introduced.
- Fixes the private filesystem path to `/app/private_chat_files` and mounts one
  named volume only in `web` and `celery_worker`. The image creates its directory
  with mode `0700` and `appuser` ownership. Public-facing services, the migration
  runner and scheduler do not mount it.
- Excludes the local default directory from Git and the Docker build context.
- Adds operator documentation and one focused Shared Core backend CI step.

Application settings, scanner/storage authorization, attendance policy,
provider defaults, payment behavior, migrations and deployment execution are
unchanged. The private-volume consumer review confirmed that migrations only
declare the storage field, beat schedules tasks, and the worker retries file
deletion. Inventory/reconciliation commands must use the mounted web service.

## Focused evidence

The actual official standalone Docker Compose `v2.40.3` release executable was
downloaded through normal access and verified against its official SHA-256 file:
`dba9d98e1ba5bfe11d88c99b9bd32fc4a0624a30fafe68eea34d61a3e42fd372`.
Only `config --format json` was used; no Docker daemon or service was started.
The test creates four isolated synthetic env files, renders all backend
profiles, and loads the real Django settings with the rendered environment.
The probe patches `socket.socket.connect` to reject an unexpected connection.

Exact focused command, with the verified local executable:

```bash
CT_COMPOSE_BINARY=/workspace/scratch/329b5223d4bc/compose-runtime-proof/docker-compose-linux-x86_64 \
  /workspace/scratch/56f2a681d560/ct-venv/bin/python \
  scripts/test_staging_runtime_configuration.py
```

**7 tests passed, 0 failed, 0 errors, 0 skipped in 2.312 seconds.** Controls cover
unset numeric limits, explicit values from env files across every backend
service, blank numeric and scanner inputs, malformed nonempty numeric refusal,
private-volume consumers, fixed private path, and separate Azure configuration.
The numeric values in the positive fixture are existing isolated test inputs;
they are not deployment defaults.

Python syntax, the exact single CI registration, `git diff --check` and
`git check-ignore --no-index -v backend/private_chat_files/synthetic-proof`
also passed.

A separate backend recovery reviewer inspected the final configuration,
Dockerfile, test, documentation and private-file exclusion changes. That bounded
review found no blocker and confirmed the unchanged application authorization
and validation boundaries; the reviewer did not duplicate the execution suite.

The first run had **5 passes and 1 incorrect test-expectation failure**:
it expected an explicit blank optional float to crash settings parsing.
Pinned `django-environ==0.12.0` actually normalizes that value to `None` when
its default is `None`. The test and explanatory text were corrected to the
observed behavior; a separate malformed nonempty value still must be rejected.
Application parsing was not altered.

Raw logs remain local only:

| Evidence | SHA-256 |
| --- | --- |
| Initial focused run | `191552489c41563ae918fc57d95dbfb9fa14e4bac87cbdc6520f14d5376a422a` |
| Corrected seven-control run before test harness isolation cleanup | `59e8035df871f4183e2d6fe86db7e2fcdd4b7f534fd962e6df6990a0a599c350` |
| Final frozen seven-control run | `14933c605e5a6f168cd84d2a578f77c55f821292f7f7982761ee4b696e7b714a` |
| Exact test module | `c4750426e3118f5573a676d7dd54b285c161d4fbac2fa27b0c01116214e91a72` |
| Staging Compose candidate | `4cc3d0a05a9ba94b9340eeff3579ad4600da8ad5bed00879b46df98a3d0d9ffc` |
| Backend Dockerfile candidate | `27a841ca22ccd693f52127c0abb28982fb655d64e422a4854492c9c71fc84981` |

## Remaining runtime acceptance

This evidence does not establish a deployed scanner connection, an Azure
container's actual access policy, Docker volume initialization/permissions,
file persistence across container replacement or real-device location behavior.
The Unix socket setting needs a separately reviewed mount if that transport is
chosen; the canonical composition supplies no external socket.

Before first volume adoption, preserve and reconcile any existing private
objects in a running container's writable layer. A new volume does not migrate
them. Database dumps do not back up file bytes; private-volume or Azure restore
evidence remains separate. The updated
[staging runbook](../STAGING_PREVIEW.md#private-attachments-and-optional-location-attendance)
records these prerequisites. No provider contact, deployment, live payment,
remote write or physical-device acceptance was performed in this lane.

Compose passthrough semantics are specified in the official
[environment reference](https://docs.docker.com/reference/compose-file/container-spec/#environment).
Scanner and private storage requirements remain in
[Chat attachment operations](grill-me-20261121/orchestra/CHAT_ATTACHMENT_OPERATIONS.md).
