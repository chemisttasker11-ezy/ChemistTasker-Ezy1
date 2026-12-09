# F07 production acceptance and closure

Baseline: F06 merge `f1d94df72976a4f8df41e2ee7739401f9762288c`.

F07 is an acceptance milestone, not another architecture or business-rule refactor. It proves the
fully integrated F01-F06 tree with real clients and production-shaped infrastructure. Real staging
is explicitly not a gate; controlled CI is the acceptance authority.

## Required evidence

1. **Real web journey:** production-mode Next owns the browser origin, the real login UI authenticates
   through the Next platform BFF, the browser lands on the Vite dashboard through the production
   dashboard rewrite, and both the canonical `/api/v1/**` facade and `/api/platform/**` return the
   same authenticated Django user.
2. **Real native journeys:** the existing Android and iOS emulator/simulator acceptance workflow is
   required by F07 through its reusable `workflow_call` entrypoint. It uses the compiled native app,
   real backend login, persona navigation, restart persistence, deep links and camera navigation.
3. **PostgreSQL fresh install:** the exact F07 candidate must migrate an empty PostgreSQL 16 database
   from zero and report no migration drift.
4. **Populated PostgreSQL deployment upgrade:** the database is built and seeded using the exact F06
   merge, then the F07 candidate is applied to that same database. Representative user, onboarding,
   pharmacy, membership and admin-assignment records must remain readable with their authority state
   intact.
5. **Generated schema diff:** F06 and F07 generate DRF Spectacular OpenAPI documents against the same
   PostgreSQL-backed settings. F07 must be byte-identical to the F06 API schema unless an explicitly
   reviewed production API change is added to this milestone.
6. **Concurrency:** final PostgreSQL concurrency suites cover the established client-profile races,
   attendance approval locking, roster slot editing and roster publication.
7. **Deployment/security:** production container routing, canonical API roots, BFF ordering, ASGI,
   WebSocket separation, migration ownership, non-root backend execution and HTTPS/security headers
   are asserted. Django `check --deploy --fail-level WARNING` must pass under production-shaped
   environment settings.
8. **Exact-head release evidence:** the F07 release gate requires every acceptance surface above.
   Existing repository security, CodeQL, backend, serializer, shared-core, Vite, Next, mobile and
   kiosk workflows remain independently required before merge.

## Production private chat attachment migration

Complete this once on the production host, from the checkout used by Compose, before any
`docker compose up` or recreation with the new mount. Run the commands in a privileged Bash shell.

1. Identify the current `web` and `celery_worker` containers. Check `CHAT_PRIVATE_MEDIA_ROOT` in
   the running services and in `env/backend.prod.env`. The default is `/app/private_chat_files`.
   If overridden, copy from each service's actual root and align both new mount targets with the
   rollout's configured root.

   ```bash
   set -euo pipefail
   umask 077
   web=$(docker compose ps -q web)
   worker=$(docker compose ps -q celery_worker)
   private_root=$(docker exec "$web" sh -c 'printf "%s\n" "${CHAT_PRIVATE_MEDIA_ROOT-/app/private_chat_files}"')
   printf 'Web root: %s\nWorker root: ' "$private_root"
   docker exec "$worker" sh -c 'printf "%s\n" "${CHAT_PRIVATE_MEDIA_ROOT-/app/private_chat_files}"'
   app_uid=$(docker exec "$web" id -u)
   app_gid=$(docker exec "$web" id -g)
   host_dir=backend/private_chat_files
   install -d -o "$app_uid" -g "$app_gid" -m 0700 "$host_dir"
   ```

2. Pause web traffic and task producers, including Celery beat, and drain active tasks. Leave the
   current containers available for inspection and copy. Copy the web tree into a private host
   backup and compare file counts and total file bytes. The `/.` copies the storage root's contents.

   ```bash
   file_totals() { awk '{ bytes += $1 } END { printf "%d files, %.0f bytes\n", NR, bytes }'; }
   backup=$(mktemp -d /var/backups/chemisttasker-private-chat.XXXXXX)
   mkdir "$backup/web"
   expected=$(docker exec "$web" find "$private_root" -type f -printf '%s\n' | file_totals)
   docker cp "$web:$private_root/." "$backup/web/"
   actual=$(find "$backup/web" -type f -printf '%s\n' | file_totals)
   printf 'Container: %s\nHost: %s\n' "$expected" "$actual"
   test "$expected" = "$actual"
   ```

