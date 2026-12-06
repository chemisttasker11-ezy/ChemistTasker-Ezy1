# Verify linked booking to invoice and polish compact Explorer metrics

Previous exact product source recorded in backup: `1e00df5c8298ac41bf27bfe96f40a398e39fa319` (tree `995a0be5fe08c6d3a638f8ec35939f3f6de8d1f0`).

New exact product source: `c7f658767993503128994857938171e98c3564b3`.

Expected tree: `e570be01502626eae1d2e4b1aaaf30180c9e28f2`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Combined Vite production build and TypeScript passed. The seven owned file blobs match their independently tested source candidates; no unrelated client source changed. Independent visual GO on both slices.

# Web: worked booking to exact invoice draft

Baseline 35cf8fa0d96f60bf34fc0c82f672ee54fb8050d9; exact candidate 711325565d1fc8727989460148b44f9a3edbf177. Loopback production Vite Chromium Headless Shell 153.0.8010.0; synthetic Other Staff technician account with accepted pharmacy membership. Web J08's worked history feeds the invoice action from an accepted booking artifact. This is not a check of payment or checkout settlement, a complete J05/UAT journey, or a claim for an Expo/Next sibling.

Scope:

- /dashboard/otherstaff/shifts/history: actual completed shift card and Create invoice click, first new scoped workbook key.
- /dashboard/otherstaff/invoice/new: actual legacy bridge from that click keeps the exact shift identity into Invoices, second new scoped workbook key. Transition proof only, not stand-alone UI for a different actor.
- /dashboard/otherstaff/invoice: already scoped; add evidence only for linked draft preparation and safety. Don't increase count again.

Baseline two scoped cases confirmed correct accepted booking prefill when eligible, and when absent, an error saying the user could still create an invoice below while leaving an enabled generic Save invoice action and unrelated eligible shift selection. Backend live source rules verified from backend/worker_finance/services.py: the authoritative list is for the authenticated worker's accepted independent contractors using invoice settlement; it excludes billed assignments and may omit a booking for other reasons. A missing source does not establish why. The internal-prefill POST only returns an unsaved template; its current server authority rechecks the exact assignment and possible billing, then returns a request key, source ids and line snapshot, without persisting an invoice.

Candidate keeps the linked form unmounted while waiting for proof, allows a direct return even during a held read, treats access refusal, authoritative absence and temporarily unavailable distinctly, and only offers exact retry where useful. If multiple dates are eligible, don't pick the first arbitrarily: explicit date and time choice. Retry never silently binds a different date. Require exact same assignment in the returned draft and its lines. Successful current scope loads an unsaved linked draft with unchanged invoice editor panels/status; a generic manual invoice still opens only via deliberate New invoice in the list. All finance writes were blocked; exact mock prefills/previews are tracked but are non-persisting operations. No save, payment, checkout, send, real provider, filesystem PDF, staging, physical/device or deploy claim.

Evidence: exact baseline 2/2 scoped Chromium; candidate 7/7 with 0 flaky/retries/skips, actual 390 and 1440 matched frames (one clean scoped Axe run for unavailable card); production Vite build and app TypeScript green; 12/12 adjacent finance/worksheet Node checks. Existing brand/logo, dashboard shell, coral error/warm surfaces, typography and invoice panels are retained. The exact linked flow removes the editable different-source picker after confirmation; retains customer, location/date data and source badge in the ordinary invoice editor. Baseline and candidate browser screenshots are under baseline-receipts/ and candidate-receipts/. No edit outside the new linked gate, its existing invoice composer call path and new focused browser spec.

Additional backward-compatibility regression: 5/5 existing pharmacist browser cases passed, including direct legacy shift prefill, blank manual invoice, consecutive issued deep links and exact retry.

# Explorer compact metric band: readable labels, same role and flow

Before product `7c420c1` as captured in `j01-explorer-mobile`. Exact follow-up commit `1c023b1bc84d8d322c443bd2b5de6eecd7b3acde` atop evidence-only `2727699c157b577c8175639db717a79c852f65be`. Product tree `2b6a957c5efef374d00131873fee309446511c08`.

- At 320px enlarged the old two-column Explorer metrics cut off “Public Opportunities” and split “committed” mid-word. This narrow opt-in stacks complete metric rows only in the Explorer overview at up to 379px. The four tone-colored icon tiles, displayed values, visible wording, date/workspace behavior, typography, high-level card structure and premium hero remain. The shared metric strip's default behavior and all other users are unchanged; the other existing template caller does not opt in.
- Local production Vite rebuild, app TypeScript check and the same real Next/Vite connected synthetic journey at 320px/140% and 1440px passed 2/2, with added visible value, exact column count, all four icons, no clipping and no fragments within Opportunities/committed. No network/request/auth/navigation product code changed.
- Measured compact screenshot delta begins at the metric band, x12–307 and y533 onward; header, text and branded role hero above it are pixel-identical. Settled arrival and reload at 1440px are pixel-identical before/after. The Next invalid-code frames are pixel-identical at both widths. Candidate metric-region captures show all four colors and full labels; the one-column layout intentionally uses more vertical space rather than hiding icons or reducing the text.
- Supplemental visual scope on the same already-evidenced Web `/dashboard/explorer/overview`. No new route keys or claim of installed, hosted, full J01, production or staging acceptance. No live accounts/messages/payments.
