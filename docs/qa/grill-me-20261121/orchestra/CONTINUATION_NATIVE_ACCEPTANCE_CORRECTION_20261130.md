# Native acceptance correction — 30 November 2026

## Published source and observed failures

The accepted non-native evidence belongs to candidate `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3`, tree `de17abc6aa8224d2f8e0aaab04b9e83ae30041e2`. All eleven non-native workflows completed successfully. The native workflow [46396762165](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46396762165) failed both runtime jobs after both release builds passed. These failures are retained; the next source still requires its own complete hosted acceptance.

Android failed after the actual login, persisted pharmacy selection and persona checks, when opening the admin Shift Centre deep link. The native Fabric preallocation failure and the version-scoped correction are recorded in [CONTINUATION_NATIVE_ANDROID_MITIGATION_20261130.md](CONTINUATION_NATIVE_ANDROID_MITIGATION_20261130.md). That correction is the preceding commit `a8cbd652b37c9018dcda9285cc7f59e0f5e14105`. It preserves the normal architecture and requires an observation of the effective native flag plus the complete existing journey.

## Exact iOS diagnosis

iOS job [141772642341](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46396762165/job/141772642341) compiled successfully in 59 minutes 29 seconds and saved its compile cache. Its consent bootstrap initially hit the already documented driver-start timeout; the existing bounded second attempt passed. The terminal failure occurred later in the full journey: successful login, an optional uppercase `Not Now` warning, a completed lowercase `Not now` tap, then the unchanged 30-second `Switch workspace. Current: Pharmacist` assertion failed after 32.294 seconds. Later pharmacy, restart, camera, invoice and system-share work was not reached.

The saved screenshot establishes the screen state: the Pharmacist dashboard and expected workspace pill were rendered, while Apple's **Save Password?** sheet remained above them. Its visible buttons were **Not Now** and **Save**. The failed accessibility hierarchy contained only the app container and system status bar. The earlier step-015 hierarchy did expose the password-save sheet. Successful dashboard HTTP responses alone could not establish this; the screenshot and both hierarchies were needed. The app's lowercase biometric prompt and the system's uppercase password-save prompt are separate dialogs.

The exact saved artifact was read through an isolated, read-only diagnostic workflow, without rerunning the app or changing the product branch:

- Native source run: `46396762165`; artifact: `15374093354`.
- Archive SHA-256, independently computed by the first-party download action: `37d7de6e6cb530ffa6f2291d0d704387feeabfbd86ea819af428d755d2c7c931`.
- [Complete screen readback](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46413783769/job/141831167071), diagnostic commit `9cb2092d6eeb2b28e1eea6dda521b295922288b0`.
- Failed PNG: `step-017-assertCondition-Switch_workspace._Curren.png`, 738,841 bytes; SHA-256 `5da1c94a6aa29f97e69db28dabf03d796d834964ad672f542c56bb1ebbdf142a`.
- All 121 base64 chunks were reconstructed with matching byte length and viewed. The screenshot proves a visible system sheet over the rendered dashboard, not an empty application.
- Exact pre/post hierarchies were 38,169 and 8,392 bytes. The compact readback emitted both in full.

The diagnostic branch is separate from this product candidate. Its reader treats the fixed artifact members as data, uses read-only Actions permission and bounded file/output sizes, and executes no artifact content.

## Simulator-only correction

