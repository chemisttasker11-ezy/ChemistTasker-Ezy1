# Tip-2 update — My Hours (W16 + M15) — Figma build report (head f74eaa08)

- **File:** "ChemistTasker — Dashboard + Mobile", fileKey `v27mvg0NQIkUEWwxCAz7jG`
  (dashboard page `23:2`, mobile page `26:2138`)
- **Source of truth:** `full-pass/delta-f74eaa08.md` §3.1/§4 (branch
  `phase3/acceptance-20261202`, tip `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214`);
  host files re-read at that SHA via GitHub reviewed read tools — the local clone
  was NOT used.
- **Status: COMPLETE — built + verified by read-back and viewed screenshots.**
- **Screens in scope:** W16 (node `24:658`) + M15 (node `26:2507`) ONLY.
  No other screen's nodes touched; no code changed; `state-wave3.json` /
  `locked-head.json` NOT edited, as instructed. Screen count unchanged (226:
  no top-level frame added or removed).
- **Builder note:** the Figma MCP Education-plan limit (200 calls/day, shared)
  blocked work twice during this task; code verification was done first, then a
  25-minute pause, then the retry round completed the build + verification.

## 1. Code verification (every string confirmed verbatim at f74eaa08)

`frontend_web/src/features/workforce/MyHoursPage.tsx` (145 lines, SHA
`8e390f106b8a468998139c3daf1f07e0e5b7d1aa`):

| Line | Verbatim string | Where it goes |
|---|---|---|
| L62 | `Could not load earlier timesheets. Try again.` (older-page) / `Could not load your timesheets.` (first-page) | W16 error Alert |
| L73 | `That timesheet is not available in your own history.` | Deep-link unavailable — **already drawn on W16** (`24:690`), no action |
| L84 | `Unable to check this timesheet link. Try again later.` | Deep-link lookup failure |
| L111 | `Try again` | Error Alert action, first-page failure only (Alert loses its close button in that state) |
| L114 | `No timesheet periods are available yet. If an invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice.` | Empty-state info Alert, only once loaded |
| L124 | `#FCD27C` (dark-mode warning-chip text) | See §2 |
| L139 | `Load earlier timesheets` | Outlined pager button, only when `nextCursor` |

`frontend_mobile/app/my-hours.tsx` (192 lines, SHA
`1e2d72fe751e3cf665fb59f4f3150f2d9ac8cf77`):

| Line | Verbatim string | Where it goes |
|---|---|---|
| L71 | `We couldn’t load earlier timesheets.` (older-page) / `We couldn’t load your hours.` (first-page) — curly ’ U+2019 | M15 error Card |
| L129 | `Try again` | Text button inside error Card, first-page failure only |
| L137–138 | `No timesheet periods are available yet.` + `If an invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice.` | Empty-state Card (2nd line is NEW at this head) |
| L170 | `Load earlier timesheets` | Outlined pager button, only when `nextCursor` |

Also confirmed in code: empty state hidden while an error is shown (mobile L136
`{!error && …}`); web empty state renders only once loaded (L114); mobile
`Try again` / submit error `Unable to submit the timesheet.` unchanged — NOT
drawn (out of scope).

## 2. #FCD27C — code literal, NOT a decided token

- `#FCD27C` appears nowhere in `state-tokens-decided.json` and is not a Figma
  variable. It is an inline literal in the dark-mode `sx` prop
  (`MyHoursPage.tsx:124`: `theme.palette.mode === 'dark' ? { color: '#FCD27C',
  borderColor: 'currentColor' } : {}`).
- Closest decided variable: **`status/warning-fg-dark` #F6C77E,
  `VariableID:2:69`** (Dashboard file, Brand collection — name-verified live).
  The dark-mode chip sample's text AND outline stroke are bound to `2:69`, and
  the screen carries a caption stating the literal + the deviation.
  **No new token invented.**
- Chip fill is bound to decided **`neutral/dark-page` #08111F,
  `VariableID:2:43`** (discovered by value scan at build time).
- Other warning variables confirmed live in the Dashboard file: `status/warning`
  `2:29` #A15C07, `status/warning-dark` `2:33` #F5B85A, `status/warning-bg`
  `2:67` #FDF0D9, `status/warning-fg` `2:68` #8A4B00, `status/info` `2:26`
  #0369A1. Chip label format in code is `{n} warning(s)` — drawn as `{n} warnings`
  (format sample, no invented count).

## 3. What changed

### W16 — My Hours (`24:658`): 1440×537 → **1440×1203**

- **In-place edit** `24:691`: "Unable to load your hours." →
  "Could not load your timesheets." (the old string is in NEITHER host file at
  f74eaa08). "Unable to submit timesheet." (`24:692`) IS still in code — kept.
