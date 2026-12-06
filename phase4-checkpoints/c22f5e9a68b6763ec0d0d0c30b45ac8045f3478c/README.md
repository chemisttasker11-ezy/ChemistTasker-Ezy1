# Verify invoice approval and list freshness as separate states

Previous exact product source recorded in backup: `145e0a1d4ae1d6b82cead5b8a3488675e9d084cd` (tree `f01430794a522ceb92511230793963c50e46fdfd`).

New exact product source: `c22f5e9a68b6763ec0d0d0c30b45ac8045f3478c`.

Expected tree: `7cabb46edead807d6d5caea09cf4296ad25b78f5`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Test-only update replaces retired combined alert expectation with two truthfully separate existing outcomes in the production-built fixture. Still checks one exact synthetic approval request, closes dialog, confirms saved approval, shows stale list reload and disables Review and Download for stale row. Exact affected group 9/9 passed on the same product build. No runtime invoice, payment, fee, permission or golden change; no real action, new route or full suite claim.
