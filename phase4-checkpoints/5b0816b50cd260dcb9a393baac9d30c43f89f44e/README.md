# Reconcile Phase 4 with reviewed main

Previous exact product source recorded in backup: `df2afca4e41e00c743ba597dcdc67fd866ea78b9` (tree `e6c3580772c9a8ab9d2e5b677bae37b28daf3144`).

New exact product source: `5b0816b50cd260dcb9a393baac9d30c43f89f44e`.

Expected tree: `1faeef53be301ba4636e75de340bf104a8a04d16`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Merged the exact upstream main into the isolated Phase 4 candidate, not the reverse. One three-way conflict in Expo session handling: preserve stale browser account detachment without affecting the newer account, while keeping the existing Phase 4 session generation subscribers notified. Native logout and kiosk protocol changes are inherited verbatim, not reimplemented. 115 focused synthetic checks passed, including stale tab, fresh browser account, native sign-out and stale response fences. Updated the older timesheet test to assert the actual denied state and the direct My Hours route without exposing another worker. No new route coverage, no installed acceptance, no staging or production actions.
