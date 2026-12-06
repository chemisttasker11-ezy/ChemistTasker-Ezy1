# Phase 4 sync with approved mobile dependency patch

Previous exact product source: `875bd28dac6096594e6365e82e017ab720979bb6`.

New exact product source: `265a260fc2fbecb1ac37907c0562ebf71d935280`.

Expected tree: `f78a2b4ffc9b2d778044841a1d2fe0ce4e70a68a`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact previous Phase 4 source 875bd28d and approved application main c3d919be are both ancestors of the isolated reconciled source. The four Expo package/verifier files match new main byte for byte; no app source, styles, roles, workflow or prior Phase 4 feature change. Exact expected tree f78a2b4ffc9b2d778044841a1d2fe0ce4e70a68a. Route and installed evidence cannot be inferred from the dependency patch; the prior scoped count is carried without change. Clean isolated npm ci installed all lockfile dependencies and verified applied patches. The dependency verification used the project npm command with workspace-global Node lookup excluded, and passed with zero runtime audit entries. This is not installed-device or release proof.
