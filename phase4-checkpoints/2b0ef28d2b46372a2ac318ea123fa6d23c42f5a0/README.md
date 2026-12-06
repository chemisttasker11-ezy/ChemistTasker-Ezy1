# Return confirmed Expo attendance decisions to the fresh scoped review queue

Previous exact product source recorded in backup: `5f925f27d62f827a0deb04d20dc6eb329baa910c` (tree `e22e062b135c50d398d411d9d026d161d73ee9e9`).

New exact product source: `2b0ef28d2b46372a2ac318ea123fa6d23c42f5a0`.

Expected tree: `9a96bfe316d4508b7361c6a5e092c3b5517738a4`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Phase 4 Expo J07: confirmed attendance decision to fresh selected queue

Source before: `35cf8fa0d96f60bf34fc0c82f672ee54fb8050d9`. Reviewed after: `6861804f5857e9fb86edcbc1f77a2b04ef2ec7ef`; tree `af53856beb112ce3db68c2a4f1a054638eb95da3`.

- **Baseline:** the old detail awaited a new queue read after the backend-confirmed result. Holding that read kept the manager in the old decision route at “Checking recorded attendance”; the fresh review queue could not even mount. A mocked unexpected result also exited the detail as if confirmed. Three new exact route-contract cases reproduced those failures, before the change. The earlier 22 pre-submission RNW cases are not repeated or counted as new evidence.
- **Fix:** only the response status explicitly expected from the chosen attendance operation is treated as confirmed. For the same live focus, clear the stale callback’s row authority and submit no extra read from that just-decided detail. Return using the original queue navigation; the queue starts its normal fresh selected-pharmacy read. Retain reconciliation for failure or a newer focus on the same retained route; older account/session/site responses cannot navigate or unlock actions. This reuses the existing capabilities and functions, with no backend, permission, timing, payroll or write-contract change.
- **Node:** 48/48 exact tests from `scripts/m4-attendance.test.cjs` include held approve/reject through the real wrappers, malformed verdict/readback, old activity guards, reason, clock-out, one write lock, focus and identity. Expo TypeScript clean, using unchanged exact Shared Core source pre-built in the isolated root fallback workspace (source tree comparison passed).
- **Browser:** 3 exact local Chromium/React Native Web connected observations, a 390 old baseline and two candidate controlled journeys (390 approve, 320 at 150% reject). Actual Expo queue, detail and decision wrappers and actual feature/ParityUI/widgets use mock router and safe-area/device/Paper seams; host/browser restricted to loopback only. With a single held synthetic approval/rejection and the queue still held, new code enters the queue and shows neither stale private row nor the unreturned one. After release it shows only synthetic row 8, opens that exact review and reads timeline 79 at the original pharmacy, with no replay. No production request or real manager action. The 390 ready-before/after plates are byte-identical. See `browser.log` for exact selected reads and one mocked write per run.
- **Coverage:** deeper evidence for existing `/attendance/reviews/:id/decision`, `/attendance/reviews` and follow-on `/attendance/reviews/:id`. 0 newly scoped route keys; no physical iPhone or Android, live backend, installed, full journey or final acceptance claim. Not pushed, merged or deployed.

Preserve the existing route inventory. All three connected Expo route keys were already scoped; no installed or actual manager action.
