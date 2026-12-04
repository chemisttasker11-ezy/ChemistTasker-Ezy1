# M13 captured signed-mail browser continuation — 1 December 2026

Two real Next-to-Django browser cases now cover the existing signed referee
questionnaire and decline routes. They are prepared for the seeded hosted gate;
browser execution and Docker-to-host capability-file access have not been
observed locally. This document does not close all M13 or installed-device
acceptance.

## Immutable source and scope

- Base: `904176cb5b8ebf0ab6f8d4d0e21c0f22ddf3316d`.
- Fixture, controls and browser source: `3b6f121a1b2388eb768b6707889ee8e0a9259bd9`.
- Private-file serving correction: `9684052f3b1f4789d510430f0ed28bef36cb4be7`.
- Combined binary diff SHA-256, base through final source:
  `1f388da7195ce035f1cab076e599488c4478e52d6eec3e0ce1e031f6f87bca95`.

Nine files provide the two new fixture modules, the new browser spec, independent
opt-in settings/seed/launcher hooks and additive registration in the existing
Shared Core and Full QA fixture commands. Application policy, questionnaire
components, validators, production settings and existing test bodies are unchanged.
Root owns the combined `playwright.seeded.config.mjs` registration, including
`frontend-referee-seeded.spec.mjs`.

The dedicated candidate and two external referee addresses use only
`browser-acceptance.example.test`. `issue_request` creates the current requests;
the existing eager `deliver_referee_message` task renders and sends the actual
messages into the existing `locmem` email backend. The fixture extracts links
from those rendered messages and resolves each to the exact finite OPEN context.
It does not create a substitute signature or perform either browser decision.

The fixture refuses another settings module, application environment, broker,
mail backend, eager mode, run identity, origin or directory. It refuses existing
identities and capability files. Its origin override surrounds only this
fixture's canonical invitation rendering and is restored afterwards. The
current launcher binds that origin to its allocated loopback Next port.

## Private handoff and review corrections

The opt-in launcher exclusively creates a fresh UUID-bound directory with mode
`0700` inside the existing disposable backend mount. Its manifest is created
exclusively with mode `0600`; no mailbox HTTP endpoint or additional mount exists.

Independent review found that the existing Docker seed runs as root while hosted
Playwright owns the host directory. The fixture now transfers only the new file
descriptor to the validated parent directory's UID/GID, before writing any
capability bytes. The directory and permissions remain unchanged. Local controls
check actual retained mode and owner equality; this executor is UID/GID 1000 and
has not exercised a privileged transfer between different UIDs. The hosted
browser's real manifest read must prove that boundary.

Self-review then found that the copied Vite configuration allows the run root
for source dependencies. A same-user Vite process could therefore serve an
ordinary JSON capability file through `/@fs` despite `0600`. A marker-only HTTP
probe against the locked Vite `8.1.0` reproduced a `200` with the harmless marker
for the original filename. The final private JSON filename uses Vite's existing
`.env.*` deny rule. Ordinary, raw-query and encoded-name requests for that file
all returned `403` without the marker. No deny defaults or product configuration
were changed. The new real browser case also requires the actual mounted
manifest's `/@fs` request to return `403` without its questionnaire URL.

The independent recovery reviewer inspected both immutable commits, reproduced
the combined diff and probe hashes, and checked the pinned Vite implementation's
deny-before-allow ordering. It found no remaining source blocker. Review did not
substitute for the pending Docker/browser execution.

## Browser cases and acceptance boundaries

1. **Questionnaire submission on desktop.** An unrelated owner first logs in
   through the real UI. Its unsigned request-ID read is refused with the exact
   current-account `403`, without private context. The original signed email link
   loads the server's finite context; forged identity query text has no effect.
   Actual signed GET/POST requests must omit the ambient cookies and authorization
   header. The UI refuses a missing recommendation, then submits all 19 fields.
   The first response is `201`, identical replay is `200`, changed response is
   `400`, later decline cannot overwrite SUBMITTED, and a hard reload shows the
   terminal receipt without writable controls.
2. **Decline on a phone viewport.** A fresh anonymous context opens the second
   original email link, reviews and confirms decline through the UI, then reloads
   the receipt. The questionnaire route for that same capability remains
   DECLINED; a later answer is refused and an identical decline is acknowledged.

These cases do not intercept API responses, mint browser tokens, mutate the
database directly or contact providers. Their attached state proofs omit signed
URLs. They establish use of fixture-generated canonical email links when executed;
they do not establish a candidate requesting invitations through the browser,
live email delivery, an authenticated in-app recipient journey, reminder-worker
delivery or a physical/native-device questionnaire.

## Executed checks

