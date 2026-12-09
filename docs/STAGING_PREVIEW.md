# ChemistTasker staging deployment

The staging application runs at `https://staging.chemisttasker.com.au` on the
ChemistTasker VPS. DNS points the hostname to the VPS. The shared Nginx
container terminates TLS and forwards requests to the isolated staging gateway.

## Cloudflare preview retirement

The repository previously used a Cloudflare Quick Tunnel for temporary preview
URLs. That path was retired after the permanent DNS record, Nginx route and
Let's Encrypt certificate were installed. The staging deployment no longer
starts `cloudflared`, discovers a random hostname or rewrites its runtime env.

## Isolation

The staging stack keeps its own containers, Redis instance, volumes and Docker
network. Its gateway joins `shared_backend_network` only so the shared Nginx
container can reach it.

Database selection comes from the staging backend configuration. Do not point
staging at a production database until the migration graph has been checked and
a recoverable backup exists.

## Environment files

The server keeps these ignored files under
`/opt/apps/chemisttasker-staging/env/` (directory `0700`, files `0600`). Each
file holds only the keys `docker-compose.staging.yml` actually reads, and no
key appears in more than one file:

| File | Contents |
| --- | --- |
| `staging.secrets.env` | Server-generated `STAGING_POSTGRES_PASSWORD` and `STAGING_DJANGO_SECRET_KEY` |
| `staging.runtime.env` | Origin and behaviour switches: `STAGING_PUBLIC_URL`, `STAGING_ALLOWED_HOSTS`, `STAGING_RUN_MIGRATIONS`, `STAGING_EMAIL_BACKEND`, `STAGING_USE_AZURE_STORAGE` |
| `staging.integrations.env` | Third-party credentials: reCAPTCHA secret, SMTP, Azure storage/OCR, ScrapingBee, MobileMessage, Stripe **test** keys |
| `staging.web.env` | Browser build keys: `VITE_Maps_API_KEY`, `VITE_RECAPTCHA_SITE_KEY` |
| `staging.mobile.env` | Expo staging builds only; not read by the server stack |
| `staging.test-users.json` | Generated synthetic-user credentials |

Mobile verification never returns a code on this staging stack. The old
`STAGING_MOBILE_OTP_DISPLAY_IN_APP` key is no longer used. Use only sandbox or
test SMS destinations for acceptance; a staging database alone does not
establish that its accounts are synthetic.

Production-only values (production `SECRET_KEY`, `PROD_DB`, admin path,
security flags) do not belong in these files; staging sets its own security
flags in the Compose file. The deployment script reads the files without
printing secret values. They are not stored in Git.

Deployment logs, release markers and one-off scripts belong in
`/opt/apps/chemisttasker-staging-ops/`, not in `env/`.

