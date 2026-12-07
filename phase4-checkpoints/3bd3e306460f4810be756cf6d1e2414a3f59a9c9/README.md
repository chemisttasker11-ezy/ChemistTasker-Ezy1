# Verify Expo worker root entries and Web role-specific Learning and Rewards

Previous exact product source recorded in backup: `bbf9090cf55128a86d149a7cf0e57c7c9790aa9c` (tree `350632c20179f4e602b203678ee7ec56cc579116`).

New exact product source: `3bd3e306460f4810be756cf6d1e2414a3f59a9c9`.

Expected tree: `0654a7e715dd04848ff894f8e3b509a95e464a7c`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Expo: two exact mounted role root paths plus two inherited controls, four green. This uses actual RN source with narrow shell fixture; no provider/device/onboarding auth sent. Existing brand and 320/140 keyboard verified. Web: two exact mounted plus combined 10/10 Learning and Pills profiles. Reward scope is UI context; unchanged account reward GET, no new pharmacy-scoped reward semantics. All fixture diffs only, syntax and integrated architecture/API audits passed. No redemption, learning enrollment, read of real users, write, CI, merge, installed-app or deployment.
