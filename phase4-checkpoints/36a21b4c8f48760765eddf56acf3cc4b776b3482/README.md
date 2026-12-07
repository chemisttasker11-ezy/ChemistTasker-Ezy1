# Verify the browser kiosk entry and reconnect guidance

Previous exact product source recorded in backup: `e42bfd37eaf82cc30551b5e5c204558bceb1bed2` (tree `7611c30f8bc0936a1f8c430a9cc81c5835f26bf0`).

New exact product source: `36a21b4c8f48760765eddf56acf3cc4b776b3482`.

Expected tree: `2387d8d36119b15f7af2992ac112d61aa2fd6d54`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Real browser kiosk path
One production Vite Chromium check on the otherwise identical product source: at 320px and 130%, heading stays readable and keyboard moves from the code to the label. No code is entered; the actual connectivity warning appears and clears after reconnect, with no request to an attendance kiosk API. This is test-only and does not alter production setup. Auth is inert in the loopback fixture. This is not pairing, attendance, Windows or post-deploy verification. Existing integrated API cutover and strict client boundary checks passed.
