# Wave A kiosk receipt privacy and focus

Previous exact product source: `47c20980fa1486e0a1f0743120e19a1be3bb2bad`.

New exact product source: `c5e12118e09fee28cf78c00bfa0088ffe0bffcfa`.

Expected tree: `998da7083cb42ddd003391bd3963c195569fe862`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

On the isolated production-mode kiosk bundle with a synthetic Tauri bridge, a queued clock receipt initially focuses and shows the synthetic staff name; after its six-second timer the staff name disappears, focus returns to a blank Staff email or ID input, and the empty form cannot submit. Verified at 1280×800 and 640×640 with 150% root text. One simulated prepare, capture and receipt confirmation, no additional captures, HTTP writes or external traffic. Both new scenarios and 19 existing Chromium controls passed, including scoped Axe receipt and manager checks. Vite kiosk build passed with an isolated loopback endpoint. Test-only diff; no product, Windows runtime, offline storage, signing, or installed Windows claims.
