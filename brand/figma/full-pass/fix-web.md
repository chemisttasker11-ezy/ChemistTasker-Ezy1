# Fix report — WEB DASHBOARD batch W1–W62 (Front Package Step 2, FIXER)

- **File:** ChemistTasker — Dashboard + Mobile, `v27mvg0NQIkUEWwxCAz7jG`, page "02 — Dashboard screens" (23:2)
- **Branch tip:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, `phase3/acceptance-20261202`)
- **Fixer run:** 2026-12-02 (AEST). Read-only in the repo; no code changes; library untouched; no mobile screens; no Public file; `state-wave3.json` / `locked-head.json` untouched.
- **Scripts:** `~/workspace/chemisttasker-figma-build/full-pass/fix-web/` (`fix-a-texts.js`, `fix-bce.js`, `fix-b2-refresh.js`, `fix-dg.js`, `fix-g2.js`, `fix-w5.js`, `fix-w5b.js`, `fix-heights.js`, `verify-all.js`, `inv-*.js`)
- **Screenshots:** `~/workspace/chemisttasker-figma-build/full-pass/fix-web-shots/` (`W55`, `W7`, `W36`, `W35`, `W30`, `W16`, `W29`, `W12`, `W1`, `W5` — all viewed by the fixer)

## Fix counts

| Group | Edits | Detail |
|---|---|---|
| A — copy text fixes (W55 ×3, W7 ×2, W35 ×1) | 6 | §A |
| B — W1 pager buttons | 2 | Previous → Disabled; Refresh → Ghost |
| C — SideNav full-height resize | 62 | all W1–W62, 0 errors |
| D — W35/W36 empty-state centre + SPEC NOTE labels | 14 rows | 7 per screen |
| E — W30 Review-step helper | 1 | new text 116:1541 |
| G — M-05 annotation polish (wraps + splits) | 31 | 27 wraps + 4 splits, 28 screens |
| W5 — state split | 5 | 4 SPEC NOTE labels + 1 new row |
| Height repair (W7, W30) | 2 | bottom-up recompute (see §Bug) |
| **Total** | **121 edits + 2 repairs** | |

## Per-screen fix table

