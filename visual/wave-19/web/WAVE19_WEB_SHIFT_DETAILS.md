# Phase 4 Wave 19: Employer shift detail

## Scope and exact source

- J03 standalone posting detail: authenticated Vite under owner, organisation and delegated pharmacy Admin. No posting form, tab design, shell or shared component changes. True-empty Active was a negative control.
- Baseline source: fb443c3b6afd0e3bc6c5e26bcb8c58a9bd7eb945 (tree ad4b2420c2d3d030d433bc71a1a5aaec7586ce7a); runtime: 175456f37782a28e823d2c97dfaf88f54726be68 (tree b969fc906ed0c9bb04ca6fa6fb33246bc6b9f1c9); verified with the only subsequent change, the browser spec, at 64778e126810581a39d511c4bee30514a0c8a577 (tree 162853530fd0abd56aa7c7dfa6dbcde72926af2b). Captures use built Vite code, local fixtures, synthetic names, Australia/Brisbane, matched states and 920px viewport height. No staging/live provider.
- Successful detail used to jump past the pharmacy and date behind the sticky toolbar. Missing IDs had no recovery action. 403, 404 and 503 used the identical list-level network message and Retry. The canonical page title is now visible, a single **Back to Shift Centre** link returns to Active in the same role and preserves the authorised pharmacy context, and the posting starts at its visible top with all existing card actions unchanged.
- Share neutral copy across 403/404 because a protected record may intentionally return 404. No alternate lookup, generic retry, stale data, new-post action or revealing the reason for unavailability. A syntactically invalid ID makes no API request for the posting. Pending displays one detail skeleton, not the empty-list create action. A temporary failure uses **Reload shift details** for the same read; response identity must match the path and superseded reads do not overwrite the current read. Session handling remains in the existing transport and route guard. No change to authority, Phase 3, booking, payment, cancellation, posting mutations or API contracts. Notification links still scroll to targeted Active list cards; standalone details no longer scroll automatically.
- Design-system/brand/Styling influence: PageHeader, Outfit/Inter, DashboardContentState, semantic dark/light tokens and Lucide; no new dependency. UI UX Pro Max informed keyboard routing, minimum 44px controls and narrow/wide measurement. Impeccable Operate/harden informed first rendering the incumbent and separating unavailable from transient. Design Taste is for public or substantially redesigned experiences, not an operational page; native guidance did not change this Web-only batch. Senior handbook guided isolated exact source and adjacent journeys without inferring release acceptance.

## Rendered review

| State | Matched owner pair | What changed |
| --- | --- | --- |
| 403 · 390 light | [Before](before/denied-390-light.png) / [After](after/denied-390-light.png) | No false connection diagnosis; direct return in the same workspace. |
| 404 · 1440 dark | [Before](before/unavailable-1440-dark.png) / [After](after/unavailable-1440-dark.png) | Neutral copy does not disclose why the post cannot be viewed. |
| Loaded · 390 light | [Before](before/loaded-390-light.png) / [After](after/loaded-390-light.png) | Title, pharmacy, role and date stay visible above candidate management. |
| Bad link · 320 dark | [Before](before/malformed-320-dark.png) / [After](after/malformed-320-dark.png) | Context and direct return rather than a dead end. |
| Temporary 503 · 390 light | [Before](before/transient-390-light.png) / [After](after/transient-390-light.png) | Read-only reload names exactly what happens; normal exit remains. |
| True empty list · 390 light | [Before](before/empty-390-light.png) / [After](after/empty-390-light.png) | Byte-identical; “Post a shift” remains for a successfully loaded empty list. |

Implementation and independent visual review inspected real captures. On phone title, recovery and message fit; on desktop dark the unavailable panel and quiet return retain contrast. The shared shell’s existing faint Owner Dashboard caption is visible in both dark captures; outside this patch and the scoped axe claim. The loaded card still has multiple candidate/offer actions that were not re-prioritised here. No whole-product visual rating or acceptance claim.

## Verification and boundaries

- Local Vite production builds and Vite client TypeScript passed (reused installed dependencies; not a fresh hosted reinstall).
- 14/14 synthetic Chromium: 8 dedicated (same-role/same-pharmacy keyboard return for owner, organisation and delegated admin; exact detail reload; pending/malformed; wrong response rejected; 2 scoped axe checks at 320 light and 1440 dark) + 6 existing whole-post cancellation-preview cases (read-only, permission/site, existing pharmacy-local date and delayed response scenarios).
- 49/49 adjacent Node checks passed: posting lifecycle, pharmacy-local date formatting, escalation audiences, checkout read/review and original-date consent.
- To reproduce: in frontend_web build with VITE_API_URL=http://127.0.0.1:8000 and VITE_API_BASE_URL=http://127.0.0.1:8000, then serve the built directory using Vite preview. Run frontend-poster-detail-recovery.spec.mjs and frontend-whole-post-preview.spec.mjs against that local preview, pointing CT_P4_AXE_JS to local axe-core or the two axe checks explicitly skip. Use 920px viewport height, fixture account owner-breadth, shift ID 51, exact source above, and the state/width/theme in the table for matched captures. SHA256SUMS records image identities.
- No live/provider or installed-app validation. No production calls, deployment, remote gates, or PR changes. Combined candidate acceptance remains separate.
