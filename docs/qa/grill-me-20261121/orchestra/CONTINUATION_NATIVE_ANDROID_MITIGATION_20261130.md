# Android renderer mitigation — 30 November 2026

## Observed failure and source

The published candidate `e7eb89ebb5aaca140472bd6ac6256ff7463be7c3` built its Android release APK successfully in [native run 46396762165](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46396762165/job/141772641809). Login, pharmacy selection across restart and Pharmacist persona persistence passed. Opening `frontendmobile://admin/shifts` then left an empty app frame. At 10:32:51 UTC the native log reported missing Fabric view state for tag 64, followed by `Unable to find parentView for tag 64` and ReactHost teardown. The existing 30-second Shift Centre assertion failed correctly.

The retained screenshot, UI hierarchy and native log establish an actual renderer failure. Independent route and capability-guard review found no concrete JavaScript routing defect. The available null native tag does not identify a specific app component, so it does not justify changing arbitrary view wrappers.

## Primary upstream evidence

- [React Native issue 60018](https://github.com/react/react-native/issues/60018) reports the same error sequence on Android release builds of the pinned React Native 0.88.1. Its reproducer connects the failure to view preallocation racing a mount/flatten transition; the reporter observes that disabling view preallocation eliminates the crash.
- [Merged React Native fix 60019](https://github.com/react/react-native/pull/60019), merge commit `2b60e6335b5f1070b819e65742240167d1fa0485`, prevents a committed view family from being preallocated later. React Native 0.88.1 lacks the queue-family and mounted-family getter used by that change, so its main-branch hunk alone is not a valid backport.
- [Pinned Fabric binding](https://github.com/react/react-native/blob/v0.88.1/packages/react-native/ReactAndroid/src/main/jni/react/fabric/FabricUIManagerBinding.cpp) checks `disableViewPreallocationAndroid()` before queueing preallocation. The normal Fabric mount path remains active when that optimization is disabled.
- [Pinned stable Android provider](https://github.com/react/react-native/blob/v0.88.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/internal/featureflags/ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android.kt) inherits the New Architecture defaults. The normal application entry point selects this provider once during startup.
- The installed `expo-build-properties` 58.0.12 implementation, tag commit `004bfc41cfd82784da23450101015717c5da74e6`, substitutes the ReactAndroid and Hermes projects through `includeBuild(expoAutolinking.reactNative)` when Android `buildReactNativeFromSource` is enabled.

The match supports this mitigation, but source similarity alone does not prove the app is fixed. The installed-app acceptance below is required.

## Change and scope

The version-scoped `frontend_mobile/patches/react-native+0.88.1.patch` overrides only `disableViewPreallocationAndroid()` in the stable Android provider. The existing `patch-package --error-on-fail` installation applies it. Android now enables the supported Expo build-from-source setting so the changed Kotlin provider is compiled into the delivered runtime; changing the package source while retaining the prebuilt AAR would not implement the mitigation.

All inherited New Architecture/Fabric defaults remain in force. Startup still uses its original one-time provider selection. There is no second override, dangerous feature-flag reset, swallowed mount exception, navigation delay or altered screen assertion. The patch does not touch React Native C++ or iOS code. The iOS build configuration and workflow remain unchanged.

Disabling preallocation trades that Android optimization for renderer stability. Source compilation also adds cold-build time and resource use. The existing x86_64 acceptance ABI, worker/memory limits and 80-minute job limit remain unchanged; the hosted build must establish feasibility. Remove this version-specific mitigation when a compatible released upstream fix has been verified with the same native journeys.

## Acceptance and observation

The Android acceptance build adds a read-only log immediately after the generated Kotlin `loadReactNative(this)` call. Preparation first checks that the actual installed React Native package is exactly 0.88.1. It fails if the startup call is missing or ambiguous, or if an observer is already present. The observer reads the active JNI-backed flag; it never changes the provider or its state.

The emulator log is cleared immediately before the original Maestro journey. A separate bounded step requires the observed value to be true, including after a failed journey whenever the emulator was successfully installed. A true flag does not turn a failed journey into a pass. Both the dedicated flag log and the full native log are retained on failure.

The existing login, pharmacy/persona restart, Shift Centre and attendance deep links, camera, invoice editing/email and system-share checks remain unchanged. The supplemental Python cases exercise observer placement and rejection, absent/false/mixed runtime values, and the required source-build/version configuration.

## Verification state when prepared

The local executor became unavailable after candidate e7eb89eb was fully published and all 51 worktrees were clean. This correction was prepared from exact GitHub source, with independent review of the pinned React Native and Expo implementations. The patch hunk was checked against the exact upstream provider source.

Local Python execution, package installation, Android native compilation, effective installed-app flag observation and the complete native journey have **not** passed merely because this source is committed. They must be recorded from the actual hosted run on the resulting commit. Current-head cumulative acceptance remains required. The source will be reconciled with the local checkout when an executor is available.

The PR remains draft and unmerged. Package C and the recorded business/provider/physical-device/production boundaries remain unchanged.