| Check | Observed result | Attribution |
| --- | --- | --- |
| Initial captured-mail/strict-context fixture cohort | Seven passed, zero skips; 0.738 seconds of tests, 191.736 seconds including fresh migrations. | Pre-review source; did not prove the missing Docker ownership or Vite serving boundaries. |
| Ownership-corrected fixture cohort | Seven passed, zero skips; 0.831 seconds of tests, 183.095 seconds including migrations. | Immutable `3b6f121a`; retained separately from the final filename correction. |
| Final frozen fixture cohort | Seven passed, zero skips; 0.781 seconds of tests, 189.721 seconds including fresh migrations; exit zero. | Immutable `9684052f`; actual captured links, strict context, mode/owner, refusal and replay controls all passed. |
| Existing compiled Vite/Next referee controls | 28 passed, zero skips; 7.562 seconds. | Actual components and canonical transport with isolated UI/network ports; no browser execution claim. |
| Local Vite file-serving probe | Original plain JSON: `200`, marker visible. Final filename, `?raw`, encoded-name requests: three `403`s, marker absent. | Real loopback HTTP against locked Vite 8.1.0 with a synthetic run-root allowlist and default deny rules; no capability data. |
| Final Playwright discovery | Two cases in one file, exit zero. | Discovery only; root combines seeded registration. |
| Static preparation | Python/JavaScript syntax, shell syntax, YAML parsing, additive fixture-label checks and `git diff --check` passed. | Source preparation only. |

The repeated seven-test runs are the same focused controls at successive source
stages, not 21 unique tests. Endpoint controls use in-process DRF `APIClient`;
the wrong-account control uses `force_authenticate`. Canonical mail delivery is
real but locally captured. The existing reminder cancellation helper logs its
caught rejection of the synthetic `memory://` Redis URL; it does not contact
Redis or establish reminder cancellation acceptance. No scheduler setting or
error boundary was changed to suppress that behavior.

Commands, from the source root unless stated otherwise:

```sh
python backend/manage.py test testing.test_referee_acceptance_fixture --settings=core.contract_test_settings --noinput -v2
node --test frontend_web/landing_next/shared/referees/referees.test.mjs
```

The Python executable was the existing isolated environment's interpreter, with
explicit synthetic `APP_ENV=test`, `DEBUG=true`, provider placeholders and memory
broker/result settings. Exact arguments, source hashes, environment and exit
statuses are retained in local command receipts.

Discovery ran from `frontend_web/e2e` with `CT_RUN_SEEDED_STACK=1`,
`E2E_SEEDED_REFEREES=1`, `E2E_AUTH_NEXT_PORT=43123` and the matching loopback
`CT_SEEDED_NEXT_ORIGIN`:

```sh
node node_modules/playwright/cli.js test --config playwright.config.mjs frontend-referee-seeded.spec.mjs --list
```

The HTTP probe used `node --input-type=module` with the retained
`m13_manifest_http_probe.mjs` bytes on stdin. It created and removed only its
own temporary marker directory and closed its local server.

## Retained local evidence identities

Raw logs, synthetic command receipts and probe source remain local. This report
contains reviewed results and hashes only; no captured capability manifest or
mail body is committed.

| Local artifact | SHA-256 |
| --- | --- |
| `m13-fixture-initial.log` | `cccf2f15b2ae349758b67a8739988502bfea92ceab580d340b1b4472224c57d4` |
| `m13-fixture-initial-receipt.json` | `4b246c8c7241c35b19afaefc053051618530cd2f7a4916d089e0d90d835e7a51` |
| `m13-fixture-final.log` (ownership stage) | `4ee36f87c231533939fe792c309ae392fc314625449b80d5358889fd199e9907` |
| `m13-fixture-final-receipt.json` (ownership stage) | `7f7fc2e68937781627e8e5b1fb84f780365ccb313889d29ea3d5c19098861fe6` |
| `m13-fixture-private-final.log` (final source) | `68107cb16e7c7f63714af308b60564294db63b2ff514db24b2de931f30f547e0` |
| `m13-fixture-private-final-receipt.json` (final source) | `9df4922bd1b5e0e0d19d37b202ad0f453522469a5197b02ff231c43185c42765` |
| `m13-compiled-referees.log` | `b5899a2f36286f97c312db13c19d4f82c4d18159dc355f3d65832da11921ed87` |
| `m13-manifest-http-probe.log` | `7445cbfc0e157de04affa9dc3a8696d85cac942dfe825aae01f85cae2304c304` |
| `m13_manifest_http_probe.mjs` | `66523df9f31f85ee3db53b5b5bdef59ef15ab72ee38ba209bb1ab75ce425892c` |
| `m13-browser-private-final-discovery.log` | `e6040371643108b999f0d8ff52604523ae61cac2601dedf6a69701f28d7218c1` |
| `m13-review-manifest.json` | `ffa9cb14474e887b6555acbbad4d8ad0e14244eebf35f93973e32963b2361a4b` |

## Required next execution

The pinned hosted seeded gate must run both cases on the integrated published
source and retain its actual report and traces. That execution must prove the
cross-UID Docker file handoff, actual Vite file refusal and both UI/backend
journeys. No usable local Chromium or Docker is available; no alternate browser,
Docker emulation or weakened gate was introduced. Existing native and external
provider obligations remain distinct.
