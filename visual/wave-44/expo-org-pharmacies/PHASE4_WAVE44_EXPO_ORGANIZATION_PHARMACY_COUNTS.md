# Wave 44 — Open a pharmacy without waiting for unrelated staff counts

- Exact baseline: ece26f0caa84f5da177eecc5d51c3c4d3e29b1d0 (tree 8546ab29cf8a686aaa0861e9e844fe7c46212ad8).
- Exact candidate: b2e6f10f547fe39cf68699a2d8a29e13a626240e (tree 1c9da648ed43316d815f83543a9d0979591cd747).
- Scope: Expo /organization/pharmacies; no owner route, Web, backend or transport changes. Shared list gains opt-in presentation only; Owner/manager call sites still supply numbers and do not enable the new branch.

## Product and visual decision

The server-approved pharmacy collection already contained the sites and navigation permissions, but the screen remained on “Loading pharmacies…” until every supplemental membership lookup settled. A failure also disappeared as if it were a zero result. Now an authorized pharmacy card can be opened as soon as the list succeeds. Its read-only count shows “Checking staff count…” or “Staff count unavailable” where appropriate. Retrying that count requests only the same pharmacy from the existing membership reader. A legitimate zero remains visually quiet, as before. List failure is not a genuine empty workspace; Edit/Delete presentation still comes from the original list, not supplemental reads.

For the exact visual sequence, inspect glyph-before/slow-enrichment-blocks-cards-390.png against glyph-after/cards-before-slow-count-390.png, then compare the healthy and genuine-empty plates at the same width. Adopted the canonical violet, original visual glyphs, empty treatment and operations density; only a card's state and direct recovery change. Decorative pharmacy glyphs are not screen-reader buttons on the organization route. An initial scoped audit found those inherited unlabeled IconButtons; static icons preserve the pixels. Original native icon API is retained; RNW replay bridges the real pinned MaterialCommunity font/glyph mapping rather than drawing mock glyphs. The inherited 320px Claim/View requests label remains visibly ellipsized with the real icon in both exact sources; its accessible name is complete. That existing navigation presentation is not changed here.

The list publishes after its primary response, not after the slower optional batch. Counts are issued in the existing bounded initial groups; they settle independently in the UI. Scope checks fence late results and count retries across blur/refocus, changed same-user organization authority and signed-in session/identity changes. A matching pharmacy ID in the new request cannot consume the previous request's result. The API authority, list filter and count definition are unchanged. A malformed value reaching the screen is covered. Existing fetchAllPages normalizers may already flatten malformed wire collections before the route sees them; strict transport validation is separate from this scoped recovery and was not claimed or altered.

## Exact verification

- 74 focused Expo/local tests (3 mounted regression tests for this route, plus transport/claims/membership/permission coverage); isolated Expo TypeScript exit 0.
- 17 snapshots per width at 320×900 and 390×900. The controlled delay is an unresolved promise in the synthetic transport. Verified both cards and natural-Tab Open before the sibling resolves, known two and quiet true zero, one count failure while sibling stays valid, same-site retry, malformed app-facing collection, retryable primary failure vs successful empty, blur/refocus old responses, same-account organization and auth transitions, authorized replacement and wrong role.
- Keyboard Retry stays focused during the request, repeat Enter does not issue a duplicate GET, and success returns focus only to that site's existing Open action if the same Retry still owns focus. If the person moved elsewhere, the focused element is left alone. Both widths recorded all three checks.
- Four scoped axe scans per width (healthy, true empty, pending counts, and supplemental count failure) found no violations. Whole-product accessibility, installed Android/iOS, system AT and native gestures were not verified.
- No external connection, real identity data, provider or mutation. Browser navigation is an observed authorized route target in a mock Expo Router harness, not a live navigation or new grant. App route and shared list/content UI are real; shell, native motion, loader, app authentication context and transport are fixture boundaries.

## Replay and recover

Extract the candidate or baseline archive to a fresh folder. Run bash run.sh with CT_PRODUCT set to the absolute exact source checkout, CT_EVIDENCE to a fresh absolute result directory, CT_CHROMIUM to a local Chromium, and CT_AXE optionally to an absolute axe-core/axe.min.js path. Use a distinct CT_PORT for each concurrent replay.

The baseline reproduces the deferral with the same pinned fonts. Browser-only snapshots and JSON traces are in the glyph folders. The patch reconstructed the candidate tree from the exact baseline in a temporary Git index (see recovery-validation.txt). No remote push, hosted gate, live writes or deployment were performed by this lane.
