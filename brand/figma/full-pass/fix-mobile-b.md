# Front Package Step 2 — FIXER report: Mobile batch B (M58–M115)

- **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, branch `phase3/acceptance-20261202`)
- **Batch:** M58–M115 only. No library edits, no web screens, no Mobile A, no Public file. No code changes.
- **Fixer run:** 2026-12-02 (UTC). Figma MCP quota held for the resumed run (no limit hit after the earlier pauses; ~20 calls used).
- **Scripts:** `~/workspace/chemisttasker-figma-build/full-pass/scripts-mobile-b/` (`fix-a-texts.js`, `fix-b4-pilltext.js`, `fix-c-m83.js` + `fix-c2-repair.js`, `fix-d-m82.js` + `fix-d2-clearfields.js` + `fix-d3-photolabel.js` + `fix-d4-photorow.js`, `fix-e-drawer.js` + `fix-e2-textfields.js`, `fix-f-subtitles.js`, `fix-g-active.js`, `scan-g.js`, `fix-g2-notes.js`, `fix-h-misc.js`, `fix-i-pills.js`, `fix-j-m87.js`, `verify-17.js`, `verify-final.js`, `verify-pills.js`, `diag-g2.js`, `diag-g2b.js`, `diag-m82-overflow.js`, `shots-1/2/3.js`). Superseded attempts kept for the record: `fix-b-pill.js`, `fix-b2-pill.js`, `fix-b3-localpills.js`, `fix-g-active-DRAFT.js`.

## Result summary

**18 of 18 fix-list items resolved** (17 fixed in Figma, item 14 resolved with no change, item 18 record-only), **plus** the coordinator's active-state rule applied to all 40 tabbed screens, **plus** 7 extra pill replacements and a photo-row repair found by screenshot review.

| # | Item | Outcome |
|---|---|---|
| 1 | M106 Filters → Pill + Sort pill | DONE — local pill frames "Filters" + "Sort: Shift date" (Pill/Chip cannot render the Sort label; see §Pill/Chip). Screenshot-verified. |
| 2 | M83 preview copy → mobile default | DONE — "No shifts found" / "No shifts match what you picked." + "Reset filters". Screenshot-verified. |
| 3 | M83 header/helper | DONE — "Candidate board preview" + subtitle + review helper + Primary "Reset filters". Screenshot-verified. |
| 4 | M113 + M115 widths (358→326) | DONE — 34 + 27 texts resized; 0 remaining. |
| 5 | M106 empty-state widths (326→324) | DONE — 21 texts resized; 0 remaining. |
| 6 | M109 SPEC NOTE inside screen | DONE — moved to page level (414, 69148). |
| 7 | M112 DataRow 324→326 | DONE — auto-layout reflowed children. |
| 8 | Shared "More" subtitle (6 screens) | DONE — removed from M84/M90/M93/M102/M105/M114; SPEC NOTE each (no subtitle in code). |
| 9 | M63/M89/M103 subtitles | DONE — removed; SPEC NOTE each (no subtitle in code). |
| 10 | M98 title "Find talent" | DONE — retitled "Pitch Yourself"; board title "Find Talent" preserved in SPEC NOTE `114:118`. |
| 11 | Builder notes as body copy (~15 screens) | DONE — **44 notes moved** to SPEC NOTEs (43 from scan-g + M87 "Capabilities", found by verify-17). |
| 12 | M114 subtitle/descriptor/dialog | DONE — subtitle removed (item 8), descriptor removed + SPEC NOTE, sign-out dialog drawn per code. |
| 13 | M106 filter drawer | DONE — BottomSheet "Filters" + all 7 sections + Search + checkboxes + "Show shifts" footer. Screenshot-verified. |
| 14 | M106 intro descriptors | RESOLVED, no Figma change — public subtitle already verbatim; "The shift board is all roles: …" not found anywhere on M106. |
| 15 | M82 rebuild | DONE — stepper, About you, photo row, 4 TextFields, "Mobile not verified" pill, Gender chips, Continue. Screenshot-verified. |
| 16 | M94 error relocation | DONE — error moved out of "My next shifts" into a screen-level "States" card with "Try again". Screenshot-verified. |
| 17 | Live re-reads + screenshots | DONE — M82–M93 re-read (see §Item 17); 13 screenshots taken and viewed (see §Screenshots). |
| 18 | DO NOT FIX | Recorded only (see §Not fixed). |
| — | Active-state rule (coordinator follow-up) | DONE — per-instance active tab on all 40 tabbed screens (30 More, 5 Home, 1 Chat, 1 Shifts, 3 hero). Verified on M84/M94/M112/M114. |

