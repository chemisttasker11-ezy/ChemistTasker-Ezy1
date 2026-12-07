# Restore remaining isolated Web and Next Node fixtures

Previous exact product source recorded in backup: `1bbf93ec1529f29bb423386e071181767128180d` (tree `0696e419d022812af771b0934b504effbc1026d0`).

New exact product source: `57b8c3e7ce1fc8f34f86ef47e400f9fd353aa480`.

Expected tree: `7b6d786ceb1d34ae1104e198dbbbb9335dba143f`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The remaining five affected test fixtures were repaired against the existing product behavior. They preserve and test authoritative read-before-mark-read for chat, scoped private workspace remount/unmount, permission-denied recovery, and the current login sanitizer. No assertion was replaced by a blanket skip and no production code was changed.

Exact local verification on matching lockfiles, freshly built Shared Core and Node 24: 815 Web tests across 51 workflow-selected files, 82 Next tests across 11 workflow-selected files, no failures or skips. The same fixtures produced the remaining 22 top-level failures before correction; previous Wave 110 addressed the other 105 locally. This does not establish a passing Docker/hosted isolated workflow, broader CI, installed devices or deployment. Draft #296 remains unchanged.
