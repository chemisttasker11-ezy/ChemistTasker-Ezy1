# Restore Expo preflight regression fixtures

Previous exact product source recorded in backup: `aec4d32b397cf4ea35eb0cc475f7a2083db8b447` (tree `676c9d6a3917e73fdd668dbf3f874590962ded0d`).

New exact product source: `51ac8f314c3a1a377729b5e4e2d42e8008c7b53e`.

Expected tree: `97eaf48a0eab8f690d0a6edeab163206488ed9af`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact aec4d32 baseline ran 304 combined local Expo checks: 294 pass, 10 fail. Five test files only updated: restore realistic picker and scoped posting fixture dependencies, match approved fee recovery while checking focus/request content, restore exact Expo board/Explorer visible semantics and strengthen malformed scope/date assertions. Exact local rerun 303/304, zero skips; the remaining true native sign-in modal source check stays red and is handled separately. No product code, route credit, installed mobile, platform release or production actions.
