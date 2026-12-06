# Wave A organization attendance wrapper and access heading

Previous exact product source recorded in backup: `14ad6c07e291dc133b3995c56883886d53c092e5` (tree `e265679292f1f9c786f9dc99e36acf9bb962a004`).

New exact product source: `5277267e236bbe4013f2df3838e9c97067399f5d`.

Expected tree: `17324e18a104991e22c34243221f525aabf40180`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact built Vite /dashboard/organization/attendance-reviews at 320/175%, 390 dark and 1440 light. Scoped roster-only organization manager sees only the selected Sydney overnight/local date despite a Brisbane device, switches to a verified empty Brisbane pharmacy, can take the actual scoped Timesheets keyboard action, and has a separate no-access state with link to dashboard. Exact 403 heading hierarchy was the only product edit, opt-in h2 and no style or scope change; measured 403 render unchanged. Nine built Chromium cases green incl four new exact and five adjacent attendance controls; seven scoped axe clean. Seven matched plates, six byte-identical, remaining 12 outline antialias pixels only. Untouched baseline and final had identical 26 mock failures in a separate old 46-test VM suite; not claimed clean. Independent visual GO and exact after-integration Vite production build pass. No live provider, data writes, Windows or native acceptance. Prior Expo receipt 12 browser mounts comprises four baseline plus eight candidate, not twelve per build.
