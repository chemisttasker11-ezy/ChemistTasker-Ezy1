# Verify cancellation, roster publication and editorial recovery together

Previous exact product source recorded in backup: `a62a57e9ae2a171d53b159cc4d30b609c5d9c4bc` (tree `f5d1b7b6c65910b3b92d723974f1df54836af3da`).

New exact product source: `517d94ca99d3f9d440c6a7d0c16ee04aa05fe789`.

Expected tree: `7deb54a5b5121aaf6cb45dbb24b507a52481b101`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Each owned product/test file matches its independently verified source. Independent narrow screenshots confirm preserved violet/navy and existing recovery hierarchy. Public mobile header differences in unmatched screenshots were session checking vs reconnect labels, not changed branding; both actual articles and photography were intact.

# Wave 92 — Web J09 connected cancellation invoice return

- Canonical baseline: `a62a57e9ae2a171d53b159cc4d30b609c5d9c4bc`.
- Tested candidate: `4e86a1311e0d52ad5efd4a0684995de10b5e41c8`, tree `82df8ee05f57e349dcce48308b5df75d07f8918f`.
- Baseline production Vite: both added scenarios failed on Close, receiving the broad `/dashboard/booking-cancellations` route without either selected case or pharmacy query.
- Candidate production Vite: all 8 Chromium scenarios passed (six existing, two new). Keyboard Enter on a focused owner case opens the exact received revision; closing restores the case path and pharmacy 101. A second fixture removes the selected case before Close: the page shows the explicit unavailable state, does not render the other already-authorised case and offers the existing return to all cases. Assertions: exact auto-open invoice read, exact scoped board read on return, no API mutations. Looped-back production app, isolated synthetic fixtures, no real users or external endpoints.
- Unit: 44/44 across cancellations and route tests, including Next development route handoff and malformed/duplicated case hints; frontend TypeScript and production Vite build passed.
- Matched Chrome screenshots visually inspected: 390×900 (case retained) and 1440×900 (case unavailable), same brand accents, typography, spacing and action hierarchy. The unavailable variant replaces a misleading neighbouring record with the existing calm warning and actionable exit. No new styling, animation or dependency.
- Tracker: eligible scoped evidence for Web `/dashboard/booking-cancellations/:caseId` only; invoice and list already had scoped evidence. Not a full J09, signed-in live, native/installed or hosted acceptance result. No payment, booking cancellation, deploy, merge or push.

# Expo J06: individual prepared-cover publication recovery

Candidate: `f0ec75780b01fbc9158096ac89e391465a3553b5`, direct child of `a62a57e9ae2a171d53b159cc4d30b609c5d9c4bc`. Exact signed-in simulated Pharmacy Manager route `/manager/roster`. Existing route key: +0 coverage. Web comparison: `b124c3a`, preserving read-only recovery from the existing Core/API authority and not borrowing Web's transport or UI.

## Verification

- Actual Expo route and Core adapter, rendered as React Native Web with Chromium 153.0.8010.0 and Node v24.22.3, fixed clock and reduced motion. 1/1 exact-base reproduction: one dropped response left the write button enabled and offered no readback. 4/4 candidate profiles: wrong pharmacy ignored and exact publication confirmed at 320px/140% and 390px; exact unpublished restores the same no-notification option at 390px; 403 drops private rows and mutation controls and leads via keyboard to `/admin-invitations`. Keyboard activates the scoped check, which disables while waiting. Each profile issues exactly one simulated POST and no replay, with all readback requests on the same pharmacy/week. The fixture rejects any non-fixture transport.
- 12/12 existing planner/operations route controls passed; 16/16 adjacent roster/cover/planned-break tests passed; Expo TypeScript and exact-base Shared Core build passed. No changed shared contract.
- Genjutsu Cast/Design Audit thesis: keep this operational screen calm and make “what can I safely do now?” obvious without changing its brand. The matched 390px pre-submit render is byte-identical (SHA256 `651fbdf15f4d7822f826bd5473ed50fedf8ac52976a659c1e94a0bbca2af7479`). Inspected the actual 320px enlarged uncertainty state: readable amber status with one contained violet action, no ornamental motion, keyboard invocation, in-bounds 44px+ control. Existing light warning text/surface is 6.04:1; white on primary violet is 9.21:1 (token contrast). No claim of installed screen reader/dark-mode/large-text device testing.
- No real roster action, payment, notification, deployed permission checks, full J06 chain or installed acceptance. No remote writes or deployment.

Logs: `baseline.log`, `candidate.log`, `adjacent-fixture.log`, `adjacent-unit.log`, `expo-ts.log` (successful silent no-emit). PNGs in `baseline/`, `candidate/`, and `adjacent/`.

# Phase 4 Public: genuine HTTP status for unavailable editorial detail

- Candidate `78f3eff2b74b91f578d5be83e9b1650f913ab861`, tree `ec63fd79bb6555b5758f88dcb9eb91bef8adbc78`, exact parent `a62a57e9ae2a171d53b159cc4d30b609c5d9c4bc`.
- Baseline production build is the previously verified `e4866d1` standalone: `git diff e4866d1 a62a57e -- frontend_web/landing_next frontend_web/shared shared-core` is empty. Only loopback HTTP and local synthetic fixtures were used.
- Plain browser-request baseline yielded 200 for both published records and all four missing/wrong-section combinations. Missing status was not speculative: the body and title showed not found even though the document status was 200. Because the shared journal loading segment sent the first bytes before the article lookup, Next could not change that HTTP status afterwards.
- The two details now use a sibling group without that eager loading boundary, explicitly reusing the journal shell and existing branded not-found/error components. The original loading behavior of the journal indexes remains. No new fetch, cache policy, third-party request, or public route URL. The existing editorial metadata and temporary-outage behavior are unchanged.
- Clean standalone production build including TypeScript passed. Chromium: 14 direct document scenarios (7 combinations × phone and desktop) plus 8 browser navigation cases (both journal index types → published/withdrawn, both widths). Published stories retain 200, their own SEO titles and decoded cover portrait; confirmed missing/wrong-section stories now return 404 with the same branded recovery link, article-not-found title and noindex; synthetic upstream 503 still gives the separate retryable outage state.
- Browser checks used 390 and 1440 wide viewports at 960 height, reduced motion, Australia/Brisbane timezone. Document HTTP status is asserted on direct requests, not inferred from a soft-navigation framework transport response.
- Two existing route tracker rows gain proof depth; no additional scoped routes and no claim of whole journey/release acceptance. No push, merge or deploy by this lane.
- Reproduction captures: `baseline-http.log`, `baseline-browser.log`, `candidate-browser.log`, `candidate-build.log`, fixture logs and matching browser screenshots. Production runner uses the local built standalones and synthetic fixture. No real article edits or live verification.
