# Native review — intermediate source 12237315

The Android gate passed. The iOS gate failed before credential entry, so native
acceptance of this source remains **failed**. This record does not transfer
either outcome to a later candidate.

Source: `122373156634b4ba0ec309bf20a4166eef00022a`; tree:
`8f92730f5f63d37a80501aabf275074606816727`.
[Workflow run 46502618955, attempt 1](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955).
The companion `native-review.json` retains job steps, exact source/environment,
command-record and screenshot hashes, artifact receipts and observed outcomes.

## Mandatory outcomes

| Gate | Android job 142144373206 | iOS job 142144372315 |
| --- | --- | --- |
| Exact source and configuration controls | Passed | Passed |
| Release build with embedded JavaScript | Passed | Passed |
| Installed common journey | Passed | Failed at initial email-focus observation |
| Mandatory iOS enrollment | Not the iOS gate | Not reached |
| C dispute, decline, account/calendar scope and unchanged finance | Passed | Not reached |
| Invoice revisions, PDF and captured delivery | Passed | Not reached |
| Android retained runtime mitigation | Passed | Not applicable |
| Actual iOS system-share XCTest | Not applicable | Skipped after journey failure; runner build alone passed |

These jobs use disposable hosted emulators/simulators and hermetic synthetic
backend fixtures. They do not establish physical-device, staging or real-provider
acceptance.

## Android runtime evidence

[Android job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955/job/142144373206)
completed successfully at `2026-11-30T20:46:03Z`. The environment was
`ubuntu-26.04`, image `20261122.9.1`, Android API 35 Google APIs x86_64 emulator,
and Maestro 2.11.0.

The actual job output contains:

```text
20:44:10.7315361Z NATIVE_PACKAGE_C_DISPUTE_DECLINE_SCOPE_NO_FINANCE=PASS
20:45:53.6937665Z NATIVE_INVOICE_REVISIONS_PDF_CAPTURED_DELIVERY=PASS
20:45:54.2153481Z ANDROID_PREALLOCATION_MITIGATION=PASS
```

The retained `tmp/android-native-flags.txt` contains **four true and zero false**
runtime observations. Collector stderr is empty. The separate final logcat tail
is also empty: continuous capture retained the observations that the final ring
buffer no longer contained. The main step's success establishes that its final
mandatory collector `kill -0` check passed after both journeys and server
verifiers. The reviewed EXIT handler still preserves failures, captures
backend/emulator diagnostics, and terminates/reaps the collector. Separate
process-exit telemetry is not recorded.

The common+C command file has 174 completed records, 18 conditional skips and
5 optional dismissal warnings; no failures. The skips are 9 iOS-only branches
and 9 absent browser confirmation prompts. The warnings are optional Not now /
Not Now dismissals. Invoice records contain 52 completed and 3 skips: 2 iOS-only
branches and 1 absent browser prompt. These are command records, not independent
test-case counts.

## iOS failure and bounded correction

[iOS job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955/job/142144372315)
completed with failure at `2026-11-30T20:50:41Z`. It used `macos-26-arm64`, image
`20261123.0526.1`, Xcode 26.6 build 17F113, Swift 6.3.3, iPhone 17 Pro simulator
running iOS 26.4, and Maestro 2.11.0. Release app compilation and both link-consent
sessions completed; the latter contained one optional absent-Open warning.

At `20:49:29.9475710Z`, sequence 8 (displayed step 9) failed
`assertVisible: {id: login-email-input, focused: true}`. The preceding fixed-ID
tap completed. The failure screenshot shows the Email purple focus ring and
email keyboard with Next. The accompanying hierarchy reports `focused: false`
for **all 123 nodes**, including that input. No credentials had been typed and
no main-journey login request occurred. The only backend login record belongs
to earlier authority setup.

Deciding artifact paths:

```text
Users/runner/.maestro/tests/2026-11-30_204802/native-acceptance/commands.json
Users/runner/.maestro/tests/2026-11-30_204802/native-acceptance/screenshots/step-009-assertCondition-login-email-input.png
Users/runner/.maestro/tests/2026-11-30_204802/native-acceptance/screen-hierarchy/step-009-assertCondition-login-email-input.json
tmp/native-backend.log
```

The pinned driver's propagation of XCUI `hasFocus` did not establish a working
keyboard-focus observation for this runtime. Source parsing/propagation checks
were insufficient; the installed evidence disproved that assumption. Upstream
[Maestro issue 2842](https://github.com/mobile-dev-inc/Maestro/issues/2842) reports
the same symptom. This diagnosis rests on the retained native evidence, not
speculative explanations in that issue.

Local correction commit `fbe036f240c150feaa53726e8985fb7b970b4fab` uses an opt-in,
credential-free native input ID derived from TextField's existing
`onFocus`/`onBlur` state. All three iOS logins require focused email, actual email
value, Next, focused password and disappearance of focused email. Mandatory
enrollment, its limits, and the actual system-share assertion remain unchanged.
Local controls passed: 10 actual LoginScreen/TextField, 31 common configuration,
14 C configuration and 7 bootstrap, zero skips. Three component cases failed
before the change. The Android workflow section and 139 effective C commands,
invoice flow and system-share Swift source compare unchanged against 12237315.
**This is not an installed pass for the correction.**

## Artifact integrity and visual review

| Artifact | Bytes | Independently verified ZIP SHA-256 |
| --- | ---: | --- |
| [Android 15422825865](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955/artifacts/15422825865) | 5,101,444 | `4c232064ef67aed2fa82f2200633f9939e24c88d56f080bcacdb103718e2340f` |
| [iOS 15421753273](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955/artifacts/15421753273) | 10,713,769 | `e4f1035d93977f53cee7375960f9c2203c6365ed52fdfd8463873cbe8ddd876a` |

Both local ZIP hashes match API metadata and upload receipts. Android retained
12 PNG files with 9 distinct hashes; iOS retained 3 distinct PNGs. All distinct
images were visually inspected. Android screenshots show the expected disputed
case, permission denial and regrant without consent, invited referee return,
declined receipt, account isolation and restored persona/workspace. iOS images
show the welcome page and the failed login-focus state.

**OfflineBanner runtime layout remains unverified.** None of those screenshots
displays the notice. Healthy-state screenshots and isolated inset tests do not
certify the notice's actual native layout. Retain this as a specific
physical/native UI follow-up; no new state injection or acceptance bypass was
introduced to obtain a screenshot.
