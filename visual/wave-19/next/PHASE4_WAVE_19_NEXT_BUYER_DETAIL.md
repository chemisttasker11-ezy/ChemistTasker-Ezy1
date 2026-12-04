# Phase 4 · Wave 19 · Public Marketplace buyer detail (J11)

**Objective:** A shopper should recognize the listing and see whether/how they can contact its seller, without losing access to the safety report. Scoped public Next product polish, not Phase 3 or release acceptance.

**Exact baseline:** `fb443c3b6afd0e3bc6c5e26bcb8c58a9bd7eb945` (tree `ad4b2420c2d3d030d433bc71a1a5aaec7586ce7a`).  
**Exact lane tip:** `ad4cb47d9d40703ae392e82f197ca4f4d96fc8c7` (tree `e6857a08026b2ca6e4c0b32519e80eed3e5b483f`). Keep this evidence tied to the scoped source and identify the separate integrated/acceptance source truthfully.

## Findings and decisions

- **Phone, loaded with and without real media:** both actions shared a sticky bottom offset and stacking level. The later (Report listing) control covered the primary contact action, including after arriving from Browse normally. Both actions now follow natural document/Tab order and do not overlay each other. Contact keeps the existing branded primary treatment. Report is a restrained, visible 44px control and remains a button operating its original accessible disclosure; opening and Escape still put focus where expected.
- **Loaded with no media:** a 330px phone/480px desktop box communicated only “No photo available.” That note now stays readable beside listing facts and does not require a gallery-sized blank. The text-only desktop composition uses a centered reading measure instead of manufacturing a second column. Actual gallery media still gets a stable aspect ratio; contents, access and image resolution paths are unchanged.
- **Readability:** compact fact rows with wrap boundaries on narrow screens, balanced existing Outfit titles, readable trust language (“We check your identity, mobile number and role before you can trade.”), and the public layout owns the only main landmark. Existing listing, area, price, condition, permitted recipients, delivery and backend checks remain in place.
- **Influences:** repository Design Decisions/brand, design-system and ui-styling guide the existing type and semantic tokens, navigation focus and primary/safety-control hierarchy. The Impeccable Polish/Craft Floor references prioritise the task-blocking overlay before superficial styling; the vendored launcher did not execute in this checkout, so no detector result is claimed. UI UX Pro Max local layout guidance informs preserving media aspect ratio while removing the artificial placeholder. Design Taste used only for the restrained critique of a public existing surface, not a redesign. Expo guidance is not applicable to this Next scope.

## Matched actual-render portfolio

All screenshots are Chromium serving the actual standalone production Next build at loopback, with anonymous buyer, light, Australia-local fixture data, reduced motion only for equivalent captures, identical widths/heights and fixture within each pair. The photo pair deliberately uses a **purple pharmacy scrub top** listing and the already-vendored workwear photograph, with matching alternative text. No concept imagery, personal identity or external provider traffic.

| State | Viewport | Before | After |
|---|---|---|---|
| No photo, mobile | 320 × 844 | [image](before-missing-320.png) | [image](after-missing-320.png) |
| No photo, mobile | 390 × 844 | [image](before-missing-390.png) | [image](after-missing-390.png) |
| No photo, desktop | 1440 × 960 | [image](before-missing-1440.png) | [image](after-missing-1440.png) |
| Workwear photo | 390 × 844 | [image](before-photo-390.png) | [image](after-photo-390.png) |

See paired JSONL measured offsets. Component assertions underneath do not depend on a screenshot looking good.

## Scope and boundaries

- This is the ordinary buyer route `/marketplace/items/[id]/[slug]` entered from catalogue Browse or by direct URL; not seller management, paid trade, ethical exchange, admin, shared shell or installed Expo. Catalogue state retention beyond the existing Back behavior was not redesigned. An unavailable individual photo, additional gallery combinations, end-to-end real eligibility/login and report/enquiry writes remain outside this batch.
- Existing read retry and unavailable handling are regression-checked. Report disclosure only: no report sent. Anonymous contact still returns through the existing same-listing login URL. Browser fixture blocks every non-read API request and every off-origin request. No payments, provider integrations, remote checks, staging or production.
- QA: exact production webpack build, standalone TypeScript, Marketplace Node contract tests, then focused Chromium via catalogue/direct entry, scoped axe, keyboard, visible focus, width, intact listing facts and read/request count. Exact logs and replay scripts beside this report. Scope beyond the above and combined/device acceptance remain open.

**Result on this exact lane tree:** production Next webpack succeeded with its existing reused-dependency file-tracing warnings; standalone TypeScript passed; 51/51 adjacent Marketplace Node contracts; 7/7 focused Chromium tests, including five clean scoped axe runs. At 390px with no photo, listing heading top moved 587→208px and price bottom 767→331px. With a real repository fixture photo, the purple contact button is fully visible by y=803 at 844px viewport and Report no longer covers it. At all matched viewport widths, `documentElement.scrollWidth` equals the requested width. This is scoped GO evidence, not a score for Marketplace or release.

**Independent visual disposition:** Scoped GO after reviewer re-opened the final 320px and 1440px text-only renders and corrected matched 390px workwear photo pair. The reviewer’s fixture credibility issue (title/alt matching the photo) was resolved and re-reviewed. Original outage copy remains a separate future polish opportunity, not a release waiver.
