# Expo feedback route checks

From the repository root, after the normal frontend dependency installation and
Shared Core build, run `node frontend_mobile/scripts/fixtures/feedback-route/check.mjs`.
Set `CT_CHROMIUM_PATH` to an installed Playwright-compatible Chromium binary if
needed; set `CT_FEEDBACK_EVIDENCE` to capture screenshots, and `CT_AXE_SCRIPT`
to enable checks of the changed recovery controls. The Vite runner binds only
to loopback, port 4444 by default (override with `CT_FEEDBACK_FIXTURE_PORT`).
Local worktrees reusing installed modules can set `CT_FEEDBACK_FIXTURE_WORKSPACE`
to the directory owning those modules. No CI registration or production access.

Actual Expo file routes `/ratings` and `/shift-reviews` are rendered under React
Native Web with the real Paper theme, Inter/Outfit font faces and Shared Core request
adapter. Native stack/navigation, storage and device animation have test seams.
Navigation assertions end at the requested destination. The strict synthetic
transport permits only scoped GETs to the expected endpoint, rejects all writes
and never opens an internet connection. Browser requests outside loopback are
blocked.

Covers healthy feedback, real empty, target-scoped permission refusal, exact
missing ratings page versus transient/unknown 404 retry, and recovery without an
extra private request. `--baseline` is a characterization mode for the original
source with this fixture copied in; it asserts the earlier dead-end and ambiguous
review responses instead of accepting them as candidate behavior.
