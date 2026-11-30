# Native acceptance review — 2dda5d15

**Android passed. iOS failed at the mandatory calendar-denial observation. The
combined native workflow is failed and native acceptance remains open.** This
record preserves the completed observations and the unexecuted work separately.
The detailed, sanitized receipt is [review.json](review.json).

## Source and execution identity

- Product commit: `2dda5d155c578cf191db422968598e6308ef23d8`.
- Product tree: `038830417a93d107b3c5e063c14e0e1a8b9fe032`.
- Both native jobs explicitly checked out that product commit and passed source
  verification. The reusable workflow was resolved through merge commit
  `e1f3f638fe2389326a579c0f45a390e1ac5b83cd`, whose tree is identical.
- [Native workflow 46512038373](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373)
  is completed with conclusion **failure**. Its two jobs have different outcomes:
  [Android 142177654441](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373/job/142177654441)
  succeeded; [iOS 142177653987](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373/job/142177653987)
  failed.

| Original Actions artifact | Archive bytes | Independently matched SHA256 |
| --- | ---: | --- |
| [Android 15426885266](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373/artifacts/15426885266) | 4,850,708 | `5b646d20c666eff429936b3f24c7013a293a9911c55c80886a6ed6229ef339e0` |
| [iOS 15427433713](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373/artifacts/15427433713) | 40,101,586 | `12b65b3aa22d86f3b979e3e1a33be9a02fbf388bf8d3bca3f65c3c989a2eabb4` |

## Android: complete installed journey passed

All required Android journey commands completed. The hosted log contains the
three required completion markers:

```text
NATIVE_PACKAGE_C_DISPUTE_DECLINE_SCOPE_NO_FINANCE=PASS
NATIVE_INVOICE_REVISIONS_PDF_CAPTURED_DELIVERY=PASS
ANDROID_PREALLOCATION_MITIGATION=PASS
```

| Command-record cohort | Completed | Conditional skips | Optional warnings | Failed |
| --- | ---: | ---: | ---: | ---: |
| Common installed journey plus Package C | 171 | 19 | 5 | 0 |
| Invoice journey | 52 | 3 | 0 | 0 |

These are Maestro command records, including nested control and parent-flow
records, rather than unique test-case counts. The 19 common/C skips comprise
nine absent custom-scheme dialogs, nine iOS-only branches, and one branch for an
Admin persona when Pharmacist was already selected. Required account-isolation
and final-persona assertions still completed. The five warnings are absent
optional prompt-dismissal selectors: three `Not now` and two `Not Now`. The
invoice skips are one absent custom-scheme dialog and two iOS-only branches.

Continuous Android renderer capture retained **four true and zero false**
preallocation observations. Capture stderr and the final logcat ring-buffer tail
were both empty. This directly verifies why continuous retention was needed:
the required observations survived in the continuous capture even though the
final ring buffer contained none. The capture SHA256 is
`6e498b8385f6a2b2b055f10d689356c86b8bff687114f7fabf1eb01a0375f487`.

This is installed-emulator acceptance using synthetic accounts, the isolated
backend and captured delivery. It does not certify a physical device, staging,
live provider integration or a production financial operation.

## iOS: first login repaired; later calendar assertion failed

The first actual iOS login passed the required email-focus observation, exact
email value while focused, keyboard Next action, password-focus observation and
email-blur observation. The mandatory device-authentication enrollment prompt
appeared, the mandatory `Not now` tap completed, and the prompt disappeared.
Both enrollment observations retained their existing 30-second timeout. This
proves the prompt handshake; no biometric enrollment is claimed.

The common restart, persona, deep-link and camera journey completed. Package C
then submitted the dispute, observed disputed status and its history, and
confirmed the private evidence text was absent from that visible history.

The run failed at **22:01:37.890691 UTC on 30 November 2026**, while performing
the required 30-second scroll to an enabled `personal-calendar-allow-access`
control. The preceding `calendar: deny` command was reported completed. The
captured screen and hierarchy instead show:

- The healthy `personal-calendar-screen` marker and no screen-error marker.
- No `personal-calendar-allow-access` control.
- `personal-calendar-save` enabled.
- Busy import off and the calendar link disconnected.

