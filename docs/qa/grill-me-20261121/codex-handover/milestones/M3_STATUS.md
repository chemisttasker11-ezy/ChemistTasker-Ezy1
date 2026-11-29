# M3 PIN and kiosk first slice: status for the owner's integration decision

29 November 2026, Brisbane. Candidate `m3/` (one writer: the M3 Claude session). Nothing integrated, committed or pushed.
All logs named below are in this folder.

## Summary

- Backend, frontend type checks, audits and the Tauri kiosk Rust build and tests are green, or each failure is explained below.
- I found and fixed one real gap: after a manager **reset**, the kiosk still told the worker "enter your PIN", so they could never set a new one there. A reset worker now goes to PIN setup.
- agy evidence: web desktop and phone are done, and the Expo web export at phone width is done (see Evidence). A **native** Expo capture was not possible because of memory (see Open items).

## Candidate identity

- At the start, `m3` matched `m3-source-manifest.frozen-20261129-1234.tsv` (16 source changes, the frozen candidate).
- After my fixes, `m3-source-manifest.tsv` lists 20 source files plus `frontend_web/dist-kiosk/js/kiosk.Br0RE42_.js`, which is build output; keep it out of integration.

## Gates

Backend runs use the env from `run-local-backend.ps1`, run from bash. The script itself aborts under Windows PowerShell 5.1: native stderr plus `$ErrorActionPreference='Stop'`, and there is no pwsh 7 here. PostgreSQL is the running disposable service at 127.0.0.1:55433, database `test_chemisttasker_m3`. Docker was up (`docker info` 29.8.2) and nothing was restarted.

| Gate | Result | Log |
|---|---|---|
| PostgreSQL PIN suite `attendance.test_pin_eligibility` | 41/41, before and after the fix | `m3-pg.log` (`m3-pg.prev-1229.log` is the original run) |
| Reset fix negative control (old check put back) | 1 failure, as expected; then restored | `m3-reset-negative-control.log` |
| PostgreSQL, whole `attendance` app | 257/257 after the fix | `m3-pg-attendance-app.log` |
| Isolated suite (`attendance_tests.settings`): credentials + kiosk QR/PIN security | 23/23 | `m3-isolated-pin.log` |
| Isolated: worker PIN setup + pharmacy PIN scope | 14/14 after the fixture fix (2 failures before) | `m3-isolated-pin-extra.log` |
| Isolated: each `attendance_tests` module, m3 vs an unchanged copy (m2) | All modules match the unchanged copy. Only `test_double_clock_guard` (3 errors) and `test_kiosk_pairing_code` (1 failure) fail, and they fail identically without M3, so they predate it. | `m3-permodule-summary.tsv` (first pass), `m3-permodule-logs/` (current) |
| Isolated, whole package in one process | Not meaningful. setUpClass table collisions give the same 26 errors and 1 failure in the unchanged copy. | `m3-attendance-tests-all.log`, `m3-cmp-m2-attendance-tests-all.log` |
| Migration drift | No changes detected | `m3-drift.log` |
| Shared-core build | pass | `m3-shared-core-build.log` |
| Shared-core tests | 569/570. The one failure was `coverTerms.test.ts` hitting the 5 s timeout under host load. That file is unchanged by M3. Alone it passes 12/12 with a 30 s timeout. | `m3-shared-core-test.log`, `m3-shared-core-coverterms-rerun.log` |
| Vite `tsc`, kiosk `tsc -p tsconfig.kiosk.json`, Expo `tsc` | pass (rerun after the UI fixes) | `m3-web-types.log`, `m3-kiosk-types.log`, `m3-expo-types.log` |
| Architecture boundary / API v1 cutover audits | pass | `m3-audit-architecture-boundaries.log`, `m3-audit-api-v1-cutover.log` |
| Shared-core boundary audit | SKIPPED by the script (the archive has no git base). By hand: the added lines in the 5 changed Vite/Expo files have no `fetch`, `axios`, `apiClient` or `/api/` calls; both clients use `attendance.getManagerWorkerPins` and `attendance.manageWorkerPin` from shared-core. The strict run is still due on the integration branch. | `m3-audit-shared-core-boundary.log` |
| Kiosk Rust `cargo test --locked` | 5/5, including the new offline lock test | `m3-kiosk-rust-test.log` |
| Kiosk acceptance release build (`run-tauri.mjs build --no-bundle`, as in CI) | pass. `C:\dev\ctk3t\release\chemisttasker-kiosk.exe`, 22,769,152 bytes, SHA-256 `d926ac5324e0ae4abbe8c4378b0f727343894a5fb3748ecbf830847c997f8248`, built at 14:09 from the current source (the first cold build took 30 min, mostly OpenSSL). Not launched or bundled. | `m3-kiosk-release-build.log` |