For an initial installation only, the legacy import helper is available:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\prepare-staging-env.ps1
```

Do not run that helper over the working staging files: it overwrites provider
files with legacy production values and does not preserve the curated layout.
The deployed environment is already organized and must be retained. On the
server, `STAGING_EMAIL_BACKEND` in `staging.runtime.env`
decides whether staging sends real email; it is currently the SMTP backend at
the owner's request, so remember that the database contains copied production
users.

`staging.runtime.env` must contain the permanent origin:

```dotenv
STAGING_PUBLIC_URL=https://staging.chemisttasker.com.au
STAGING_ALLOWED_HOSTS=staging.chemisttasker.com.au
```

## Private attachments and optional location attendance

The deployment's four `--env-file` arguments supply values for the explicit
Compose environment mapping. A key in an ignored env file does not reach a
container unless that mapping includes it. Keep each key in one file:

| File | Settings | Unconfigured behavior |
| --- | --- | --- |
| `staging.integrations.env` | `CHAT_CLAMD_HOST`, `CHAT_CLAMD_PORT`, `CHAT_CLAMD_UNIX_SOCKET` | No scanner endpoint; attachment uploads fail closed. The existing port default is `3310`. |
| `staging.integrations.env` | `CHAT_PRIVATE_AZURE_CONTAINER` | Empty by default. When Azure storage is selected, private attachments require a separate container with anonymous access disabled. |
| `staging.runtime.env` | `CHAT_SCAN_TIMEOUT_SECONDS` | The existing scanner deadline defaults to `20` seconds. |
| `staging.runtime.env` | `ATTENDANCE_LOCATION_ENABLED` | Defaults to `False`. |
| `staging.runtime.env` | `ATTENDANCE_LOCATION_RADIUS_M`, `ATTENDANCE_LOCATION_MAX_ACCURACY_M`, `ATTENDANCE_LOCATION_MAX_AGE_SECONDS`, `ATTENDANCE_LOCATION_CHALLENGE_MAX_AGE_SECONDS` | Omitted until explicitly selected; no operational numeric values are supplied by this deployment. |

Omit unconfigured GPS numeric keys entirely. Empty assignments such as
`ATTENDANCE_LOCATION_RADIUS_M=` do not configure a numeric limit: the pinned
settings parser also treats these as `None`. The Compose mapping deliberately
leaves unresolved numeric keys unset so the application keeps its defaults.
Malformed nonempty numeric values fail settings parsing. Enabling location
attendance without all four finite positive limits still fails closed through
the existing attendance policy. Actual use also needs valid pharmacy
coordinates and a current eligible booking; configuring these values does not
establish device or location acceptance.

Use a trusted private-network ClamAV endpoint reachable from the application
container. The scanner protocol is unauthenticated and must not be exposed
publicly. A Unix socket path is passed through when configured, but this
composition does not mount a host socket; that transport requires its own
reviewed private mount. Preserve the scanner limits, signature-update and
negative-case acceptance requirements in
[Chat attachment operations](qa/grill-me-20261121/orchestra/CHAT_ATTACHMENT_OPERATIONS.md).

For filesystem storage, Compose fixes `CHAT_PRIVATE_MEDIA_ROOT` to
`/app/private_chat_files`. The `staging_private_chat_data` named volume is shared
only by `web` and `celery_worker`, which owns deferred attachment deletion.
The image creates that directory with mode `0700` and `appuser` ownership before
switching to its non-root user. The gateway, frontend, migration runner and
scheduler do not mount it. It is separate from `/app/media` and has no public
Nginx route. A private Azure container uses the existing Azure credentials;
the application rejects a missing, public or shared public-media container.

Before adopting the volume on an existing filesystem deployment, inventory and
preserve any private objects in the current container's writable layer. A new
empty volume does not migrate those objects; replacing that container first
can make them unavailable. Reconcile the private object inventory with the
database and preserve ownership before the separately approved release.
Normal container recreation retains the named volume, but PostgreSQL dumps
do not back up file bytes. Private-volume or Azure backup and restore evidence
must cover those bytes separately. Run attachment inventory/reconciliation
commands against the `web` service so they see the private volume; review
their dry-run output before any apply operation.

The focused configuration check uses synthetic env files and the actual Compose
parser without starting containers or contacting providers:

```bash
python scripts/test_staging_runtime_configuration.py
```

It verifies configuration propagation and Django settings parsing. Deployed
scanner connectivity, private storage permissions and persistence across
container replacement remain runtime acceptance checks.

## Release prerequisites and SSH safety

Before the first backend deploy, follow [Redis role maintenance](ops/REDIS_ROLE_ISOLATION.md).
The existing protected Redis must report `noeviction`, and `STAGING_RUN_MIGRATIONS` must be `1`.
The deploy refuses before downtime when either prerequisite is unmet. `CONFIG SET` alone does not
change an old container’s startup command: verify/reapply after a restart until the separately
reviewed recreation adopts the persistent command. Schedule that maintenance before relying on host reboots.
Routine deployment deliberately preserves existing PostgreSQL, Redis and gateway identities.

Run deployment and database refresh inside a persistent SSH session:

```bash
tmux new-session -A -s chemisttasker-staging-release
# Reconnect after an SSH drop with: tmux attach -t chemisttasker-staging-release
```

An existing `chemisttasker_staging_migrate` container in any state blocks deployment and refresh.
Inspect its state, logs and actual migration effects; remove it only as an explicit operator action
once no migration/static owner remains active and its effects are reconciled. Never automatically
remove or force-kill it to bypass the check. A HUP delivered to deploy records exit `129` as a failure.

Both paths measure free space before pausing writers: the backup filesystem needs twice the current
database size plus 1 GiB reserve, plus refresh-input size when applicable. Refresh also checks the
container input filesystem for the archive plus 1 GiB. These conservative checks cannot reserve disk
against concurrent use or bound every compressed-row expansion; monitor free space during maintenance.
Dumps remain private `*.dump.partial` files until both TOC and full data-block decoding succeed,
then are atomically renamed. Full decoding is still not an isolated restore rehearsal.

## Deployment

From a clean `/opt/apps/chemisttasker-staging` checkout, set `REVIEWED_SHA` to the full SHA
approved in the release review, independently verify `git rev-parse HEAD` matches, then run:

```bash
bash scripts/deploy-staging.sh --expected-sha "$REVIEWED_SHA"
```

The script validates Compose, builds images before replacing services, dumps
the staging database to `/opt/backups/chemisttasker/staging-predeploy-*.dump`
(the ten newest are kept, with archive validation),
waits for container health, restarts the existing gateway,
checks the public site and backend health endpoint, then prints container
status. Then run the smoke test:

```bash
bash scripts/smoke-staging.sh https://staging.chemisttasker.com.au
```

Celery worker and beat start by default. To deploy without them:

```bash
bash scripts/deploy-staging.sh --expected-sha "$REVIEWED_SHA" --without-workers
```

When a reviewed release changes only the frontend images or staging Nginx
configuration, use:

```bash
bash scripts/deploy-staging.sh --expected-sha "$REVIEWED_SHA" --frontend-only
```

This builds Vite and Next without a database backup, replaces only those frontend
containers and restarts the existing gateway. Backend, worker, beat, PostgreSQL
and Redis containers are preserved, and synthetic accounts are not reseeded.
It must not be used to release backend code or migrations.

The full deployment creates missing database/Redis services but does not
recreate existing ones. Infrastructure configuration changes, including their
log rotation settings, require a separately reviewed maintenance operation.

The gateway is excluded from application `up` commands and an existing gateway
is restarted, never recreated; its identity and network addresses are checked.
The production-owned shared Nginx
resolves the gateway address only when it loads, so a recreated gateway with a
new address would leave staging unreachable until shared Nginx reloads. Keep
the `gateway` service definition unchanged unless that reload is planned.

## Production data refresh

Production backups live under `/opt/backups/chemisttasker`, outside the Git
repositories. Use a PostgreSQL custom-format dump of the `public` schema.

Refresh the isolated staging database with a reviewed backup:

```bash
bash scripts/refresh-staging-db.sh \
  --expected-sha "$REVIEWED_SHA" \
  --confirm-production-data \
  /opt/backups/chemisttasker/legacy-production-public-YYYYMMDDTHHMMSSZ.dump