This is an authorization-state mismatch, not evidence that a correctly rendered
denial control merely needed more scrolling time. The required denial assertion
remains failed. The failure screenshot SHA256 is
`ff34c63a5533f2c9a5135a0b4c1b5071c21e1c984526f71f6c3d03dcaf259238`;
its hierarchy SHA256 is
`0111c1cf5da58f5a59bbb664bf6051efb2887055248291d3ab77809b73025fe2`.

The main iOS journey contains 74 completed, five conditionally skipped and two
failed command records. The two failed records are the calendar scroll and its
enclosing Package C flow, representing one failed assertion path. Four absent
custom-scheme dialogs and one Android-only branch explain the five skips.

**Unexecuted after the failure:** the remaining calendar-denied assertions,
permission regrant/no-consent observations, both later account sign-ins, referee
decline, final account/workspace restoration, final Package C backend and
unchanged-finance verifier, invoice journey and its verifier, and actual iOS
system-share assertion. The system-share job step is explicitly skipped. None
of those receives acceptance credit from the first login or the Android pass.

## Calendar cause review and correction boundary

The application initializes permission to false and reads the actual native
permission on the first calendar-screen load. Save cannot enable without a
positive permission result and completed settings load. There was no earlier
calendar-screen visit or intervening `launchApp` after denial.

The exact published **expo-calendar 58.0.8** tarball was retrieved and its SHA512
integrity matched the candidate lockfile. Its full-access requester reads
EventKit authorization directly: only `fullAccess` is granted; `writeOnly`,
`denied` and `restricted` are denied. The requester bytes match the
[immutable upstream source](https://github.com/expo/expo/blob/97aaeff9a8661783331b67e15e1c6a123162bb3b/packages/expo-calendar/ios/Next/Requesters/CalendarNextPermissionsRequester.swift).

The actual Maestro log records the bundled AppleSimulatorUtils operation
`calendar=NO` and its completion. Independent review of
[Maestro 2.11.0 routing](https://github.com/mobile-dev-inc/Maestro/blob/c8c361be1cc89b2e742f185466a302a22778be6b/maestro-ios-driver/src/main/kotlin/util/LocalSimulatorUtils.kt)
shows calendar uses the bundled updater; its separate `simctl` permission path
handles location only. The pinned upstream tree and history bundle
AppleSimulatorUtils 0.9.10, and the actual job log uses that bundled executable
path. The installed binary itself was not retained or separately hashed, so
installed-binary byte identity is not claimed. That version's
[calendar service mapping](https://github.com/wix/AppleSimulatorUtils/blob/bf4aefd132894dc8b6737db0c49232170b6ef0b7/applesimutils/applesimutils/main.m)
and [permission writer](https://github.com/wix/AppleSimulatorUtils/blob/bf4aefd132894dc8b6737db0c49232170b6ef0b7/applesimutils/applesimutils/SetServicePermission.m)
modify the simulator's TCC database directly. The calendar branch does not
request a SpringBoard restart.

The tool path is verified. The precise simulator daemon or cache mechanism that
retained authorization is still an inference. A correction using checked host
simulator permission commands needs a fresh installed journey with every
mandatory denied, regranted and no-consent observation intact. No timeout
extension, optional assertion, application permission override or authentication
bypass is accepted. This source's failed result remains part of the record even
if a later candidate passes.

## Open native visual finding

**NATIVE-IOS-STATUS-001 — poor status-bar contrast on the welcome screen.**
The retained welcome screenshot shows black clock, signal and battery content
against the dark blue background. No header overlap was observed. Independent
source review found the global `StatusBar` configured with `dark-content` in
`frontend_mobile/app/_layout.tsx`. The welcome screenshot SHA256 is
`4099958a66864919901bbfd95fa3833bd9609512c21f62d7774f8f0bfaf4e11d`.

The reviewed light-background dispute and calendar states have readable status
content. This UI finding remains open and separate from the calendar harness
correction. OfflineBanner was absent from reviewed captures, so its visible
state is unobserved. These observations are not full visual or accessibility
acceptance.

## Publication boundary

Only sanitized conclusions, source identities, command counts, hashes and
original Actions artifact links are retained here. Raw screenshots, hierarchy
dumps and runtime logs are not republished in this evidence folder.
