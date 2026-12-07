# Keep Expo pharmacy staff and locum lists recoverable

Previous exact product source recorded in backup: `d65ac68a3941d9806ca1389c67a99248d76e6240` (tree `77983d32c1b10a072dfced4cad87fdf0c54be868`).

New exact product source: `3a7d9d3c7de171a895515c71c700cd5941a3534a`.

Expected tree: `2786d5473d5a47ee1baba381511957a5902b4cca`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Twelve exact mounted profiles passed: all six role-specific retry reads, stale pharmacy and account responses, denied access, signed-out and expired-session transitions, and a genuine empty list. Twenty-one auth-root checks and two focused sanitizer checks passed. Normal sign-in accepts only these finite internal team paths and discards arbitrary query context; permission checks remain with the existing role and membership API. No live staff records, mutations, authentication, device installation, hosted CI, merge or deployment. Exact scoped TypeScript passed. Existing compact Invite/Generate Link row clipping belongs to a separate visual follow-up; toolbar accessibility is not claimed in this checkpoint.
