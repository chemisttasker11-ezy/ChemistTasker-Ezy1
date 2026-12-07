# Verify Expo Hub handoffs and Web Owner dashboard recovery

Previous exact product source recorded in backup: `1345776511854e4fcdf71e90f13ca9d9b678f18f` (tree `7c76fac01964137c16b7de9da377f27e03c58c78`).

New exact product source: `fa57a9d657237652624bd513c9374db778dda04e`.

Expected tree: `a9cdda7b18b29b3833ca08d35111a15c252b106d`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Test-only changes across disjoint Expo and Web paths, explicitly compared to exact integrated blobs. Eight Expo profiles passed, including two new routes and six inherited controls; the inherited healthy Pharmacist capture is pixel-identical; one direct Vite production profile passed. No alias credit for other public hub paths or the explicit Web overview. Synthetic reads only; installed device and full journey sign-off remain open. Integrated API/strict audits passed. No hosted workflow, merge or deployment.