```

Refresh requires the independently reviewed full SHA (or `STAGING_EXPECTED_SHA`) and a clean checkout.
It rechecks source after building, immediately before pausing writers, before the schema drop and before completion.
The refresh script builds the application images and copies/fully decodes the input archive before
pausing writers. It creates and validates a rollback dump of the current staging database before
dropping its schema, restores the already-staged input, and prints
row counts for users, pharmacies and memberships. It also removes the verified
legacy `pharmacy_hub.0001_initial` history collision while the hub tables still
have their legacy `client_profile_*` names. It sets
`STAGING_RUN_MIGRATIONS=0` and leaves Celery stopped. Repair and rehearse the
migration history before changing that value to `1`.

The staging database now contains personal production data. Restrict VPS access
and do not download its dumps into this repository.

## Manual deployments only

GitHub does not deploy staging. The self-hosted deployment workflow was
removed and no runner is registered; `Staging QA` still runs the test suite on
GitHub-hosted runners. An operator updates the staging checkout to the
reviewed commit over SSH and runs `scripts/deploy-staging.sh`. Record the
deployed commit in `/opt/apps/chemisttasker-staging-ops/`.

## Search engines

The staging gateway sends `X-Robots-Tag: noindex, nofollow`, serves a
`Disallow: /` robots file and returns 404 for `/sitemap.xml`. These rules live
only in `nginx/staging.conf`; production is unaffected.

## Local frontend development against staging

The frontend developer runs Next on `http://localhost:3000` or Vite on
`http://localhost:5173` against the staging API. Both origins are in the
staging `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS`; keep them there.

## Synthetic test users in staging

The private staging PostgreSQL database is `chemisttasker_staging` and is not
reachable directly from the contractor frontend. It stays inside the isolated
staging Docker network. Never publish port 5432.

After migrations pass, the deployment provisions eight synthetic logins:
Owner, Organisation Admin, Pharmacist, Intern, Technician, Assistant, Student
and Explorer. It also creates one fictional organisation, two fictional
pharmacies and accepted staff memberships. The four Other Staff profiles use
the corresponding role subtypes. The operation is idempotent and refuses
collisions with non-demo accounts.

Distinct, randomly generated credentials are stored only on the OVH server in
`/opt/apps/chemisttasker-staging/env/staging.test-users.json` with permissions
`0600`. An authorised server operator should obtain the relevant credentials
and provide them privately to the frontend developer. Never commit or print
the passwords in CI, pull request comments or documentation. Staging users
bypass only email and mobile OTP setup through preseeded verification flags.
No real licence or identity verification has been performed.

After a successful deployment, the developer uses the normal staging HTTPS API
from the local Next application on port 3000 or the local Vite application on
port 5173. Database access is not required for frontend login.

## Review workflow

