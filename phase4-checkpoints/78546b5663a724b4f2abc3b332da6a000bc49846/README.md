# Verify Expo role homes and Web entry and invoice recovery

Previous exact product source recorded in backup: `3bd3e306460f4810be756cf6d1e2414a3f59a9c9` (tree `0654a7e715dd04848ff894f8e3b509a95e464a7c`).

New exact product source: `78546b5663a724b4f2abc3b332da6a000bc49846`.

Expected tree: `d00dde19c8d1befb6b4d61b6661681c5ff38ccb7`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact isolated changes were combined only after verifying changed paths and final blobs. Expo: four Chromium profiles (two new and two control) and TypeScript. Web: two exact public entry profiles and two exact invoice detail cases plus four nearby control profiles. Vite build and integrated API cutover and strict boundary audit passed. No credit for other role aliases, Next routes, payment, form submission or installed-device or whole-journey acceptance. No merge/deploy.
