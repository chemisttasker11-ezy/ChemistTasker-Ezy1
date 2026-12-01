# Native and CI recovery review — 1 December 2026

## Verified published failure checkpoint

GitHub was read again for source `637a4c6ceaafce84d9c85e3313571ea998b0059c`.
Ten workflow groups succeeded and three failed. The failed runs retain their
failed status; the local changes below require a new integrated-source run.

| Run / job | Observed failure | Recovered correction |
| --- | --- | --- |
| Shared Core `46577949118` / mobile `142406218957` | Functional steps passed; the dependency gate rejected the current glob advisory. | `de972fea59ff0669dea04aa07f7d8b235a6b1415`, evidence follow-up `30d3892bb57b1957048486856256a8ae4703fd4c`. |
| Native QA `46577949334` / Android `142405066426` | Installed journey reached GPS but the already-granted permission request interrupted foreground capture before the required outcome. | `897cba95869bed949dd0fc6cf153144695012496`. |
| Native QA `46577949334` / iOS `142405066797` | The correct device-authentication prompt was present. A snapshot of inactive SafariViewService exceeded the assertion budget. | `deb17e14ba1cac0917c7f5319826ae20afd88c96`; mandatory visible/closed Safari control and original product journeys still require macOS execution. |
| Full Isolated QA `46577949070` / `142405065156` | PostgreSQL cohort ran 2,247 tests with ten errors. All ten were missing GPS/profile-QR Maestro files at `/frontend_mobile/.maestro/` inside the backend container. | `49002df6`: supply the canonical fixture directory through read-only mounts. |

The iOS screenshot and associated hierarchy were independently inspected. They
contain `Use device authentication for this account?`, `Not now`, and `Enable`.
This supports the recorded tool-driver diagnosis; it is not a successful
installed assertion or proof for the later GPS, QR, and share-sheet journeys.

## Read-only fixture packaging correction

The backend image is built from the existing Dockerfile and does not contain
the sibling mobile source tree. The SQLite launcher previously mounted just
the engine fixture; the PostgreSQL launcher mounted none of the native flow
templates. Both now mount `frontend_mobile/.maestro` read-only at the path used
by the existing fixture generators. Application code, fixture bodies, test
assertions, guards, and acceptance outcomes are unchanged.

The actual shell launcher was executed with a recording Docker command to
inspect its generated arguments without launching containers. Before the
repair it lacked both GPS and profile-QR templates. After the repair all three
required templates map to the exact source bytes through read-only mounts.
The original 13 backend test commands are retained. This argument capture is
not a Docker or Full Isolated QA pass.

The two native fixture modules were then executed against a fresh local
PostgreSQL 16.14 database: **12 passed, zero skipped, 4.981 seconds**, excluding
initial database migration setup. The cohort includes the ten previously
errored cases and the two environment-guard controls. The tests exercise real
canonical attendance/QR APIs, data invariants, and positive/negative fixture
verification. They remain backend controls, not installed-device acceptance.

## Independent review of retained native fixes

| Source | Independently executed verification |
| --- | --- |
| GPS `897cba95` | Actual location-attendance component tests: **28 passed**, zero skipped. Existing-grant reads avoid a redundant permission Activity; real background transitions still cancel an unsent action and require a new explicit tap. |
| Dependencies `30d3892b` | Security behavioral tests: **48 passed**, zero skipped. Live dependency verification passed with **zero dependency/advisory entries**. Existing patch fingerprints and the advisory rejection policy remain. |
| iOS driver `deb17e14` | Source/archive/JAR controls **7 passed**; bootstrap-browser controls **9 passed**; link-consent controls **7 passed**; native acceptance configuration **36 passed**; invoice-transition controls **4 passed**. No original product flow or assertion was changed. |

The workspace exports a global `NODE_PATH` pointing to runtime-owned packages.
An initial dependency review therefore resolved `image-size` from that external
runtime and correctly failed the installed-package gate. Repeating the same
tests with `NODE_PATH` unset, matching the project's CI environment, passed.
No dependency gate or package assertion was modified to accommodate the host.

Initial attempts to reuse a stale local PostgreSQL service failed before tests
ran. The passing command started its dedicated disposable server and executed
the tests in the same live process environment, then stopped the server.
Neither setup error is presented as a product failure or passing test.

## Additive Phase 2 CI registration

The recovered owner-policy controls are added to the established Shared Core
and Full Isolated QA cohorts. Existing app discovery is retained where it
already covers a module. No additional broad run is introduced and no original
test command, label, assertion, or gate is removed.

| Area | Ordinary modules | Real PostgreSQL companions |
| --- | --- | --- |
| Locum pricing | `billing.test_locum_subscription_pricing`, `shifts.test_locum_commercial_rates` | `billing.test_locum_pricing_postgres` |
| Recruitment | `billing.test_recruitment_policy`, `billing.test_recruitment_access`, `billing.test_recruitment_fulfillment`, `shifts.test_recruitment_terms` | `billing.test_recruitment_postgres` |
| Public publication policy | `organizations.test_publication_policy` | `organizations.test_publication_policy_postgres` |
| Optional leave authority | `workforce.tests.test_leave_administration`, `workforce.tests.test_standalone_leave`, `workforce.tests.test_leave_accrual_jobs`, `workforce.tests.test_leave_receipt_identity` | `workforce.tests.test_leave_administration_postgres`, `workforce.tests.test_standalone_leave_postgres` |

Shared Core's existing `billing`, `shifts`, and `organizations` discovery covers
their ordinary modules. Four leave modules are added to its explicit workforce
cohort. All 16 modules are included in the existing PostgreSQL cohort.

Full Isolated QA's explicit billing and shift cohorts gain the missing ordinary
labels; its existing `organizations` and `workforce.tests` discovery covers the
remaining ordinary modules. All 16 modules are added to its existing PostgreSQL
cohort. The native fixture controls and the separate installed-driver controls
remain wired in their existing workflows.

Validation parsed the workflow, resolved every new module path in the retained
implementation worktrees, and compared executable launcher arguments before
and after the registration. All 11 ordinary modules are covered on SQLite and
all 16 on PostgreSQL. Shared Core retains its 29 backend steps and six
PostgreSQL steps; Full QA retains 12 SQLite test commands and one PostgreSQL
test command. Every prior argument remains. `bash -n` and `git diff --check`
passed.

This CI-registration review does not claim those recovered policy suites have
run on the final integrated head. Their actual module-level evidence and the
new integrated hosted results must be reconciled by the integration owner.

## Remaining acceptance

Publish the integrated recovered source and obtain fresh results for the
three failed groups. The driver repair requires a real macOS build, visible
and closed Safari control, and the unmodified installed app journeys. Android
must complete the location outcome and subsequent QR journeys. Physical-device
GPS/camera validation and provider/production obligations retain their existing
separate requirements. No merge, deployment, live charge, or production-data
change occurred in this review lane.