## Rust build: what was blocking and how it now builds

- The supported Windows setup is **Strawberry Perl** at `C:\Strawberry\perl\bin` (`docs/kiosk/CODEX-CHECKPOINT-2026-09-16-OFFLINE-KIOSK.md`, and `frontend_web/scripts/run-tauri.mjs` adds it to PATH). CI uses `windows-latest`, which ships Strawberry Perl. `rusqlite` uses `bundled-sqlcipher-vendored-openssl`, so OpenSSL is compiled from source and needs a native Windows Perl. Git's MSYS Perl is rejected (it lacks `Locale::Maketext::Simple` and is not a VC-compatible Perl).
- Nothing was installed. An existing **portable Strawberry Perl 5.42.3** (MSWin32-x64) already sits at `chemisttasker-ezy-main/playground/staging-finalize/tools/perl-portable/perl/bin`. I put it first on PATH for the build process only.
- A second blocker was **Windows path length**. OpenSSL's source copy under `m3/.../src-tauri/target/debug/build/openssl-sys-*/out/openssl-build/build/src/` pushes longer file names past 260 characters, so Configure reported them missing. Building with `CARGO_TARGET_DIR=C:\dev\ctk3t` fixes it. That folder is build output only.
- Commands (bash): `PATH="<perl-portable>/perl/bin:$HOME/.cargo/bin:$PATH" CARGO_BUILD_JOBS=2 CARGO_INCREMENTAL=0 CARGO_TARGET_DIR='C:\dev\ctk3t' cargo test --locked` in `m3/frontend_web/src-tauri`. For the release build, run `node scripts/run-tauri.mjs build --no-bundle` in `m3/frontend_web` with `KIOSK_BUILD_PROFILE=acceptance` and `VITE_API_URL=http://127.0.0.1:8000/api/v1`.
- If the owner wants the documented setup instead: install Strawberry Perl to `C:\Strawberry` (system-wide, so it needs your approval) and keep a short target folder, or enable long-path awareness.
- The tauri CLI rewrote `src-tauri/Cargo.toml` and `gen/schemas/*.json` to LF line endings (content identical). I restored all three from `baseline.tar` after the build, so they are not in the manifest. The build also wrote `frontend_web/dist-kiosk/js/kiosk.Br0RE42_.js`; that is build output and stays out of integration.
- Not checked: the native kiosk running offline on real hardware. On the native app the unpaired screen is `KioskSetup`, not the web pairing view, so the new warning there is web-only; pairing needs a connection anyway.

## Owner rules: confirmed

