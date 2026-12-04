# Wave 24 independent review

Scoped to the actual matched synthetic views and declared test fixtures below. This is neither whole-product design approval nor installed-device, provider, or production acceptance. The reviewer did not implement these changes. Main and Phase 3 were not part of this review.

| Surface | Exact lane source | Disposition |
|---|---|---|
| Web pharmacy editor | Runtime `b6e2c923c3fd0497eed41f7365c3eeb99aeb44fa`; test tip `38dca6d7` | **GO** for theme/readability and narrow form only |
| Expo Owner Home weekly roster | `f3ffd0ef`, runtime `58f715cc` | **GO** for RNW readable rows and scope retention; installed remains open |
| Next public shifts board | `2c942ed08c7c59b4513b446c67ee8e7a71b7a060` | **GO** for query/pagination correction without visual redesign |
| Next public Talent Board | `c70dad6b7b9acd7e4d7623a930d5185846dc695e`; focus runtime `6f278857` | **GO** for exact query, focused-pager Chromium recovery and healthy visual freeze |

## Web pharmacy editor

I reopened both ordinary and direct proprietor editor captures at 320 CSS px with 130% text, and checked 390 dark and light. The original navy dialog and existing violet action hierarchy are intact. The direct proprietor view still reaches the exact checkbox, and all critical labels and Save/Back/Next are readable instead of clipping. The final narrow font scales, and labels for Australian mobile and AHPRA wrap inside the field rather than colliding with the boundary. The ordinary editor shows a clear focus outline; the taller form naturally scrolls. There is no claim of pixel-unchanged light: Next is intentionally stronger in both themes. The ordinary capture's Maps message reflects the fixture's blocked script, not a provider test.

The measured dark contrast change is material: title/body/checkbox text 1.09→14.36:1, field value 1.02→15.96:1, field label 3.80→9.03:1, selected tab 1.44→6.02:1, and Next 3.02→9.21:1. This is element-level evidence against 4.5:1 normal-text AA, not a whole-dialog or WCAG certification. Final log: 18 Chromium checks, including keyboard, scoped axe, and negative permissions. No new write/retry, SMS or membership authority. See `../wave24-dark-editor/`.

## Expo Owner Home

I inspected actual original/current/refined 320/130 captures. At the narrow edge, the original names such as “A…”/“C…” and cut-off pharmacy prevented meaningful identification. The final row wraps the complete worker name beside the existing portrait and arrow, then gives pharmacy-local date/time and the complete site full-width lines. That is a functional typography refinement, not a new card system: the illustrated lead, portrait, and exact route are retained. Normal-density 390 geometry and the payment masthead remain unchanged; the standard payment viewport pair was byte-identical (SHA256 `255ecdf029d0e0dd97fc1218c86d2b6e3aa8c0d1d7c8bcd9af4af6258ce3f4ac`). No broad change to other shared-row consumers. Verified evidence includes exact selected/all scope and the exact shift route as well as five scoped RNW axe checks. This is not iOS/Android installed, OS text scaling, or screen-reader device acceptance. See `../wave24-expo-owner-density/`.

## Next public shifts

Matched rendered 390 and 1440 healthy start, page two, and refined filter views preserve the public board's composition, identity and actions. My own pixel check found matching first-390 and all three 1440 frames; filtered-390 and second-390 differed in just 17 and 36 pixels at interaction-control edges, with no composition drift. Other capture runs can be byte-identical; I do not rely on byte identity for all mobile states. Source changes query/debounce coordination, not styling or healthy UI. The fixed tests cover eliminating the old unfiltered page-one GET and rejecting its stale response; organization and sign-in/return controls stay separate. See `../wave24-public-boards/`.

## Next public Talent: visual freeze and follow-on review

Healthy 390 and 1440 PNG pairs have identical hashes. I opened the 390 evidence: the actual portrait, pastel treatment and navy hierarchy are preserved, not flattened. One pin for a separately authorized visual pass: the existing small-screen specialty-chip cluster overlays the floating “Skills that make a difference” callout and obscures the description's continuation. This is visible in both exact healthy views and is **not** a Wave 24 regression; a visual change here would violate this batch's freeze.

Synthetic 503 exact-filter trace changes from an implicit page-one reset to `1,1,2,2` with the same Harbourview search; 403 remains `1,1,2,1`, and the unavailable shared URL only removes its reference after the explicit Browse action. No writes/external calls in these fixtures. Independent review caught that the original proposed error screenshot showed footer and a blank content gap, not Retry: after activating the bottom pager, removing the results made the browser clamp the viewport to the footer while Retry remained above it. The keyboard test's programmatic focus did not prove users would find it. Do not use that initial screenshot as a visual acceptance artifact. I reopened its superseding exact `c70dad6b` capture, `../wave24-public-talent/after/transient-390.png`: the focused Retry action now appears near mid-viewport, alongside the complete failure text and original Harbourview query. The runtime only moves focus after the focused standalone public pager disappeared and the exact requested page failed transiently, and the delayed case confirms Search keeps focus when the visitor moved it. 390 and 1440 healthy hashes still exactly match. The existing card, copy and control were not restyled. This scopes GO to the tested Chromium focus behavior; mobile Safari or a pointer path where the pagination control never acquired focus was not demonstrated. See `../wave24-public-talent/`.
