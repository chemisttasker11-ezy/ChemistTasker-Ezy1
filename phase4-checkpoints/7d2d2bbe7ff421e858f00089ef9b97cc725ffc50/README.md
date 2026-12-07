# Keep Expo Discovery retries to one in-flight read

Previous exact product source recorded in backup: `158d290baa6746f351e54db53f55e589a3c7d2f4` (tree `f2fa3ea8cfba9a2c9d954f7615f613ed85c2b7b5`).

New exact product source: `7d2d2bbe7ff421e858f00089ef9b97cc725ffc50`.

Expected tree: `1feb3889303388dd6b49c0a0bc4b2c306570e945`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Nine previously failing Discovery harness checks were reconciled with the existing server-paged public Expo board and deliberate human-readable failure copy. Restored the real shared hook and retained bounded paging, filters, stale scope, role permissions, and continuation checks. The corrected harness independently reproduced one actual defect: duplicate Retry initiated two identical reads and cancelled the first. The fix shares only an exact same-query, same-scope, same-active-session pending promise; changed inputs or identity still abort stale work. An explicit retry after failure remains available and clears normally.

Candidate verified 117/117 focused Node tests with no skips; Expo TypeScript passed against exact Shared Core. Integrated architecture/version audits passed. No policy, healthy visual, workflow, listing/booking data or route-count change. Device and hosted full acceptance remain open. No merge/deploy or changes to draft #296.
