# Wave 42 | Expo worker clock direction needs verified status

## Problem and correction
On the old Expo clock screen, a cold attendance status 503 still looked like a known idle session and showed the camera and manual clock-in affordances. One successful read, not the absence of a response, now determines the current direction and break controls.

- Startup/refocus reads are scoped to the current committed account, session and route. A missing, invalid or failed status hides the in/out state, time, pharmacy, camera, token field, clock-out note and break controls instead of republishing the last observed direction. A direct Try again reads only the existing worker status endpoint; it does not run an action or request hardware. Successful status shows the existing idle, active or on-break design.
- A stale camera callback, in-progress permission continuation or retained manual/break handler cannot use an older direction once its status observation is invalidated. The scanner and typed token are cleared rather than reopened by recovery. Existing QR command, optional note, duplicate-opposite confirmation, observed-session proof, break type and backend authority are unchanged.
- The existing independent location destination remains available on a status failure for an eligible confirmed locum shift. Its separate authorization is unchanged. An uncommitted/changed identity cannot open the former scope’s route or apply a late reply. Other Expo attendance screens were not changed.

The recovery view reuses the existing ParityUI state, violet action and stable layout. Repo design-system, Impeccable state guidance, Expo/Vercel scoped async approach and the senior handbook were applied without redesigning healthy clocks.

## Actual rendering at 320 and 390
Actual /attendance/clock, real Expo attendance route and ParityUI in React Native Web/Paper, 320×900 and 390×900, light mode, fixed clock and fabricated pharmacist/pharmacy. Shell, icon/animation, native camera adapter, auth/workspace and status transport are fixture boundaries. I opened the matched 320px outage before and after, then the 390px active retry: before shows a false “Not clocked in” and scan direction; after has a prominent read-only retry and the optional location link, but no false status facts. The recovered route keeps the original color and information hierarchy.

Each candidate width has 23 captured states including known idle, active, on break, cold 503, repeated read-only failure, success with current active, previously active after failed refocus, next valid idle, malformed status and both same-account generation and account replacement. A read issued before identity rotation cannot reappear. Checks log status GETs only; no external traffic, page errors or horizontal overflow. Four scoped axe checks reported no violations. Nothing in the browser requested camera permission, opened a camera/location path, entered a QR token, or invoked clock/break actions. Existing locally mocked unit tests only verify command/confirmation and GPS navigation contracts. No installed iOS/Android, native device hardware/permission, physical location, screen reader, actual clock/payroll or provider acceptance is claimed.

## Repeat and recover
145 focused tests passed; isolated Expo TypeScript exited 0. Exact source and trees are in source.txt. The base-to-final binary patch reproduced the exact candidate tree in an isolated baseline Git index. No hosted acceptance initiated.

    node --test frontend_mobile/scripts/{m4-attendance,attendance-double-clock,location-attendance,attendance-pin-guidance,planned-breaks,workforce-request-isolation,auth-startup,gm01-auth-clients}.test.cjs

Extract fixture.tar.gz separately per each populated checkout with local Chromium and axe-core:

    CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/out/before bash ./replay.sh
    CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/out/after CT_AXE=/absolute/axe-core/axe.min.js bash ./replay.sh

Set CT_PORT or CT_CHROMIUM if needed. Use image-parity.txt for paired healthy captures and checks-*.json for the read/no-write transcript.
