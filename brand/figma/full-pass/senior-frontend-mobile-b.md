# Senior frontend review (Stage 4) — Mobile batch B (M58–M115)

- **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer:** senior frontend reviewer (Stage 4). Read-only in the repo; no code changes. No library edits. No web / Mobile A / Public changes.
- **Date:** 2026-12-02 (UTC). Fixer report verified: `full-pass/fix-mobile-b.md` (18/18 items + active-state rule).
- **Figma usage:** 4 `use_figma` calls total (2 metadata, 2 screenshot). No rate limit hit. No hammering.

## Verdict: CONDITIONAL PASS

All 18 fix-list items verified fixed on fresh live metadata, plus the active-state rule on all 40 tabbed screens (verified on M84/M94/M112/M114 by read-back and on M75–M115 by screenshot sample). No fix-list item fails. The single condition is the **Sliders icon on the M106 Filters pill** (see §1, the Pill/Chip ruling): the fixer either adds the Sliders glyph from the library icon set to the local Filters pill, or records the missing icon as an accepted minor. Everything else in this report is PASS, or a pre-recorded open item confirmed still recorded (not silently fixed or dropped).

## 1. Gate ruling — Pill/Chip limitation: LOCAL FRAMES ACCEPTED as the file convention

**Ruling: the local-frame approach is acceptable as the file convention for the 9 local pills. The library Pill/Chip does NOT need to be fixed first.**

Evidence (independently re-verified live this pass):

- The Pill/Chip component set (`12:47`, 2 variants) has a **fixed 80-wide inner pill frame** (confirmed live: two `pill w=80` frames). It cannot render "Sort: Shift date" (102 px label) — the label clips past ~46 px.
- Label overrides via the API do not apply for Pill/Chip: the fixer's run proved it empirically (7 instances rendered the component default "Compounding" and had to be replaced), and this pass confirms the end state is clean (Time-of-Day pills read "Morning"/"Afternoon"/"Evening", gender chips read correctly, "Mobile not verified" correct).
- The 9 local pill frames copy Pill/Chip visuals exactly (Inter Medium 14, surface fill + border, radius 999) and render correctly in the screenshots I viewed (M106 board pills, M106 drawer Time-of-Day pills, M82 chips). They are clearly named, e.g. "Pill — Filters (local, Pill/Chip cannot fit this label)".
- Fixing the library component is the Mobile A resume's domain (it owns the library/ShellTabBar) and would ripple across every screen using Pill/Chip. A library fix is not a precondition for this batch.

**The one fidelity gap — Filters pill has no Sliders icon.** Confirmed live: the local Filters pill's children are exactly 1 frame + 1 text ("Filters") — no vector, no icon instance. Code renders `icon={<SlidersHorizontal />}` beside the label. This is minor (the pill is still unmistakably the Filters control, and the caption documents it), but it is a real code-fidelity gap, so it is the **single condition** on this PASS: add the Sliders glyph from the library icon set if one exists, or record the omission as accepted. Do not hand-draw an icon. Do not rebuild the pill as a library instance — the library cannot render this label.

## 2. Per-group verification (fresh live metadata + screenshots, this pass)

