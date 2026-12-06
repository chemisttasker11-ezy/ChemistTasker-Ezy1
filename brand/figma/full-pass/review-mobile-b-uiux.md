# UI/UX review — Mobile batch B (M58–M115) — Front Package Step 2 (trio-b)

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "03 — Mobile screens" (26:2138)
- **Branch tip:** `567ff208` (PR #283, `phase3/acceptance-20261202`)
- **Reviewer role:** UI/UX only (trio-b). Read-only in Figma — no edits made.
- **Date:** 2026-12-02 (AEST)
- **Skill applied:** `custom-skills/ui-ux-pro-max-skill` (its `CLAUDE.md` is a repo guide, not a UX checklist; the checks applied are the ones in the task brief — layout vs code structure, hierarchy, spacing/alignment, readability/contrast, flow/navigation, touch targets, clipping/overlap at 390px — plus the skill's mobile-web guidance where it applies).
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4; `tip-update-shiftsboard.md`, `tip-update-postshift-rolelock.md`, `tip-update-copy.md`, `tip-update-preview-copy.md`; `black-fill-audit.md`, `repair-black-fill-mobile-b.md`; `build-missing-screens.md`, `rework-m112-ratings-history.md`; `NOTES-for-review.md` §2/§5; `state-wave3.json` M58–M111 entries.

## Verdict

**54 PASS / 4 FAIL out of 58 screens.**

- **FAIL (4):** M83, M106, M113, M115 — each has one Medium finding (details in §3). All four are fixable without redesign.
- **PASS (54):** includes 11 screens marked **PASS\*** (M82, M84–M93 except M83) — see the coverage caveat in §1: live metadata could not be re-read for batch b3 (M82–M93) because the Figma MCP Education-plan rate limit stayed exhausted; those 11 are gated on the repair/audit evidence + builder read-backs + the structural pattern verified on the other 46 screens, not on fresh metadata. They are not hidden passes — the caveat is in the table.
- **Black-fill repair VERIFIED:** 0 unbound solid-black paints on all 46 screens re-read live (M58–M81, M94–M111). M112–M115 show exactly 2 each — the intentional literal-black bell + avatar placeholder in `MobileHeader`, already recorded as acceptable in the audit (§4). The repair's own idempotency re-scan (0 remaining across M58–M111) corroborates this.
- **Tip changes verified:** M78, M97, M109 copy panels verbatim and clean; M106 board states verbatim and rendering; M83 locked-role + preview states present (with one ruling against the preview copy — finding F-02).
- **New screens fully gated:** M112 PASS, M113 FAIL (1 Medium), M114 PASS, M115 FAIL (1 Medium).
- **#283 screens in this batch:** M106 and M110 verified intact (accept-dialog copy and all #283 invoice states still present). M30 is in mobile batch A, outside this batch's scope — not re-verified here.
- **No new non-verbatim copy found** on any screen re-read live. All tip copy checked matches the delta verbatim.
- **No contradiction / P10 UI changed or added** in this batch. GM-16-W02 (M81), GM-10-OD-10 (M83), GM-11-Q02 (M106) notes are present as record-only annotations, untouched — recorded, not ruled on.

## 1. Method and coverage

Per-screen structural audit via read-only `use_figma` scripts (one call per batch of 12 screens or fewer): for every screen — size, node count, every text node (characters, font size, bounds), every node overflowing its parent's bounds, count of solid-black unbound paints (dead `3:x` bindings), and button instances. Screenshots viewed for a sample plus every screen where metadata suggested an issue plus all tip-changed and all new screens.

| Evidence | Screens |
|---|---|
| Live audit data (this pass) | 46: M58–M81, M94–M111, M112–M115 — raw JSON in `full-pass/review-mobile-b-audit-data/data-b{1,2,4,5,6}.json` |
| Screenshots viewed (this pass) | M83-after, M84-after, M94-after, M106-after (repair shots); M78-panel, M97-callout, M109-panel (tip shots); M112/M113/M114/M115-verify (repair shots) |
| Builder read-backs relied on (no fresh metadata) | M82–M93 — `repair-black-fill-mobile-b.md` (per-screen rebound counts + 0-remaining idempotency re-scan), `tip-update-postshift-rolelock.md` + `tip-update-preview-copy.md` (M83 node-level read-backs), `black-fill-audit.md` (as-built counts) |
| **Not obtained** | Live metadata for M82–M93 (Figma MCP Education-plan rate limit: 4 calls failed with the limit message across ~35 minutes, including retries after 90 s / 240 s / 300 s pauses and one `get_metadata` attempt; no further Figma calls made, per the no-hammer rule). Fresh high-res screenshots of the M113/M115 card interiors (the existing verify shots are 153 px wide — tall screens downscaled to the 1024 px cap — so the 17 px overhang in F-03/F-04 is established geometrically from live metadata, not from pixels). |

**What this review could not verify:** live renders against a deployed app (deploy still limited — review is from-code, as briefed); button-instance heights (the audit script's `mainComponent` lookup returned no Button instances — component names did not resolve in that context — so touch-target heights were not measured this pass; tip-added buttons were built at 44/48 per builder read-backs, and the known file-wide 40 px library default is carried, not re-measured); dark mode (no non-mutating check exists — carried).

## 2. Per-screen table

PASS\* = pass on repair/audit + builder evidence (live metadata not re-read this pass — see §1). "Tab clip" = the shared tab-bar centre-label clipping, a carried file-wide item (see C-01) — it does not change any individual screen's verdict.

| Screen | Size | Verdict | Findings |
|---|---|---|---|
| M58 — Finance invoice history + payment | 390×531 | PASS | — |
| M59 — Finance items | 390×401 | PASS | — |
| M60 — Finance receipt | 390×281 | PASS | — |
| M61 — Finance received | 390×403 | PASS | — |
| M62 — Rewards pills | 390×816 | PASS | — |
| M63 — Settings (mobile) | 390×1039 | PASS | — |
| M64 — Share saved | 390×312 | PASS | — |
| M65 — Share scan | 390×379 | PASS | — |
| M66 — Share worker | 390×329 | PASS | — |
| M67 — Membership apply | 390×340 | PASS | — |
| M68 — Referee questionnaire | 390×300 | PASS | — |
| M69 — Referee reject | 390×281 | PASS | — |
| M70 — Profile network QR | 390×396 | PASS | — |
| M71 — Profile ratings | 390×617 | PASS | — |
| M72 — Owner setup onboarding | 390×321 | PASS | — |
| M73 — Owner setup pharmacies | 390×281 | PASS | — |
| M74 — Not found redirect | 390×359 | PASS | — |
| M75 — Owner dashboard | 390×562 | PASS | Tab clip (carried) |
| M76 — Owner profile | 390×349 | PASS | Tab clip (carried) |
| M77 — Owner pharmacies | 390×349 | PASS | Tab clip (carried) |
| M78 — Owner chain | 390×615 | PASS | Tip panel verbatim; tab clip (carried) |
| M79 — Owner staff | 390×349 | PASS | Tab clip (carried) |
| M80 — Owner locums | 390×349 | PASS | Tab clip (carried) |
| M81 — Owner subscription seats | 390×548 | PASS | GM-16-W02 note recorded only; tab clip (carried) |
| M82 — Owner onboarding | 390×302* | PASS\* | No fresh metadata (§1); repair-verified, no screenshot |
| M83 — Owner post-shift | 390×1163 | **FAIL** | **F-02** (preview copy — ruling: switch to mobile default) |
| M84 — Owner More | 390×970 | PASS\* | After-shot viewed: clean; tab clip (carried) |
| M85 — Organisation dashboard | 390×370* | PASS\* | No fresh metadata (§1) |
| M86 — Organisation profile | 390×420* | PASS\* | No fresh metadata (§1) |
| M87 — Organisation invite | 390×397* | PASS\* | No fresh metadata (§1) |
| M88 — Organisation pharmacies | 390×368* | PASS\* | No fresh metadata (§1) |
| M89 — Organisation billing | 390×461* | PASS\* | No fresh metadata (§1) |
| M90 — Organisation More | 390×389* | PASS\* | No fresh metadata (§1) |
| M91 — Admin home | 390×995* | PASS\* | No fresh metadata (§1) |
| M92 — Admin pharmacies | 390×370* | PASS\* | No fresh metadata (§1) |
| M93 — Admin More | 390×389* | PASS\* | No fresh metadata (§1) |
| M94 — Worker home | 390×923 | PASS | After-shot viewed: clean; tab clip (carried) |
| M95 — Worker profile — pharmacist | 390×754 | PASS | Obs. O-03 (tabs read as a list) |
| M96 — Worker profile — other staff | 390×826 | PASS | Obs. O-03 |
| M97 — Worker availability | 390×575 | PASS | Tip callout verbatim; tab clip (carried) |
| M98 — Worker publish availability | 390×389 | PASS | Tab clip (carried) |
| M99 — Worker roster | 390×370 | PASS | Tab clip (carried) |
| M100 — Worker interests | 390×368 | PASS | Tab clip (carried) |
| M101 — Worker learning | 390×370 | PASS | Tab clip (carried) |
| M102 — Worker More | 390×427 | PASS | Tab clip (carried) |
| M103 — Explorer dashboard | 390×809 | PASS | Tab clip (carried) |
| M104 — Explorer profile | 390×610 | PASS | Obs. O-03; tab clip (carried) |
| M105 — Explorer More | 390×389 | PASS | Tab clip (carried) |
| M106 — Shifts board | 390×2702 | **FAIL** | **F-01** (Filters control — ruling: Pill, not outlined button); Low L-01 |
| M107 — Calendar | 390×370 | PASS | Tab clip (carried) |
| M108 — Chat | 390×370 | PASS | Tab clip (carried) |
| M109 — Pharmacy hub | 390×617 | PASS | Tip panel verbatim; Low L-02; tab clip (carried) |
| M110 — Invoices | 390×849 | PASS | #283 states intact; tab clip (carried) |
| M111 — Pills (in-workspace) | 390×389 | PASS | Tab clip (carried) |
| M112 — Ratings history | 390×698 | PASS | Full gate; obs. O-01, O-02; tab clip (carried) |
| M113 — Timesheet detail | 390×2620 | **FAIL** | **F-03** (card text boxes 17 px too wide) |
| M114 — Other staff More | 390×1273 | PASS | Full gate; obs. O-04, O-05; tab clip (carried) |
| M115 — Location attendance | 390×2099 | **FAIL** | **F-04** (card text boxes 17 px too wide) |

\* Sizes for M82/M85–M93 are the pre-tip `state-wave3.json` values (no fresh metadata this pass); M83's size (390×1163) is from the tip-update reports (913 + 52 role-lock + 198 Review card).

## 3. Findings

### F-01 — M106 Filters control is the wrong control type (Medium — FAIL)

- **Evidence:** M106 carries an outlined Secondary button "Filters" (140×44) in the board header, with the caption "Labelled outlined Filters button, min. height 44, in the board header." The tip-update-shiftsboard report (§ Deviations #2) and delta §3.4 establish that the icon-button → labelled-button change is in the **web** ShiftsBoard ≤1024 px branch; the Expo board renders a `Pill` labelled `Filters` / `Filters · N`, already labelled at the old head, with **no Expo change in this range**. The builder built the outlined button "per the task wording" and left the decision to this gate.
- **Ruling:** switch M106 to a `Pill/Chip` instance labelled `Filters` (with count when filters are active, per the Expo code), matching the mobile code as it ships. The outlined button misrepresents the mobile control. The caption must be updated with it. Everything else in the board-states frame passes: all 7 empty states verbatim (mobile action labels "Clear filters" / "Refresh"), "Back to first page" Secondary 200×44, chips row with `Urgent` + `Clear all` pill (mobile has no Clear-all gating — correct as built).

### F-02 — M83 preview empty copy is the web copy, not the mobile copy (Medium — FAIL)

- **Evidence:** M83's new Review card carries "No shift preview available" / "Enter the shift details to review the job board card." (tip-update-preview-copy.md). At tip `567ff208` the mobile `NativeShiftBoardPreview` passes **no** `emptyState`, so mobile `ShiftList` shows its default: "No shifts found" / "No shifts match what you picked." The preview copy is wired only on web (`ShiftBoardPreview` passes the `emptyState` prop). The builder built the web copy on both screens per the task instruction and left the decision to this gate.
- **Ruling:** switch M83 to the mobile default copy ("No shifts found" / "No shifts match what you picked.") so the mirror shows what the mobile app shows at this head. If Eslam wants the preview copy on mobile, that is a **code** change first (wire `emptyState` in `NativeShiftBoardPreview`) and Figma follows — do not keep web copy on a mobile screen as an "intended state". The locked-role block on M83 passes (verbatim "Role: Pharmacist" + hint, well placed, screenshot-verified). Related pre-existing gap (Low, not a fail): the mobile preview header "Candidate board preview" + subtitle is still undrawn on M83.
- **W30 note:** the same copy on web W30 is correct as built (web code passes it) — no change there.

### F-03 — M113 card text boxes overhang their cards by 17 px (Medium — FAIL)

- **Evidence (live metadata):** in every card on M113, text nodes are **358 wide at x=17 inside 358-wide cards** (e.g. "Reviewed hours" card: title x=17 y=17 w=358 h=28; metric line x=17 y=55 w=358 h=63; "Daily attendance", "Approved leave", "Checks and exceptions", "Shift correction requests", "Comments", "States" cards — same pattern, 35 overflow flags). Sibling screens size card text to the card inner width (326, at x=16 — e.g. M112, M114, and all Wave-3 screens). A left-aligned paragraph wrapping at 358 px inside a 358 px card necessarily runs its full lines ~17 px past the card's right edge onto the page background (cards do not clip). The metric line's first line visibly runs to the card edge in the verify screenshot ("…Recorded paid breaks · C").
- **Fix:** resize the card text nodes to 324–326 px wide (card inner width, matching M112/M114) and re-check wrapping. Nothing else on M113 fails: all sections, states, buttons, back link and submit are present, legible and correctly ordered; copy is verbatim/labelled per the build report.

### F-04 — M115 card text boxes overhang their cards by 17 px (Medium — FAIL)

- **Evidence (live metadata):** same construction as F-03 — text nodes **358 wide at x=17 inside 358-wide cards** ("Your choice", "Confirmed booking", "Clock in with location", "Attendance options", "Attendance history", "States" — 28 overflow flags). Long lines (e.g. "Another session is active — Choose the booking for your active session or open Kiosk QR and breaks to review it.", "Refresh your confirmed shifts. A cancelled or unrelated booking cannot be used for location attendance.") wrap at 358 px and run past the card edge.
- **Fix:** same as F-03 — resize card texts to the card inner width (324–326 px). Nothing else on M115 fails: clock-in state, options, history, states card and buttons are present, legible and correctly ordered.

### L-01 — M106 empty-state text nodes are 2 px wider than their sub-frames (Low)

- **Evidence:** all 7 empty-state condition/title/description texts are 326 wide inside 324-wide state sub-frames (21 overflow flags, 2 px each). Left-aligned short lines, invisible in the render — cosmetic only. Fix with F-01 (resize to 324 when the frame is reworked).

### L-02 — M109 SPEC NOTE sits inside the screen (Low)

- **Evidence:** the yellow "HubPlaceholder removed — a failed Hub load shows this fixed copy + Retry only." note is a child of the M109 screen itself (12 px, 310×34, visible in the tip-shot below the Retry button). Other SPEC NOTEs in this batch (M83 role-lock / preview) are page-level siblings beside their screens. Annotation inside the screen can be mistaken for product copy. Fix: move it beside the screen like the M83 notes, or accept it as the panel's documented convention. The Hub error panel itself passes (verbatim copy, Retry 324×48, clean render).

## 4. Observations (no fail)

- **O-01 — New screens use 18 px section titles vs 17 px on older screens (Low).** M112 ("Reviews", "States"), M113 (all section titles), M114 (group titles), M115 (section titles) are Outfit 18; Wave-3 card titles are 17. Consistent within the four new screens, 1 px off the older ones. Normalise to 17 when convenient — do not rebuild for this alone.
- **O-02 — M112 DataRow 2 px short (cosmetic).** The Reviews DataRow is 324 px vs the card's 326 px inner width (noted in the rework report; FILL set twice, no effect). Invisible. "Received" renders as muted text — correct per the neutral tone in `statusTone.ts`. No specimen rating invented. M112 otherwise fully passes its gate: title/subtitle verbatim, empty/loading/error states present, no shift-reviews strings remaining, M21 untouched.
- **O-03 — Profile tabs read as a list (Low).** M95 (7 tabs), M96 (8 tabs), M104 (5 tabs) show the tabs as stacked 17 px headings with no selected-tab state. Consistent with the file's summary convention; the code's tab structure is represented but not its interaction state. Leave unless the fixer is depicting tab states elsewhere.
- **O-04 — M114 "This week" lists both "My roster" and "Invoices" (accepted).** Code shows only one depending on workspace tab 3; the screen lists both, same as M102. Keep — matches the sibling convention and the build report's note. "Manage" capability-gated items are likewise shown ungated, as on M102.
- **O-05 — M114 sign-out confirm dialog not depicted (Low).** The code's "Sign out of ChemistTasker?" dialog copy is not drawn as a state — same as M84/M102, which show only the "Sign out" row. Flag for the fixer to decide (add the dialog state to all three More screens, or accept the row-only convention). M115's clock-out state is the same shape: only the clock-in state is depicted, alternates live as copy in the States card — accepted per the file's single-state convention.
- **O-06 — M115 clock-out note counter is empty.** The TextArea counter renders as an empty 12 px label (0×16), vs "0 / 2000" on M113's fields. Harmless (no counter in that field's code path as built); note only.

## 5. Verified intact / verified correct (no action)

- **Black-fill repair:** 0 dead bindings on M58–M81 and M94–M111 (live re-read); M112–M115 exactly 2 intentional literal-black paints each (bell + avatar). Screenshots confirm white `bg/page`, white cards, navy `text/primary` titles, grey-blue `text/secondary` body on M58, M62, M71, M83, M84, M94, M106, M112–M115.
- **M78 tip panel:** "Chain update errors" — D17 "This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here." + mobile fallback "Could not update this chain pharmacy. Review the current links and try again." — both verbatim, error pink/red, clean render, no clipping.
- **M97 tip callout:** "This availability schedule is already saved." — verbatim, clean render.
- **M109 tip panel:** "Could not load the Hub. Please try again." + Retry — verbatim, clean render.
- **M106 board states:** all 7 empty states verbatim per mobile code (incl. "Clear filters" / "Refresh" action labels), "Back to first page", chips row; accept-dialog copy intact ("Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift." — product-copy question stays open for Eslam, Figma is faithful); terms-dialog frame intact; GM-11-Q02 note present as record only.
- **M110 #283 states intact:** "Loading accepted shifts…", both "Could not load…" errors with Retry buttons, "No eligible accepted shifts to invoice.", "Invoice #—" — all present; height unchanged (849).
- **M83 locked-role block:** "Role: Pharmacist" + "To advertise a different role, create a new post." — verbatim, correctly placed in Step 1, screenshot-verified; steps 2–5, Review card and drafts reflowed cleanly.
- **Type ramp / contrast:** titles Outfit 24, subtitles Inter 14, card titles Outfit 17, body Inter 13, tab labels Inter 11.5 — consistent across all re-read screens; `text/primary` #06123a and `text/secondary` #5e6b8d on white pass AA; warning/error callouts readable in screenshots.
- **Flow / navigation:** back links present where the code has them (M113 "Back to timesheets"); tab-bar presence matches shell (tab bar on M75–M81, M83–M84, M94–M115; absent on detail/form screens M58–M74); redirect screens M74/M100 honestly labelled as redirects; M99 correctly notes it is M14 inside the pharmacist shell.
- **No non-verbatim copy** spotted on any screen re-read live; no invented specimen data (API-data labels used throughout, e.g. M58/M62/M71/M75/M79/M80).

## 6. Carried known items (verified scope, not re-flagged per screen)

- **C-01 — Tab-bar centre label clipped (file-wide, component-level).** Verified on every tab-bar screen checked: the centre tab's label text sits at y=50, 14 high, inside a 56-high tab item (50+14=64 > 56) — 8 px clipped at the screen's bottom edge. Seen in screenshots on M83, M84, M94, M106, M112, M113, M114, M115 (label reads "Post shift" / "Roster" / "Talent" per shell; the node is named "Post shift" in all variants). Screens without a tab bar (M58–M74) are unaffected. Fix belongs to the `Nav/ShellTabBar` component, not to individual screens.
- **C-02 — Mobile buttons 40 px vs 44/48 pt minima (file-wide, component-level).** Not re-measured this pass (button instances did not resolve in the audit script; see §1). Tip-added buttons were built at 44/48 (M106 Filters/Clear filters/Refresh/Back to first page; M109 Retry 324×48) per builder read-backs. The library default remains the known item — no NEW per-screen deviation found.
- **C-03 — `MobileHeader` "spacer" frame extends 22 px above the header (all screens).** A 152×100 frame at x=148, y=-22 inside the 56-high header, flagged as overflow on every screen re-read. It is clipped by the screen top edge and invisible in every screenshot viewed — a pre-existing construction quirk, not a visible defect. Note only.
- **C-04 — Contradictions / P10 (record only, no change).** GM-16-W02 (M81 seats note), GM-10-OD-10 (M83 drafts card), GM-11-Q02 (M106 note) present as annotations; no restriction UI exists in this batch, as expected while P10 awaits Eslam's ruling.

## 7. Fix list for the fixer (in priority order)

1. **M106:** replace the outlined "Filters" button with a `Pill/Chip` instance ("Filters" / "Filters · N") + update its caption (F-01); resize the 7 empty-state texts from 326 → 324 (L-01).
2. **M83:** replace the preview empty copy with the mobile default "No shifts found" / "No shifts match what you picked." (F-02). (If Eslam instead wants the preview copy on mobile, the code must wire `emptyState` in `NativeShiftBoardPreview` first — then Figma keeps the current copy.)
3. **M113 + M115:** resize all card text nodes from 358 wide at x=17 to the card inner width (324–326, x=16) and re-check wrapping (F-03, F-04).
4. **M109:** move the SPEC NOTE beside the screen (L-02) — optional, cosmetic.
5. **Re-read M82–M93 metadata** when the Figma MCP quota allows, to close the PASS\* caveat (§1) — no fix expected, verification only.
6. **Do not touch:** contradictions / P10, M106 accept-dialog copy, M30 (batch A), live-verification items (pending deploy).

## Appendix — evidence paths

- This report: `full-pass/review-mobile-b-uiux.md`
- Live audit data (this pass): `full-pass/review-mobile-b-audit-data/data-b1.json` (M58–M69), `data-b2.json` (M70–M81), `data-b4.json` (M94–M105), `data-b5.json` (M106–M111), `data-b6.json` (M112–M115)
- Audit scripts: `/tmp/mob-b-audit/audit-b{1..6}.js` (ephemeral; method described in §1)
- Screenshots viewed: `full-pass/repair-shots-mobile-b/shot-{M83,M84,M94,M106}-after.png`, `shot-{M112,M113,M114,M115}-verify.png`; `full-pass/tip-shots/{M78-panel,M97-callout,M109-panel}.png`
