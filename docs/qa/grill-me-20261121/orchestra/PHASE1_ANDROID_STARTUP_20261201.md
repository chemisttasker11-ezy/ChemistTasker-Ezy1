# Phase 1 — Android startup deep-link repair

Date: 2026-12-01. Failure source: PR #281 head `d8c6bcda76de4ff9aabca0fa92aa9e2329abefd1`.

## Observed failure

[Native acceptance run 46565567834, Android job 142363492915](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46565567834/job/142363492915) failed its mandatory saved-posting recovery observation after a real process restart. [Diagnostic artifact 15448534708](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46565567834/artifacts/15448534708) was downloaded and its screenshot, UI hierarchy, device log and HTTP audit inspected.

The initial purchase flow completed all price/terms/explicit-consent observations, issued one create request with status 201, and showed the saved/unpaid message. After `stopApp`, `launchApp` with `clearState: false`, and the existing Post Shift deep link, the expected saved/unpaid message did not appear. The failed screenshot and hierarchy showed Admin home at Native Pharmacy A. There was no post-restart purchase GET in the backend audit. This was not evidence of a missing purchase receipt or an off-screen purchase panel: the posting route had not opened.

Device log ordering establishes the startup window:

| Device time | Observed event |
| --- | --- |
| 03:37:45.661 | Android launcher MAIN starts `com.chemisttasker.app/.MainActivity`. |
| 03:37:45.842 | Android delivers the VIEW deep link to the same activity (`LAUNCH_SINGLE_TASK`, result code 3). |
| 03:37:46.648 | React Native logs `Running "main"`. |

The deep link arrived approximately 0.8 seconds before JavaScript began. Earlier Package C native calendar permission/account and cancellation observations had completed before this failure.

## Cause and bounded correction

The installed Expo `ReactActivityDelegateWrapper.onNewIntent` returns without forwarding a new intent while `loadAppReady` is incomplete. The installed React Native `ReactActivity.onNewIntent` forwards to its delegate/superclass but does not retain the new Activity intent. React Native `IntentModule.getInitialURL` later reads `currentActivity.intent`. Expo Router's Android initial-link path uses that React Native method. Consequently, a link arriving between launcher start and runtime readiness can be lost, leaving the launcher intent and normal home navigation.

Android's [Activity API documentation](https://developer.android.com/reference/android/app/Activity#getIntent()) states that a new intent does not replace the value returned by `getIntent` unless the activity calls `setIntent`. This matches the dependency source and the observed native timeline.

The new `withAndroidIncomingIntent` config plugin generates a small Kotlin `MainActivity.onNewIntent` override that calls `setIntent(intent)` before forwarding to `super.onNewIntent(intent)`. The normal live event path remains in place. If it arrives before React/Expo is ready, the startup URL read can still find the actual incoming intent. The plugin is registered in `app.json`, runs only for Android's MainActivity mod, is idempotent, and refuses to overwrite an independently implemented handler or an unexpected non-Kotlin template.

No authentication, account authority, payment, purchase-recovery, foreground screen, owner policy or route permission rule is changed. No JavaScript navigation workaround or delay is added. All original Maestro commands, restart semantics, 30-second limits and saved-purchase observations remain byte-for-byte unchanged.

## Verification and limits

- `android-incoming-intent-plugin.test.cjs`: **2 passed, 0 failed, 0 skipped**. It extracts the real MainActivity from the installed Expo 58.0.23 template, runs the actual Expo config-mod read/write pipeline, verifies retention precedes forwarding, preserves the existing create/component/delegate methods, checks a second prebuild is unchanged, and refuses to overwrite a custom handler.
- `test_native_engine_config.py`: **6 passed**. The original required cold restart, purchase, immutable details, leave outcomes and their no-bypass controls are preserved.
- `test_native_acceptance_config.py`: **36 passed**. Existing native selector, runner, renderer-observation and toolchain contracts still hold.
- The Android acceptance workflow now runs the plugin checks after dependency installation and before native prebuild/compilation.
- `git diff --check`: passed.

These checks establish source generation and acceptance preservation. They do not establish an Android APK compile or installed-runtime pass in this workspace. A fresh native build and the unchanged failing restart assertion must pass on the joined candidate before this CI failure is reported resolved. The old run remains a failed baseline; it has not been relabeled or bypassed.