- **New panel `97:2965`** "Paged history — 50 at a time (tip f74eaa08)",
  1104×642, appended inside content `24:682` (473→1139) after the history panel:
  - Title `97:2966` "Paged history — 50 at a time" (Outfit SemiBold 20) +
    caption "History pages 50 timesheets at a time. The pager appears only when
    an older page exists."
  - Pager button `97:2968` (1054×40, full-width) "Load earlier timesheets" —
    manual outlined frame: white fill bound to `color/bg/surface` `2:120`,
    stroke + text bound to `color/brand/primary` `2:134` (#421CAD).
  - First-page error row `97:2970` (1054×40): fill `color/status/error-bg`
    `2:147` (#FDE8E7), text `97:2971` "Could not load your timesheets." +
    `97:2972` "Try again" (Inter Semi Bold 14), both `color/status/error-fg`
    `2:148` (#B42318). Caption: "First-page failure only — the Alert loses its
    close button in this state."
  - Older-page error callout `97:2974`: "Could not load earlier timesheets.
    Try again." + caption "Older-page failure — no “Try again” action; the
    Alert keeps its close button."
  - Deep-link error callout `97:2977`: "Unable to check this timesheet link.
    Try again later." + caption "Deep-link lookup failure (?timesheet=<id>)."
  - Empty-state info callout `97:2980`: full L114 sentence (text `97:2981`),
    white fill, stroke + text bound to `status/info` `2:26` (#0369A1 — no
    `status/info-bg` variable exists, so the surface fallback is documented in
    §5). Caption: "Shown only once loaded, when no rows exist."
  - Warning-chip row: label `97:2983` "Warning chip — dark mode", chip sample
    `97:2985` (120×28, fill `neutral/dark-page` `2:43` #08111F, stroke
    `status/warning-fg-dark` `2:69` #F6C77E), text `97:2986` "{n} warnings"
    (Inter Semi Bold 12, `2:69`). Caption `97:2987` states the #FCD27C literal
    + `MyHoursPage.tsx:124` + the binding deviation (§2).
- All variable IDs name-verified live at build time (surface, border, text
  primary, error-bg/fg, brand primary, warning-fg-dark, status/info — all
  `ok:true` with correct names). Secondary text bound to
  `color/text/secondary` `VariableID:2:128` (name confirmed on read-back).

### M15 — My Hours (`26:2507`): 390×378 → **390×913**

- **In-place edit** `26:2539`: "Unable to load your hours." →
  "We couldn’t load your hours." (curly ’ preserved).
- **New panel `97:2988`** "Paged history — 50 at a time (tip f74eaa08)",
  358×519, appended inside content `26:2513` (254→789) after the summary panel;
  tab bar `26:2514` moved 310→845 (content bottom; frame bottom 913):
  - Title `97:2989` "Paged history — 50 at a time" (Outfit SemiBold 17) +
    caption (same 50-at-a-time wording as W16).
  - Pager button `97:2991` (324×48, full-width) "Load earlier timesheets" —
    manual outlined frame, same bindings as W16 (`2:120` / `2:134`).
  - First-page error card `97:2993` (324×74): fill `2:147`, text `97:2994`
    "We couldn’t load your hours." (`2:148`) + `97:2995` "Try again"
    (Inter Semi Bold 14, `2:134` — Paper text-button primary). Caption:
    "First-page failure only — “Try again” reloads the first page."
  - Older-page error card `97:2997`: "We couldn’t load earlier timesheets."
    + caption "Older-page failure — no “Try again” button in this state."
  - Empty-state card `97:3000` (324×106): line 1 `97:3001` "No timesheet
    periods are available yet." (Inter 14, `2:127`) + line 2 `97:3002` the
    invoice-track sentence (Inter 12, `2:128`). Caption: "Empty state is
    hidden while an error is shown."
- Same variable bindings as W16 (all `ok:true`, names verified).

## 4. Verification evidence (read-back + screenshots viewed)

- **Read-back** (`tip2-verify-w16.js`, `tip2-verify-m15.js`): every new/changed
  node re-read after the build — all strings character-identical to §1
  (including the curly ’ in both mobile error strings), fonts/sizes as
  specified (web titles Outfit SemiBold 20, body Inter 14; mobile title Outfit
  SemiBold 17, body Inter 14, captions Inter 12), fills resolving to the
  variable values (#FFFFFF surface, #421CAD primary, #FDE8E7 error-bg, #B42318
  error-fg, #0369A1 info, #08111F dark-page, #F6C77E warning-fg-dark,
  #E5ECF7 border). Panel bounds sit fully inside their parents; no node
  overflows its screen.
- **Screenshots viewed** (`tip2-shots/W16-tip2.png`, `tip2-shots/M15-tip2.png`):
  both clean — no clipped text, no overlap inside either screen, no
  black-on-black (dark chip reads light amber #F6C77E on near-black #08111F;
  error pink/red and info blue are all readable). Pager buttons render
  full-width outlined in violet; "Try again" sits correctly (web: right end of
  the error row; mobile: below the error text in the card).
- **Untouched:** no other screen's nodes were modified. W17 (`24:693`) and M16
  (`26:2540`) node contents are unchanged — see §5 for the canvas overlap note.
- **Counts:** still 226 screens (49 public + 62 web + 115 mobile); no frame
  added or removed.

## 5. Deviations / open items

1. **In-place stale-string update** (not a rework): "Unable to load your hours."
   is in neither host file at f74eaa08, so it was updated in place on both
   screens rather than leaving a wrong string beside the new states. Nothing
   else pre-existing was reworded.
2. **#FCD27C bound to `status/warning-fg-dark` #F6C77E** (§2) — code literal,
   closest decided variable, deviation captioned on the screen.
3. **Manual buttons, not library instances:** the `Button/Primary` set
   (`9:50`) has ONLY Primary-style variants (Large/Medium/Small ×
   Default/Hover/Active/Disabled/Loading) — no outlined variant and no text
   variant exists in the library. Both pager buttons and both "Try again"
   labels are therefore manual frames/text bound to decided variables
   (`2:120`/`2:134`/`2:148`). Flag for the fixer wave if an outlined Button
   variant should be added to the library instead.
4. **No `status/info-bg` variable exists** — the W16 empty-state info callout
   uses white surface (`2:120`) with an info-coloured stroke/text (`2:26`).
   (Mobile empty state is a plain white card per code, so no info fill was
   needed there.)
5. **Canvas overlap from growth (recorded, not hidden):** both pages are
   single-column (x=0) with only 120px gaps below W16/M15. Growth was
   W16 +666px and M15 +535px, so W16 now overlaps W17 (`24:693`) by **546px**
   and M15 overlaps M16 (`26:2540`) by **415px**. Neither neighbour's nodes
   were touched. This follows the established page precedent — the dashboard
   page already had negative gaps before this build (W17→W18 −46px, page min
   −1499px; mobile page min −1261px, e.g. M16→M17 −35px), including from the
   earlier tip build (W35 +1389px). A first build attempt auto-aborted on a
   y-only clearance test and undid itself; the clearance re-check proved the
   single-column layout and the pre-existing overlaps, so the v2 build records
   the overlap instead of aborting. **If the coordinator wants a clean page,
   the re-layout is a separate operation** (shift W17…W62 down 666px and
   M16…M115 down 535px) — not done here, as it touches screens outside this
   scope.
6. **M15 tab-bar bottom edge:** the tab bar sits exactly flush with the frame
   bottom (845+68=913), as it did before this build (310+68=378). In the
   full-frame screenshot the "Roster" label looks half-cut at the image edge;
   read-back measurements confirm the bar is fully inside the frame, so this
   is a capture-edge artifact, not a layout defect. The pre-existing tab-bar
   clip finding stays with the fixers, as briefed.
7. **New-state-panel treatment** follows the #283 / tip-567ff208 precedent
   (local state panels appended inside existing content; screens grow; no
   specimen rows invented — the history panels stay labelled dynamic
   structure).
8. **Not built here:** published-roster "Mark this week as seen" sub-view
   (different builder); republish/P14/M9/M14/M28/W12/W29/M36 items (other
   builders); review findings (two-button overflow, tab-bar clip — fixers).
   GM-06-Q07/P10 untouched.

## Build artefacts (in `~/workspace/chemisttasker-figma-build/full-pass/`)

- `tip2-build-w16.js`, `tip2-build-m15.js` — v2 build scripts (2D clearance,
  overlap recorded; idempotent — skip if the tip panel already exists).
- `tip2-verify-w16.js`, `tip2-verify-m15.js` — read-back + inline screenshot.
- `tip2-shots/W16-tip2.png`, `tip2-shots/M15-tip2.png` — viewed screenshots.
- `tip2-inspect-w16.js`, `tip2-inspect-m15.js` — pre-build tree dumps.
- `tip2-inspect-w16b.js`, `tip2-inspect-m15b.js` — layout inspection
  (blocked by the limit; superseded by runtime discovery in the build scripts).
- `tip2-clearance-w16.js`, `tip2-clearance-m15.js` — 2D clearance re-checks.
- This report: `tip2-update-myhours.md`.