| Rule | Where it holds | Evidence |
|---|---|---|
| 5 failed tries, then a 5-minute lock | `WorkerPIN.MAX_FAILED_ATTEMPTS = 5`, `LOCKOUT_DURATION = 5 min` (server); native `next_offline_pin_failure` (5 tries, 5 min, new window after an expired lock) | `test_kiosk_qr_pin_security` lockout tests, `test_attendance_credentials` lockout tests, Rust `offline_pin_locks_for_five_minutes_after_five_failures` |
| PIN 4–6 ASCII digits; birth year rejected; no DOB still gets the length/digit checks | `credentials.validate_worker_pin`, applied to manager set, kiosk OTP setup and self-service | `test_attendance_credentials.test_pin_length_and_birth_year_validation`, `test_pin_eligibility.test_pin_rules_include_birth_year_and_all_setup_paths` |
| Scoped manager unlock and reset | `ManagerWorkerPinsView` + `manage_worker_pin` check `is_authorized_kiosk_manager` for the membership's pharmacy; outsider gets 403 | `test_manager_unlock_and_reset_are_pharmacy_scoped` |
| Reset makes the old PIN unusable and the worker sets the next one | Reset stores an unusable hash. **Fixed:** kiosk status now returns `NEEDS_SETUP` (OTP setup) for a reset PIN, and web/Expo show "New PIN needed" | same test, new assertions plus the negative control; also checked in the signed-in preview |
| A stored 15-minute lock keeps its issued expiry | Locks store an absolute `locked_until` (server and native); only new locks use 5 minutes | `models.WorkerPIN.check_pin`, native lock check in `record_offline_pin_attendance` |
| Web kiosk shows a clear "no connection" warning | `KioskPage` `online`/`offline` listener. **Fixed:** the warning now also shows on the unpaired pairing screen, not only on the paired view. | Signed-in preview check; agy `05`/`10` offline captures |
| Native kiosk keeps recording offline within its security expiry | `ensure_device_offline_authorized` and `offline_valid_until` unchanged; only the lock window changed | Rust `device_authorization_lease_blocks_expired_and_revoked_kiosks` |

## Fixes made in `m3/` (all small, made by me; no Codex run was needed)

