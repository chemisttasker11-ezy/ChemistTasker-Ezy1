# Verify attendance review context through the current workspace picker

Previous exact product source recorded in backup: `2896955c4b7e5fe5138b7b3b1c5ded2a236c1bc8` (tree `ae5829a994b4606e42dac06125a0ffdf5ee75b35`).

New exact product source: `216a8a4ae224620b49cc5109f5f05b16ad89b8bb`.

Expected tree: `b492e08fb72055988038b81b33f17c4064a3580e`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The broader local Vite fixture found the older in-page combobox no longer exists on the approved pinned owner route. The test-only repair opens the actual workspace menu by keyboard, selects the second synthetic pharmacy, asserts exact route and accessible current selection, delivers late first-site response and checks it never displays, and preserves the actual second worker's review dialog/exact reads. Exact affected fixture 1/1 passed on the same built product; broad suite still in progress and not claimed green. One test file, no product/permission/snapshot changes, no real actions and no additional route key.
