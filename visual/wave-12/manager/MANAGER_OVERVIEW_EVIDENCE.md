# Phase 4 Wave 12: delegated manager overview

Scope is the real Vite `/dashboard/admin/155/overview` journey with a synthetic delegated Roster Manager at exactly one selected pharmacy. Production Vite baseline at integrated `9f6111892e8a8ac7495db1111d6619a92eeaad15`, tree `43725c4539ff6e2282de0fb43257d470ac182985`. The final revised comparison is isolated `446691e10409d3cd8d4337eeaafda328d9bc5f18`, tree `d9f401ec28746432e813e2fa38093bb50b122ccb`. No other role surfaces or workflow files were changed.

## What the original rendered views showed

- At 390 × 960, a 490px optional personal-worker conversion prompt and a decorative welcome pushed actual staffing below the first viewport. The true empty and upstream outage first views looked identical. At other sizes an outage produced false `0` counts, `0 pills per shift post`, and `No recent activity yet`. A synthetic divergent response showed personal `upcoming_stats` (0 today / 1 this week / 2 this month) under pharmacy operations instead of `workspace_upcoming_stats` (4 / 9 / 14).
- The revised page puts selected scope, staffing figures, a post action and staffed tools first. Personal profile options remain available after work rather than implying conversion required for management. `Upcoming confirmed cover` uses the authoritative future count. No invented flags or numbers for unknown reads. Personal pill balance error and staffing error are independent; each refresh repeats only its own GET. Exact delegated route and authorisation still come from the existing session and assignment guards.
- The existing scoped roster, post, Shift Centre, pharmacy management, Hub, chat and optional conversion routes remain appropriate for each assignment. A server-denied overview offers the existing invitations route, not an automatic read loop. No new owner billing affordance or cross-pharmacy activity link. Current session still controls actions and backend authority; no changed rights or server rules.

## Same-state rendered portfolio

All pairs capture real production Vite with matched route, synthetic data and actor, theme and viewport; no concept images. At 320 the width is CSS width and dark theme is set through the actual application's saved setting. Sources and coverage stay separate from physical or provider acceptance. See `SHA256SUMS`.

| Pair prefix | Scenario | Visual conclusion |
|---|---|---|
| `before/after-manager-390-light` | 390 × 960, populated, light | Staffing counts and roster action moved into first viewport with visible authoritative scope. |
| `before/after-manager-1440-light` | 1440 × 960, populated, light | Work and related controls lead; upcoming figures and recent activity sit side by side. |
| `before/after-manager-320-dark` | 320 × 960, populated, dark, long pharmacy name | Title, consistent name, top task and actual staffing remain visible without horizontal overflow. |
| `before/after-manager-390-outage` | 390 × 960, staffing and pill synthetic 503 | No zeros/success claims, and two distinct read-only actions preserve available work. |
| `before/after-manager-390-empty` | 390 × 960, true empty 200 | Zeroes are real; no artificial alerts or unneeded reload. |

## Verification

Vite production build and full Web application TypeScript passed. Seven local browser cases on the final exact isolated source passed; 320/390/1440 populated and dual-outage scoped axe passed. The browser verifies exact selected route/query, workspace-derived numbers, no mutation, confirmed-tab link, one GET per deliberate retry, independent wallet recovery with a real zero, 403 invitation route, and a communications-only assignment not acquiring staffing, wallet or invoice features. This is not whole-shell contrast, release/remote gates, devices, role coverage outside the tested delegated assignments, PostgreSQL, or real accounts/providers. A separate compatibility smoke on the preceding isolated state passed the original manager scope and optional profile journey; final screen tests preserve those controls. Browser source is `frontend_web/e2e/frontend-manager-overview-polish.spec.mjs`.

Material guidance: Phase 4 no-dead-end rule; Senior Package Testing matched source and local paper-trail; Impeccable Operate and craft-floor for real work before welcome, hierarchy and actual rendered effects; Design System/Brand/tokens and UI Styling for responsive canonical cards, links and metric band; UI UX Pro Max for role-specific recovery, keyboard-visible targets and verified contrast. Pinned Impeccable detector supplemental, not visual approval.

## Independent critique and refinement

The independent reviewer compared the rendered 390 light, 320 dark, 1440 and empty/outage states, then requested eliminating the duplicate Today readout and fitting the three shortcuts as a cohesive group at 390. The final production render keeps Today once in the staff figures, preserves the exact week/month values, and uses visible Roster/Shift Centre/Hub with the existing explicit accessible action labels. Chromium verifies the 390 Roster and Hub controls align as one row and retain 44px minimum height. The separate optional profile buttons keep their explicit options and now also use 44px minimum height. No change to the shell's inherited display of admin level text.

The independent reviewer opened all five final actual captures (390, 320 and 1440 populated, 390 true empty and dual outage) and reported a scoped GO. Both visual findings were resolved in the rerender. This is not another platform's or the whole product's acceptance.
