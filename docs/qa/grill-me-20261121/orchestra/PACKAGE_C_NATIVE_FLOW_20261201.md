# Bounded Package C native acceptance journey

This checkpoint adds an installed-app journey for the recovered cancellation,
referee and personal-calendar routes. Hosted Android/iOS execution of this
checkpoint is still required. Local contracts and mocked rendering tests below
are not installed-device acceptance.

Fixture checkpoint: `d5a649c2df214056e841c3d37867e1ff127195b3`, based on
`45ca226a3`. No Package B branch or running B native job was changed.

## Actual flow and verification boundaries

| Journey | Required observation or write |
| --- | --- |
| Cancellation UUID | Original occurrence and separate 15-minute-break replacement are visible; exact synthetic message and private evidence are submitted through the real dispute form; the refreshed case is disputed and ordinary history omits the evidence. |
| Calendar permission | Maestro denies OS calendar permission, the actual screen cannot save, permission is regranted and the mounted screen is left/reopened. The actual device module loads calendar choices; enabling optional import without selecting a calendar still cannot save. No consent or import/export is submitted. |
| Invited-account recovery | The initial account sees no candidate context. Its canonical sign-out action leads to login. After invited login, the heading's exact account-bound UUID is asserted before any further deep link. The explicit decline route requires confirmation and displays the recorded terminal result. |
| Account isolation and restoration | The invited account cannot see the original cancellation, reason or history and has no enabled calendar connection or prior unsaved import choice. Canonical More → Sign out is used, then the original account, Admin/Pharmacy B selection and Pharmacist persona are restored through visible controls. |

Both existing Android/iOS base journeys run this C subflow after their camera
check. They then exit Maestro and execute the guarded C server verifier. Only
after it has required actual dispute/decline writes and unchanged financial
fingerprints does a second Maestro invocation run the **unchanged** invoice
flow with the existing app/session. Android still verifies the invoice results;
iOS still immediately executes the original system-share XCTest and verifies
the invoice results. There is no app data reset, test HTTP endpoint or private
session-storage edit.

Invoice flow SHA-256 (unchanged from the base):
`01d8579389b86ad972014ca3d9c54724b42b4b1bbc32ca4ad2b99410a54e263e`.

The production component changes add observation IDs only. Referee IDs are
emitted only for account-bound UUIDs; signed bearer capabilities are explicitly
excluded. The financial baseline artifact contains fixed synthetic IDs, row
counts and hashes, not financial payloads. Maestro screenshots and existing
diagnostic retention capture the route checkpoints.

## Pinned command verification

