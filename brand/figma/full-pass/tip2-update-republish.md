# Tip-2 update — republish review (567ff20 → f74eaa08): W29 + M36

- **Head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (branch `phase3/acceptance-20261202`, merge of PR #284).
- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), account `asy019@mhs.uwks.ac.id`.
- **Scope:** ONLY the republish-review changes in this range (delta §3.3 / §4, W29 + M36). No other screen touched; no review findings fixed; no code changed (read-only GitHub reads).
- **Code verification:** every string below was read at `f74eaa08` via GitHub `get_file_contents` before drawing. Host files: `frontend_web/src/components/roster/RosterRepublishReview.tsx` (new, 36 lines), `frontend_web/src/pages/dashboard/sidebar/RosterOwnerDialogs.tsx`, `frontend_web/src/pages/dashboard/sidebar/RosterOwnerPage.tsx`, `frontend_mobile/features/parity/roster.tsx`, `backend/workforce/roster/validation.py`, `backend/workforce/roster/coverage.py`, `backend/workforce/roster/v2_views.py`.

## W29 — Workforce roster (node 25:714, dashboard page 23:2)

Size **1440×762 → 1440×1254**. Content frame 25:738: 698 → 1190 high. Nothing pre-existing was removed or reworded; the blocking-error panel (25:755–25:759) is byte-identical.

### New section `republish-review` (95:1540, 1104×409), appended to content after the blocking-error panel

Mirrors `RosterRepublishReview.tsx` (new file), rendered in the assignment options dialog (`RosterOwnerDialogs.tsx:460-464`; handler `RosterOwnerPage.tsx:442-457` returns warnings instead of snackbarring).

| Node | Content |
|---|---|
| 95:1541 (title) | "Republish review" — mirror label from the component name, not code copy |
| 95:1543 (label) | "Republish notification" — `RosterRepublishReview.tsx:23` (`<InputLabel>Republish notification</InputLabel>`) |
| 95:1544 (select-field) / 95:1545 (value) | Closed select showing the default "Assigned worker" — `RosterRepublishReview.tsx:24` (`<MenuItem value="worker">Assigned worker</MenuItem>`); default `useState('worker')` |
| 95:1546 (caption) | "Options: Assigned worker · Whole team · No notification" — the three options verbatim, `RosterRepublishReview.tsx:24-26` |
| 95:1547 (warning Alert) / 95:1548 (message) | "Worker Alex Chen is retained on approved leave, not counted as cover during that time." — `RosterRepublishReview.tsx:29-31` (`<Alert severity="warning">` listing each warning message); server message `backend/workforce/roster/validation.py:99` |
| 95:1550 (Button/Success instance, 240×40) | "Acknowledge and republish" — `RosterRepublishReview.tsx:33` (`warnings.length ? 'Acknowledge and republish' : 'Republish shift'`); `variant="contained" color="success"` → library `Button/Success` Medium Default (9:198), widened from 160 to 240 so the label fits |
| 95:1552 / 95:1553 | SPEC NOTE — GM-06-Q07 narrowed rule (text below) |

### Coverage-shortfall warning row in the toolbar (publish review)

Toolbar frame 25:741: 161 → 220 high. New strip 95:1554 (1054×47), text 95:1555:

> "2026-12-07, pharmacist staffing shortfall: 09:00 to 13:00 (1 scheduled, 2 needed)."

Format verbatim from `backend/workforce/roster/coverage.py:140` (`"{date}, {role} staffing shortfall: {windows}."`, windows `"{start} to {end} ({scheduled} scheduled, {needed} needed)"`); date/role/times are sample values (see Deviations). Coverage warnings flow into whole-week publication validation (`validate_roster_period`) and the publish-review acknowledgement flow — no hard minimum-staffing block was added.

## M36 — Roster workspace (node 26:3274, mobile page 26:2138)

Size **390×677 → 390×1247**. Content frame 26:3280: 553 → 1123 high. Publish frame 26:3306: 154 → 228 high. Tab bar (26:3281) pushed to y=1179 — no overlap. The pre-existing GM-06-Q07 text 26:3308 ("An approved leave clash blocks publish — blocking error, not a warning (GM-06-Q07, as shipped).") is untouched, as is the pre-existing two-button overflow in row 26:3309 (a fixer item, not touched).

### New section `republish-review` (95:2980, 358×480), inserted in content before `more` (26:3314)

Mirrors `frontend_mobile/features/parity/roster.tsx:306-318` (shift actions for an unpublished shift in a published roster).

| Node | Content |
|---|---|
| 95:2981 (title) | "Republish review" — mirror label |
| 95:2982 (notify-chips) | ChoiceChips, `roster.tsx:306-314`: "Notify worker" (95:2983, 95×33, selected — navy fill, white text; default `useState('worker')`, `roster.tsx:107`), "Notify team" (95:2985, 84×33), "No notification" (95:2987, 101×33) |
| 95:2989 (InfoNote) / 95:2990 (title) / 95:2991 (body) | Title "Approved leave", body "Worker Alex Chen is retained on approved leave, not counted as cover during that time." — `roster.tsx:315` (`<InfoNote title="Approved leave">{item.message}</InfoNote>`) |
| 95:2992 (Button/Success instance, 324×40) | "Acknowledge and republish" — `roster.tsx:317` (`warnings?.length ? 'Acknowledge and republish' : 'Republish shift'`); library `Button/Success` Medium Default (9:198), widened to full content width |
| 95:2994 / 95:2995 | SPEC NOTE — GM-06-Q07 narrowed rule (text below) |

