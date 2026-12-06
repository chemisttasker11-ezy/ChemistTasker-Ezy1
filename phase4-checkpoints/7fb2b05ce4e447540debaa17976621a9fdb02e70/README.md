# Restore kiosk attendance VM verification

Previous exact product source recorded in backup: `85a756fa19590fa1be7b0afa10985d3224c0aa6f` (tree `6e7aaa2f9ab5086756e91069006f19623e8be541`).

New exact product source: `7fb2b05ce4e447540debaa17976621a9fdb02e70`.

Expected tree: `f91df087f5d2fc187685b68d819d23bb47e4b531`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Kiosk attendance verification harness restored

- Baseline: `f0b322ddc16f4c1f6f57c74496f9348232261486`.
- Verified candidate: `bf20ab8ad495616fb098625dbb846287713eb158`, tree `6249c6371efa327f446f584e96f1ddd5b3816544`.
- Only `KioskDoubleClock.test.mjs` and `KioskEvidenceReview.test.mjs` changed, under the Web attendance tests. No production edits, writes to a real account, deployed software, or Windows installation.
- Ran the original four VM files: `KioskDoubleClock`, `KioskEvidenceReview`, `KioskLocumGuidance`, and `KioskPairingDialog`. Exact untouched baseline reproduced **85/91** (one stale copy and five auth-context boots). Restored original **91/91** after fixing six stale assertions or harness boots; final **94/94** after adding three exact route-scope regressions. No tests skipped or converted to expected failures.
- Existing rejected and mixed-outbox cases now assert that rejected punches were not applied and direct users to check ChemistTasker attendance records. The prior independent checks for warning severity, upload queue and no false success or raw diagnostic remain intact.
- Explicit synthetic manager identity and router boundary restore real mounted component tests for selecting a pharmacy, rejecting stale evidence and PIN responses, clearing stale approval dialogs, and refreshing after an uncertain PIN update. Added pinned authorized scope proof (only the requested site's provisional, evidence and PIN reads), outside-membership no downstream read, conflicting URL no read, and actual click dispatch to manager's existing invitations destination for the denied links.
- Separately observed 21 fixture boot failures across `ManagerLocumReview.test.mjs` and `m4Correction.test.mjs` when probing that unrelated cohort. These are outside the four-file suite and are not repaired or claimed green here. Missing manager page dependencies are explicit harness errors, and do not establish an app defect.
- Synthetic VM verification of existing renderer and manager attendance behavior. The manager action assertion covers the real component and destination path, not the mounted destination page. This does not add a tracked route key or verify a real offline kiosk, native Rust bridge, official pairing, attendance write or installed Windows.


Integrated source retains the isolated exact test files. Scope is explicit. The broader adjacent fixture failures remain visible; no product or visual change, no added route credit.
