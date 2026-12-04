# Phase 4 backup checkpoint 135 (work in progress)

- Prior product source c4f72c167e85aeb4e31900974278cc0cd67a8073, tree a10786c073b241785cc993d0d54e70507d7de7c4.
- Apply checkpoint-135.patch (SHA-256 d710991e4bf32e30258701b5a19662c28cd0dfab7909245a79d3992549e653a4) on that tree after recovering through patch 134. Exact expected tree: 10c9718b1959d40d84bee71675f06a6c87f810b0. Detached lane source 976d3650abcda350139142fbccd037b716d01ce4.
- Modified frontend_mobile/roles/shared/hub/PostCard.tsx only. No deleted or new product files. No changes to boards, business rules, or authority.
- Baseline RNW at 320 CSS px and simulated 130% clips the author role even for Morgan Kelly (291 px of text in 242 px) and clips long author/scope labels. Candidate lets author wrap and puts the existing scope below at narrow or large text. Preserve avatar, cover and action authority.
- Candidate matched captures, mounted/native-type checks and independent visual critique are pending; no installed verification. Treat as recovery, not acceptance. Next: inspect avatar/card/badge and focus at ordinary width and enlarged text, run focused proof, address findings, then integrate and preserve exact images.
