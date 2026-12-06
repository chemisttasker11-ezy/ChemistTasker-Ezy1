# Restore manager attendance and local-time test fixtures

Previous exact product source recorded in backup: `d44499cd1f99345d345c20d0fee02ef3cb970901` (tree `d44765ff2a1dfda40c2f8dc8b0befd4f60ca1a9f`).

New exact product source: `913594414cfa2fdb1eee9927d3126f26449c8cca`.

Expected tree: `b3cad88cc274d3307f5f6aabee8a0e7245696078`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Web attendance manager VM continuation

- Worktree baseline: `d44499cd1f99345d345c20d0fee02ef3cb970901`, inheriting reviewed main `5695f0b0`. Exact isolated candidate: `9f6b4a410c2801c07f7513784012d47201004f18`, tree `b3cad88cc274d3307f5f6aabee8a0e7245696078`.
- Exact untouched baseline two-file cohort was **1/22**: the pure conversion test passed; 21 mounted tests failed before their assertions because the VM didn't load the page's new auth context. Candidate is **22/22** exact two-file cohort; **180/180** across all 11 Web attendance VM files, zero skips or expected failures.
- Explicit synthetic manager identity/router, and the real compiled dashboard path function, enter through the actual route wrapper and mount the returned child. Unpinned manager coverage still exercises its pharmacy picker, approval/rejection and stale row/action protections. The pinned correction fixture includes a second authorized pharmacy so accidentally using default list order can't pass; asserts exactly one read for the chosen pharmacy, timeline 8, one exact Perth-time correction for event 44, and refresh of the same timeline. Existing daylight-saving assertions unchanged.
- Only two test files changed. No production edits, new route credit, real API or attendance writes, visual changes, device or installed Windows acceptance, merge, or deployment. VM acts only on local synthetic fixtures.

Reproduce from `frontend_web`: `env -u NODE_PATH node --test src/pages/attendance/*.test.mjs`.

The integrated source tree is byte-identical to the isolated verified tree. This is targeted synthetic verification, not an installed kiosk or route count increase.
