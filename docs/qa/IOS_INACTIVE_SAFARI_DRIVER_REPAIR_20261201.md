# iOS inactive Safari driver repair — 1 December 2026

## Observed failure and evidence identity

This is a bounded test-driver repair for an observed installed iOS failure. It does not certify a successful installed rerun.

| Evidence | Identity / result |
| --- | --- |
| Candidate source | `637a4c6ceaafce84d9c85e3313571ea998b0059c` |
| Native run | `46577949334` |
| iOS job | `142405066797`, failed in the original smoke journey |
| Diagnostic artifact | `15455113557`, `native-ios-diagnostics`, 18,377,492 bytes |
| Verified artifact SHA-256 | `d70b04df836dd497639d2909f28fa179b4a1eb3057994cbfe5654065142ea637` |
| Installed Maestro | Official `2.13.0`, recorded in `tmp/maestro-version-ios.txt` |

The backend accepted the actual login with HTTP 200 at 05:23:53 UTC. Both the error screenshot and the corresponding accessibility hierarchy contain the exact expected title, `Use device authentication for this account?`, with the `Not now` and `Enable` controls. The title selector was correct.

At 05:24:02.351, the driver reported only `com.chemisttasker.app` in `XCUIApplication.activeAppsInfo()`. It then attempted a snapshot of `com.apple.SafariViewService`, taking **69.020 seconds** and ending in `kAXErrorServerNotFound`. The original assertion's 30-second budget expired during that call. The OS log identifies this Safari instance as `SFPasswordSavingRemoteViewController`; its hosted scene had been destroyed and the service became suspended/not visible. The earlier isolated bootstrap cleanup had succeeded. A new service had been created during sign-in.

The relevant retained files are the `common-c-dispute/logs/device-xctest.log`, `common-c-dispute/screenshots/step-019-assertCondition-^Use_device_authenticati.png`, its matching `screen-hierarchy` JSON, `tmp/chemisttasker-ios.log`, and `tmp/ios-bootstrap-browser.jsonl` within the verified artifact. The invoice share, GPS and profile-QR journeys were not reached; this run provides no installed proof for them.

Upstream [issue 3767](https://github.com/mobile-dev-inc/Maestro/issues/3767) describes the same inactive Safari snapshot failure after login. [PR 3773](https://github.com/mobile-dev-inc/Maestro/pull/3773), already included in 2.13.0, prevents the older failing `webViews.count` query from terminating the XCTest server, but it does not prevent this inactive-service snapshot delay. The inspected upstream `main` handler was byte-identical to the 2.13.0 handler at the time of investigation.

## Exact correction

`prepare_ios_maestro_driver.py` obtains the complete driver source from the immutable upstream commit corresponding to 2.13.0 and checks the archive and handler hashes before making one guarded replacement. It adds a SafariViewService membership check using the same `XCUIApplication.activeAppsInfo()` API already used by upstream `RunningApp.swift`.

The original foreground-or-background state predicate remains byte-identical and follows the new membership guard. A service absent from active accessibility applications is not queried. A visible hosted service may still use the original background-state path. The app snapshot, status bar, other hosted extensions, depth handling, WebView detection and error handling remain unchanged. This narrower check avoids assuming that every visible hosted service necessarily reports foreground state; Apple documents state updates as asynchronous in its [XCUIApplication.state documentation](https://developer.apple.com/documentation/xcuiautomation/xcuiapplication/state-swift.property).

The source-built simulator apps replace only the `driver-iPhoneSimulator/` resources inside the installed Maestro JAR. The script backs up the original JAR and verifies that every non-simulator entry remains byte-identical. It refuses checksum drift, ambiguous installed JARs, duplicate JAR entries, unsafe source archive paths/links and a reused evidence directory. The CLI remains at the official version and all physical-device resources remain unchanged.

| Pinned input / output | Value |
| --- | --- |
| Upstream commit | `81492bbb1f57d4aa4745d4b985a422f2c738e211` |
| Upstream archive bytes | `50110729` |
| Upstream archive SHA-256 | `c1553705c12c88aff0c1750af9c5c389d7509ed0d1e3f1725ed1911b0c0089c5` |
| Original handler SHA-256 | `a76c72181f41ffe5746e1745e1641735ba7cdeb302049e7cfe221494da7d1723` |
| Patched handler SHA-256 | `a7c0b721be307b633cd89ce76f34757ac28acd729f44afc3fddb5591aa5b7ff5` |
| Upstream source files extracted | 216 |
| Changed upstream files | Only `maestro-driver-iosUITests/Routes/Handlers/ViewHierarchyHandler.swift` |

The CI receipt records the archive/source pins, original and rebuilt JAR hashes, simulator app-package hashes and number of preserved non-simulator entries. Build logs and this receipt are included in the existing iOS diagnostic artifact.

## Required positive and negative installed control

Before the original app smoke journey, the workflow builds and installs a separate small UIKit app with a different bundle ID. It opens a real `SFSafariViewController` displaying a static page served only on the runner's loopback address. It does not link ChemistTasker or access accounts, APIs, app data or production services.

The mandatory Maestro control must observe the browser heading and pending result, tap an actual web button, observe the changed DOM result, dismiss the browser through its standard `Done` control, then observe the native return state and absence of the browser content. Its 30-second checks have no optional branches or failure suppression. The fixture is stopped and uninstalled after success. The loopback server's exact child PID is cleaned up by a trap.

This control is required because the original product journeys alone do not establish that the patched driver still inspects visible hosted Safari web content. If the active-app predicate excludes such content on the actual simulator, the control will fail before any product journey is reported as passed. Its screenshots and driver logs are retained alongside the original diagnostics.

## Local verification and limits

- New archive/JAR/source/control-order checks: **7 passed**, zero skips.
- Existing native acceptance configuration checks: **36 passed**, zero skips.
- Existing iOS bootstrap-browser checks: **9 passed**, zero skips.
- Existing isolated link-consent checks: **7 passed**, zero skips.
- The actual immutable upstream archive was downloaded and hash-verified; all 216 extracted source files were compared with the archive. Only the intended handler differs, with the patched hash above.
- All three existing inline Maestro documents were compared byte-for-byte with source `637a4c6c` and remained unchanged. Every previously tracked `.maestro` flow also remained unchanged. No original selector, timeout, assertion, permission, retry policy or app code was changed.
- `git diff --check` passed.

This Linux workspace cannot compile or execute the Swift/iOS driver. The rebuilt driver, UIKit control, browser interaction and original journeys therefore remain **pending actual macOS CI**. The earlier failure artifact remains a failure; the screenshot showing the prompt is root-cause evidence, not a substitute passing assertion. No installed GPS, QR, share-sheet or payment proof is inferred from these local controls.
