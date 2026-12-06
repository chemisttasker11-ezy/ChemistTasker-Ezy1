# Restore Shared Core team-cover acceptance fixture

Previous exact product source recorded in backup: `108b77856e0c54ec186cebe42676792ab89101b5` (tree `ddf60b78fbfe7c8ee27a926dfea44fd0b85fcd7d`).

New exact product source: `4da6b090883b3dfe460c816885b8609eee85ec37`.

Expected tree: `d61fda322b51e1c6b8fdd154bae5767d356d174a`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The exact preflight tree before this change compiled and passed 1,239 of 1,244 Shared Core tests. All five failures booted the real Web TeamCover component against a stale test harness without its router import. This test-only repair models React lazy state, router context and browser session boundaries, preserves wrong-pharmacy/approval/retry assertions, and adds a held-review session-change check. No runtime code or behavior changed. Exact local Shared Core TypeScript build and Vitest --maxWorkers=2: 135 files, 1,245 tests passed, no failing cases. No new route count, no real decisions or publication. This is one full local suite, not the full Senior Package, deployment or installed acceptance.
