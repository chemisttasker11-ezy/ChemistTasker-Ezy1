# Recorded verification commands

Local paths below are workspace-relative placeholders. Original evidence was produced before publication. Use the exact source SHA in each receipt when comparing results.

## Full Isolated QA

The final invocation was recorded in the run log. The local runner SHA-256 was `53f9cf46a89231eae86e2f609ce0583ccca279be27bcfcf990b30c44d16dc926`.

```sh
./a1e42c3f-full-isolated-serial-runner.sh ../phase3-web-33d32617 09b091def80a212ccd3bda21c4d515ec5d200489 33d32617158f32a70077b20515c13c83b8244cea
```

The runner checks out the exact candidate in a disposable clone and starts from a clean tree. It runs the strict Shared Core audit against `33d32617158f32a70077b20515c13c83b8244cea` and calls the repository command below. Its Windows harness creates disposable PostgreSQL 16 on a dedicated Docker network and sets `VITEST_MAX_WORKERS=1` on the Node leg, retaining the original timeouts. Local fixture credentials are omitted from the archived runner. [Runner text](serial-runner-receipt.txt) · [Final run](09b091de-full-isolated.log) · [Earlier green serial run](a1e42c3f-full-isolated-serial.log)

```sh
SHARED_CORE_AUDIT_BASE=33d32617158f32a70077b20515c13c83b8244cea node scripts/audit-shared-core-boundary.mjs --strict
bash scripts/run-staging-qa.sh
```

The script runs Shared Core, Vite, Next, Expo-side, SQLite, PostgreSQL migration and concurrency, and the Tauri Rust suite. In this usage the word “staging” is part of the script's filename. It ran on disposable local services.

## Windows appearance and performance

The exact application commit was `08212a752b00d3f2ff33fdd32631bdfbf7e8702b`. The approved Windows references were supplied by the existing appearance launcher. The Playwright JSON keeps its original arguments with machine-specific paths redacted.

```sh
node <playwright-cli> test frontend-appearance.spec.mjs --config <closeout-playwright.config.mjs> --workers=2 --retries=0 --reporter=line,json --update-snapshots=none
node closeout-performance.mjs
```

[Appearance receipt](08212a75-windows-appearance.log) · [Playwright arguments and results](08212a75-windows-appearance.json) · [Paired performance receipt](08212a75-performance-paired-retry.log) · [Performance samples](08212a75-performance-paired-retry.json) · [Signed-in Playwright report](08212a75-posting-patterns-browser.json)

## Database, schema and static checks

```sh
python manage.py makemigrations --check --dry-run --settings=core.contract_test_settings
node scripts/audit-architecture-boundaries.mjs
node scripts/audit-shared-core-boundary.mjs
node scripts/audit-api-v1-cutover.mjs
```

The restored PostgreSQL dataset used `pg_restore --exit-on-error` against a newly created disposable PostgreSQL database, followed by the expanded recovery verification and table inventory comparison. The source-specific reports record the original commands, with runtime credentials and machine-specific locations removed. The OpenAPI comparison retains the diagnostic counts and normalized change result. [Migration drift](a1e42c3f-migrations.log) · [Boundary checks](a1e42c3f-boundaries.log) · [Restore and recovery](ed856931-real-postgres-restore.log) · [Five fixture checks](dadb7965-recovery-current-verify.log) · [OpenAPI output and command](08212a75-openapi.log) · [OpenAPI delta](08212a75-openapi-diagnostic-delta.log)

The earlier repository security receipt records each of the five shell steps from `public_repository_security.yml`. The earlier Next and kiosk receipt records the build, typecheck and test commands. [Security](bdf83951-repository-security.log) · [Shared Core, Next and kiosk](bdf83951-next-shared.log) · [Kiosk standalone tests](answer-kiosk-standalone.log)
