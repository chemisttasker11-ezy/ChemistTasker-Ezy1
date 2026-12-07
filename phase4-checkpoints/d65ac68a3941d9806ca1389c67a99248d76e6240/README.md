# Make Contact and account-information screens easier to navigate

Previous exact product source recorded in backup: `f48a83a9ec03311e0342d24ef9ac5ba0ff79e99d` (tree `4509eb247ae122e4faa4d50a416a4bdc5aa7379e`).

New exact product source: `d65ac68a3941d9806ca1389c67a99248d76e6240`.

Expected tree: `77983d32c1b10a072dfced4cad87fdf0c54be868`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Expo Contact: three mounted candidate profiles, four no-submit Node controls, selected Axe rules and scoped TS passed. Vite account-information: exact Vite build, baseline exposed a heading-order violation, candidate Axe clean, plus six neighboring exact Vite controls and scoped TS passed. Matched healthy visual screenshots are pixel-identical for both. The shared legal shell preserves the existing variant styles; Next runtime was not executed or counted in this wave. No form send, email, account mutation, real credentials, installed verification, deployment or CI.
