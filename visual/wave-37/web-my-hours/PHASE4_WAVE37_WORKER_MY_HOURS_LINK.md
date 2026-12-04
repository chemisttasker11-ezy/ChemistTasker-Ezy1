# Wave 37 Web: recover the worker's linked timesheet without reloading My Hours

Exact candidate `db8b7ddcc8f917aad5ad1cc2b31897699bfe36b7` (tree `dc4b7728cbbcb29410fdb85aa2c6f1fd5d8ae266`), exact baseline `f47cdaa51454f6ef2bf51bff047399c31c854976`. See [source record](source.txt). Route `/dashboard/my-hours?timesheet=81`, on the authenticated worker side, not manager attendance review. Evidence is local production Vite and Chromium with synthetic worker/time/amounts; no live calls, hosted gates, native, staging or release acceptance.

## What the failure meant
The first page of the worker's history returned 50 valid records. The correction link pointed to an older authorized record absent from that page. The exact check returned transient 503, so the worker saw an error that could only be dismissed. “Load earlier timesheets” was a normal pagination action and did not retry the older link.

The link now offers one **Retry timesheet link** action on a temporary failure. It repeats only the same valid ID on the authenticated employee's own history GET and keeps the list, cursor, amount/status cards and any normal navigation intact. A successful authorized response with the exact ID opens the existing worker-mode detail; truly absent, malformed or denied links don't offer Retry or request details. Successful worker reads stay `own_only=1`; no manager data or operations are added. In-flight duplicate keystrokes and late, superseded URL/account/session responses or retained buttons won't open the wrong detail or re-check a terminal link.

A keyboard retry keeps focus in the same named section while checking. Enter opens the existing detail once it is authorized. Closing the drawer returns focus to the same section, with **Review linked timesheet** as the next focusable action for the verified record. Reopening reads only existing worker detail/correction information; it does not reload the list or repeat the initial authority lookup. Initial successful opens remain unchanged. The new focus ring is the established violet accent, not an animated tint.

## Matched visual evidence
| Width/theme | Before, no same-link action | After, same-link action | Real keyboard focused |
| --- | --- | --- | --- |
| 390 light | [Before](screens/before-390-light-transient-blocked.png) | [After](screens/after-390-light-failed.png) | [Focused](screens/after-390-light-retry-keyboard.png) |
| 390 dark | [Before](screens/before-390-dark-transient-blocked.png) | [After](screens/after-390-dark-failed.png) | [Focused](screens/after-390-dark-retry-keyboard.png) |
| 1440 light | [Before](screens/before-1440-light-transient-blocked.png) | [After](screens/after-1440-light-failed.png) | [Focused](screens/after-1440-light-retry-keyboard.png) |
| 1440 dark | [Before](screens/before-1440-dark-transient-blocked.png) | [After](screens/after-1440-dark-failed.png) | [Focused](screens/after-1440-dark-retry-keyboard.png) |

Also retained: checking/focused region, recovered actual detail, keyboard return to the list, original healthy open, true absence and 403. Compare [390 dark baseline healthy](screens/before-390-dark-loaded-settled.png) and [390 dark candidate healthy](screens/after-390-dark-loaded.png). Original **17–23 Nov 2025** / Harbour View Pharmacy / Version 3 / 7 h 30 min rostered, 6 h 45 min worked/reviewed are unchanged. All eight settled healthy/true-unavailable pairs show [zero pixels different beyond 1% raster tolerance](healthy-visual-controls.txt). Product chrome, brand, typography and underlying cards stay intact. No global screenshot references were overwritten.

[Actual painted focus and label evidence](painted-contrast.json) resamples the displayed colors using [the included sampler](sample-link-focus.py). This measures the 44px Retry control, actual brand outlines and contrast against their photographed background at all four tested widths/themes, including the named section while waiting. Retry text measured **11.057:1 light / 15.339:1 dark**; the Retry ring measured **5.317–9.826:1**, the pending section ring **8.655–10.545:1**. Applied repo design-system focus/state guidance, Impeccable hardening/craft-floor (truthful independent states, visible focus, ensure measured output), and Senior Package Testing (exact synthetic route with actual before/after and source-checked evidence).

## Verification
- 16/16 exact candidate Chromium cases at 390/1440 in light/dark. Four double-503→same-ID recovery flows, plus original healthy own link, current-account absent and 403 at all four viewport/theme combinations. Recovery proof tracks one first list GET, three identical scoped link GETs (initial and two explicit user actions), then exactly own-only selected detail and its read-only correction list. No cursor/manager/write calls, no JS errors, unexpected external calls or overflow.
- 8 scoped axe scans, zero violations (normal/focused transient at all four combinations). Actual keyboard, focus and final detail/history return were manually inspected. No full accessibility or assistive-technology certification asserted.
- 8/8 mounted My Hours tests: stale response/handler on A→B→A, account and session; malformed/foreign ID; single request despite duplicate actions; true empty/403; preserved pagination/first-list recovery. Full production Vite build and Vite application TypeScript passed.
- Previous independent exact baseline has twelve original cases including an explicit same-URL reload as a positive control only (not a recovery affordance). Baseline evidence is synthetic. Independent review of the candidate is separate.

## Replay
Build exact checkouts with existing Shared Core and Vite deps and `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w37-my-hours-after` from `frontend_web`. Serve each Vite build locally; the API host is intercepted and never needs a backend. Copy `playwright.local.mjs` into candidate `frontend_web/e2e`, then:

```bash
CT_MY_HOURS_PORT=46886 CT_MY_HOURS_SCREENSHOTS=1 CT_MY_HOURS_RESULTS=/tmp/w37-one \
  CT_MY_HOURS_AXE_FILE=/absolute/path/to/axe-core/axe.min.js \
  node node_modules/@playwright/test/cli.js test --config playwright.local.mjs --grep 'retries only.*390px dark'
```

Repeat for both widths/themes, plus the “owned control,” “missing control” and “403 control.” If using the restricted binary via `CT_CHROMIUM`, use one test per process. The included `baseline-probe.mjs` and its report prove the old source only. Recalculate contrast with `python3 sample-link-focus.py screens`.
