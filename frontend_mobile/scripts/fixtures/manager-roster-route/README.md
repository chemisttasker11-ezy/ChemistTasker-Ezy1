# Expo manager roster entry checks

From the repository root, after normal frontend dependency installation and Shared Core build, run
`node frontend_mobile/scripts/fixtures/manager-roster-route/check.mjs`. Set `CT_CHROMIUM_PATH` to the local Playwright-compatible Chromium and `CT_MANAGER_ROSTER_EVIDENCE` for PNGs. Vite fixture listens on loopback only, port 4466 by default; override via `CT_MANAGER_ROSTER_FIXTURE_PORT`. When using shared-worktree dependencies, give Vite their parent directory with `CT_MANAGER_ROSTER_FIXTURE_WORKSPACE`. The `--baseline` characterization is intended for the unchanged product source with the fixture copied in.

Mounts Expo's actual manager roster and operations entries in branded React Native Web. It substitutes native route infrastructure, native date widgets, and a synthetic authenticated Sydney manager with a selected pharmacy. The route component, view state and Core adapter are real. The fixture refuses writes/non-scope reads and browser routes outside loopback. The two screens prove distinct real-empty, not-confirmed retry and denied access, a local-destination proof for the no-pharmacy case, plus planner-to-existing-operations route navigation. Healthy data/time results are compared across baseline and candidate; this is not proof of native date-picker interaction, roster mutation, authorization against a deployed server, offline or installed acceptance.

Run with `--publication` for individual prepared-cover republish recovery. Each candidate profile allows exactly one in-memory republish request from the synthetic signed-in manager and drops its response. Every subsequent request must read the same pharmacy and week. The profiles check a wrong-pharmacy response followed by a confirmed publication (320px with enlarged text and 390px), confirmed unpublished with the original notification choice (390px), and a 403 with the dashboard destination instead of roster data/actions (390px). `--publication --baseline` on the original product source reproduces the unsafe repeat button. No request reaches a roster server and no notification is sent.

## Manager audit and acknowledgements

Run `node frontend_mobile/scripts/fixtures/manager-roster-route/check-inspection.mjs` for the two actual read-only manager routes, or select one with `CT_MANAGER_ROSTER_INSPECTION_CASE`. The scenarios check direct audit reads, pending versus confirmed empty, wrong or unavailable data, keyboard recovery, actual roster/dashboard destinations and a held response across selection. The fixture checks reads only and blocks all external traffic. These base scenarios use older, compatible API responses without timezone metadata; the dedicated suite below asserts pharmacy-local timestamps.

## Pharmacy-local report timestamps

Run `node frontend_mobile/scripts/fixtures/manager-roster-route/check-inspection-time.mjs` (use the same environment variables as the inspection suite) to exercise the optional pharmacy timezone on the actual report wrappers. It compares a Los Angeles browser against NSW and Queensland across autumn's repeated hour, spring's clock jump and summer midnight; missing/invalid zones and offset-less timestamps keep rows and counts but make the time explicitly unavailable. A held previous-site response cannot restore the old rows or time after selecting a second pharmacy. The fixture uses synthetic authorised reads only and does not establish installed/native acceptance.

## Connected J06 cover reads

Build Shared Core from the checkout, then run `node frontend_mobile/scripts/fixtures/manager-roster-route/check-cover.mjs` with the same browser settings. This mounts the actual manager planner → Swap & cover approvals and worker Team cover screens. The worker entry exercises the real workforce notification route adapter with a synthetic invitation (not the whole inbox), then reads the matching request's own terms. Both roles use the same synthetic pharmacy and occurrence. The tests distinguish confirmed empty, 503, malformed and denied responses; require safe keyboard recovery and exact same-pharmacy reads; and forbid mutations and external requests. The manager's denied-dashboard route is verified as a destination only; the worker's fallback mounts the real My Roster screen. No native acceptance or live authorization is implied.

## Validate and Publish entry preflight

Build Shared Core from the checkout, then run `node frontend_mobile/scripts/fixtures/manager-roster-route/check-preflight.mjs` with the same browser settings. The actual planner opens Validate and Publish for the same explicitly viewed pharmacy and selected Monday, even when the normal workspace is a different pharmacy. The date picker seam supplies one fixed local Monday. The actual screens distinguish a confirmed draft or uninitialised period from an unavailable, wrong-week or denied response, and expose only the right retry or contextual exit. All transport is authenticated synthetic GET. The test does not activate Validate/Review, Publish or Unpublish, check real credentials, or establish installed-device acceptance. Reselecting the week after fixture back does not represent the behaviour of the native navigation stack.

## By Staff and Templates entry recovery

Use the same preflight fixture with `CT_MANAGER_ROSTER_PREFLIGHT_CASE=staffing`. It mounts the actual planner, By Staff and Templates screens, follows the selected pharmacy and Monday, and distinguishes temporary or malformed reads from genuine empty and denied results. The calendar seam changes the selected staff week; it does not claim native date-picker acceptance. All requests are synthetic GET; no template is saved/applied and no roster is edited.

## Copy week and Shift editor entry

Set `CT_MANAGER_ROSTER_PREFLIGHT_CASE=tools` with the same fixture. The four profiles use the actual planner and both tool screens to check selected pharmacy/week links, same-scope read recovery, confirmed missing source, denied access, and the current workspace/current Monday fallback for a direct editor entry. The fixture permits only the required authorized synthetic GETs. No controls trigger a copy, initialization, edit, creation or other change, and no native acceptance is implied.

For the linked weekly manager calendar, run:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/manager-roster-route/check-calendar.mjs
```

The real planner and calendar preserve the selected pharmacy and week at 320 px / 140% text. The test retries a 503 and rejects a wrong-pharmacy response without showing a fake empty state, then verifies the assignment and pharmacy-local wall time under a different browser timezone. It also checks a genuinely empty later week, an invalid week with no roster read, and a 403 with a dashboard destination pointer. Only the native date widget and navigator chrome are seamed. All reads are synthetic GETs; no roster edits or device tests.
