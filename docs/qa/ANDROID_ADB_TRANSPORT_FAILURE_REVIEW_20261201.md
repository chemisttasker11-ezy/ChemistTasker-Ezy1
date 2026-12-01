# Android ADB transport failure: published acceptance disposition

## Source and terminal result

[Native run 46607213730](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213730),
[Android job 142502934686](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213730/job/142502934686),
attempt 1, is **FAILED** on published source
`edb52d657308e2d64079cd9d819fa513f4a5bfe2`, tree
`d9a3572e658815b6f22edcd29a9a3a534558468f`.
The failure interrupted the initial dashboard observation after successful login.
It is not a completed failed application assertion and does not establish native
acceptance. Both native jobs in this run are terminal failed; the separate iOS
setup failure and its correction are documented in
[the iOS preference review](IOS_SIMULATOR_PREFERENCE_TIMEOUT_REVIEW_20261201.md).

## Observed sequence

The release compile completed in 29 minutes 44 seconds with 1,433 Gradle tasks.
Emulator boot, app installation and pinned Maestro 2.11.0 installation succeeded.
The emulator was 37.3.10.0 (build 16970787), using the API 35 Google APIs x86_64
image. The preceding published run used the same emulator version/configuration.

The retained first-flow command manifest contains 13 `COMPLETED` records, one
`WARNED` optional action and one `RUNNING` assertion. These include framework
configuration records; they are not 13 completed business scenarios.

| UTC event | Evidence and interpretation |
| --- | --- |
| 09:05:50 | The app's real login request returned HTTP 200. The subsequent onboarding and dashboard requests also succeeded. |
| 09:06:02.297 | The Sign in tap completed. No workspace/persona change had run. |
| 09:06:09.544 | The already-optional `Not now` action was warned because that dialog was absent. The captured hierarchy contains exactly one enabled `Switch workspace. Current: Pharmacist` button, at `[42,74][344,200]`, alongside the pharmacist dashboard. |
| 09:06:09.862 | Guest `adbd` reports transport `host-17` offline, following a write failure. |
| 09:06:10.220 | The diagnostic screenshot could not be captured. There is a real hierarchy artifact but no failure screenshot. |
| 09:06:10.224 | The unchanged 30-second workspace assertion entered `RUNNING`. |
| 09:06:10.278 | The same guest `adbd` PID 437 accepted replacement transport `host-18`. |
| 09:06:10.735 | Maestro terminated with `DeviceServerDiedException` during `deviceInfo`, caused by ADB reporting the selected emulator offline. This happened roughly half a second after the assertion started, before its timeout. |
| 09:06:11.935 | The separate compiled-preallocation verification reported `ANDROID_PREALLOCATION_MITIGATION=PASS`. This remains a valid independent result. |

The final ADB device list again shows `emulator-5554` online, with transport ID 2.
Guest logcat remains continuous and `adbd` retains PID 437 across the interruption.
The later Maestro instrumentation deletion/termination occurs during error
cleanup; it is not evidence of an application crash that caused the interruption.

Independent backend review counted 38 requests, all HTTP 200, with no traceback,
HTTP 500 or backend restart. The fixture authority preflight and the Package C
baseline remain present. There is no postjourney verifier receipt.

## Reached and unexecuted acceptance

| Gate | Result on this published source |
| --- | --- |
| Release compilation, emulator boot, APK installation and pinned Maestro setup | Passed |
| Initial app launch, login form and real sign-in | Completed through the Sign in tap |
| Initial workspace observation | Interrupted by transport failure; expected button is present in the preceding hierarchy |
| Persona selection, selected-pharmacy persistence and restart | Unexecuted |
| Deep-link and camera smoke | Unexecuted |
| Package C business journey and verifier | Unexecuted |
| Engine journey and verifier, including the corrected canonical leave-history selector | Unexecuted |
| Invoice journey/verifier and Android browser return | Unexecuted |
| Location/attendance journey and verifier | Unexecuted |
| Profile QR journey and verifier | Unexecuted |
| Compiled Android preallocation mitigation | **Passed**, independently of the interrupted journey |

The earlier `16dfed7d` main/Package C progress and engine-history failure remain
separate historical evidence. They are not transferred to this source.

## Causal limit and continuation decision

The retained evidence establishes a brief ADB transport loss and reconnection.
It does not identify why the host connection dropped. The workflow makes no
ADB kill/reconnect call during the journey; Gradle states its single-use daemon
will stop after compilation. No host ADB version/PID history or host kernel and
resource record was retained. The emulator's untimed color-buffer warnings do
not establish a GPU cause, and the artifacts do not establish a host OOM or a
server restart.

