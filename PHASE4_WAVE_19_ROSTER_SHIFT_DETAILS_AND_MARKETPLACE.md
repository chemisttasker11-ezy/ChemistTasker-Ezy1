# Phase 4 · Wave 19 · Three recovery and hierarchy improvements

Each scoped lane was rendered against the previous exact product using synthetic data, at matching state and viewport. Its evidence identifies the actual test and source. Integrated revision through source checkpoint 118: 067fbb92aa0b37cefac646cb3d7b3a84c5d8383f, tree 9454b2d5afd358ac951cca69e466d82f36031934. Screenshots are exact scoped production/browser captures, not a substitute for full integrated or installed acceptance.

| User action | Implemented improvement | Checks and evidence |
|---|---|---|
| Employer opens a posting from an old link or faces a failed load | A heading and Back to Shift Centre preserve the workspace. A temporary failure alone offers a safe, exact reload. A loaded posting starts with its shift and date instead of jumping over them. | [14 Chromium and 49 adjacent Node checks; matched light/dark and empty control](visual/wave-19/web/WAVE19_WEB_SHIFT_DETAILS.md) |
| Shopper opens a Marketplace listing with or without a photo | Contact stays visible and Report remains a secondary accessible action. Missing photos no longer take up a gallery. Existing sign-in and eligibility rules stay. | [Seven Chromium, five clean scoped axe and 51 neighboring Node; eight real screenshots](visual/wave-19/next/PHASE4_WAVE_19_NEXT_BUYER_DETAIL.md) |
| Worker loads or reloads their Expo roster | A connection or permissions-directory read no longer masquerades as no shifts. Reload restores the correct pharmacy/week; keyboard focus lands on the roster only if the user has not moved it. | [Nine Chromium/RNW, four scoped axe, 33 adjacent/mounted and exact Expo types](visual/wave-19/expo/MOBILE_WORKER_ROSTER_EVIDENCE.md) |

[Independent visual criticism and review disposition](PHASE4_WAVE19_INDEPENDENT_VISUAL_REVIEW.md) · [Exact integrated type checks](qa/wave-19/integrated-types.txt) · [Scope and open release obligations](PHASE4_CLOSURE_MATRIX.md)

The dark desktop “Owner Dashboard” header was already faint in the before-capture; it was a separate shared-shell contrast issue, corrected in [Wave 20](visual/wave-20/masthead/WAVE20_MASTHEAD_DARK_CONTRAST.md), not part of the scoped axe claims above. No Phase 3 write, hosted acceptance, installed-device check, payment, live provider, or deployment happened in this wave.
