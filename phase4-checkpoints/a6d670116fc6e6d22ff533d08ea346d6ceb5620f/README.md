# Resolve Expo regression fixtures and verify strict client boundaries

Previous exact product source recorded in backup: `54277276f2963cf4b2a60d1b41f11c32e1c27609` (tree `5fdefca09b32d609405b1dc78b964173f674cc70`).

New exact product source: `a6d670116fc6e6d22ff533d08ea346d6ceb5620f`.

Expected tree: `4709ce56a5580d5817d9d826934ae7a705f1d4f4`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Bounded candidate regression check. No installed-device sign-off, real provider use, merge or deploy.

## Restore broad Expo regression checks without changing production code
On the previous exact product-matched root, 1,861 passed and 23 failed among 1,884 CI-selected Node tests. Five test files now mount the actual guarded Login sheet and dashboard helpers, model viewport hooks for Trust Rewards, and carry the same explicit shift identity and publication acknowledgement used by roster validation. Existing behavior and security guards were not weakened. Added cases check role-specific 403 recovery and Login lock/dismissal. The exact fixture tip passed all 1,886 tests across all 138 CI-listed files with zero skips. Exact runtime-matched Android and iOS Hermes bundles exported successfully; these are not signed installers, functional native runs or installed-device proof.

## Strict Shared Core audit against main
The existing scanner incorrectly paired URLSearchParams.get with an intercepted URL literal when both were on the same line of an isolated synthetic Marketplace fixture. Parse the flag separately but evaluate it in the same transport call; no rule or production relaxation. Strict audit against verified main passed, and all five production-component RNW Marketplace browser profiles still passed, including 320px/200% text and lost access.