1. Make proposed changes in this staging repository.
2. Commit them to this repository's `main` branch.
3. Deploy the reviewed commit manually (see *Deployment*).
4. Run the smoke test and open the staging URL to test it.
5. Iterate here until approved.
6. Only after approval, transfer the approved changes to the separate production repository.

Temporary feature branches are still fine for large or risky work. There is no
permanent `staging` branch because this repository is the staging repository.

Prefer synthetic or sanitised data. If the reviewed production-data refresh
procedure is used, apply the access restrictions and migration controls above.


## Serialized backend releases and failure recovery

Run the exact reviewed clean commit with `--expected-sha FULL_SHA` or set
`STAGING_EXPECTED_SHA`. All deployment and DB-refresh entrypoints share
`STAGING_OPS_DIR/deploy.lock` (default /opt/apps/chemisttasker-staging-ops).
The private release record captures phase, backup, old/new image identities,
staging data-service identities, environment digests and observed production drift.

Build before interruption. Beat, worker and web receive TERM and a bounded grace
period (STAGING_STOP_TIMEOUT, default 120 seconds). Already-stopped containers are
not rejected for historical exit codes. An active writer that does not drain is
left running and the release aborts: no forced kill or automatic provider replay.
External/admin/management writers must also be paused by the operator.

After writers stop, take and validate the final matching-version PostgreSQL backup.
The explicit `migration` release-profile service runs check_content_migrations,
migrate and collectstatic as a one-shot job with restart disabled. It has no web
health deadline. Ordinary web, worker and beat never migrate. A still-running
`chemisttasker_staging_migrate` blocks the next release. Do not cancel migrations
or assume a failed SSH connection means a provider/migration process stopped.

Effective migration configuration must be enabled before backend deployment.
STAGING_RUN_MIGRATIONS=0 left by a DB refresh refuses a normal backend release;
resolve that refreshed state explicitly, then enable the reviewed migration path.
No environment file is rewritten by deployment. Frontend-only mode does not stop
writers, migrate, seed users or touch/dump the database.

NGINX preflight mounts the checked-out config into a capped, network-isolated
throwaway instance of the configured gateway image, using dummy upstream aliases.
It works with stopped services and tests the new file rather than an old bound
inode. Expect a maintenance window; once the updated gateway config is loaded its
own connection failures return 503: a human-readable recovery page for browsers,
JSON for API and other clients. Gateway-generated 413/503 responses are not cached
and expose CORS headers only to the fixed cross-origin clients in the staging
Compose configuration. Keep that allowlist in sync with the gateway map. A failed
preflight during a backend outage still fails closed. Application error responses
and any application Retry-After instructions pass through unchanged.
After an authorised release, verify the public HTTPS redirect and representative
API and browser errors through the outer shared Nginx; its own request-size limit
or interception policy may take precedence over the staging gateway.

Staging preservation checks run before workers resume. Independent production
identity drift is recorded as a warning, not a failed staging migration. A failed
post-migration release requests graceful TERM for new web/workers/beat it started,
never force-kills migrations/tasks and never automatically restores a live DB.
The failed phase remains private and deployed.commit stays at the last successful
release. Inspect active processes and reconcile ambiguous external effects before
retrying. Select a rehearsed compatible-image rollback or explicit data recovery
decision; never start an incompatible old binary or discard post-backup writes.
Retain old images by usable ID/tag until acceptance. No live rollout is established
by the local fake-Docker safety tests.

## Failed release recovery

Read the private attempt’s `phase`, `failed.exit`, `previous-images` and `migration.log` under
`/opt/apps/chemisttasker-staging-ops/`. A smoke or `seed` failure deliberately requests a graceful
stop of the newly started web; workers stay paused. A 502 at this point is a failed release, not success.
Inspect actual processes and reconcile ambiguous migrations/provider effects before retrying.

After resolving the cause, rerun the reviewed release with the same verified SHA and unchanged
operator configuration, or explicitly recover a previously recorded image only after verifying it
is compatible with the current schema. Smoke the recovered web before resuming worker and beat.
Do not blindly restore the database, replay provider operations or force-kill an in-flight writer.

Failed backups remain `.partial` and are never advertised as valid dumps. An interrupted refresh may
also leave `/tmp/production-refresh-*.dump` in the staging PostgreSQL container. Inspect its owning
process and reconcile the refresh before deleting leftovers; never prune unrelated data or volumes.

### Dashboard asset continuity

Keep the dedicated frontend asset volume across deployments. Existing staging
installations require the one-time archive seed before the first replacement;
see [the incident, adoption and verification procedure](ops/FRONTEND_ASSET_CONTINUITY.md).
