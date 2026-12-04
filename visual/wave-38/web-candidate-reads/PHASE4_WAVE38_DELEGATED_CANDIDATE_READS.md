# Wave 38 · Delegated roster candidate reads

**Candidate:** `b1f733db65a126383c0fe277ae6b3b2458c993a1` (tree `16b3830479608442d98e34bce85857fc3d159b4d`)  
**Before:** `5d8b425388b8520123cf1cd9355369205a7b761c`  
**Surface:** Vite delegated Roster Manager in assigned pharmacy 101: `/dashboard/admin/101/shifts/active?workspace=internal&pharmacy_id=101` → Manage candidates → 17 Dec → Favourites. Synthetic records only.

## Design and boundaries

A failed member-status read previously substituted verified-looking “0 interested” and empty categories while another date still displayed an actual applicant. The updated tile says **Status unknown**. In the selected audience, a compact semantic notice explains the outage and offers **Retry responses**; other dates and verified rows stay visible, without an aggregate total or fake empty group for uncertain data. Its real accessible text identifies the unknown total; the visual dash is decoration. The 44 px recovery keeps a stable keyboard ring, transfers focus to the checking region while the button is unavailable, and returns focus to a useful destination on completion. Actual terminal 403 has no ineffective retry; verified 200 empty still looks empty.

Retry uses only the original authorized GET for the same shift, date and audience: `/api/v1/shifts/51/member_status/?slot_id=62&visibility=LOCUM_CASUAL`. No adjacent date/audience/board refresh, mutation, or public request. Scope fences prevent same-page stale controls and late responses from crossing pharmacy/session/role or affecting another selected date. Date grouping, post/rate/candidate/booking/offer data, permissions, and business rules stay in their existing ownership. This recovery is not added to the public branch. Existing semantic feedback accents, not a new style system, are used; neither the approved branding nor the healthy layout is altered.

## Exact evidence

- **17/17 Chromium journeys on exact candidate:** 390 and 1440 px light/dark across transient recovery (including a second explicitly requested retry), loaded, verified empty and terminal denied; one additional same-date mixed-audience and late selected-date transition. No live providers, public requests or writes. Baseline **12 Chromium** synthetic comparisons reproduced false-empty, loaded/empty controls, and recovery only after diagnostic document reload.
- **52/52 exact focused logic/hook and neighboring contract checks**; complete Vite app TypeScript and production build passed. **4/4 neighbor Chromium** controls (owner internal and existing student/pharmacist Platform-interest reopen) from the earlier behavior-identical `f859793d` before internal-only focus/visual refinements.
- **8 scoped axe checks:** four focused retry and four focused pending layouts; none reported violations; axe flagged four Retry checks as requiring manual contrast evaluation, which is covered by the following rendered measurements. Exact painted text contrast: **10.901:1 light, 15.339:1 dark**. Measured keyboard focus ring contrast: **9.923–11.122:1 light, 8.084:1 dark** (both widths); pending-region focus **11.122:1 light, 8.084:1 dark**. These are local rendered scope measurements, not general screen-reader or WCAG acceptance.
- All eight matched settled loaded / genuinely empty controls had **0 changed pixels above a 1% per-channel raster tolerance**, including mobile/dark. See `healthy-visual-controls.txt`.
- Before/after at matched viewport/theme: `screens/before-390-dark-partial-selected.png` → `screens/after-390-dark-failed-selected.png`; analogous light and 1440 px pairs. Keyboard action, pending and recovered proof use `after-*-failed-keyboard.png`, `after-*-retry-loading.png` and `after-*-recovered-selected.png`. Plain JSON sidecars preserve fixture facts and actual requests.

## Reproduce

Use the exact source and the existing dependency lock/install. From `frontend_web`, build with `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w38-candidate` and serve the output over loopback, e.g. Vite preview on 46897. Place companion `playwright.local.mjs` in the checkout's `frontend_web/e2e` alongside the checked-in spec. From that directory run `CT_CANDIDATE_RESPONSES_PORT=46897 CT_CANDIDATE_RESPONSES_SCREENSHOTS=1 CT_CANDIDATE_RESPONSES_RESULTS=/tmp/w38-proofs CT_CANDIDATE_RESPONSES_AXE_FILE=/path/to/axe.min.js node node_modules/@playwright/test/cli.js test --config playwright.local.mjs`. A restricted runner can use a system Chromium via `CT_CHROMIUM`; if its single-process mode requires it, run each test separately with `--grep`. Baseline probe is for the original exact revision and deliberately expects the original bug. Contrast: `python3 sample-candidate-focus.py screens`. Verify packet with `sha256sum -c SHA256SUMS`.

This packet establishes the selected Web journey only. It is not evidence for production/staging, the unmodified public candidate workflow, native app acceptance, or final Phase 4 acceptance.
