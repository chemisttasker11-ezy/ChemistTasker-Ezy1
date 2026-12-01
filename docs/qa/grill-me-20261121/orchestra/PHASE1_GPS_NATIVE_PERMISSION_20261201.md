# Android GPS permission handoff — 1 December 2026

## Observed installed result

Native QA run `46577949334`, Android job `142405066426`, tested immutable
source `637a4c6ceaafce84d9c85e3313571ea998b0059c`. The original installed
journeys, engine flow, invoice flow and post-invoice return completed before
the new GPS flow started at 05:35:17 UTC.

Artifact `15457230079` was downloaded and independently checksum verified by
the native investigation lane: 8,627,706 bytes, SHA-256
`6e44296ce81211f8518380fdf305d574b768ccd43d0b32af550600a97d41ce91`.
The extracted evidence is under `native-637a-android` in the review workspace.

The installed screenshots were visually reviewed:

- `native-location-screen-synthetic-booking.png` shows the optional Location
  attendance screen, the synthetic confirmed pharmacy booking and AEST times.
- `native-location-seeded-non-gps-history.png` shows completed Session 1 with
  CLOCK IN and CLOCK OUT. This is deliberately seeded MANAGER history, not a
  successful GPS clock pair.
- The failed step-018 screenshot and accessibility hierarchy show the exact
  result: “This account or screen changed. Open the booking again.”

The materialized flow SHA-256 is
`0fcceb2c1a9a90aaef05baf9085d430ddafed1010b33c63259c914300fe61413`, matching
the baseline record. The HTTP evidence contains only the scoped status GET
with HTTP 200, assignment 3 and history session 1. No location challenge or
clock POST appears. The final GPS verifier did not run after the failed
Maestro assertion. This run establishes installed screen/history reachability
and an observed cancellation, not successful GPS clocking or the final mocked
location refusal branch. QR was consequently not reached.

## Cause and bounded correction

The device log records Android `GrantPermissionsActivity` opening at
05:35:42 and closing at 05:35:43, with the app pausing and resuming. The
foreground/background epoch guard correctly cancelled the pending preparation.
Maestro had already issued its supported location permission grant to the
correct package. Installed Expo Location 58.0.23 Android source shows that
`requestForegroundPermissionsAsync` always asks the permission manager and
then rereads the grants; it can launch that Activity even for an existing
grant.

`captureForegroundLocation` now reads `getForegroundPermissionsAsync` first
and requests permission only when the read reports no grant. The same current
scope check runs after both operations. A genuine permission request that
backgrounds the app still aborts preparation and requires a fresh explicit
foreground clock tap. Fresh location acquisition, mocked-fix rejection,
accuracy/freshness validation and canonical challenge/write guards are
unchanged. No fixture outcome, test timeout, flow assertion or production
location policy was relaxed.

Primary implementation evidence is the installed package source
`expo-location/android/src/main/java/expo/modules/location/LocationModule.kt`
at the pinned dependency version, and the original run's device log and AX
snapshot. The correction was made in a new worktree branched from the exact
tested SHA; prior worktrees were retained.

## Verification and remaining gate

The focused existing native GPS cohort plus three new controls passes
**28/28, zero skips**. The new controls cover the redundant granted-permission
Activity, cancellation across a real permission background transition followed
by a new explicit tap, and account replacement during the asynchronous grant
read. The granted-permission control was also run against the original helper
through an isolated read-only loader override and failed as expected. The same
control passes with this correction.

The native investigation lane independently reviewed the evidence, source and
tests without repeating the cohort and approved the bounded change. An actual
installed Android rerun is still required. The iOS job in this run failed in an
earlier original journey and supplied no GPS evidence. A future simulator
mocked-location refusal must continue to be reported as negative evidence,
never as a completed GPS clock pair.
