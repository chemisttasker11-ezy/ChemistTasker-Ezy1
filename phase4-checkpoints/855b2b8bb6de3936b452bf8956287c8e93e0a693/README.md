# Verify safe kiosk notice recovery across two Web routes

Previous exact product source recorded in backup: `6fc89a3dc6b5d73e06e9252acc0604db16b98bb9` (tree `7399a5cab780652be7a043447855e2d097d003f3`).

New exact product source: `855b2b8bb6de3936b452bf8956287c8e93e0a693`.

Expected tree: `d727eda5267239330dc907e6bdc71ef41fccdae7`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Web J07
Actual /kiosk-link and /attendance-pin distinguish temporary read failure from unavailable links. The existing code presentation is unchanged; a malformed pairing handoff sends no invalid request. Scoped Retry reads the same old notice only once and is never a redemption or clock action. Keyboard destinations reach actual My Pharmacies or My attendance. Five exact production Chromium cases, TypeScript, 320px/130% Axe zero, and 1440px byte-identical healthy image. Baseline confirms invalid read and no working action. Integrated client/API audits passed. Existing kiosk renderer also rechecked separately: seven offline/reopen/explicit recovery browser cases passed for Wave 124, not installed Windows and no new kiosk route. No real data or credentials, writes, hosted CI, merge or deployment.