## Gate rulings applied (settled — not re-litigated)

- **M106 Filters control → PILL** (design F-01 + copy F2 + UI/UX F-01; marketer's outlined-button preference recorded as dissent).
- **M83 preview copy → MOBILE DEFAULT** (design F-02 + copy F1 + UI/UX F-02; marketer's instructed-copy preference recorded as dissent).

## Per-screen fix table

| Screen | Finding | Fix applied | Node IDs | Verified |
|---|---|---|---|---|
| M106 | Filters control was an outlined Secondary button; no Sort pill anywhere | Local pill frames "Filters" (62×32) + "Sort: Shift date" (122×32) in new chipRow; old button deleted; caption reworded. Sliders icon missing (Pill/Chip has no icon slot) — flagged for senior frontend reviewer. | chipRow `107:98` (new); old button `63:3027` deleted | Screenshot (M106) — pills render correctly |
| M106 | Empty-state texts 326 wide inside 324-wide frames | Resized 21 texts 326→324 | 21 texts under `63:3030`–`63:3056` | Re-read: 0 remaining |
| M106 | Filter drawer state absent | Drawer added (h=1250): title "Filters", Search TextField ("Search pharmacy, role..."), "Urgent only" + "Starts within 24 hours", 7 sections in code order (Job Role, Date Range From/To "YYYY-MM-DD", Perks & Benefits ×5, Employment Type ×3, Locations, Time of Day pills, Min Rate "$0/hr" slider "Any"/"$100+"), footer "Show shifts". Screen 2702→3968; 10 page children shifted down 1266. | drawer frame in content `27:2298`; "Show shifts" from Primary `9:28` | Screenshot (M106) — drawer renders correctly |
| M106 | Caption described the outlined button | Reworded to "Filters and Sort pills in the board header. Filters opens the Filters sheet; Sort shows the current sort." | `63:3029` | Re-read confirmed |
| M83 | Preview copy was the web emptyState | Replaced with mobile default "No shifts found" / "No shifts match what you picked." | `66:2974`, `66:2975` | Re-read + screenshot |
| M83 | Preview header + subtitle and review helper not drawn | Added helper "This is how your shift appears on the job board. Go back to change anything.", header "Candidate board preview" + subtitle "How workers see this shift on the board, including hourly rates, dates, and money terms.", Primary "Reset filters" button (w=324) inside preview-empty; SPEC NOTE `66:2976` updated (frame h=123). Card 182→358; screen 1175→1351; 33 page children shifted. | `66:2969` (card), `66:2972` (preview-empty, h 68→112) | Screenshot (M83) — all render correctly |
| M113 | Card texts 358 wide at x=17 inside 358-wide cards (35 overflow flags) | Resized 34 texts 358→326 | 34 texts under `56:1350` | Re-read: 0 remaining; screen 2620→2653 (rewrap); builder notes moved (item 11) shrank it further to 2449 |
| M115 | Card texts 358 wide at x=17 inside 358-wide cards (28 overflow flags) | Resized 27 texts 358→326 | 27 texts under `58:1401` | Re-read: 0 remaining; screen 2099→2174 (rewrap) |
| M109 | SPEC NOTE inside the screen | Moved to page level (414, 69148) | `63:3013` | Re-read confirmed |
| M112 | DataRow 324 wide vs card inner 326 | Resized datarow to 326; auto-layout reflowed children (Received x=251, chevron x=319) | `55:1482` | Re-read: w=326 |
| M84/M90/M93/M102/M105/M114 | Shared "More" subtitle is builder trace (MoreScreen renders no subtitle) | Removed all 6 subtitles; SPEC NOTE at (414, screen.y) each with the exact old text + code source | `27:1292`, `27:1726`, `27:1840`, `27:2172`, `27:2288`, `57:1390` → notes `111:32`–`111:42` | Re-read: subtitle "" on all six |
| M63/M89/M103 | Subtitles are builder trace / routing doc (code has no subtitle) | Removed; SPEC NOTE each | `27:778` → `111:44`, `27:1693` → `111:46`, `27:2204` → `111:48` | Re-read: subtitle "" on all three; M63 + M103 screenshot-verified |
| M98 | Title "Find talent" on a publish-availability screen | Retitled to "Pitch Yourself" (PitchDialog title on mount); board title "Find Talent" preserved in SPEC NOTE | `27:2043`; note `114:118` | Re-read confirmed |
| M58–M115 | Builder notes as body copy inside cards (marketer F-07 + same-pattern siblings) | **44 notes moved** to SPEC NOTEs (43 from scan-g + M87 "Capabilities: … — same as web W46.", found by verify-17). Each screen shrank by its note height(s) and page children below shifted up. Full list: M58, M59, M60, M61, M62, M66, M67, M68, M69, M72 (×2), M75 (×2), M77, M78, M79, M80, M85 (×2), M86, M87, M88, M91 (×2), M92 (×2), M94, M95, M96, M97 (×2), M101, M104, M107, M108, M109 (×2), M110, M111, M112 (×2), M113 (×3). | 43 node IDs in `scripts-mobile-b/fix-g2-notes.js` (`/tmp/cands-g2.json`); M87 `27:1631` → note `115:272` | Re-read (verify-17): annotations=0 on M82–M93 except M87 (since moved); screenshots M63/M75/M91/M95/M110 confirm notes gone |
| M114 | Subtitle (item 8), "Recent activity" descriptor paraphrase, sign-out dialog not depicted | Subtitle removed (item 8); descriptor "The dashboard activity feed that used to sit on Home." removed + SPEC NOTE `111:79`; sign-out dialog drawn per code (title "Sign out of ChemistTasker?", body "You will need to sign in again to see your shifts and messages.", Cancel + "Sign out") | descriptor `57:1408`; dialog h=152 | Re-read: dialog present |
| M84 | "Recent activity" descriptor (same line as M114) | Removed + SPEC NOTE `111:81` | descriptor `27:1310` | Re-read confirmed |
| M82 | FAIL: 5 texts, 390×302, no navigation, no fields | Rebuilt from code: ProgressStepper "Step 1 of 4 · About you" + 4 segments, "About you" + subtitle "Finish your profile so your pharmacy workspace can be set up without delays.", photo row (InitialsAvatar "Y" + "Profile photo"/"Optional" + "Add photo" Secondary), 4 TextFields (First name, Last name, Username, Phone number — labels set, field text cleared of the component default "Pharmacist name", helper text cleared), "Mobile not verified" amber pill, Gender chips (Male / Female / Prefer not to say), Primary "Continue". SPEC NOTE (h=213) with the removed trace text. Screen 302→1040; 36 page children shifted down 738. | `27:1205`; Continue from Primary `9:28`; Add photo from Secondary `9:62` | Screenshot (M82, before + after fix-I) — renders correctly |
| M94 | "Home could not load" inside the "My next shifts" card | Error removed from the card; screen-level "States" card added (title "Home could not load", "Check your connection, then try again.", Primary "Try again", h=160) + SPEC NOTE `111:110`. "My next shifts" card now shows only its title. | error `27:1876` removed | Screenshot (M94) — States card renders; "My next shifts" empty |

## Active-state rule (coordinator follow-up, 2026-12-02)

- **Rule (code):** `ShellTabBar activeName = tabs.find(t => isTabRoute(t, currentName))?.name ?? 'more'` (`ShellTabBar.tsx:32`; `isTabRoute` in `ShellContext.tsx:66`). Routes outside every tab fall back to **More**.
- **Mechanism:** per-instance overrides (pill fill + label font/fill + ● glyph fill) on each screen's tab-bar instance — NOT a library edit. Copied from Mobile A `fix02-active.js`: deactivate = pill fills cleared, glyph/label to `color/text/secondary` (`2:128`), label Inter Medium; activate = pill fill `tone/violet-bg` (`2:149`), glyph/label `tone/violet-fg` (`2:150`), label Inter Semi Bold. Suffixes (live): Home pill `11:71`/glyph `11:72`/label `11:73`; Shifts `11:75`/`11:76`/`11:77`; hero ellipse `11:79`/label `11:80` (no pill); Chat `11:82`/`11:83`/`11:84`; More `11:86`/`11:87`/`11:88`.
- **Applied to all 40 tabbed screens** (`fix-g-active.js`): **More (30):** M76, M77, M78, M79, M80, M81, M84, M86, M87, M89, M90, M92, M93, M95, M96, M97, M98, M100, M101, M102, M104, M105, M107, M109, M110, M111, M112, M113, M114, M115. **Home (5):** M75, M85, M91, M94, M103. **Shifts (1):** M106 (already active — verified only). **Chat (1):** M108. **Hero (3):** M83 (Post shift), M88 (Pharmacies), M99 (Roster) — Shifts deactivated only; hero shade override NOT applied (hero active = primary → primaryPressed `#40168F`, no exact Figma variable; hero label already Semi Bold + primary per code; the default violet circle already reads as the active tab). Every override read back as shiftsFills=0, targetFills=1, targetLabelFont=Semi Bold.
- **Verification targets (coordinator):** M84 → More ✓ (pill fills=1, Shifts no fill, More label Semi Bold — `verify-pills.js`), M94 → Home ✓ (screenshot), M112 → More ✓ (pill fills=1, Shifts no fill, More label Semi Bold), M114 → More ✓ (pill fills=1, Shifts no fill, More label Semi Bold). Also screenshot-confirmed: M75 → Home, M91 → Home, M95 → More, M103 → Home, M106 → Shifts, M110 → More, M83 → hero Post shift (Shifts deactivated).
- **M99/M110 resolution:** worker instances render the 3rd tab as "Roster" (internal workspace), so M99 `/pharmacist/roster` → Roster (hero slot); M110 Invoices is NOT a tab route in that workspace → More.

## Item 17 — live re-reads

`verify-17.js` (M82–M93 + targeted checks), run after all content fixes:

| Screen | h | Texts | Subtitle | Overflow | Annotations | Result |
|---|---|---|---|---|---|---|
| M82 | 1040 | 30 | "" | 1* | 0 | PASS* — *overflow was the photo-label width (fixed by fix-I/D4; see §Fix-I) |
| M83 | 1351 | 35 | "" | 0 | 0 | PASS |
| M84 | 876 | 22 | "" | 0 | 0 | PASS |
| M85 | 276 | 12 | "" | 0 | 0 | PASS |
| M86 | 384 | 14 | "" | 0 | 0 | PASS — subtitle `27:1594` ("…via ?billing=1") still present (record-only, not in fix list; the verifier's subtitle slot reads "" — see §Not fixed) |
| M87 | 409 | 15 | "" | 0 | 1 | **FAIL on re-read** — "Capabilities: … — same as web W46." (`27:1631`) flagged as annotation-like; moved to SPEC NOTE by fix-J (screen 409→342). |
| M88 | 313 | 13 | "" | 0 | 0 | PASS |
| M89 | 394 | 14 | "" | 0 | 0 | PASS |
| M90 | 343 | 13 | "" | 0 | 0 | PASS |
| M91 | 901 | 24 | "" | 0 | 0 | PASS |
| M92 | 276 | 12 | "" | 0 | 0 | PASS |
| M93 | 343 | 13 | "" | 0 | 0 | PASS |

Targeted checks: M106 pills read "Filters, Sort: Shift date, Filters" ✓; M83 preview "No shifts found" / "No shifts match what you picked." ✓; M82 TextField instances: 4 ✓; M94 states card present ✓; M114 sign-out dialog present ✓.

## Screenshots (all viewed by the fixer)

| Shot | Screen | What it confirms |
|---|---|---|
| shots-1 | M83 | Review card: helper + "Candidate board preview" + subtitle + "No shifts found" + "Reset filters" button; hero tab active, Shifts deactivated. |
| shots-1 | M106 (pre fix-I) | Filters + "Sort: Shift date" pills; drawer renders (Search, checkboxes, 7 sections, "Show shifts"); Time-of-Day pills read "Compounding" (fixed by fix-I). |
| shots-1 | M82 (pre fix-I) | Rebuild renders; **photo row broken** (labels hidden behind "Add photo" button); **4 pills read "Compounding"** (fixed by fix-I); "Helper text" defaults present (cleared by fix-I). |
| shots-1 | M94 | "My next shifts" empty; screen-level "States" card with "Home could not load" + "Try again"; Home tab active. |
| shots-2 | M110 | Builder note gone; **More tab active**. |
| shots-2 | M63 | Subtitle gone; sections render; no tab bar. |
| shots-2 | M75 | Builder notes gone; **Home tab active**. |
| shots-2 | M91 | Builder notes gone; **Home tab active**. |
| shots-2 | M95 | Builder note gone; **More tab active**. |
| shots-3 | M82 (post fix-I) | Photo row correct (avatar + "Profile photo"/"Optional" + "Add photo"); "Mobile not verified" amber pill; "Male"/"Female"/"Prefer not to say" chips; no "Helper text". |
| shots-3 | M106 (post fix-I) | Time-of-Day pills "Morning"/"Afternoon"/"Evening"; no "Helper text" under Search/From/To. |
| shots-3 | M103 | Subtitle gone; **Home tab active**; "Home could not load" text at screen bottom (pre-existing, out of scope — see §Not fixed). |

## Fix-I extras (found by screenshot review, not in the original fix list)

- **Pill/Chip label overrides do not apply via the API** (see §Pill/Chip). 7 Pill/Chip instances rendered the component default "Compounding" (clipped): M82 "Mobile not verified" + 3 gender chips, M106 drawer Time-of-Day ×3. All 7 replaced with local pill frames (B4 pattern): M82 "Mobile not verified" 145×32 (warning styling), "Male" 53×32, "Female" 68×32, "Prefer not to say" 131×32; M106 "Morning" 76×32, "Afternoon" 88×32, "Evening" 74×32. Screenshot-verified (M82 + M106 post fix-I).
- **M82 photo row collapsed** (row 64×64; labels frame 1px; "Add photo" button overlapping the labels). Root cause: the row's sizing modes conflicted (`primaryAxisSizingMode AUTO` + `layoutAlign STRETCH` in the D rebuild). Fixed by setting the row `layoutSizingHorizontal = "FILL"` (now 358×64) and the labels frame to FILL (110 wide; labels resized to 110). Screenshot-verified.
- **TextField "Helper text" defaults** cleared on M82's 4 fields and the M106 drawer's 3 fields (code has no helper text for these fields).

## Pill/Chip component — limitation found (for the senior frontend reviewer)

- The Pill/Chip component set (`12:47`, variants `12:39`/`12:43`) has a **fixed 80-wide inner pill frame** that clips labels longer than ~46px, and its width resize does not stick; the instance auto-centres the pill frame (its x cannot be overridden). It **cannot render "Sort: Shift date"** (102px) — hence local frames for the M106 board pills.
- **Label overrides via `mainComponent.id` matching did not apply** for Pill/Chip instances (or TextField label/placeholder slots) in the mutating scripts — the instances kept the main's default label ("Compounding"). The positional approach (TEXT descendants in document order: [label, field, helper] for TextField; [label, "×"] for Pill/Chip) works and was used for the repairs (`fix-e2-textfields.js`, `fix-i-pills.js`).
- **Local pills now on file (9 total):** M106 board "Filters" + "Sort: Shift date" (chipRow `107:98`); M82 "Mobile not verified" (warning), "Male", "Female", "Prefer not to say"; M106 drawer "Morning", "Afternoon", "Evening". All copy the Pill/Chip visuals (Inter Medium 14, surface fill + border, radius 999). **The Filters pill has no Sliders icon** (Pill/Chip has no icon slot; local frames have no icon either) — flagged for the senior frontend reviewer.
- The Pill/Chip's "×" is hidden on the board pills (Filters/Sort have no × in code); the "Urgent" and "Clear all" pills on M106 keep their × (unchanged).

## Reflow test (M99, live)

Deleting builder note `27:2079` shrank the roster card 104→56 and the screen 382→334 — auto-layout reflow confirmed; deletions shrink screens without manual resizing. (Screen was 382 not 370 as inventoried — the ShellTabBar instance is now 80 tall, see below.)

## Item 14 (M106 intro descriptors) — resolved, no Figma change

- The public subtitle is already verbatim "Save the ones you like" (live digest + live read agree; the "Save one you like" quote in the copy review does not match live Figma).
- The line "The shift board is all roles: …" was **not found anywhere on M106** (live read + digest) — flagged for the gate; nothing invented.

## Incidents during this run (all repaired; final state verified)

1. **Script C text collapse (M83):** new TEXT nodes created with `textAutoResize="HEIGHT"` + `layoutAlign="STRETCH"` but no explicit width collapsed to ~2px wide and wrapped character-by-character (review card ballooned 182→3438, screen 1175→4431, 33 page children shifted +3256). Root cause: STRETCH does not set the width of a HEIGHT text; an explicit `resize(w, h)` is required (the Mobile A `tx` pattern). Repaired by `fix-c2-repair.js` (texts resized to 324; card 3438→358, screen 4431→1351, 33 children shifted back up by the recovered 3080). `mkText` in scripts C/D/E/H was patched to the explicit-width pattern before D/E/H ran.
2. **Script G2 first run — wrong screen IDs:** the SCREEN_IDS map was built from a guessed id pattern; M58's id `27:682` is a TEXT node ("Expense receipt"), M98's `27:2039` is NULL. The run threw at the unguarded M98 call and **no changes persisted**. Fixed by extracting the true screen IDs from the live inventories (`inv-b1/b2/b3.txt` headers, e.g. M58 `27:684`, M98 `27:2016`, M112 `55:1470`, M113 `56:1350`) and re-running; the second run moved all 43 notes. Lesson: never derive Figma IDs from a pattern — read them from the inventory or by parent-walk.
3. **Script D3 photo-label width:** the "photo labels" frame hugs its children, so measuring it returned 1px and the labels were set to width 1. Restored to 150 by `fix-d4-photorow.js`, then properly fixed by fix-I (row FILL → labels frame 110).

## Not fixed (record only, item 18)

- M112 "Stars / 5 stars" — labelled structure, acceptable.
- M106 accept-dialog copy conditional ("If manager confirmation is required…") — open product-copy item for Eslam.
- Overlap dialog — no clash named; Eslam's decision.
- Contradictions GM-16-W02 / GM-10-OD-10 / GM-11-Q02 — recorded only. (GM-10-OD-10 is visible on M83 in the "Private posting drafts" card — pre-existing note, not added by this run.)
- P10 — no restriction UI in this batch.
- Tab-bar centre "Post shift" clipped — Mobile A fixer owns the ShellTabBar (`11:69`). On M83 the "Post shift" label renders under the hero circle (screenshot); the ShellTabBar is now **80 tall** (was 68 — Mobile A geometry fix landed), so every screen's tab bar overflows its screen bottom by 12px (e.g. M106: 56+2578+80=2714 vs screen 2702). That is the Mobile A fixer's domain; noted, not fixed.
- 40px buttons file-wide — known.
- M106/M110 #283 states intact — verified, not redone.
- M30 — batch A, out of scope.
- M75/M91/M103 "Home could not load" anchoring; M86 "?billing=1" subtitle (`27:1594`, verified still present: "Organisation profile. Billing is reached from here via ?billing=1."); UX Low FAILs (M59/M67/M68/M69/M73 form fields, M62 referral action, M76 profile rows, M98 composer, UX F-01 M72, UX F-02 M83 wizard nav) — not in the fix list; recorded as remaining.
- M83 "Job-board-card preview of the draft + fee preview + purchase panel." line inside the Review card — builder-ish, not flagged by scan-g, not in the fix list; left for the senior reviewer to judge.
- M103 "Home could not load" renders as a plain text line at the screen bottom (pre-existing mirror state, same class as M94's item 16 but out of scope for this batch).

## Page-layout finding (pre-existing, out of scope)

- M83 ends 50159 but M84 starts 50029 (−130px overlap); M106 ends 67249 but M107 starts 65988 (−1261px overlap). Tip builders grew M83 (+250) and M106 (+1091) without shifting screens below. **Not fixed** ("do not re-layout the pages"). Every growth/shrink in this run shifted the page children below by the exact delta, preserving the existing gaps and overlaps — the relative layout is unchanged.

## Unverified / open items

- **M86 subtitle detection:** verify-17's subtitle slot reads "" for M86, but node `27:1594` ("Organisation profile. Billing is reached from here via ?billing=1.") still exists — no fix script touched it (record-only per item 18). The verifier's subtitle-slot heuristic does not pick it up; a human look at M86 will confirm it is still there.
- **M83 wizard navigation/fields/post CTA** (UX F-02) — explicitly out of scope; only items 2–3 were assigned for M83.
- **Hero shade override** (M83/M88/M99): the hero active state is primary → primaryPressed (`#40168F`, no exact Figma variable); only the Shifts deactivation was applied. The hero circle already reads as active; recorded for the senior frontend reviewer.
- **Admin/all-roles tab bars** show "Chat" as the hero label with only 4 tab labels (pre-existing mirror quirk) — not in scope; recorded only.
- **Sliders icon on the M106 Filters pill** — missing (see §Pill/Chip).
- **9 local pill frames** on file (see §Pill/Chip) — the senior frontend reviewer should confirm the local-frame approach or replace them with library variants once the Pill/Chip width limitation is addressed.

## Sliders icon on the M106 Filters pill — micro-fix (2026-12-02)

- **Outcome: ACCEPTED AS OMITTED** — the icon was not added. No Figma change was made; the Filters pill is correct except for the missing glyph.
- **Library check (read-only, 1 Figma call):** searched the whole Components page (`9:2`) for a SlidersHorizontal / Sliders glyph — every COMPONENT / COMPONENT_SET / INSTANCE / FRAME / VECTOR / BOOLEAN_OPERATION node name-tested against `/slider/i` and `/filter/i`: **0 matches**. The only icon-related component on the page is the `Button/Icon` set (`9:231`); the Pill/Chip set (`12:47`, variants `12:39`/`12:43`) has no icon slot. No Sliders glyph exists in the library to source the icon from.
- **Caveat:** a follow-up read to inspect the `Button/Icon` variants' inner vectors was blocked — the Figma MCP Education-plan tool-call limit was hit (`use_figma` returned the rate-limit error). Per the task's stop rule the run stopped there instead of retrying. An unnamed vector glyph inside `Button/Icon` therefore remains uninspected, but no node anywhere on the Components page carries a Sliders/Filter name, so there is no identifiable Sliders glyph in the library.
- **Per the task rule:** no icon was hand-drawn, and the pill was NOT converted back to a library Pill/Chip instance. The Filters pill stays the local frame `108:9` (62×32, single TEXT child `108:8` "Filters", 42×20 at x=10, y=6 — re-confirmed by the read); the Sort pill `108:11` was untouched. Nothing else on M106 or any other screen was touched; no library edit; `state-wave3.json` / `locked-head.json` untouched; no copy changed.
- **Read scripts:** `scripts-mobile-b/fix-m106-sliders-read.js` (ran); `scripts-mobile-b/fix-m106-sliders-read2.js` (blocked by the rate limit, not run).
- **Follow-up for the coordinator:** if a Sliders glyph is added to the library later, the fix is a single insert into pill `108:9` (icon left of the label, same vertical centre/spacing as the library Pill) + one screenshot of M106 — the pill's structure and measurements above are the exact insertion spec.

## M114 destructive confirm — FIXED (2026-12-02 evening, close-out)

- **Code basis (as flagged by the worker-variant fixer):** `ConfirmDialog.tsx` renders the confirm button with `variant="destructive"` (red); Figma drew Button/Primary (navy). The clip fix (buttons HUG, row FILL 326 + right-aligned) was already done — re-confirmed below, not re-done.
- **Library check (a):** a destructive/red Button variant EXISTS — `Button/Danger` component set `9:152` (Primary `9:50`, Secondary `9:84`, Ghost `9:118`, Danger-Secondary `9:186`, Success `9:220`, Icon `9:231` also on the Components page). No new variant was built; no library gap. The filled Danger variant is the style-preserving match for the filled Primary instance (Danger-Secondary is the outlined red style; the existing button was filled, so Danger, not Danger-Secondary).
- **Fix (b):** instance `111:77` ("Sign out") rebound via `swapComponent` from Button/Primary Medium Default `9:28` to **Button/Danger Medium Default `9:130`**. Script: `fix-a-scripts/fix-m114-danger.js` (1 call). The variant's default label is "Delete" — the instance label was re-asserted to "Sign out" after the swap (override preserved; re-asserted regardless).
- **Variable binding (c — no hard-coded colour):** the Danger variant's fill is bound to `color/status/error-fg` (`VariableID:2:148`, resolved red #B42318-range: r=0.706, g=0.137, b=0.094). The rebound instance reads back the same bound variable — variables only, nothing hard-coded.
- **Verification — read-back (same call):** main `9:130 Style=Danger, Size=Medium, State=Default`; 92×40 @ x=232; label "Sign out" 60 wide, Inter Semi Bold; `layoutSizingHorizontal` HUG (unchanged); right edge 232+92=324 = row right edge. Row `111:74` still 324 FILL, `MAX` (right-aligned); Cancel `111:75` still Button/Secondary `9:62`, 86 @ x=138, label 51. Dialog `111:71` unchanged 358×152. Clip fix re-confirmed: both labels fit inside their buttons with room to spare, no overlap.
- **Verification — screenshot (viewed):** fresh close-up `fix-a-shots/M114-dialog-closeout.png` (captured on the single sanctioned retry after the Figma MCP limit was hit — 30-min pause, one retry, no hammering): "Sign out of ChemistTasker?" title, body in full, "Cancel" (outlined) and "Sign out" (**red** filled) bottom-right, labels complete and unclipped. Full screen `fix-a-shots/M114-closeout.png` also viewed: non-hero tab bar, Roster centre, More-active, dialog intact at the bottom. Nothing else on M114 was touched.
