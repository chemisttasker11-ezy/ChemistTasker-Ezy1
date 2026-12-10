# Tip update — ShiftsBoard paged empty states + Filters (head `567ff208`)

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), account `asy019@mhs.uwks.ac.id`
- **Source of truth:** `full-pass/delta-567ff208.md` §3.4 + §4, cross-checked against the code at ref `567ff208` (branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`) via GitHub reviewed reads:
  - `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/index.tsx`
  - `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx`
  - `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftBoardPreview.tsx`
  - `frontend_web/src/components/dashboard/DashboardContentState.tsx` (empty-state action = contained primary, `minHeight: 44`)
  - `frontend_mobile/roles/shared/shifts/ShiftsBoard/index.tsx` + `components/ShiftList.tsx` + `components/ui/ContentState.tsx` (mobile empty action = primary)
  - Old head `6c8cec4a` checked for the before-state (web filter control was an icon-only `<IconButton><TuneIcon/></IconButton>`; drawer heading was `Filters`; Clear all was ungated; mobile Filters Pill was already labelled at the old head).
- **Scope:** W35, W36, M106 only. No other screen touched. `state-wave3.json` and `locked-head.json` NOT edited. No gates run (Step 2 pass gates afterwards, per task).
- **Component check first:** no ShiftsBoard library component exists in this file — the only shift-related component is `Card/Shift` (11:14). So, like the #283 terms dialog, the board work is local frames on each screen. No new tokens/variables; all new text/buttons are clones of existing nodes or instances of library variants (`Button/Primary` 9:28, `Button/Secondary` 9:62, `Button/Ghost` 9:96/9:107, `Pill/Chip` 12:39/12:43), so fills/fonts stay variable-bound and on-standard (Inter body + Outfit display).

## What the code says (verified, incl. details the delta summarises)

- **Paged empty states** — saved tab page > 1 and open list page > 1 get their own copy; per-tab copy for saved / interested / rejected / filters-match; out-of-range page shows `Back to first page` instead of pagination; pagination hides while loading and only renders when there is more than one page or the page is out of range.
- **Clear-all gating (web)** — the chip-row `Clear all` renders only when `(loading || displayShifts.length > 0 || !emptyState.actionLabel)`, i.e. it is hidden when the empty state offers its own action (`Reset filters`). Mobile has no equivalent gating: the `Clear all` pill always shows with active filters.
- **Action-label difference between platforms (verbatim from code):** web filters-match action is `Reset filters`; mobile is `Clear filters`. Mobile also has a `Refresh` action on the no-open-shifts fallthrough (only when `onRefresh` exists). Both were built as written per platform.
- **Filters button:** the change is in the **web** board's ≤1024 px branch (icon-only Tune button → labelled outlined `Filters`, `minHeight: 44`). The Expo board already had a labelled `Filters` Pill at the old head (see open question 2).
- **Web drawer:** heading `Filters` → `Shift filters` (with `aria-labelledby`), close button gains `Close shift filters`, width `min(320px, 100vw)`.
- **Retired copy:** the old web ShiftList empty copy (`No shifts match your search` / `Try another location, role, date or rate to discover more opportunities.`) was **not present anywhere in Figma** (verified by full-screen text scan on W35/W36 before and after) — retirement is a no-op here.
- **Extra state included:** the fallthrough `No open shifts right now` / `New shifts show here as pharmacies post them.` (page 1, no filters) is in the code but not in the delta's verbatim list; included on all three screens so the empty-state set is complete.
- **Preview copy** (`No shift preview available` / `Enter the shift details to review the job board card.`) belongs to `ShiftBoardPreview`, used by Post Shift (W30/M83) — **not applied**; see open question 1.

## W35 — Shift Centre — public (26:840)

Board frame `26:869` (was 301 high, now 1690; screen 1440×860 → 1440×2249). Four new frames appended inside the board:

| Frame | Node | Contents (verbatim copy) |
|---|---|---|
| `empty-states — paged + per-tab (tip 567ff208)` | 63:3081 | 7 states, each with condition label (Inter Semi Bold 14), title (Outfit SemiBold 18), description (Inter 14): `No saved shifts on this page` / `Look on another page for saved shifts.` (Saved · page > 1); `No open shifts on this page` / `Look on another page for open shifts.` (Open · page > 1); `No saved shifts` / `Tap the heart on a shift to keep it here.`; `No interest shown yet` / `Shifts you apply for or counter show here.`; `Nothing rejected` / `Shifts and dates you turn down show here.`; `No shifts match your filters` / `Try fewer filters to see more shifts.` + Primary button `Reset filters` (160×44); `No open shifts right now` / `New shifts show here as pharmacies post them.` |
| `pagination — out of range (tip 567ff208)` | 63:3119 | Ghost button `Back to first page` (200×40; web code is a plain MUI Button = text variant) + caption: pagination hides while loading, only renders with >1 page or out-of-range page |
| `filter chips — Clear all gating (tip 567ff208)` | 63:3130 | Pill/Chip `Urgent`, Pill/Chip `Locum` (Selected=Yes, 100×32) + Ghost Small `Clear all` (120×32) + caption stating the gating rule (shows while loading / shifts listed / empty state has no action; hidden when the empty state offers `Reset filters`) |
| `filter drawer — mobile width (tip 567ff208)` | 63:3154 | 320 wide (fixed — see deviation note). Heading `Shift filters` (Outfit SemiBold 18) + `×` close; Secondary (outlined) button `Filters` (140×44, minHeight 44); captions: `Close button: Close shift filters. Drawer width min(320px, 100vw).` and `Heading was Filters. The drawer opens from the labelled outlined Filters button (min. height 44) at 1024 px and below.` |

**Verification:** read-back of all 8 new frames — every title/description/action matches the code verbatim; fonts Outfit SemiBold 18/20, Inter 14, Inter Semi Bold 15 on buttons; button variants/sizes as tabled. Screenshots viewed: empty-states frame, drawer frame, pagination crop, chips crop, full board — all legible, no overlap or clipping. Old copy absent on the screen; terms-dialog frame `32:2859` untouched (dialog copy still present).

## W36 — Shift Centre — community (26:883)

Board frame `26:912` (screen 1440×668 → 1440×2057). Identical four frames (same shared ShiftsBoard):

| Frame | Node |
|---|---|
| `empty-states — paged + per-tab (tip 567ff208)` | 63:3172 |
| `pagination — out of range (tip 567ff208)` | 63:3210 |
| `filter chips — Clear all gating (tip 567ff208)` | 63:3221 |
| `filter drawer — mobile width (tip 567ff208)` | 63:3245 |

Same copy, variants and sizes as W35 (verified by the same read-back pass: all 7 states verbatim, `Reset filters` Primary 160×44, `Back to first page` Ghost 200×40, `Filters` Secondary 140×44, `Clear all` Ghost Small 120×32). Terms-dialog frame `32:2868` untouched.

## M106 — Shifts board (27:2292)

One new frame inserted into `content` (27:2298) at index 4, directly after `view-Community shifts` (27:2324) and before `view-Active shifts`:

| Frame | Node | Contents (verbatim copy) |
|---|---|---|
| `board-states — paged empty states + Filters (tip 567ff208)` | 63:3023 (358×1075; screen 390×1611 → 390×2702) | Secondary (outlined) button `Filters` (140×44) + caption; same 7 states at mobile scale (condition Inter Semi Bold 13, title Outfit SemiBold 17, description Inter 13) with the **mobile** action labels: `Clear filters` (Primary 160×44) on the filters-match state and `Refresh` (Primary 140×44) on the no-open-shifts state; Secondary button `Back to first page` (200×44; mobile code is `variant="outlined"`) + pagination caption; chips row: Pill/Chip `Urgent` (Selected=Yes, 100×32) + Pill/Chip `Clear all` (Selected=No, 120×32) + caption |

**Verification:** read-back of frame 63:3023 — every string verbatim per the mobile code; button variants/sizes as tabled; child order of `content` confirmed (new frame sits between Community and Active views). Pre-existing content untouched: accept-dialog copy (`Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift.`) and terms-dialog frame `32:1314` still present. Screenshot viewed: buttons render correctly (Filters / Clear filters / Refresh / Back to first page / pills); text verified by read-back (see open question 3 on the black-fill render).

## Deviations, decisions and open questions

1. **ShiftBoardPreview copy NOT applied (out of scope).** `No shift preview available` / `Enter the shift details to review the job board card.` lives in `ShiftBoardPreview`, rendered by Post Shift — W30/M83, not one of the three screens in this task, and the task forbids touching any other screen. Needs a W30/M83 pass (or a parent call) to land.
2. **Mobile Filters control — Pill vs outlined button.** The task/delta wording says the mobile filter control becomes a labelled outlined `Filters` button (minHeight 44). In the code that change is the **web** ≤1024 px branch; the Expo board renders a `Pill` labelled `Filters` / `Filters · N` (already labelled at the old head — no Expo change in this range). I built the outlined Secondary button on M106 per the task wording. Step 2 gate to rule: keep the outlined button, or switch M106 to a Pill/Chip instance to match the Expo code.
3. **Pre-existing black fills — rendering note (not changed by this update).** The board/content/view frames on W35/W36/M106 serialize and render with solid black fills (e.g. board 26:869, content 27:2298, view frame 27:2321 — the original view frame renders as a solid black rectangle in isolation). I changed no fill on any pre-existing node, and the new frames are clones of the existing templates so they match their siblings exactly. Consequence: on W35/W36 the new copy is legible (white section cards on the black board, verified in screenshots); on M106 the new text sits on the same black as all pre-existing view text, so in screenshots only the buttons are visible and the text is verifiable by read-back only. Whether to fix M106/W35 fills is a separate item for the parent — out of scope for this tip.
4. **Drawer width repair.** The first build left both drawer frames at FILL width (1054) because `resize()` did not clear the cloned frame's FILL sizing. Repaired in a follow-up call: `layoutSizingHorizontal = FIXED` + `resize(320, height)`; both drawers verified at 320×259 afterwards.
5. **Deliberate presentation choices (for the gate):** empty-state rows are left-aligned, matching the existing board pattern, although the code component centres its content; condition labels (`Saved shifts · page > 1`, etc.) are Figma annotations mapping each state to its code condition, not product copy; the `×` in the drawer heading row stands for the icon-only close button, with its label `Close shift filters` recorded in the caption below it.
6. **No contradiction or P10 UI touched.** M112–M115 untouched. No new components, variables or tokens. No colour or font-size values invented: text sizes reuse 20/18/14 (web) and 17/13 (mobile); buttons reuse library variants, resized only to the code's 44 min-height where the code specifies it.
