# Native session-return parser recovery — 30 November 2026

The original unpublished `f101bc78d194d7c59954b4f16c75adb0bd2252ba` was unavailable. This narrow reconstruction fixes its two documented defects in `utils/authReturnRoute.ts`:

- The session route's nested optional-segment regex exceeded the isolated VM's 1-second execution limit on a 20,000-character invalid suffix. The replacement uses one unambiguous character class plus the existing duplicate-slash and forbidden-route checks.
- Unicode line/paragraph separators were trimmed or discarded with fragment text before rejection. They are now rejected with the other control characters before any normalization.

Positive controls preserve normal internal session paths, allowed query data, existing limited public routes and valid referee capabilities. A suspected extra referee-token terminator issue was tested and **refuted**: the existing JavaScript anchored token expression already rejects those characters. No token semantics were changed.

Evidence on this patch: two new defect tests fail on the prior source, while the independent token positive/negative control already passes there. After correction, the actual auth-return, native referee and referee-notification cohort passes **39 / 39**, zero skipped. Expo TypeScript passes. The test uses a bounded VM timeout so the negative backtracking proof cannot hang the runner. Existing route/API assertions remain intact.

This is focused source/component evidence; the cumulative native runtime and final M17 acceptance remain separate.