The workflow retains Maestro **2.11.0**. The command structure was checked
against its [pinned YamlSetPermissions source](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-orchestra/src/main/java/maestro/orchestra/yaml/YamlSetPermissions.kt),
[pinned command-reader fixture](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-orchestra/src/test/resources/YamlCommandReaderTest/030_setPermissions.yaml)
and [official setPermissions documentation](https://docs.maestro.dev/reference/commands-available/setpermissions).
The pinned selector source also supports the `enabled` predicate used to wait
for completed calendar loading and assert the disabled consent control.
No `launchApp` command occurs between denial and regrant, because its default
permission behavior would invalidate the denied-permission observation.

## Local controls

All completed controls have zero skips or failures:

- Seven new structural flow controls, including mutations that remove the
  server verifier, run invoices before the money comparison, remove the exact
  UUID assertion, bypass login return with a deep link, reset permission or
  submit calendar consent. Those mutations are rejected.
- The existing 21 native selector/toolchain/renderer contracts and seven iOS
  driver-bootstrap contracts remain passing.
- 74 actual TSX/controller/referee/calendar tests pass, including a new check
  that both UUID route modes expose the exact observation ID and both signed
  capability modes expose none. Native rendering, device APIs and transport
  remain isolated in these tests.
- Fixture/API/server-verifier controls passed 7/7 on PostgreSQL 16.14 and 7/7
  on SQLite, as recorded in the fixture checkpoint note.
- Both YAML documents parse; the existing invoice flow has no diff.

Local log SHA-256 values:

| Cohort | SHA-256 |
| --- | --- |
| Fixture PostgreSQL | `518f67a5ed03e37daca910e96afd385998ba14d7e7de23b205fc59e391f7ee6c` |
| Fixture SQLite | `132761329617b7b27a7f5fad7ecfb3c960470e8dbf8f61d4c2e3c65b5450f737` |
| New flow controls | `d5bb88408354483d4f88713ea70a2edd8463fc99d94fc347ed7680d7209a76ff` |
| Existing native controls | `e610649bc8846a2b5ba20708d15cd595467a7b5e4801d1cb198cc4f541b600a5` |
| Existing iOS bootstrap | `23130225fe99a259e0e6ff64ee032e85fc8f478f0582c698dc93fa0f0d6c0b08` |
| 74 component/controller controls | `de59aee21eb6bbdd60de63eacbd6b9ecea6909f2d8746cbaf0b078829d15bd40` |

## Explicit remaining scope

This addition does not cover full calendar event creation/import/export,
recurrence or provider-specific calendars; a complete questionnaire submission;
signed anonymous email-link execution; every cancellation/referral/remaining-
work action; offline ambiguity on an installed app; physical devices; or live
provider/notification delivery. The fixture note qualifies the existing local
Redis callback failure: terminal decline and notification-producer execution
are observed, but captured or external message delivery is not asserted.

Final acceptance still requires the exact cumulative candidate's hosted native
result and review of its actual route screenshots, server-verifier markers and
unchanged invoice/system-share evidence.

## Calendar enumeration-error follow-up

The screen records granted permission before its asynchronous calendar-list
read finishes. Permission and an enabled Save control alone therefore cannot
prove successful native enumeration. The follow-up adds an inert observation
ID to the existing full-viewport container when the screen has an error, plus
an ID on its existing error text. After each load-settled control wait, Maestro
requires the error-state container to be absent. This remains observable when
the error text itself has scrolled out of view. Each such assertion is paired
with a positive observation of the healthy container ID, so a platform that
omits the native marker cannot pass merely through its absence. No screen behavior, layout,
permission logic or consent action changes.

The focused actual-screen cohort passes **11/11**, including the native calendar
projection error after permission is already granted and both healthy/error
container observations. The final strengthened structural cohort passes **9/9**;
removing either the no-error or positive-marker observations is rejected. Both have zero skips. These
focused follow-up results are separate from the earlier overlapping 74-test
component checkpoint, and neither is hosted device proof.

## Fresh-password iOS enrollment sequencing

The B iOS run `46433158944` at `e888d4154a0faf85431237aa54387886eb74601f`
completed compilation but failed its first Admin selection because a delayed
native device-authentication enrollment alert covered the dashboard. The
optional decline controls had already run during a loading frame. B and the
first cumulative C candidate `78220c643b55e69faf63715ae5e4c402bc6be257` have
identical login and biometric-availability source blobs.

The common initial-login correction is kept in a separate B-only commit for
publication and ancestry-preserving integration. This C-only follow-up applies
the same sequence to its two fresh password logins: wait for the literal
**Use device authentication for this account?** title, use the mandatory
**Not now** action, then require the title to disappear before observing the
login destination. Each wait retains the existing 30-second ceiling and the
sequence is scoped to iOS. The observed simulator offers enrollment; actual
LoginScreen controls establish that declining stores no remembered choice,
so the returning original account also requires this observation.

The exact invited UUID must still be observed before any next deep link, and
the original Admin/Pharmacy B selection and Pharmacist persona must still be
restored. Android, saved-session restarts, product authentication, server
fixtures, money verification and the unchanged invoice/share journey retain
their existing behavior. Eleven structural C controls pass, including negative
mutations that remove either observation, optionalize decline or apply the
handshake to Android at either fresh login. These remain structural controls;
new exact-head installed iOS execution remains required.