| Screen | Finding (report) | Fix applied / reason not fixed | Node IDs | Verification |
|---|---|---|---|---|
| W55 | Copy F1 + marketer M-02 (HIGH): "Your bookings remain confirmed." inserted in both conflict lines — mobile-only sentence | Deleted from both lines; corrected web copy now reads "…overlaps personal busy time. Review the affected work with the other party." | 63:2955 (singular), 63:2956 (plural) | Read-back + screenshot viewed: both lines verbatim, no middle sentence |
| W55 | Copy Low: paraphrase line "Times render in the device timezone…" not a code string | Humanizer rewording applied as annotation rewording: "Times show in the device timezone. A time that can’t be read shows as “Time unavailable”." | 63:2957 | Read-back + screenshot viewed |
| W55 | UI/UX F3: singular/plural lines stacked, no condition labels | No labels added — code renders no condition labels (`PersonalCalendarBusyPanel.tsx:55`, single Alert, ternary singular/plural). Recorded only. | 63:2953 | Code-checked at f74eaa08 |
| W7 | Copy F2 + marketer M-01 (HIGH): refund Typography missing trailing sentence | Appended: " The case will show whether the provider confirmed it or support must review it." (`CancellationCaseCard.tsx` L153) | 63:1522 | Read-back + screenshot viewed; line wraps to 2 lines, panel grew +21px |
| W7 | Copy Low: condensed status line vs full code line | Full code line drawn as specimen with placeholders: "Status: {state} · Worker cancellation pay: {amount} AUD ({fee_state})" (code L92; `{amount} AUD` per panel convention, not `money()` "$" format) | 63:1521 | Read-back + screenshot viewed |
| W35 | UX Low: "Showing 1–10 of — (10 per page)" invented range | Replaced with code format: "Showing {totalCount} opportunities." (`ShiftsBoard/index.tsx:626-628`; no range format exists in code) | 26:871 | Read-back + screenshot viewed |
| W35/W36 | UI/UX F10 (Low): empty-state rows left-aligned vs code-centred | Centred title + desc (`textAlignHorizontal=CENTER`, resized 1008→1004), row `counterAxisAlignItems=CENTER` | W35 frame 63:3081, W36 frame 63:3172; rows 63:3089–63:3115 / 63:3180–63:3206 | Read-back (all 14 rows CENTER, texts 1004w) + screenshots viewed |
| W35/W36 | Design Low (item 15): annotation labels look like product copy | Labels wrapped in SPEC NOTE frames (fill #FFF8E1, stroke #D9A321, radius 6, padding 8; label 12px Inter Regular, fill bound to `VariableID:2:128` secondary #5E6B8D) | Notes 118:1540–118:1553 | Read-back + screenshots viewed; no overflow (state frame h=90, children bottom = 90) |
| W35/W36 | UI/UX F1: text boxes 1008w exceed 1004w parent | Fixed by the D resize above (1008→1004). Genuine 4px overflow confirmed live before the fix. | same as above | Read-back: texts 1004w |
| W35/W36 | UX Low (item 8): tip texts hard-coded black fills | No action needed — live check showed 0 dead texts; all titles/descriptions already variable-bound (`2:127` primary, `2:128` secondary). Design item 22 verified: W35 0 dead / 60 texts, W36 0 dead / 56 texts. | 63:3081, 63:3172 | Live read-back |
| W35/W36 | UI/UX F2 (item 18): drawer drawn as in-flow card, not overlay | Left as is — code has BOTH desktop sticky sidebar (320px, `position: sticky, top: 96`) AND mobile Drawer overlay; Figma's in-flow card = desktop branch. Convention recorded. | — | Code-checked |
| W1 | UX Low: Previous pager button looks enabled on Page 1 | Previous → Disabled variant (`ReceivedRatingsPage.tsx:87`, `disabled={!data.previous \|\| loading}`). Refresh → Ghost (both are plain MUI text Buttons in code; Secondary→Ghost needed a component swap — `setProperties` cannot cross component sets). | Previous 23:54 (main now "Style=Secondary, Size=Small, State=Disabled"); Refresh 23:33 (swapped to Ghost Small Default 9:107, label "Refresh" preserved, 160×32) | Read-back (mains + props) + screenshot viewed: Previous visibly greyed, Next enabled |
| W1 | Design Low (item 16): text-vs-button inconsistency | Refresh fix above covers it. "Review my cases and reliability" is Secondary in Figma vs plain Button in code — observed variance, OUT of finding scope, unchanged (recorded for coordinator). | 23:31 ("Return to my dashboard", Ghost), 23:33 | Read-back |
| W5 | UX + design Low: loading + just-clocked-in stacked; Clock in/out both shown | Split into separate labelled states (code cannot show them together: loading is an early return shown alone; Clock in/out are exclusive branches; just-clocked-in is transient). 4 SPEC NOTE labels + new "Clock in only" row. | Frame 24:154 (246→477); notes 121:1540/1542/1545/1547; new row 121:1544 (40h); Clock out stays in row 24:157; Unpaid break in row 24:163 | Read-back (10 children in order) + screenshot viewed |
| W14 | UX Low (item 13): 401 no sign-in affordance; 403 no "review discarded" statement | Recorded only — code gap: `ManagerLeavePage.tsx:13-14` has the 401/403 strings but NO sign-in affordance (error Alert's only action is Refresh) and NO user-facing "discarded" statement (discard is a code comment only). For Eslam. | — | Code-checked at f74eaa08 |
| W30 | Copy gap: Review-step helper not drawn | Helper drawn verbatim from `PostShiftForm.tsx:803`: "This is how your shift appears on the job board. Go back to change anything." (14px Inter Regular, fill bound to `2:128`, width 1054, before preview-empty 66:1539 in step-review 25:811) | New text 116:1541; step-review 25:811 (280→313) | Read-back + screenshot viewed |
| W30 | Copy + UI/UX gate question (item 14): "Role: Pharmacist" vs literal "Role: {label}" | NOT changed — open gate question, recorded as open. | 63:2961/63:2962 | — |
| W50/W57 | Design Low (item 16): title duplication ("Basics — Basic info & AHPRA") | NOT changed — code carries BOTH `label` ("Basics") and `title` ("Basic info & AHPRA") as distinct fields (`PharmacistOnboardingV2Layout.tsx:14-20`); no single correct version. Figma's form is a schematic compression. | — | Code-checked |
| All 62 | UI/UX F4 (item 17): SideNav fixed 240×480 ends mid-page | SideNav instances resized to full screen height on all 62 screens (62/62, 0 errors). Width left at 240 (code EXPANDED_WIDTH is 276 — changing width would reflow all 62 screens; variance recorded, not changed). Code confirms full height (`DashboardSideNav.tsx:431-449`, `position: sticky; height: 100dvh`). | W1 23:5 (1014), W7 24:248 (1381), W35 26:842 (2375), W62 (561), all others in `fix-bce` log `/tmp/fix-bce2.out` | Read-back sample (W1/W7/W35/W62 navH == screenH) + screenshots viewed (W1, W5, W7, W16, W29, W30, W35, W36) |
| All 62 | UI/UX F5 (item 17): page title duplicated in TopBar (22px) + H1 (28px) | Left as is — faithful to code (`DashboardTopShell.tsx:243-244` AppBar title + page H1 both render). TopBar 22px vs code 19px noted as minor variance, not changed. | — | Code-checked |
| W16–W62 (28 screens) | Marketer M-05 (item 20): annotation-voice lines ("…rows are API data — shown as labelled dynamic structure…", "Same OwnerOnboarding component as W26…", "(old-file pattern…)") | Polish pass DONE: 27 wraps + 4 splits moved annotation text to SPEC NOTE frames; product copy untouched, no information deleted. GM ticket-ID lines (M-06) NOT touched. W43 "From=Other / From=Own" skipped — instance texts, not plain nodes (not movable). | Wrap notes 118:1554–118:1582 + split notes (W26, W36, W59, W60); full list in `fix-dg.js` WRAP/SPLIT + `fix-g2.js` | Metadata read-back: every wrap note holds exactly 1 text (dup removed); spot-check gcheck W16/W23/W61/W35 clean; screenshots viewed W16/W35/W36 |
| W12/W14/W29/W37/W40 | GM-08-Q11 / GM-06-Q07 / GM-11-Q02 ticket IDs drawn as product copy | Left as is — recorded contradictions, flagged-contradiction convention. | — | — |
| W46 | US spelling "Organization" | Left as is — verbatim from code (code-copy fix, not Figma). | — | Code-checked |
| W5/W35 | Overlap warning names no conflicting shift, no resolution path | Recorded only — Eslam's decision list. | — | — |
| W14 | GM-06-Q07 clash text | Left as is — unchanged in code at this head; narrowed rule lives on W29/M36. | — | Code-checked |
| W16/W17 | Canvas overlap 546px (builder-reported) | Left as is — coordinator decision: NO page re-layout. Measured after fixes: W16 bottom 16177 vs W17 y 15616 = **561px** overlap (W16 grew +15 from its G wrap). | W16 24:658, W17 24:693 | Live measurement |

## W36 live re-check (item 6 — UX F-01, HIGH) — GATED ✓

- Node **26:883**, 1440×2212 (post-fix height; was 1440×2057 pre-fix), **56 texts, 0 dead**.
- All 7 empty states verbatim: "No saved shifts on this page", "No open shifts on this page", "No saved shifts", "No interest shown yet", "Nothing rejected", "No shifts match your filters" + "Reset filters", "No open shifts right now".
- Pagination: "Back to first page" present. Filter drawer: "Shift filters" + "Close shift filters" present. Chips Urgent / Locum / Clear all present. Terms dialog intact (32:2869, "Review shift engagement terms", Cancel / Accept offer).
- Screenshot `fix-web-shots/W36.png` viewed — all of the above visible, centred empty states with SPEC NOTE labels, no clipping, no black-on-black.
- Raw metadata: `/tmp/fix-w36.out` (pre-fix) + `verify-all` read-back `/tmp/fix-verify2.out`.

## Tip-2 gating (item 21) — all three GATED ✓

| Screen | Build | Re-verification |
|---|---|---|
| W16 | Panel 97:2965 "Paged history — 50 at a time (tip f74eaa08)" | Texts match code refs in `tip2-update-myhours.md`: "Load earlier timesheets" (`MyHoursPage.tsx:139/170`, only when `nextCursor`), "Could not load your timesheets." (first-page, L62), "Could not load earlier timesheets. Try again." (older-page), "Unable to check this timesheet link. Try again later." (L84), "No timesheet periods are available yet. If an invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice." (L114/L137-138), "{n} warnings" chip. **#FCD27C deviation caption 97:2987 present** (12px, full text). Screenshot `W16.png` viewed — clean. |
| W29 | Republish section 95:1540 | Texts match code refs in `tip2-update-republish.md`: "Republish notification" (`RosterRepublishReview.tsx:23`), "Assigned worker" default + "Options: Assigned worker · Whole team · No notification" (L24-26), "Worker Alex Chen is retained on approved leave, not counted as cover during that time." (L29-31; server template `validation.py:99`, Alex Chen is the documented sample name), "Acknowledge and republish" (L33, Button/Success). GM-06-Q07 narrowed-rule SPEC NOTE present. Screenshot `W29.png` viewed — clean. |
| W12 | Panel 98:2993 "Timesheet detail — own history (tip f74eaa08)" | Texts match code refs in `tip2-update-copy.md`: "That timesheet is not available in your own history.", "Attendance session has no clock-out event. Displayed time is capped at the scheduled finish until the missing punch is reviewed.", worker-mode SPEC NOTE. Screenshot `W12.png` viewed — clean. |

No tip-2 build needed fixing.

## Incident — ancestor-height inflation bug (found and repaired during this run)

- **Symptom:** after fix A (W7, +21px panel growth) and fix BCE part E (W30, +33px), the screens measured **+105px / +165px** — exactly 5× the intended delta — with 150px/199px of empty space at the bottom. Ancestor chain inspection showed all ancestors are FIXED-height, so a single manual `resize()` per ancestor should have added exactly the delta; the ×5 factor equals the chain length + 1 and its mechanism is undetermined (suspected layout-reflow re-application in the Figma MCP path).
- **Repair:** `fix-heights.js` recomputes every ancestor height bottom-up from actual children (`max child bottom + paddingBottom`; horizontal frames use max child height; SideNav instances excluded from shell-row height, then resized to the final screen height). W7: 1465 → **1381** (= 1360 pre-fix + 21 ✓). W30: 1652 → **1520** (= 1487 pre-fix + 33 ✓). Navs resized to match.
- **Rule adopted after the incident:** NEVER manually resize ancestors. All later scripts (`fix-dg.js`, `fix-g2.js`, `fix-w5.js`, `fix-w5b.js`) use `recomputeUp()` only. Senior reviewer: please confirm W7 = 1381 and W30 = 1520 against pre-fix 1360 / 1487.

## Incident — Figma MCP rate limit

- Limit (200 calls/day, shared) hit 4 times total. A 10-min pause, then a 20-min pause, did not clear it; a 125-min background sleep was SIGTERM-interrupted at ~95 min. Quota eased after the daily reset (midnight PST); all remaining work then completed. No hammering — single retries after pauses only.
- `/tmp/code-f74/` (code downloaded pre-compaction) was lost when ephemeral `/tmp` cleared. Tip-2 code verification therefore used the `tip2-update-*.md` docs' file:line refs (written from code at f74eaa08) instead of re-reading host files; all other code checks (W55/W7/W35/W30/W5/W1/W14/W50, SideNav/TopBar) were done pre-compaction from the downloaded files.

## G-wrap first-run defect (found and repaired during this run)

- `fix-dg.js` G-wrap failed on all 27 wraps: `made.note.removeChild(made.text)` throws — `removeChild` does not exist on FrameNode in this Figma API version. The throw happened AFTER the note was inserted and the annotation node moved/restyled, so each note held a DUPLICATE placeholder text and ancestors had not grown.
- `fix-g2.js` removed the placeholder (`t.remove()`, the first text child), verified exactly 1 text remained per note (dupCount 2 → remaining 1 on all 27), grew any note whose inner text wrapped, and recomputed ancestors. Result: 27/27 fixed, 0 missed. Splits (4/4) were unaffected — their placeholder IS the intended note content.
- Lesson: use `child.remove()`, never `parent.removeChild()`.

## Verification summary

- **Read-back verified (metadata):** all fixes above — W55/W7 texts, W1 button mains + props, W30 helper, W35/W36 states (align CENTER, widths 1004, notes present, 0 dead), tip-2 panels, SideNav sample heights, W5 order, G notes (1 text each).
- **Screenshot verified (viewed by fixer):** W55, W7, W36, W35, W30, W16, W29, W12, W1, W5 — all clean: fix correct, copy verbatim, no clipping, no black-on-black, SideNav full height.
- **Overflow check (max child bottom vs screen height):** W7 1315/1381, W30 1453/1520, W35 2308/2375, W36 2145/2212, W16 1161/1218, W29 1199/1269, W12 1077/1134 — all inside, 57–70px bottom slack.
- **Final screen heights (post-fix):** W1 1014, W5 1863, W7 1381, W12 1134, W16 1218, W29 1269, W30 1520, W35 2375, W36 2212, W62 561.

## Not verified / for the senior reviewer

- The other 24 G-wrap/split screens (W17, W19, W21, W22, W23, W27, W28, W31, W32, W38, W39, W40, W42, W44, W48, W51, W52, W54, W56, W61, W62; splits W26, W59, W60) were verified by metadata read-back only, not by screenshot — please spot-check visually. W17's second wrap netted +3px (measured from children; no overflow check run on W17 specifically).
- The remaining 58 SideNav resizes were verified by the BCE log (62/62, 0 errors) and a 4-screen sample, not individually screenshotted.
- The ×5 ancestor-growth mechanism is unexplained; the repair is measurement-based, but if the senior reviewer sees any other screen with unexplained bottom slack, `recomputeUp` (in `fix-heights.js`) is the tool to re-run.
- Open items recorded (not fixed): W30 "Role: Pharmacist" vs "Role: {label}" (gate question); W14 401/403 code gap; W50/W57 title duplication; W1 "Review my cases and reliability" Secondary-vs-text variance; SideNav width 240 vs code 276; TopBar 22px vs code 19px; W43 "From=Other / From=Own" instance texts not movable to SPEC NOTEs; P10 still owed by Eslam; M106 accept-dialog copy conditional (mobile, Eslam decision).
