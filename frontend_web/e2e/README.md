# ChemistTasker browser tests

The existing Playwright suite (`npm test` here) and the tester-army/e2e
runner (`npm run test:e2e`) have separate configs and test globs.

## Run tester-army/e2e

From `frontend_web/e2e`:

```powershell
npm ci
npm run e2e:install
npm run typecheck:e2e
npm run e2e:list
npm run test:e2e
```

From `frontend_web`, `npm run test:e2e` runs the same suite. Pass runner flags
from the test directory, for example `npm run test:e2e -- --headed`.
Application dependencies must be installed in `frontend_web` first.

The runner requires Node 22.22.3+ on Node 22, or Node 24.8+. The launcher
uses a supported Node on PATH, falling back to Codex's bundled Node on
Windows. To select another runtime explicitly:

```powershell
$env:E2E_NODE_BINARY = 'C:\path\to\node.exe'
npm run test:e2e
```

The launcher builds Vite into `.e2e/site`; the runner starts a preview on a
free loopback port and stops its own server afterward. It does not use the
shared development servers. Screenshots, traces, logs, cache, and
`report.json` stay under ignored `.e2e/`. `npm run e2e:mcp` builds the app
and serves the runner's MCP interface when configured in a client.

The first smoke test checks the login form, empty-submission validation,
and the resulting URL, with a screenshot and trace. It stubs only the
signed-out session bootstrap API responses, following the existing
Playwright suite. It does not sign in or
prove backend authentication. No model credentials or test accounts are
needed. AI-driven `agent.*` steps require adding a model provider and
authentication; the globally installed `e2e` skill contains that setup.

## Authenticated web acceptance

With Docker Desktop running and application dependencies installed in both
`frontend_web` and `frontend_web/landing_next`, run from `frontend_web`:

```powershell
npm run test:e2e:authenticated
```

The launcher builds `backend/Dockerfile.dev` using Docker's cache, allocates free loopback
ports, and starts a Docker backend with a fresh SQLite database and synthetic
owner/manager accounts. Passwords are generated per run and supplied through the
runner's opaque credentials API. It copies the web application into ignored test
storage and runs isolated Next/Vite instances; local environment files, databases,
and running development services are not used. Backend source is mounted read-only.
The labelled container and owned frontend processes stop after the run, including
failure. Generated evidence and disposable database files remain under `.e2e/`.

The two journeys check real Next login and Vite handoff, explicit pharmacy scope,
HttpOnly session cookies, reload with automatic refresh after access-cookie expiry,
CSRF rejection, logout/protected-route redirect, and delegated manager access to
only the assigned pharmacy. They use real Django endpoints without interception.
These are SQLite web journeys; native Expo, PostgreSQL concurrency, external
payments, and delivery providers are outside their scope.

From the frontend-only checkout, set `E2E_SOURCE_ROOT` to the source checkout before
running this command. Backend files remain in the source repository. Override
`E2E_BACKEND_IMAGE` to use an explicitly prepared compatible backend image.
The default image automatically reflects backend requirements and Dockerfile changes.

The `E2E Runner Smoke` GitHub Actions workflow checks types, discovers tests,
and runs this suite on frontend pull requests and pushes to main. It can also
be started manually. Reports, screenshots, traces, and app logs are uploaded
even when a test fails.

## Seeded candidate and public-board acceptance

From `frontend_web/e2e`, with the same application dependencies and Docker setup:

```sh
npx playwright install --with-deps chromium
npm run test:e2e:seeded
```

This includes the cases in `frontend-seeded-acceptance.spec.mjs`.
The launcher supplies `CT_RUN_SEEDED_STACK=1`, random loopback ports, a fresh synthetic
owner password, and the Next/Vite origins. The same guarded authenticated-stack seed
adds two current pharmacy-student profiles, including a retained old pharmacist profile
to test current-role selection. One interest is already revealed; the counter-offer
remains private until the manager explicitly reveals it through the real API.

The candidate journey uses actual Django login, session cookies, interest serialization,
and candidate reveal. The ordering case uses a live isolated Next app with an API
fixture for organization, search, role, and urgency filters. The public application
journey uses real synthetic Django data: a worker logs in from the scoped board,
applies, and sees the same saved receipt after a fresh browser read. A second worker
cannot see the first worker's application state.
Reports, traces, and screenshots
are written under `.e2e/seeded-report` and `.e2e/seeded-results`.

`E2E Runner Smoke` runs this after its authenticated acceptance step, on the exact
checked-out pull-request head. It reuses the Docker dependency image while creating a
separate database and mounting that checkout's backend source. It requires the seeded cases
to pass; the dedicated config refuses a launch that would leave their seeded gate off.

For local environments with the backend requirements already installed, an explicit
`E2E_PYTHON_BINARY=/absolute/path/to/python` uses that interpreter for migrations, the
same seed, and Daphne. It still creates the isolated test directory/database and uses
captured email. This option applies only to the seeded command; Docker remains the CI
backend. A Playwright Chromium installation is still required.

For visual references, from `frontend_web/e2e` run `CT_VISUAL_CAPTURE_DIR=<dir> npm test -- visual-capture.spec.mjs --workers=2` (PowerShell: set `$env:CT_VISUAL_CAPTURE_DIR = '<dir>'` first, then run `npm.cmd test -- visual-capture.spec.mjs --workers=2`).