No product, fixture, selector, timeout, emulator/driver pin or transport recovery
change is justified by this record. In particular, the first Maestro flow ends
with Package C mutations and its login prefix assumes signed-out state. Replaying
that whole flow in place would not be a safe generic recovery boundary.

The failed first attempt is preserved. The already-required follow-up publication
must execute a fresh isolated Android job with clean fixtures and every original
journey/verifier. No in-place retry, assertion waiver or native pass is claimed.

## Passive diagnostic addition and local verification

Source commit `a4f050e71021483a6ca27be14ff3d8a33ce3eeb5` adds 25 lines to
`.github/workflows/native_mobile_acceptance.yml`. It records before/after UTC,
the selected ADB executable/version, ADB/emulator PID/start/resource fields and
host memory. It also copies the existing selected ADB daemon log. The log-path
lookup follows [AOSP's `GetLogFilePath`](https://android.googlesource.com/platform/packages/modules/adb/+/8d38c4db9e4172fc5f1daec8e8ef761c47d28bc3/adb_utils.cpp):
an existing override or the current user's log in the temporary directory.

These are passive observations. They do not enable protocol traces, start or
restart a daemon, reconnect a device, change app state or replay a command.
The potentially slow version/copy operations have five-second limits plus
one-second termination headroom; ordinary local date/process/memory reads are
not separately timeout-wrapped. All observations are best effort. The EXIT
handler preserves the original status before observation and retains the
existing collector termination/reaping and final exit.

Both the root reviewer and an independent recovery reviewer read the complete
source diff and found no blocker. Local verification was bounded to this change:

- Existing `python -m unittest discover -s frontend_mobile/scripts -p test_native_acceptance_config.py -v`: **36 passed, zero skips**, 2.592 seconds. This includes unchanged journey-failure status and collector-cleanup controls.
- Parsed workflow comparison: exactly two changed leaves, the Android journey shell and Android upload paths. The entire iOS job is unchanged.
- The embedded 34-command initial flow is byte-identical, SHA256 `69ad7b872a9b3ab13abc51b3c2abb3ef9ca24132a40854266ad19d048d006402`. All 17 Maestro/backend/ADB/collector gate command lines retain their original order and content.
- Shell syntax and `git diff --check` pass.
- Direct execution of the actual snapshot function with available/unavailable diagnostic fixtures preserves exit status 29 in both cases. The only observed ADB calls are two `version` reads; both host snapshots are retained, and existing daemon bytes are copied exactly when present.

The source workflow SHA256 is
`789e9d45de5be103124eaa69a88d91690cf183c0ebf0c1bd24d9112b6a4de082`.
The retained 36-control terminal log SHA256 is
`b09cde4baa521f80a581a2b56e647f6895d2fc798b326346c7b82be9842aef71`.
These are local automation/configuration results, not a new installed Android run.

## Retained evidence hashes

Raw logs/artifacts remain local under `hosted-edb52d65-review`; this document
publishes concise findings and checksums only. Artifact 15468753039 contains the
original failure evidence. The supplemental `fresh-android-failure.json`
manifest SHA256 is `ae22a2b7342108b28c42e4b7e1c04f457a6dc786d2914c17f8ebbfa6c0f34679`.

| Evidence | SHA256 |
| --- | --- |
| `native-android-diagnostics.zip` | `75c7e9d72e49ea53764ce2620a317062064a7d4337f14cb5ffc95d8e576b4474` |
| `job-142502934686.log` | `874650d2064e5146f428aa52de23b5509eac06b84fb21f05f94241f15b99e405` |
| Maestro root `maestro.log` | `fb8a8979f070804c63aa196f069aa6609de56504785dded0263d2d50d246e19b` |
| First-flow `commands.json` | `22703f1c26ee8f46199069af7fde312993b756b0e9b0da64b670b6700a2e7e15` |
| `step-014-tapOnElement-Not_now.json` hierarchy | `d609082ae37e1ad39a24b039dc076a0e75de5acdcb48d406b9f8fa4641dba4c4` |
| `android-logcat.txt` | `11a27967d6eb0c06de79d06a93b913fd9e6a0e361361e62c32c83e23ec4c39da` |
| `android-emulator.log` | `4151005b89630575c2eee1fe8714f3f511665c025e292bf73d0b4127be9ccccc` |
| `native-backend.log` | `23535c87ef56e1e4591cfa2532a63af1a0ee1371371d43c61f87953c1306007c` |
| `android-native-flags.txt` | `f50a46d6bf4cbe3de38491ae989ccf1227a00e88b201945a4991fe4ab05327b7` |
| `adb-devices.txt` | `3bc98133ca30a123c930d6bf93a5bdefd4ed1203f1dd589b6afaa5b68abbed98` |
