# iOS calendar permission harness recovery — 1 December 2026 Brisbane

## Actual failure and acceptance boundary

The native run for source `2dda5d155c578cf191db422968598e6308ef23d8`
([run 46512038373](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373),
iOS job `142177653987`) passed the first native email focus/value observation,
keyboard Next/password focus/email blur, mandatory enrollment appearance and
dismissal, common workspace/restart/camera journey, and the Package C dispute.
It failed at the first calendar-denial observation at 22:01:37 UTC on 30 November.
The remaining two logins/enrollment sequences, C server verification, invoice
journey and actual system-share XCTest were not reached. This is a failed gate.

The failure is **not a missing or clipped selector**. The retained screenshot
and hierarchy show a healthy `personal-calendar-screen`, no Allow calendar
access control, and `personal-calendar-save` enabled. The calendar link remains
disconnected. This screen first mounted after the attempted denial, and its
initial load reads the native calendar module before enabling Save.

Artifact `15427433713` has ZIP SHA-256
`12b65b3aa22d86f3b979e3e1a33be9a02fbf388bf8d3bca3f65c3c989a2eabb4`.
The failed screenshot `step-081-scrollUntilVisible-personal-calendar-all.png`
has SHA-256 `ff34c63a5533f2c9a5135a0b4c1b5071c21e1c984526f71f6c3d03dcaf259238`.
Use the [existing Actions artifact](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038373/artifacts/15427433713)
for raw diagnostics; this note does not publish their binary contents.

## Bounded causal finding

The artifact's top-level Maestro log records the bundled `applesimutils`
executing `calendar=NO` from 22:00:51.131 to 22:00:54.935 UTC without a reported
failure. The subsequent “through simctl” messages contain no calendar command.

The [pinned Maestro 2.11.0 implementation](https://github.com/mobile-dev-inc/Maestro/blob/c8c361be1cc89b2e742f185466a302a22778be6b/maestro-ios-driver/src/main/kotlin/util/LocalSimulatorUtils.kt)
routes calendar through AppleSimulatorUtils and only location through simctl.
The [bundled dependency update](https://github.com/mobile-dev-inc/Maestro/commit/c1a9f5a8d8bbd6cca6a71047ac5fdafb454657c2)
pins AppleSimulatorUtils 0.9.10. That version's
[calendar mapping](https://github.com/wix/AppleSimulatorUtils/blob/bf4aefd132894dc8b6737db0c49232170b6ef0b7/applesimutils/applesimutils/main.m)
uses `kTCCServiceCalendar`; its
[permission setter](https://github.com/wix/AppleSimulatorUtils/blob/bf4aefd132894dc8b6737db0c49232170b6ef0b7/applesimutils/applesimutils/SetServicePermission.m)
directly modifies the simulator TCC database. The calendar path does not restart
SpringBoard. The project now
[deprecates that calendar operation in favor of simctl](https://github.com/wix/AppleSimulatorUtils/blob/master/DEPRECATIONS.md).

The exact installed Expo Calendar 58.0.8 requester, independently bound to the
lockfile's npm tarball integrity, reads `EKEventStore.authorizationStatus` and
returns granted only for `fullAccess`; denied, restricted and write-only return
denied. There is no app mapping that treats write-only access as full access.
The evidence establishes that the attempted harness denial did not reach the
native authorization observed by the app. It does not identify the particular
OS cache or daemon mechanism responsible.

## Correction and preserved checks

`run_ios_native_acceptance.py` reads the unchanged common and Package C flows,
requires their reviewed appId-only headers and the unconditional final C call,
and splits the command tree at the existing two top-level calendar mutations.
It rejects duplicate keys, extra/optional/nested/reordered mutations, config
hooks, external subflows, unreviewed repeat/retry containers, and C relaunch/reset/script commands. Recombining the
three phases and the original two mutations must reproduce the complete
original command tree exactly. Generated YAML is parsed back and compared.

The host executes common + dispute, `simctl privacy <UDID> revoke calendar`,
the unchanged denied-state observations, `simctl privacy <UDID> grant calendar`,
then the unchanged regrant/account-return remainder. Each process must succeed
before the next can run. An exact simulator UDID is required. No tool binary,
app permission implementation, app data, consent or financial state is changed
by the harness correction. No HTTP bridge or in-app test override is used.

[Apple documents the calendar grant/revoke commands](https://developer.apple.com/videos/play/wwdc2020/10647/).
The runner captures the actual selected SDK's `simctl help privacy` output and
requires its calendar service. It assumes no `calendar-write-only` or other
unsupported alias. A completed OS command is recorded separately from the
actual UI proof: Allow access must be enabled and Save disabled under denial;
Save must become enabled after regrant, the settled screen must remain healthy,
and import-without-selection must again disable Save. No calendar consent is
submitted. The existing native checks remain the final authority on permission
behavior on this SDK.

Separate Maestro test sessions do not insert a target-app launch, permission
grant or data reset. The pinned 2.11.0 startup path creates the XCTest driver;
`ApplyConfigurationCommand` performs no action. Its default `all: allow` is
applied only by an explicit `launchApp` command. The denied/regranted phases
start with the existing deep links and contain no `launchApp` commands. All
three login/enrollment requirements, their 30-second waits, C account/privacy
assertions, invoice flow and real system-share XCTest stay mandatory.

The C server financial-fingerprint verifier still runs after the complete
common/C runner and before any invoice writes. Android's workflow section and
the shared C/invoice YAML are byte-identical to `2dda5d15`. Host transition
receipts, the source/phase hash manifest and simulator privacy help are included
in the existing diagnostic artifact. Permission command success alone is never
reported as an installed UI pass.

## Local verification and remaining evidence

Executed locally with locked PyYAML 6.0.2: 11 phase-runner tests, 15 C boundary controls, 31 common/native
controls and 7 iOS bootstrap controls passed. The runner tests execute real
subprocesses with test executables at the OS-command boundary; they prove exact
command reconstruction and stop-on-failure ordering for every phase/transition,
including a successful permission command followed by a failed UI phase. These
tests do not simulate or establish an installed native acceptance pass.

The new suite uses the already locked PyYAML 6.0.2 dependency and runs after the
backend requirements installation. The earlier selector/configuration suites
remain standard-library-only. No native UI timeout was extended.

Fresh hosted native execution on the corrected exact candidate is still
required. Both later account logins/enrollment checks, C final verification,
invoice/PDF/captured delivery and the actual system-share XCTest must complete.
The old `2dda5d15` failure remains part of the evidence history.

Fresh screenshot review also found poor status-bar contrast on the dark welcome
screen (black system content on a dark blue background), recorded separately as
`NATIVE-IOS-STATUS-001`. No retained Android or iOS capture displayed the offline
notice, so its actual runtime layout remains an explicit visual verification
limitation. This harness change does not claim to close either visual item.