1. **Reset left the kiosk asking for an impossible PIN.** `make_password(None)` is a truthy `!…` string, so `bool(pin_hash)` counted a reset PIN as set. Added `WorkerPIN.has_usable_pin` (`backend/attendance/models.py`) and used it at every `has_pin` site: `kiosk_api.py` (kiosk status, the manager list's `needs_setup`, the active-session `has_pin` flag, the break PIN prompt) and `worker_api.py`. New assertions are in `attendance/test_pin_eligibility.py`. The negative control fails without the fix.
2. **Isolated fixtures were missing the onboarding tables** that the new birth-year check reads. Added them to `attendance_tests/test_worker_pin_setup.py`, `test_attendance_api.py` and `test_attendance_transitions.py`, which brings 17 errors and failures to 0. This mirrors what the candidate already did in `test_attendance_credentials.py`.
3. **Web kiosk offline warning** now also covers the pairing view (`KioskPage.tsx`, one shared `offlineNotice`).
4. **Accessible names** on the repeated Unlock/Reset buttons (web `ManagerWorkerPins.tsx`, Expo `features/parity/attendance.tsx`), e.g. "Unlock Casey Review's PIN". agy confirmed them on web.
5. **Duplicate section title on Expo** (found by agy): the new manager section is now "Manage staff PINs" (Expo `features/parity/attendance.tsx`, and web `ManagerWorkerPins.tsx` to match).
6. **Native lock arithmetic** moved into `next_offline_pin_failure` with a unit test (`src-tauri/src/lib.rs`); behaviour unchanged.

## Signed-in checks (disposable M3 preview: API 18093, Vite 5195, Expo web export 5198)

- The fixture was seeded once (`m3-fixture.log`), plus synthetic PINs from `seed-review-pins.py`: Worker (DOB 1990), Casey (locked), Dana (reset).
- Web, as owner, at `/dashboard/owner/attendance-reviews`: the list shows Ready, Locked and New PIN needed. **Unlock** on Casey cleared the lock. **Reset** on Dana changed the row to "New PIN needed".
- Web `/kiosk`: the offline warning appears when the browser goes offline and clears when it comes back.
- Expo (web export), as owner with the pharmacy selected: `/attendance/kiosk-status` shows the same three states.

## Evidence (agy g3, profile default model, no override)

- **Web viewport (not native):** `m3-visual-web/01..10-*.png`, desktop 1440x900 and phone 390x844. The report is `m3-visual-web/final.txt` and `result.json` (completed, conversation `e2fdc1aa-343a-4558-bab9-1f75ab2004b5`). No blockers.
- **Expo web export, phone viewport 390x844 (not native):** `m3-visual-expo/01..06-expo-web-390-*.png`. The report is `m3-visual-expo/final.txt` and `result.json` (completed, conversation `bbd09c04-59b4-4912-b688-90489c9ca37c`). It covers manager `/attendance/kiosk-status` (Ready, Locked, New PIN needed, and the unlock and reset confirmations) and worker `/attendance-pin` (rules text, with 1990 typed but not submitted). No blockers. agy's main finding was **two sections both titled "Worker attendance PINs"**, which M3 introduced. I fixed it: the manager section is now "Manage staff PINs" on Expo and web. I checked the rebuilt export myself at 390x844 (page text). The agy PNGs `01`/`02` still show the old title.
- **Native Android:** not captured. Free RAM was 1.4–2.5 GB of 15.6 GB while other sessions ran. The CT_PR165 emulator (2 GB guest) plus Metro would break the playbook's 90% ceiling. When memory allows: install the dev APK `C:/dev/ctexpo-build/.../app-debug.apk`, run Metro from `m3/frontend_mobile` with `EXPO_PUBLIC_API_URL=http://127.0.0.1:18093/api`, then `adb reverse tcp:18093 tcp:18093` and `tcp:8081`.

### agy web findings (polish; none breaks an owner rule)

1. Unlock/Reset and the dialog buttons are 40 px tall, under the 44 px target at 390 px.
2. At 390 px, Dana's "Reset" wraps alone onto a second line.
3. Status is plain text with no badge, and the ready row has no label.
4. Cancel and Confirm have equal visual weight in the dialogs.
5. The slice's buttons show no visible focus ring (focus order is correct).
6. On the phone kiosk pairing screen, the lower links sit near the fold.
Confirmed good: dialog wording, the accessible names, and the offline banner (role=alert, 14.9:1 contrast, clears on reconnect).

### agy Expo findings (polish; the duplicate title is fixed)

1. Buttons are 38 px tall, under 44 px.
2. Only "Ready" has a coloured pill; "Locked" and "New PIN needed" are plain text with no next step.
3. The confirmation copy is technical ("offline authorization… re-enrolled"), and the buttons are generic.
4. All headings are `h1` in the web export.
5. Disabled buttons have low contrast (about 2.3:1).
6. The worker PIN screen gives no inline birth-year feedback before submit; the server still rejects it on save.
7. 13 px callouts wrap densely.

## Open items for the owner (my call: confirm or change)

1. **Web warning trigger.** It uses the browser's `navigator.onLine`, so it shows when the device loses its network, not when the network is up but the server is unreachable. My call: keep it for this slice. API errors already show on failed actions.
2. **Break action after a reset.** A reset worker is treated like a worker who never had a PIN, so a break action on the kiosk asks for no PIN until they set a new one. This was already the rule for workers with no PIN. My call: keep it.
3. **UI polish** (agy findings 1–6, and the Expo findings below). My call: one small follow-up before integration, not a blocker.
4. Still due on the integration branch: the strict changed-line shared-core audit, and native Android capture when memory allows.
5. `run-local-backend.ps1` should set `$ErrorActionPreference='Continue'` around the python call so it runs under PowerShell 5.1. It is a shared script, so I left it unchanged.

## Running services (M3, started by this session)

Leave these running for the owner's look, then stop them: API `m3-api` 18093, Vite `m3-vite` 5195, Expo export proxy `m3-expo-web` 5198 (`.claude/launch.json`). The disposable PostgreSQL service is shared and was left running.
