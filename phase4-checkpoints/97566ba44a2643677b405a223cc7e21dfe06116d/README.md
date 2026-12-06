# Verify connected kiosk offline recovery and keep Disconnect accessible

Previous exact product source recorded in backup: `5b961dd50627e4eb09560d58190e8aa914027017` (tree `101966fd54077fd4acd4913b36233fd3fd0e3f52`).

New exact product source: `97566ba44a2643677b405a223cc7e21dfe06116d`.

Expected tree: `9a06d6822f89e8fbf06ab20426ecc164edfe13c3`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Connected standalone kiosk: offline capture to acknowledged upload

Exact isolated base `1c66bb2b29cc03a8cd0b88d6f08470f54583db31`; candidate `e6ab6700dd641b3e335df1c06d554453dfbe76e8` tree `5d9fa4266eb7e4a6d9315dc3bdceabac1254838a`. Only the existing disconnect control's accessible name and its decorative busy spinner semantics change at runtime; no visual/sync/authorisation change. Baseline browser reproduced at both widths: during a held upload the disabled destructive control becomes unnamed (spinner is its sole content). The exact regression now verifies that the action remains named, blocked until verified queue clearance, and never invoked. The settled queue-state captures at both widths are byte-identical before/after.

Two Chromium 153 standalone acceptance-build cases passed (1280×800 / 100%, 640×800 / 150%, reduced motion, fixed time, no retries), four scoped Axe checks passed within them, 94 adjacent Kiosk Node cases passed, kiosk TypeScript and production-mode Vite UI build for the acceptance renderer passed with the acceptance profile and 127.0.0.1 only. In one connected fixture: actual pairing UI → known synthetic worker clock-in → paid break locally queued when offline → expired mocked grant/transport interruption does not show a stale or fabricated receipt → clear worker data, reconnect, deliberate re-entry after fixture-established no prior record → manager PIN → lost upload response → held explicit same-batch readback → already-received status without claiming confirmed attendance. The stub recorded the original event IDs once and both upload attempts; no premature disconnect or automatic repeat. No request left loopback. The Tauri bridge and receipt/deduplication outcomes are simulated; no real Windows install, SQLite/restart, native/offline authority behavior, manager investigation, backend or device writes, live calls, staging or deployment. This is deeper existing standalone kiosk route evidence, no new canonical route credit.

Test setup: build `frontend_web` with `KIOSK_BUILD_PROFILE=acceptance VITE_API_URL=http://127.0.0.1:4389/api/v1 npm run build:kiosk-ui`, serve `dist-kiosk` on the same host/port, and invoke the Playwright spec with `PLAYWRIGHT_KIOSK_ORIGIN=http://127.0.0.1:4389`. `CT_KIOSK_AXE_JS` points to a local Axe script when running accessibility checks. The additional renderer test only opts in with a standalone origin; it does not replace existing browser or installed-device suites.

The scenario strengthens the existing standalone renderer route; it does not add route credit or constitute Windows/native acceptance.