| # | Item | Verdict | Evidence this pass |
|---|---|---|---|
| 1 | M106 Filters + Sort pills, empty-state resize, drawer, caption | **PASS** | chipRow `107:98`: exactly 2 children, texts "Filters" + "Sort: Shift date"; pill frames 62×32 and 122×32. 21 empty-state texts resized: **0** texts still 326 wide in 324-wide frames. Drawer: "Show shifts" present; all 7 sections confirmed (Job Role, Date Range, Perks & Benefits, Employment Type, Locations, Time of Day, Min Rate); Search field "Search pharmacy, role..." present; Time-of-Day pills Morning/Afternoon/Evening; "Urgent" + "Clear all" pills present with their × (2 × glyphs total). Caption `63:3029` reworded verbatim as fixer stated. Board-states frame h=1063. Full screenshot viewed: pills, all 7 empty states, Clear filters / Refresh / Back to first page, drawer all render correctly. |
| 2 | M83 mobile-default preview copy | **PASS** | `66:2974` "No shifts found" / `66:2975` "No shifts match what you picked." Header "Candidate board preview" + subtitle + helper "This is how your shift appears on the job board. Go back to change anything." all present; "Reset filters" Primary button present. Screenshot viewed: all render correctly. |
| 3 | M82 rebuild (302→1040) | **PASS** | h=1040. Stepper "Step 1 of 4 · About you" present; "About you" + subtitle; photo row fixed — label w=110, parent w=110, row w=358, "Add photo" present (labels no longer hidden behind the button); 4 TextField instances (`10:101`); "Mobile not verified" amber pill; Gender chips Male / Female / Prefer not to say; "Continue" present; **0** "Helper text" defaults remaining. Screenshot viewed: renders cleanly. Field boxes measured in the PNG at 44 px tall (the tall look in the downscaled view was a display artefact, not a defect). One residual overflow flag is a false positive — see §5. |
| 4 | M113 / M115 card-text resize (358→326) | **PASS** | M113: 57 texts, **0** 358-wide-in-358-wide overflows. M115: 47 texts, **0** overflows. Screenshots viewed: long lines wrap inside their cards on both screens (e.g. M113 "Reviewed hours" metric line, M115 "Another session is active…" warning). |
| 5 | M94 error relocation | **PASS** | Screen-level "States" card present with "Home could not load" + "Check your connection, then try again." + "Try again". Error confirmed **not** inside "My next shifts" (walked ancestors). "My next shifts" card now shows only its title. Screenshot viewed. |
| 6 | Subtitles removed (9) + builder notes (44 → SPEC NOTEs) | **PASS** | All 9 subtitle slots read `""`: M84, M90, M93, M102, M105, M114 (shared "More"), M63, M89, M103. All 14 sampled SPEC NOTEs exist as page-level frames carrying the exact old text + code source (`111:32`–`111:48`, `111:79`, `111:81`, `111:110`, `114:118`, `115:272`). Builder-note sample (M58, M75, M91, M95, M110): **0** annotation-like texts on each. Sampled notes read as notes (SPEC NOTE framing + past-tense/build language), not product copy. |
| 7 | M98 / M109 / M112 / M114 | **PASS** | M98 title is "Pitch Yourself" (direct read of `27:2043`); board title "Find Talent" preserved in SPEC NOTE `114:118`. M109 note `63:3013` is page-level (parent = page `26:2138`, x=414, y=67244 — y differs from the fixer's 69148 because page children shifted up as screens shrank; the note is correctly placed, not inside the screen). M112 DataRow `55:1482` w=326. M114 descriptor gone (0 matches for "used to sit on Home"); sign-out dialog drawn ("Sign out of ChemistTasker?" present). |
| 8 | Active state (40 tabbed screens) | **PASS** | Read-back: M84 → More, M112 → More, M114 → More, M94 → Home — the expected tab's label is Inter Semi Bold + violet in every case, all other tabs Inter Medium + secondary. Screenshots confirm the violet pill under More (M84, M112), Home (M94, M103), Shifts (M106), and Shifts deactivated on M83 (hero Post shift). Caveat: my pill-fill dump read `fills=[]` on the label's direct parent "tab" frame — the violet pill background lives on a different node than the label's parent, so the fill-array check was inconclusive; the verdict rests on label font + violet label colour + the screenshots, which all agree with the fixer's read-back (shiftsFills=0, targetFills=1). No library edit made by this reviewer; no mid-run tab-bar change observed (M112 h=620 and M103 h=763 identical across both of my screenshot calls). Hero shade override **not** applied, as recorded: M83 hero ellipse fill is the navy variable (`VariableID:2:7`, #021F4C), not #40168F. |
| 9 | Fixer incidents | **PASS** | Script C collapse: M83 review card h=358 (was 3438 at the incident), screen h=1351. Script G2 guessed IDs: M58 and M98 read back as the correct screens by name. M82 photo-label width-1: label w=110 now, row w=358. |
| 10 | Contrast gates, fonts, no AI-looking output | **PASS** | Fonts on sampled screens (M82, M106, M113): Inter Regular / Medium / Semi Bold + Outfit SemiBold only — no other family. Contrast rests on the Stage-2 computed values from resolved variables (text/primary #06123a on white 18.18:1; text/secondary #5e6b8d 5.30:1; white on navy 16.12:1; violet #421cad 10.49:1 — all AA). All 9 screenshots viewed render white cards, navy titles, grey-blue body, no black fills. No AI-looking output on the screens viewed: copy is plain, specific, user-directed. Two builder-voice residues remain visible but are pre-recorded, not new: M83 step title "Review — conditional" (marketer F-14, not in the fix list) and the GM-10-OD-10 contradiction annotation rendered as body copy in M83's "Private posting drafts" card (record-only class, deliberately kept). |
| 11 | Item-17 re-reads (M82–M93) | **PASS** | Fresh live re-read of all 12 screens: heights match the fixer (M82 1040, M83 1351, M84 876, M85 276, M86 384, M87 342 after fix-J, M88 313, M89 394, M90 343, M91 901, M92 276, M93 343); subtitles all `""`; overflow 0 on all except M82's 1 false positive (§5); annotations 0 on all 12 (M86's record-only subtitle is a separate node, not an annotation pattern). Sample re-confirmed: M82, M86, M90, M93 all pass. |

## 3. Screenshot log (viewed by this reviewer)

Saved under `full-pass/sr-shots-mob-b/` (9 shots, 2 `use_figma` calls; round 1 returned 5 images, round 2 the remaining 4):

| Shot | Screen | What it confirms |
|---|---|---|
| M82.png | M82 | Rebuild renders: stepper, photo row correct, 4 fields, amber pill, gender chips, Continue |
| M83.png | M83 | Mobile-default preview copy, header/subtitle/helper, Reset filters; hero Post shift active, Shifts deactivated |
| M106.png | M106 | Filters + Sort pills, 7 empty states, Clear filters/Refresh/Back to first page, Urgent × / Clear all ×, full drawer (Search, checkboxes, 7 sections, Time-of-Day pills, Show shifts); Shifts active |
| M94.png | M94 | "My next shifts" title-only; States card with Try again; Home active; hero "Roster" label readable |
| M113.png | M113 | Text wraps inside cards, no overhang; More active |
| M115.png | M115 | Text wraps inside cards, no overhang; More active |
| M84.png | M84 | Subtitle gone; More active; hero "Post shift" label readable |
| M112.png | M112 | DataRow flush ("Stars / 5 stars", "Received", chevron); More active; hero "Roster" readable |
| M103.png | M103 | Subtitle gone; Home active; hero "Talent" readable; "Home could not load" bottom line (record-only) |

Verification scripts: `full-pass/sr-verify-mob-b.js` (+ `.out`), `full-pass/sr-verify-mob-b2.js` (+ `.out`), `full-pass/sr-shots-mob-b.js`, `full-pass/sr-shots-mob-b2.js`.

## 4. Live verification (App 3) — PARTIAL / PENDING browser task

- App 3: https://grassy-gray-flamingo-32.hostingersite.com (redeployed at ae7c5175, pointed at staging).
- **Limit recorded, not worked around:** staging CORS only allows staging.chemisttasker.com.au and localhost:3000/5173, so the Hostinger origin is blocked and data-backed screens show empty/error states ("Could not load shifts — Failed to fetch"), NOT real staging data. An empty board must NOT be treated as a Figma mismatch.
- **This pass:** `browser.open` on the App 3 URL returned no extractable content (the site is a JS-only SPA; a text fetch cannot render it). That is inconclusive — it is not a site-down verdict — and per instructions it was not retried. No live verification is claimed by this reviewer.
- **Status:** live-vs-Figma verification remains **partial/pending the browser task** for the data-backed screens. All verdicts above are Figma-vs-code (from the Stage-2 code verification + delta-f74eaa08, see §6), not live renders.

## 5. Observations (not FAILs, not conditions)

- **M82 "overflow=1" is a false positive.** The single flagged text is "Step 1 of 4 · About you", w=358 inside the 358-wide stepper frame at x=0 — the text exactly fills its parent with no overhang. The width-equality heuristic cannot distinguish this from the M113/M115 overhang pattern (text at x=17 inside a 358 card). No visual defect; no fix needed.
- **Title-only cards after removals.** M84 "Recent activity" and M94 "My next shifts" are now title-only cards (descriptor/error removed, rows are API data). This follows the file's labelled-structure convention; it reads thin but is honest. Polish note only — a "No recent activity yet"-style empty state is a product decision, not a senior-review fix.
- **M106 composite subtitle stays.** "The shift board in all its views: public, community, active, confirmed, history, booked, detail, applications, anonymous." is documentation of a composite mirror screen (marketer F-23: no Figma change needed, never copy it into the app). Confirmed present and unchanged.
- **M115 "Open device settings" still unlabelled** (marketer F-15 / UX F-17). Not in the fix list; recorded.
- **M83 "Review — conditional"** step title still carries internal "conditional" (marketer F-14). Not in the fix list; recorded.
- **Tab-bar centre label:** on M106 the hero label under the circle is not readable in the full-screen downscale (known file-wide F-04/C-01, Mobile A owns `Nav/ShellTabBar`); on M83/M84/M94/M103/M112 it reads ("Post shift" / "Roster" / "Talent"). Carried, not re-flagged per screen.
- **Tab-bar 12 px overflow** (ShellTabBar now 80 tall vs 68): noted by the fixer, Mobile A fixer's domain, not fixed here.

## 6. Open items — confirmed correctly recorded (not silently fixed or dropped)

- M86 "?billing=1" subtitle still present, verbatim: "Organisation profile. Billing is reached from here via ?billing=1." (`27:1594`) — record-only. ✓
- M103 "Home could not load" as a plain bottom text line — present, out of scope. ✓
- Hero shade override not applied (no exact Figma variable for #40168F) — confirmed: hero ellipse is navy `2:7`. ✓
- Admin/all-roles 4-label tab-bar quirk (hero label reads "Chat" with 4 tab labels) — stands as recorded; my M83 tab-bar walk picked up "Chat" first in tree order, while the screenshot shows "Post shift" under the circle. No change made. ✓
- M106 accept-dialog copy conditional ("Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift.") — present verbatim on M106 in the screenshot; Eslam's product-copy decision. ✓
- Contradictions GM-16-W02 / GM-10-OD-10 / GM-11-Q02 — present as on-canvas annotations (GM-10-OD-10 visible on M83, GM-11-Q02 visible on M106 in the screenshots); no change. ✓
- P10 — no restriction UI anywhere in this batch. ✓

## 7. Code-check limitation (recorded, not a Figma defect)

Fresh code spot-checks at `f74eaa08` could **not** be re-run in this pass: the GitHub reviewed read tools no longer resolve that SHA — `list_commits`, `get_file_contents` (ref = full SHA and ref = branch `phase3/acceptance-20261202`) and `pull_request_read` on PR #283 all return 404, and `main` is at its 2026-10-14 head (`41b33804`). On 2026-12-02 the same tools resolved the SHA (delta-f74eaa08 was computed from live reads at it), so the commit/branch has since become unreachable via this connector — the branch was likely deleted or the repo rebased after the Dec 2 work. The local clone was **not** used, per the task.

Code verification therefore rests on inheritance, which is sound for this batch: the Stage-2 reviews verified the M106 Pill and the M83 mobile-default copy against code at `567ff208`, and delta-f74eaa08 (§2/§4, computed from live reads at `f74eaa08`) establishes that the whole first-delta frontend set — ShiftsBoard (web + mobile), ShiftList, ShiftBoardPreview, PostShiftDetailsStep and the other tip-changed files — is **unchanged** in the `567ff208 → f74eaa08` range ("none of the 7 #283 screens' own files changes again"; W35: "ShiftsBoard files unchanged this time"). No Figma verdict above depends on a fresh code read that contradicts that record. If the coordinator needs fresh code reads, the branch/SHA must be restored first — that is a repo-access task, not a Figma fix.

## 8. For the fixer (one condition + no other rework)

1. **Condition — M106 Filters pill Sliders icon:** add the Sliders glyph from the library icon set to the local Filters pill if one exists; otherwise record the omission as an accepted minor. Do not hand-draw an icon and do not convert the pill back to a library instance.
2. Nothing else goes back to the fixer. All 18 items + the active-state rule pass on fresh live evidence.
3. Do not touch: contradictions / P10, M106 accept-dialog copy, M86 subtitle, M103 bottom line, the library, web / Mobile A / Public screens, `state-wave3.json`, `locked-head.json`.

---

## Re-verification sweep — 2026-12-02 (evening), branch tip 8f25af2c (full report: `full-pass/reverify-sweep.md`)

- **M86 — PASS** (read-back + `reverify-shots/M86.png`): "?billing=1" subtitle present (record-only); More-active.
- **M87 — PASS** (read-back + `reverify-shots/M87.png`): "Capabilities" note gone; More-active.
- **M88 — PASS** (read-back + `reverify-shots/M88.png`): hero-active (Pharmacies centre, + disc), correct.
- **M89 — PASS** (read-back + `reverify-shots/M89.png`): subtitle gone; GM-16-W02 annotation present (record-only); More-active.
- **M90 / M92 / M93 — PASS\*** (read-back only: 0 overflow, correct sizes/heights, tab bar bottom = screen height; screenshots owed — Figma quota hit after the one sanctioned retry).