### Coverage-shortfall warning row in the publish card

New strip 95:2996 (324×64), text 95:2997, appended to publish frame 26:3306 after the button row:

> "2026-12-07, pharmacist staffing shortfall: 09:00 to 13:00 (1 scheduled, 2 needed)."

Same format/sample values as W29. On mobile these warnings render as acknowledgement checkboxes in the publish-review list (`roster.tsx:435-442`); the strip mirrors the warning row.

## GM-06-Q07 narrowed-rule SPEC NOTE (identical text on both screens)

> SPEC NOTE — GM-06-Q07 narrowed rule (tip f74eaa08): an assignment explicitly kept on approved leave (KEEP) now WARNS — "Worker {name} is retained on approved leave, not counted as cover during that time." — and publishes / republishes after acknowledgement ("Acknowledge and republish"). Unproven, new or changed leave overlaps still BLOCK — "Worker {name} has approved leave overlapping this shift." Eslam's ruling is now owed on the narrowed rule, not the old absolute block. [W29 adds: "The blocking-error panel above still applies to unproven overlaps."]

Evidence: `backend/workforce/roster/validation.py:89` (still errors `APPROVED_LEAVE_CONFLICT` with no KEEP proof), `:94-100` (KEEP proof → warning `APPROVED_LEAVE_RETAINED`, message `:99`); disposition index row 210 flips to "Implemented locally". The other contradictions (GM-16-W02, GM-08-Q11, GM-10-OD-10, GM-11-Q02) stand — untouched. P10: no movement, no restriction UI built. W14's clash text is unchanged in code at this head and was not touched.

## Tokens / components used

- Library `Button/Success` Medium Default (9:198) for both "Acknowledge and republish" buttons.
- Variables bound **by name** via `getVariableByIdAsync` on the Dashboard file's own 2:x collections — `color/status/warning-bg` (VariableID:2:145), `color/status/warning-fg` (VariableID:2:146), `status/warning` (VariableID:2:29), surface (2:120), border (2:132), text-primary (2:127), text-secondary (2:128), navy (2:7), white (2:131), page-bg (2:119). No Public-file 3:x IDs used.
- Fonts: Outfit SemiBold (section titles), Inter Semi Bold / Regular (body, labels, chips). No hard-coded colours.
- All new layers are editable (frames + text + component instances); no flattened screenshots.

## Verification evidence

- **Read-back (get_metadata) after building:** W29 25:714 and M36 26:3274 re-read in full — every new node present with verbatim characters (see tables above); W29 blocking-error panel and M36 publish text/button row unchanged; M36 chips row 324 wide (no overflow), tab bar at y=1179.
- **Screenshots viewed:** `tip2-w29-after.png` (1440×1254) and `tip2-m36-after.png` (390×1247) — both viewed by the builder. Copy is verbatim, layout matches the code structure (select → warning → acknowledge button on W29; chips → InfoNote → acknowledge button on M36), warning strips are amber bg (`color/status/warning-bg`) with dark-amber text (`color/status/warning-fg`), buttons render green with white labels, nothing renders black-on-black, no clipped text (button labels fit at 240 / 324 wide).
- **Own-defect fix during verification:** the selected "Notify worker" chip rendered 31 high vs 33 for the stroked chips (centred 1px stroke adds 2px to the bounding box). Gave the selected chip an invisible 1px navy stroke — now 95×33, matching the others. Verified in the M36 screenshot.
- **Figma MCP rate limit:** hit 3 times during this task (Education plan, 200 calls/day, shared). Each time paused (90–300 s) and retried once; never hammered. All planned calls eventually completed.

## Deviations / things to know

1. **Sample worker name:** the server message is a template — `"Worker {name} is retained on approved leave, not counted as cover during that time."` (`validation.py:99`). The screens show "Worker **Alex Chen** …" as a sample name standing in for `{name}`. Same for the BLOCK message quoted in the SPEC NOTE, which keeps the literal `{name}`.
2. **Sample coverage values:** date `2026-12-07`, role `pharmacist`, window `09:00 to 13:00`, `1 scheduled, 2 needed` are sample values illustrating the `coverage.py:140` format — no real roster data was available.
3. **W29 select shown closed** (default value "Assigned worker") with the three options listed as a caption underneath, rather than an open dropdown — the component is a closed MUI `Select` by default.
4. **409 fallback copy not drawn:** `"Review the approved leave warning before republishing. If this version cannot show the review, use the web roster."` (`v2_views.py:237-238`) surfaces only as the republish error on clients that cannot render the review; both clients built here render the review, so there is no screen state for it.
5. **"Republish review" section titles** are mirror labels taken from the component name (`RosterRepublishReview`), not user-visible code copy — the code has no heading for this dialog.
6. **Not built (out of scope for this tip):** W16/M15 My Hours pager, P14 "Cancel report", M14 notice copy, M9 junior-rate sentence, W12/M28 timesheet error copy, published-roster "Mark this week as seen" sub-view — all in the same delta but assigned to other waves; the M19 subtitle mismatch is flagged for fixers in the delta, not fixed here.
7. **State files untouched:** `state-wave3.json` / `locked-head.json` not edited (coordinator updates at finishing). Screen count unchanged: still 226 screens, no screen added or removed.

## Screenshots

- W29 after: `full-pass/tip2-w29-after.png`
- M36 after: `full-pass/tip2-m36-after.png`
