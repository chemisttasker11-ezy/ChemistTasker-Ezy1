# Verify five Web worker dashboards and Explorer recovery

Previous exact product source recorded in backup: `36a21b4c8f48760765eddf56acf3cc4b776b3482` (tree `2387d8d36119b15f7af2992ac112d61aa2fd6d54`).

New exact product source: `f1429b28cef82d5ce533531889d2c9b999caa021`.

Expected tree: `f207f825ce4986a69c9c5a1b06d9338631ae39c6`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Explorer overview, working recovery and worker entry
Workspace setup no longer repeats the same public Explorer read, which had hidden intermittent failures. The temporary or malformed response gives a manual reload of the same read, keeping the public board a viable alternative. A denial goes to the rendered Shift Centre public tab without retries or hidden work data. Existing worker-specific summaries remain readable and role-scoped. Exact production Vite build and TypeScript; 18/18 Chromium (8 targeted, including four healthy Vite worker route keys and all Explorer controls), 7/7 Node, 320px at 130% keyboard plus scoped Axe. The unchanged 390px healthy Explorer hero PNG matches byte-for-byte. Strict boundary and API cutover audits passed. No real users, writes, backend access changes, provider, hosted CI, staging or installed-device proof.
