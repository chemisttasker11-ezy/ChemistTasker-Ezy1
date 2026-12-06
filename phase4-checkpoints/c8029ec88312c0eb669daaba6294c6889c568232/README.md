# Keep the Expo roster’s branded status and metrics readable

Previous exact product source recorded in backup: `258234223545895ebb0eb98c1c0a456f0c2cea2a` (tree `af9dfb61548edc2345b2dc70e66ab6460cc1c1e7`).

New exact product source: `c8029ec88312c0eb669daaba6294c6889c568232`.

Expected tree: `727ca3f53ef852a7b1df543eb98db37e006ff2b2`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Genjutsu pass: compact Expo roster metric legibility

**Interaction thesis:** Make the manager's current roster status feel confident and immediately legible, without flattening ChemistTasker's established violet, green, typography and card treatment. No motion or new dependency is needed for this operational screen.

- Exact baseline: `216a8a4ae224620b49cc5109f5f05b16ad89b8bb` (reviewed main ancestor `5695f0b0`). Exact candidate: `72e74976c75dcaeac3c4ce784906fca4ba414ebf`, tree `e5738c70805ab74dc7321e587c2096f7104a6655`. Scope: existing `/manager/roster` planner tile typography only. No new route credit or other production surface opted in.
- 320px/140% baseline visually splits PUBLISHED, Assignments and Vacancies, while 390px splits PUBLISHED. Candidate uses the existing MetricGrid reflow with a comfortable tile-width minimum for the workspace only; status gets the top line and supporting numeric tiles sit side by side below at both tested widths. Existing Outfit/Inter, violet/green status tones, page chrome, content and action semantics are retained; the roster content below shifts vertically to make space. No text shrinking, forced single-line truncation, business/permissions/posting change or motion.
- The same actual Expo React Native Web synthetic fixture passed 12/12 on exact base and 12/12 on candidate, including both healthy widths, failure/retry, denied, no selection, true empty, and the planner's actual route to Operations. Added planner geometry requires all three complete labels to occupy one line and fit their tile and viewport at each width. Running the new geometry against baseline product correctly fails at 320px, detecting two rendered PUBLISHED lines. Candidate TypeScript passed.
- Matched real fixture renders: planner headers through the week field pixel-identical above the metrics at both sizes. Planner retry/denied, Operations 320 and 390 healthy, and Operations denied PNG pairs are pixel-identical. Operations retry has only 46 minor pixels different; no product change to Operations. Photos are not present on this operational surface or altered elsewhere. Actual paired healthy render screenshots are the source of the judgment, not mockups.
- Adjacent Node suites 33/38 on **both** exact baseline and candidate with the same five legacy attendance assertions failing; these were not repaired, suppressed or counted as green. Existing compact assignment subtitle ellipsis is separate; it was not changed. No installed Android/iOS, live account, mutation, end-to-end or whole-journey acceptance is claimed.

Independently viewed actual baseline/candidate compact and 390 captures. Candidate uses the existing violet/green card hierarchy and original type, with a full-width status above paired totals. No style flattening or action/rule changes. The compact extra row intentionally moves content below the metrics down; not a pixel-identical whole view. The existing assignment subtitle truncation is outside this check. Production path selects this reflow only on the roster workspace; the existing other opt-in uses the unchanged 108px floor. Integrated files match the isolated verified source. No new route or installed claim.