3. Check the old worker's root for files written by tasks. If present, copy its contents into
   `$backup/worker`, verify counts and bytes the same way, and merge them into `$backup/web` at
   their original relative paths. Compare contents at overlapping paths and resolve any differences
   before merging. Copy the merged tree into the empty bind directory, then verify it again.

   ```bash
   test -z "$(find "$host_dir" -mindepth 1 -print -quit)"
   cp -R "$backup/web/." "$host_dir/"
   chown -R "$app_uid:$app_gid" "$host_dir"
   chmod 0700 "$host_dir"
   expected=$(find "$backup/web" -type f -printf '%s\n' | file_totals)
   actual=$(find "$host_dir" -type f -printf '%s\n' | file_totals)
   test "$expected" = "$actual"
   ```

4. Confirm the worker uses the same UID/GID, then recreate `web` and `celery_worker`. With an
   authorized chat participant, download a known pre-deploy attachment and confirm it opens before
   resuming normal traffic and task production.
5. For rollback, keep the bind mount and its data available to the previous release. The old
   containers hold their original files until removed. Keep them through copy verification and
   defer manual removal or pruning until the download check passes. Compose can remove them during
   recreation, so retain the verified backup for recovery.

## Native harness repair — 2026-10-07

Run `37554644023`, head `7c89e1b`, failed on iOS before application login.
The uploaded simulator screenshot shows the Expo development-server launcher;
Metro had not produced the application bundle during the failed assertion.
Android failed in emulator startup and then stalled in unbounded ADB diagnostics.

Native acceptance now builds Android Release and iOS simulator Release with
embedded JavaScript, asserts the bundle exists, and launches the installed app
directly. No Metro server or Expo launcher handoff participates in login or
restart persistence. Simulator signing and test-only Firebase descriptors remain
isolated; generated HTTP allowances apply only to the loopback smoke backend.
Android uses an explicit emulator serial, bounded ADB calls and boot deadlines,
with bounded failure diagnostics. The pinned Maestro version and all login,
persona, pharmacy-selection persistence, deep-link and camera assertions remain.

This is a harness correction, not runtime acceptance evidence. Real Android and
iOS CI must pass on the final repaired head before F07 can close.

Run `37560295352`, head `0f3a9c3`, passed deployment security, populated
PostgreSQL upgrade/schema and the real browser journey. iOS stopped during
`npm ci` with `ECONNRESET`; Android release compilation stopped in AsyncStorage
release lint with `Metaspace`, after Gradle warned its limit was 512 MiB.
Dependency installation now retries only recognized network failures, at most
three clean lockfile installs within a 15-minute step deadline. Deterministic
install failures still fail immediately. npm fetch settings are inherited by
the shared-core preinstall. Android builds the emulator's x86_64 ABI with a
3 GiB heap and 1536 MiB metaspace; release lint remains enabled. Both native
journeys still require fresh hosted execution on the repaired commit.

## Non-goals

- No database model/table additions.
- No migration rewrites.
- No billing-authority or payer-policy changes.
- No Celery task identity changes.
- No compatibility restoration for removed unversioned HTTP APIs.
- PR #139 remains separate and must not be silently incorporated.

## F08 roster withdrawal and release acceptance

A manager can select one worker's roster slot, unpublish it, edit it in place and
republish it independently while the remainder of the week stays published.
Reconciliation of an already published week continues to reject individually
withdrawn slots instead of silently restoring them.

Unpublishing the whole week hides every shift and makes the week editable.
Explicit publication of that draft week validates the entire current roster and
atomically restores all shifts, including slots individually withdrawn earlier.
Validation failure leaves both the week and individual withdrawals unpublished.
Existing assignment identities, worker bindings and contract snapshots survive.
The web and Expo flows explain the difference before whole-week publication.

The F07 acceptance workflow now also runs on stacked F08 application corrections.
Its original acceptance-only file list prevented PostgreSQL upgrade/schema checks
from running on those corrections. The gate retains exact commit identity, the
migration restriction and the F06 schema comparison; it runs the actual acceptance
checks instead of rejecting application files before those checks start.

### Gate frequency

Ordinary pull requests use the existing Shared Core Consolidation release gate,
Backend Finalization Contracts, Serializer Decomposition, static/mobile checks
and repository security checks. F07 production/native acceptance was the one-off
acceptance package for PR #149 and is now manual-only (`workflow_dispatch`): it no
longer runs on pull requests or on pushes to main. Native Mobile Acceptance is reached
only through F07 or its own manual/reusable entrypoints. A release candidate therefore
receives F07/native evidence only when F07 is dispatched on that exact SHA.
