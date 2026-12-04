# Phase 1 iOS bootstrap observation repair — 2026-12-01

## Observed failure

The Package C head `d8c6bcda76de4ff9aabca0fa92aa9e2329abefd1` failed the installed iOS journey in [job 142363493292](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46565567834/job/142363493292). The failed assertion was the existing mandatory appearance check for `^Use device authentication for this account[?]$`, before the restart, calendar, engine, or PDF sharing journeys could finish.

[Artifact 15449888320](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46565567834/artifacts/15449888320) was downloaded and inspected, including its failure screenshot, accessibility hierarchy, Maestro command receipt, XCTest log, and application simulator log. The ZIP SHA-256 is `e3d30d2bc5ed351a35e7a13509e50c8a32bfba03e98cf472aa4fd2ae672e240f`, matching the job upload receipt.

The screenshot shows the enrollment alert over the authenticated worker dashboard. Its accessibility hierarchy includes the exact expected title and the `Not now` and `Enable` buttons. The application had successfully logged in; the server returned HTTP 200 and UIKit added the alert at 03:48:59 UTC.

The driver trace identifies the observation failure:

| UTC time | Evidence |
| --- | --- |
| 03:48:47.403 | Maestro begins the original 30,000 ms enrollment appearance assertion. |
| 03:48:57.793 | The iOS driver receives a view hierarchy request. |
| 03:48:58.200 | It begins a snapshot of `com.apple.SafariViewService`, although ChemistTasker is the foreground app. |
| 03:48:59.711 | UIKit presents the expected ChemistTasker enrollment alert. |
| 03:49:30.519 | The Safari snapshot fails with `Timed out while evaluating UI query` after 32.320 seconds. |
| 03:49:36.181 | Maestro reports the app assertion failed. Its subsequent failure hierarchy and screenshot show the expected alert. |

The installed pinned Maestro version was 2.13.0. Its [ViewHierarchyHandler at tag commit 81492bbb1f57d4aa4745d4b985a422f2c738e211](https://github.com/mobile-dev-inc/maestro/blob/81492bbb1f57d4aa4745d4b985a422f2c738e211/maestro-ios-xctest-runner/maestro-driver-iosUITests/Routes/Handlers/ViewHierarchyHandler.swift) attempts a SafariViewService snapshot on iOS 26+ when the service is either foreground or background. The snapshot occurs after collecting the foreground app hierarchy. This explains how a background browser snapshot can consume the assertion budget and leave its app snapshot stale, despite the desired alert appearing in time. URL-consent preparation had already used Safari before the account journey.

## Bounded correction

`frontend_mobile/scripts/stop_ios_bootstrap_browser.py` runs after both existing URL-consent sessions, before the native acceptance journey. It terminates only `com.apple.mobilesafari` and `com.apple.SafariViewService` on the exact selected simulator UDID. It uses the same `simctl terminate` boundary as the pinned Maestro [LocalSimulatorUtils](https://github.com/mobile-dev-inc/maestro/blob/81492bbb1f57d4aa4745d4b985a422f2c738e211/maestro-ios-driver/src/main/kotlin/util/LocalSimulatorUtils.kt).

The helper accepts success or the specific POSIX code 3 `found nothing to terminate` response. All other process failures stop preparation. It then reads that simulator's `launchctl list`, validates the listing, and waits up to ten seconds for the two browser processes to have no live PID. It records each command, result, and final observation in `/tmp/ios-bootstrap-browser.jsonl`, which CI uploads with the existing diagnostics. Malformed device aliases, unobservable process state, cleanup failures, still-running browser processes, and attempts to overwrite an earlier receipt fail closed.

The helper does not reset ChemistTasker, clear its data or keychain, change permissions, alter app enrollment, restart the simulator, change a product policy, or modify Maestro. Every original native assertion, selector, timeout, and action remains in the same order. The common/C phase runner still reconstructs the complete original command sequence exactly. There is no retry or suppression of a failed app assertion.

## Focused validation

The new process-boundary suite passes 9 tests: exact simulator and browser scope, a genuine already-stopped response, delayed termination, live processes that never stop, malformed listings, process failure/cancellation, invalid device aliases, receipt preservation, missing tools, and workflow placement/artifact retention.

Existing iOS phase reconstruction (11 tests), native acceptance configuration (36 tests), and Package C native configuration (15 tests) controls pass with this change. They retain the original mandatory appearance, explicit decline, disappearance, and destination observations for all enrollment transitions. A separate comparison also confirms the workflow's embedded Maestro documents and all repository Maestro flows remain unchanged from original d8. No test is skipped.

Independent review by the GPS lane found no blocking concern. That reviewer separately confirmed the exact simulator/process scope, fail-closed error handling, placement before account work, preservation of later Safari/PDF paths, and byte equality of the three original embedded flows. The reviewer ran three targeted scope/failure/wiring controls successfully; these overlap the nine tests above and are not additional distinct coverage.

These are Linux process-boundary and source checks. The simulator cleanup and subsequent installed iOS journey require execution in the new candidate's macOS CI run. The old d8 job remains failed; this report does not certify a repaired device journey. A browser service may be launched again by a later OS interaction, so the new trace and unchanged app assertions must establish the final runtime result.