[Maestro issue 3277](https://github.com/mobile-dev-inc/Maestro/issues/3277) reports the same inaccessible password-save prompt, including iPhone 17 Pro on iOS 26.5. Its maintainer recommends disabling the simulator's password manager while that driver issue is unresolved. This supports an acceptance-environment correction, not a product navigation change or a relaxed workspace assertion.

The workflow sets only `com.apple.WebUI / AutoFillPasswords` to integer zero inside the selected disposable simulator before the first application launch. It then reads that same key from that same simulator, retains the actual value and UDID in `/tmp/ios-simulator-preferences.txt`, and fails before Maestro unless the value is exactly `0`. The step has a one-minute bound.

This is the existing primary Appium implementation, pinned for review:

- [setAutoFillPasswords and runtime updateSettings](https://github.com/appium/appium-ios-simulator/blob/7f0e5d4535fdab30351cda5eef363c76118357b9/lib/extensions/settings.ts): `Number(false)` in the `com.apple.WebUI` domain.
- [Exact numeric defaults serialization](https://github.com/appium/appium-ios-simulator/blob/7f0e5d4535fdab30351cda5eef363c76118357b9/lib/utils/defaults.ts): `<integer>0</integer>`.
- [Selected-simulator guest process and failure propagation](https://github.com/appium/appium-ios-simulator/blob/7f0e5d4535fdab30351cda5eef363c76118357b9/lib/native/spawn.ts).

The application retains its password field autofill declarations, biometric enrollment, Keychain session storage and normal routing. The original Maestro flows, all business assertions and their timeouts remain byte-identical. This does not test Apple's password-manager interaction; that remains part of installed-device verification. No host-wide setting, physical device, simulator keychain reset or hidden-background selector mode is introduced.

## Build and cache evidence

The verbose iOS release compiler output is retained in `/tmp/native-ios-build.log`. The console receives its last 40 lines on success or last 120 lines on failure. The failure branch captures and exits with the original `xcodebuild` status; none of its arguments or native build assertions change. The full file is uploaded in the existing always-run diagnostics step.

The workflow also captures the restore action's actual `cache-primary-key`, `cache-matched-key` and `cache-hit` outputs in `/tmp/ios-ccache-restore.txt`, plus actual `ccache --show-stats` output in `/tmp/ios-ccache-stats.txt`. The outputs were verified against the [existing pinned cache action](https://github.com/actions/cache/blob/0400d5f644dc74513175e3cd8d07132dd4860809/restore/action.yml). Missing or partial matches remain visible as returned; no cache hit or performance improvement is assumed. Existing cache keys, restore policy, build-success cache save, toolchain and job limits are retained.

## Android source-build dependency follow-up

On published `7872e84ac36740ce80b866b480738a661ff708b1`, [Android job 141834469210](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46414752476/job/141834469210) installed the exact RN 0.88.1 patch successfully and added the read-only startup observer. The new source build then failed before any emulator/runtime proof. Both `downloadHermes` and `unzipHermes` completed, but `configureBuildForHermes` found no `CMakeLists.txt` at the expected `sdks/hermes` root. Gradle exited unsuccessfully after 5 minutes 45 seconds.

This exactly matches [React Native issue 59587](https://github.com/react/react-native/issues/59587): the Hermes repository moved from `facebook/hermes` to `meta/hermes`, changing the archive's enclosing directory, while RN 0.88.1 only stripped the old owner-specific prefix. The source is present, but its extraction root is wrong.

The existing version-scoped RN patch now also includes the exact merged [upstream fix 59589](https://github.com/react/react-native/pull/59589), commit `f6a5042c8445c29d169a8b0a641fdd5e47794ecd`: use the canonical repository URL, strip the archive's single top-level directory independently of its owner, and omit empty directories. Both hunk bodies and their line counts were checked against the exact v0.88.1 file; only their header line numbers are adjusted by one line for that release. The original preallocation mitigation is byte-preserved.

The RN and Hermes versions, engine, architecture, JSI and CMake settings remain pinned. RN still selects `hermes-v260318099.0.5`; no dependency upgrade or alternate composite-build substitution is introduced. The complete source build, effective native flag and unchanged device journey remain required. Android will first be verified through the existing reusable acceptance workflow on an isolated branch, with an explicit immutable tested SHA, while the already-running iOS compile is preserved.

## iOS runner follow-up after the actual 7872 result

On `7872e84ac36740ce80b866b480738a661ff708b1`, [iOS job 141834469608](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46414752476/job/141834469608) successfully built and installed the arm64 Release app, including its embedded JavaScript, valid ad-hoc signature and embedded Keychain entitlement. The prebuild/compile step ran from 12:08:51 to 13:28:24 UTC, **79 minutes 33 seconds**. Cache save completed at 13:28:30. The following preference setup failed at 13:28:34 with **exit 134**; Maestro and the system-share test never ran. This was a setup failure, not a timeout or an observed application-journey failure.

The downloaded [artifact 15382777452](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46414752476/artifacts/15382777452) is 4,994,910 bytes; its independently checked SHA-256 is `2198eea55e832d248e6d446aa026aa15e112588369e4bd02d932d79f4871700f`. It retains the full compiler log and cache receipts. All eleven non-native workflows also passed on this source; their exact results remain in PR #280.

### Guest executable and early setup

The failing direct `simctl spawn` command launched host `/usr/bin/defaults`. Its dynamic loader requested macOS `Foundation.framework/Versions/C/Foundation` inside the iOS 26.4 runtime and aborted. The pinned Appium [native spawn helper](https://github.com/appium/appium-ios-simulator/blob/7f0e5d4535fdab30351cda5eef363c76118357b9/lib/native/spawn.ts) documents that its absolute paths are rebased and confined to the simulator runtime by its adapter. Copying that absolute path to raw `simctl` omitted this behavior.

Both raw commands now use bare `defaults`, matching Appium's [direct-CLI predecessor](https://github.com/appium/appium-ios-simulator/blob/f104016afea238b138054d7c9b868dfbec77be72/lib/extensions/settings.ts). The selected UUID, `com.apple.WebUI` key, integer-zero serialization, one-minute setup bound and exact `0` readback remain in place. The same existing simulator selection and boot commands now run before the native build, followed immediately by the guarded preference step. The selected UUID is exported once and reused for compilation, installation, Maestro and XCTest. A setup failure is therefore reported before the long app compilation.

### Compiler-cache process environment

The successful cache actions restored only **16,793 bytes** and saved **17,739 bytes**. The statistics file contained no compile-call, hit or miss counters. The full compiler log nevertheless records 2,333 calls through RN's compiler wrappers. Its 59 visible `CCACHE_BINARY` exports belong to phase scripts and do not establish the compiler processes' environment.

RN's exact [compiler wrapper](https://github.com/react/react-native/blob/v0.88.1/packages/react-native/scripts/xcode/ccache-clang.sh) executes `exec $CCACHE_BINARY clang "$@"`; an empty binary variable silently selects Clang directly. The [upstream Swift Build environment path](https://github.com/swiftlang/swift-build/blob/d417bbcdd46bcd5afb99cc810b3d769d3e7f922f/Sources/SWBBuildSystem/BuildOperation.swift) and [llbuild inheritance](https://github.com/swiftlang/swift-llbuild/blob/73e0facdedfd63542380d89dd5bc7e0179557f45/lib/Basic/LaneBasedExecutionQueue.cpp) support explicitly exporting the installed binary from the calling process. The compile shell now resolves, checks and exports `CCACHE_BINARY`, and retains its value with the existing `CCACHE_DIR` in `/tmp/ios-ccache-environment.txt`. Cache keys, directory, size policy, compiler wrappers and source-build settings are retained.

This is a source-supported correction; public Swift Build code is not claimed to be byte-identical to Xcode's bundled engine. The previous data does not directly record the compiler's resolved environment. Actual cache activity must be demonstrated by the next hosted compilation. A cold cache can have zero hits; no compiler-cache activity cannot be described as successful caching. No speed improvement is assumed.

### Overall job budget

The observed pre-test work consumed **85 minutes 23 seconds** of the old 90-minute job budget, leaving **4 minutes 37 seconds**, less than one existing 300-second driver-start allowance. The overall iOS job budget is now **120 minutes**, which leaves 34 minutes 37 seconds at that observed pre-test cost. This changes only the overall runner budget. The original driver, initial/action waits and 90-second XCTest allowance remain unchanged; the failed preference setup is not relabeled as a budget failure.

## Validation and source limits

The initial native corrections and Hermes backport were prepared from immutable published source while the local executor was unavailable. After restoration, a clean direct checkout confirmed the exact published source. Concurrent publication advanced the product through the verified Hermes correction and the guest-command/UUID guard commits to `d6aa90bb18f7f164b5e96a4db85203d80be6f9a6`. This follow-up continues from that exact head, preserving its explicit UUID rejection and four preference-boundary tests. Its 21 existing native-configuration checks passed; all 14 original embedded heredocs are byte-identical; YAML and literal iOS Bash steps parse; and `git diff --check` passed. These source checks do not establish simulator or compiler-cache runtime behavior. A bounded simulator/cache probe and the complete final published-head gates remain required. No rewritten local-equivalent mapping or future hosted pass is claimed.

Required new-source evidence remains: all registered configuration/behavior checks, patch-package installation, native source compilation, actual Android flag observation, actual iOS preference readback, and both complete device journeys including invoice and system share. Identical backend/shared/web trees and previous passes establish scope, not a substitute acceptance result for this new head.

Both product PRs remain draft and unmerged. Package C M8/M13/M16/M17 stays on hold. Existing owner policy decisions, live provider/payment/scanner checks, physical installed devices and operational production recovery remain separate release obligations. No production approval is implied.
