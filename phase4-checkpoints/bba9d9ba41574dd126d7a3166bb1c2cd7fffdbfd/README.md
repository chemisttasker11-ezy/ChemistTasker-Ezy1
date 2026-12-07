# Carry forward the deterministic overnight roster verification

Previous exact product source recorded in backup: `6e054683940cc423e3705ea2025b91dacd698ebc` (tree `2933b8be0863a61912a14d5197437ae88b6b2bea`).

New exact product source: `bba9d9ba41574dd126d7a3166bb1c2cd7fffdbfd`.

Expected tree: `7dd0e1de3835a1e644d25438f55e01b8298620d7`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact draft 294 test source 4cadb7f4 is carried forward as the only changed file. The approved deterministic test performs its synthetic POST at 07:00 pharmacy-local so the adjacent-period locked guard, not the separate future-hours check, returns 409 and writes no attendance session. All 20 SQLite RosteredRecoveryContracts tests passed with the full migration graph. The candidate has no runtime or migration change. Preserve draft 294's separately recorded Windows review; neither that earlier draft nor this local suite is installed acceptance.

Test-only change. No production logic, draft PR, main, or deployment action.
