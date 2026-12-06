# Expo posting dates stay readable from entry to preview

Previous exact product source recorded in backup: `c93a676952caa3eff4a2a4157010c6eb200c6583` (tree `977aa5729ec7c417d2f6a3cf89796f1c19e385d3`).

New exact product source: `0c26006777cc8739f23d657441dcef8f1ab81f2b`.

Expected tree: `4c1f694146c62af06f5cbbe381d586393e777d4b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo posting: date entry to read-only Review

Exact baseline `d44499cd1f99345d345c20d0fee02ef3cb970901` inherits reviewed main `5695f0b0`. Exact isolated source `43ab6c156078b194a690f4f6393c4a4cc9cf80ad`, tree `df76b34acd30641e06398110e8757faab43b82c9`.

| Existing scoped route | Matched React Native Web fixture |
| --- | --- |
| `/owner/post-shift` | Synthetic owner, pharmacy 7, 320 px with 140% text |
| `/organization/post-shift` | Synthetic organization role, pharmacy 8, 390 px |
| `/admin/post-shift` | Synthetic delegated roster role, pharmacy 9, 320 px with 140% text |

- Starts in each actual Expo file-route wrapper and crosses Details, Skills and Visibility into Dates. Before fixing, the owner no-date warning had a top of about 894 px in the 960 px frame but was visually occluded by the sticky controls. The date text was clipped and date targets exposed bare numerals without a meaningful name. Candidate announces and displays timetable validation just above Next (hit-tested in the viewport), keeps the complete compact date on its own row, and uses a named toggle with a real Space press and pressed-state change in Chromium. Native code carries the corresponding checkbox state; native screen reader and installed behavior have not been exercised.
- Equal-time validation sends no estimate request. Entering 09:15–17:45 adds one exact slot for 18 January 2027; the mounted review requests only the synthetic scoped rate estimate and scoped fee preview. These read-only operations use POST transport in the fixture. The actual candidate board preview now exposes the existing expanded Dates card for even one slot, so compact readers can see the full date and time without changing worker-board defaults. Post Shift is present and untouched. Back preserves the original slot.
- Candidate product passed 11 loopback Chromium cases (8 previous private-draft/readiness plus 3 review cases). The exact final committed browser fixture replay passed 3/3 separately. Expo TypeScript completed successfully, and the exact focused posting VM cohort passed 191/191 without skips. Baseline and final collapsed preview controls match across the existing card area; the organization 390 frame is pixel-identical in full, and the two compact frames differ only in the footer focus region. Blank/invalid recovery and expanded Dates are deliberate visual changes. See `baseline/` and `final/`.
- Applied Impeccable Adapt (reflow rather than shrinking or hiding text), Clarify (place the existing validation where recipients act) and Expo Native UI/Router conventions (keep native state, form semantics and exact persona route boundaries). No new motion, field model, product dependency, or redesign.
- The broader pre-existing slot/scope VM suites still produced the same five failures on exact baseline: one old delete-label expectation and four missing commercial-rate module seams; the optional board VM check also shows the same legacy persona section expectation on baseline and candidate. These separate controls were not silently treated as green.
- Synthetic local RNW transport/roles only; no live data, new route count, post, booking, quote, charge, permission change, installed Android/iOS, or complete posting-journey acceptance. Native interfaces and navigation infrastructure are seamed. No push.

Integrated files are an exact match to the isolated verified source. Three existing scoped route entries gain connected RNW evidence; not complete J03 or worker Job Board redesign.
