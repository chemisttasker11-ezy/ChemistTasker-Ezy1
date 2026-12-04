# Browser regression recovery — 30 November 2026

Mode: Light Senior Review. Continuation baseline: `30facc8bf663f983959ac373a7c3810d45ff3473`, PR #280. This batch repairs the two functional failures independently reproduced from hosted job `141421864908`; it does not approve appearance, native-device acceptance, or release.

## Pharmacy draft loss

The `action=edit` effect depended on a newly allocated `openDialog` function. Each form render could run the initializer again while the router's URL update was still pending. Runtime tracing showed repeated identical `history.replaceState` calls and the typed value returning to `Linked Pharmacy` **before** the focus refetch completed; the bug was not limited to server responses overwriting state.

The initializer and its reset callback now have stable dependencies. An already open draft for the same pharmacy is not reinitialized by another pending URL-action effect. Fresh-list checks, scope/account remounts, server `can_edit` handling and failed-access clearing remain intact.

The browser regression now proves immediate typing, survival while the same-user request is held and after changed server data arrives, and a new opening loading the latest server value. A new negative control proves loss of edit permission closes an unsaved draft even when read access remains. Existing checks still cover missing pharmacy, failed access, stale legacy cache, organization changes, and logout/login isolation.

## Leave approval

The obsolete prompt/Approve fixture now follows Review approval → staffing choices → explicit Approve leave. It proves cancellation sends nothing, all affected assignments need a choice, a non-coverable assignment cannot select cover, the exact occurrence windows reach the canonical decision endpoint, saving disables confirmation, and one successful request produces the acknowledgement. No leave implementation or authorization check was weakened.

## Executed evidence

| Check | Result |
| --- | --- |
| Baseline browser reproduction | 3 tests: 2 expected failures (old leave locator and draft reset), 1 passed (pharmacy removal closes draft) |
| Repaired browser scope | **19 passed**, zero failures/skips, 1.4 minutes |
| Manager leave component contracts | **2 passed**, including offline refusal, explicit staffing, rapid-submit protection, retry and stale-account isolation |
| Vite TypeScript | `tsc --noEmit -p frontend_web/tsconfig.app.json`: passed |
| Vite production build | Passed; existing chunk-size advisories remain |
| Diff whitespace | `git diff --check`: passed |

Portable browser command from `frontend_web/e2e` after the normal pinned installs:

```sh
npm test -- frontend-breadth.spec.mjs --grep 'pharmacy (action=|edit|cache|hides|never|detail|view=|create)|manager leave approval' --workers=1
```

The local host's Playwright browser CDN returned 403 and `/usr/bin/chromium` pointed to an absent runtime. Functional runs used isolated `@sparticuz/chromium@153.0.0` (Chromium 153.0.8010.0) with Playwright 1.63.0, the built application, original API fixtures, original timeouts, no retries, and a scratch config selecting that executable. Only `--no-sandbox`, `--disable-dev-shm-usage`, `--use-gl=angle`, and `--use-angle=swiftshader` were passed; web security remained enabled. Preview and Playwright ran in the same command's network namespace. An initial separate-process connection-refused attempt and a subsequently interrupted run using the browser package's incompatible single-process defaults are environment failures, not product evidence or passes.

Logs are supplementary scratch artifacts at `/workspace/scratch/c35bd99709d5/browser-evidence/`: `baseline-regressions-runtime.log`, `pharmacy-lifecycle-trace.log`, `pharmacy-leave-final.log`, `repaired-build.log`, `repaired-web-types.log`, and `leave-component-baseline.log`. The tests, their reproduction command, root cause, and results above are committed so continuation does not depend on those files surviving.

Tested source SHA-256:

- `frontend_web/src/pages/dashboard/sidebar/PharmacyPage.tsx`: `daeffb463cb6f5825d01e29e2080f1d372b623646b77e92972215bc37602c5ac`
- `frontend_web/e2e/frontend-breadth.spec.mjs`: `589be791d45579d0f8c216bc946d24c75535dd4edf611e3d969c8751198d0f16`

The Windows chat gate remains unchanged. Commit `a2ab4d74` and `CI_CONTINUATION_20261130.md` identify intentional notification/safety controls and breakpoint changes; reference/candidate/difference inspection and the separate approved-baseline process remain required.
