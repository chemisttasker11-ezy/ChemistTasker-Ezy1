# Run compact GST worksheet checks at their intended browser width

Previous exact product source recorded in backup: `9119ea0dc9309dd8981d0f6f0361adee536402a3` (tree `6f3f5310a489358a15af0cd44cf2766bca0f0623`).

New exact product source: `bedf53e035d8b7f2902379c2b1769bc9ed885f96`.

Expected tree: `ff0ae44a62a0404f4e2a4f9ea94d4d6316abde86`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The original default browser was 1440 px while these two tests asserted layout at 390 px. The unchanged original tests passed 2/2 when only the Chromium viewport was set to 390×960, confirming the fixture mismatch. Test-only correction sets that viewport for the two cases. Full affected exact spec passed 6/6 on the unchanged Vite build with scoped Axe and original no-write, overflow and recovery checks. Original broader failure receipt retained and exact supplement matched separately; no full Web suite, tax calculation, golden, deployment or device claim.
