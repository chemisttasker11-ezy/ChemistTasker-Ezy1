# Verify pharmacy-scoped worker roster recovery across two Web roles

Previous exact product source recorded in backup: `c58969c8e080c1588e94b8634c58f7f91f75c2a6` (tree `5a840b4c9725d4fcd7a5c2524afcfc638d803eb0`).

New exact product source: `462dff7c9a448971a306f906d3b2ab503f19f9ac`.

Expected tree: `9f8b76bf036bb248ac57fea58214955c7c79d34d`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Web J06 worker roster
Actual pharmacist and Other Staff routes distinguish a failed pharmacy discovery from confirmed empty. Retry keeps the requested authorised pharmacy and original week as well as pharmacy-local time in a UTC browser. Confirmed empty and denied have a real role-appropriate destination via Memberships. Two baseline controls and four production Chromium cases passed on retained scope. Vite build, full TypeScript, 320px at 130% scoped Axe clean, healthy 1440px view byte-identical, strict integrated API and boundary audits passed. No writes, live providers, hosted CI, merge, deploy, whole journey or devices.
