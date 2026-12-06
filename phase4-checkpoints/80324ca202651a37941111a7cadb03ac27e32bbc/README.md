# Wave A kiosk mixed attendance sync outcomes

Previous exact product source recorded in backup: `3e1ae64eb1cbd7f469041cdca6a7ffa8d350aa6f` (tree `0c4797f25c592f89b76ae459e768a85dc97a9b47`).

New exact product source: `80324ca202651a37941111a7cadb03ac27e32bbc`.

Expected tree: `3182250c07a498a8d79c46df29a0c8f4df6a4675`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The previous product tree was restored exactly from the GitHub manifests and locally re-materialized with current main d4038a56 as parent (local provenance 5438a0d). This renderer-only change was tested on exact built synthetic paired kiosk at 320/150% and 1280. Mixed sync results are individually readable; the manager details region has visible focus and keyboard PageDown, existing Sync Now remains reachable, Disconnect stays unavailable while pending. The full candidate Chromium set 15/15 and scoped axe passed; final presentation refinement reran both targeted cases successfully; two baseline targeted cases reproduced absence of the outcome list and missing 320 scroll focus. Kiosk TypeScript passed. Four of six final healthy controls byte-identical; two empty controls differed by at most seven border antialias pixels only, no text/control/layout change. Independent visual GO. Authorization, local storage, protocol and prior capture/queue mechanics unchanged. No new route or installed Windows claim.
