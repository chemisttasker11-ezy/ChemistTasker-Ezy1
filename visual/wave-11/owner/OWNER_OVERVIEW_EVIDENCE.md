# Phase 4 Wave 11 — Owner staffing and invoices

## Source and verification boundary

- Scope: authenticated Vite Web owner, selected internal pharmacy, `/dashboard/owner/overview?workspace=internal&pharmacy_id=101`.
- Original: `f77d2afd4ea6e1eda284fe7ac0e46e81131b2c53` (tree `ad717fff799e958db2e6d873154954018c6e6ab2`).
- Reviewed lane: `c8ccfb13dfb9cc92a68dc39eca3c0ed28ccbaf7d` (tree `044571c3e354579bf4f47ebf21cdc9165eb20403`), includes regression suite. Root may verify an exact integration point separately.
- Production Vite builds served through Vite preview on loopback. Chromium navigated through the real application route/role with local synthetic API replies and blocked external traffic. Both upcoming dates and recent activity belong to the selected fictional pharmacy; no production, provider, account or payment work.
- PNGs are unedited viewport captures, not comps. Role, viewport, theme and synthetic state matched within each original/reviewed pair; see SHA256SUMS.

| Pair | State | Finding |
| --- | --- | --- |
| `before/after-390-light.png` | 390×960, populated, light | Initial greeting/pill hero and repeated scope pushed the schedule below the fold. Now two dated rows, confirmed coverage, amount owed/count and actual action fit the first viewport. |
| `before/after-1440-light.png` | 1440×960, populated, light | Secondary Pill balance no longer competes with staffing. Finance and its route are immediately readable; calm operational sections retain outlook, activity and tools. |
| `before/after-320-dark.png` | 320×960, populated, dark, long pharmacy name, $912,740.50 invoice figure | Long name and six-figure amount fit; text inherits contrast-aware canonical tokens; schedule's heading and section action keep separate readable affordances. |
| `before/after-390-outage-light.png` | 390×960, synthetic HTTP 503, light | The overview distinguishes unavailable figures from zero work. Outlined Reload is one line, reads only the same pharmacy/workspace and puts keyboard focus on the work heading while the card refreshes. Existing other destinations remain usable. |

## Design and review trace

- Impeccable Operate critique and original premium mandate: replaced decorative duplicate welcome with a clear work heading, selected scope and one primary shift action; prioritised readout and work. Activity and secondary tools are still available. List rows no longer disguise generic Shift Centre navigation as record-specific detail.
- Design System and Brand: current typography, surfaces, contrast, existing spacing and brand primary; opted into compact canonical MetricStrip only for this screen. All other consumers keep default spacing/actions. UI Styling and UI UX Pro Max: restrained data density; ≥44px primary/reload controls, visible keyboard focus and clear narrow card placement. Design Taste reserves marketing treatment for appropriate public contexts, not this operational dashboard.
- Independent provisional critique found that compact metrics looked static, invoice navigation was not obvious, narrow Upcoming shifts wrapped awkwardly, and outage action wrapped and looked like body copy. Final pass adds direction indicators, a visible View invoices label within the existing single button, room for the schedule heading, and outlined one-line Reload with contextual accessible name. The independent reviewer reinspected all four final renders and cleared those points. No changes to Django, Shared Core, permissions, entitlement/error contracts or route definitions.

## Focused verification

- Four exact Chromium checks passed separately: 390, 1440, 320 populated and 390 outage. Populated cases assert stable operated scope, narrow horizontal fit, viewport dates/financial values and sole practical shift destination; keyboard actions reach confirmed shift and invoice routes. Outage recovery moves focus to its page heading and generates exactly one same-scope GET, not a write, then returns to current work.
- Scoped axe scans passed in three populated variants with no violations at tested WCAG 2/2.1 A and AA plus WCAG 2.2 AA tags. This does not establish whole-page/shell conformance, subjective screen-reader quality or all states.
- Vite production build and full Vite application TypeScript passed. Existing oversized-chunk warning remains. No new dependency, network fetch, or claimed runtime speed improvement.
- The independent root performance observation separates the pre-existing initial platform read followed by selected internal read from layout; no change to scope/authentication/API behaviour made.
- This is not delegated-manager, aggregate owner, public platform, Expo/native, full accessibility, backend/PG, real provider or combined Phase 3 acceptance. Delegated admin is a separate route with different authority and needs a separate rendered pass.
