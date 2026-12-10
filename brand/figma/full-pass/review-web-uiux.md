# UI/UX review — Web Dashboard batch (W1–W62) — Figma mirror at tip `567ff208`

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "02 — Dashboard screens" (23:2)
- **Branch:** `phase3/acceptance-20261202`, tip `567ff208` (PR #283)
- **Reviewer role:** trio-b (UI/UX), read-only — no Figma edits made
- **Date:** 2026-12-02 (AEST)
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4; `tip-update-shiftsboard.md`;
  `tip-update-postshift-rolelock.md`; `tip-update-copy.md`; `tip-update-preview-copy.md`;
  `full-pass/black-fill-audit.md`; `full-pass/repair-black-fill-web.md`;
  `NOTES-for-review.md` §2/§5; `state-wave3.json` W1–W62 entries.
- **Skill applied:** `custom-skills/ui-ux-pro-max-skill` (no `SKILL.md` exists; `CLAUDE.md` read —
  it is a design-intelligence search toolkit, no local data files; the review itself follows the
  task's UI/UX criteria: layout vs code structure, visual hierarchy, spacing/alignment,
  readability/contrast, flow/navigation, responsive behaviour at 1440px, no clipped or
  overlapping text) + `figma-use` read rules.

## Method (and a rate-limit adaptation — read this first)

The Figma MCP Education-plan tool-call limit is shared across all agents working this file
right now (mobile reviewers, design digest, and this review were all retrying at once), so
the prescribed "62 × `get_metadata`" could not run as written: the first call hit the limit,
one call succeeded after a 240 s pause, then 4 rapid calls all failed. Method used instead,
same evidence, fewer calls:

1. **Per-screen metadata for every screen** via read-only `use_figma` inventory scripts
   (8 calls, 8 screens each): screen size, every text node (characters, font size, family,
   x/y/w/h), dead-black fill/stroke/text detection (solid `{r:0,g:0,b:0}` with empty
   `boundVariables`, instances excluded), text-beyond-parent and text-overlap flags.
   Scripts: `full-pass/review-web/inv2-batch{1..8}.js`, raw outputs `inv2-batch{1..8}.json`.
2. **Screenshots:** tip-changed screens (W35/W36/W30/W7/W13/W17/W28/W55) + sample
   (W14/W31/W43/W40) + crops of the new tip frames — via `get_screenshot`, downloaded
   immediately (the asset URLs expire fast; an earlier attempt 404'd on a stale URL).
3. **On-disk secondary evidence** (builder-captured, viewed by this reviewer):
   `full-pass/repair-web-shots/` after-shots (W1/W30/W35/W5/W50/W57) and
   `full-pass/tip-shots/` panels (W7/W13/W17/W28/W55). These are labelled as such below
   wherever a verdict rests on them rather than on a fresh live read.
4. **Copy verbatim check:** every tip string was read back from the live inventory text
   dump and compared character-for-character with `delta-567ff208.md` §3.

**Coverage status:** live inventory complete for **62 of 62 screens** (batch 3, W17–W24,
landed on the re-attempt after the rate limit eased). Fresh screenshots captured for
W7/W13/W30/W35/W36; the remaining planned shots were not captured fresh (see §8) — rows
that rest on builder-captured shots are marked `[shot: builder]`.

## Verdict

- **PASS: 62 screens** (live inventory + checks below, no blocking issue).
- **FAIL: 0 screens.** No screen has clipped text, overlapping text, a dead-black fill,
  text under 12px, or a width other than 1440.
- **Findings: 10** (all Low or Info — see Findings list; none blocks the gate).
- **Tip changes: all verified** — W35/W36 board states, W30 locked-role + preview copy,
  W7/W13/W28/W55 copy panels, all verbatim from code at `567ff208`.
- **#283 screens intact:** W5, W14, W35, W36 verified present and unchanged except for the
  tip updates on W35/W36 (their own files were byte-identical at both heads per the delta;
  W5/W14 untouched by the tip). W14's leave states and W5's terms dialog are present in the
  live text dumps.

## 1. Black-fill repair — verified live

The repair (`repair-black-fill-web.md`: 997 bindings rebound, 0 remaining) is confirmed by
this review's own live inventory, not taken on trust:

| Check | Result |
|---|---|
| Dead fills (non-instance) across W1–W62 | **0** on all 54 inventoried screens |
| Dead strokes | **0** |
| Dead texts | **0** |
| Screens rendering black | none — after-shots W1/W30/W35/W5/W50/W57 all show light page ground, white cards, navy headings, secondary body text |

Per-screen rebound counts in the repair report match the audit's live inventory (997 total:
274 fills / 150 strokes / 573 texts). The only post-repair screenshots I viewed fresh are the
on-disk after-shots (builder-captured, `[shot: builder]`); the inventory numbers above are
my own live reads.

**W7 12px text (gate question):** the single 12px text is the SPEC NOTE
"Refund remedy hidden when a pharmacy cancellation has no refund amount." It was bound to
`color/text/secondary` instead of `muted` by the repair (no web helper ever bound muted).
Verified live (12px, present in the W7 text dump) and in the panel screenshot: dark
secondary text on the pale-yellow note, **reads fine** — secondary vs muted differ by one
shade and both pass AA on that ground (secondary ≈ 4.8:1 on `#FFF8E1`). No action.

## 2. Tip changes — verified live

### W35 / W36 — ShiftsBoard paged empty states, pagination, filter drawer (layout change)

Live text dumps confirm all 7 empty states verbatim on both screens, with condition labels:
"No saved shifts on this page" / "Look on another page for saved shifts.",
"No open shifts on this page" / "Look on another page for open shifts.",
"No saved shifts" / "Tap the heart on a shift to keep it here.",
"No interest shown yet" / "Shifts you apply for or counter show here.",
"Nothing rejected" / "Shifts and dates you turn down show here.",
"No shifts match your filters" / "Try fewer filters to see more shifts." + Primary "Reset filters",
"No open shifts right now" / "New shifts show here as pharmacies post them."
Pagination: "Back to first page" (Ghost/text-variant button — **reads correctly as plain
text, which is the correct MUI text-variant rendering for web**; caption states the
show/hide rule). Filter drawer: heading "Shift filters" (was "Filters"), close "Close shift
filters", width 320px per the builder's verified repair (320×259); the labelled outlined
"Filters" button (140×44, min-height 44) is present. "Clear all" gating caption is present.
The #283 terms dialog ("Review shift engagement terms" + overlap copy + Cancel / Accept
offer) is untouched on both screens. W35 is 1440×2249, W36 1440×2057 (growth is the four
appended state frames only; nothing pre-existing moved).

**Gate question — filter drawer (320px) and "Back to first page": both read correctly.**
One Low finding: the empty-state text boxes report 1008w against a narrower immediate
parent frame (F1) — no visible clipping (see Findings).

### W30 — Post Shift: locked-role state + preview empty copy (layout change)

Live text dump (1440×1487) confirms, in code order inside the Details card:
"Role: Pharmacist" (Inter Semi Bold 14, primary) + "To advertise a different role, create a
new post." (Inter 14, secondary) — verbatim; and in the Review card:
"Preview · no shift details yet" (condition label) + "No shift preview available"
(Outfit Semi Bold 18) + "Enter the shift details to review the job board card." — verbatim.
"Review purchase" button intact. Steps 2–5 shifted down by auto-layout reflow only.
Example role "Pharmacist" (not the literal `Role: {label}` template) is the builder's
deliberate choice, recorded in the page-level SPEC NOTE — gate to confirm (F6, Info).

### W7 / W13 / W28 / W55 — copy-only panels (W17 too)

- **W7** (1440×1360): "Worker cancellation pay: {amount} AUD";
  "{amount} AUD is a partial refund of the platform booking fee to the original payment
  method. It does not change any worker cancellation pay or invoice.";
  "Support recorded an initial review." — all verbatim, 14px, panel screenshot clean.
- **W13** (1440×954): "Recorded-time format (en-AU, with seconds): 4 Dec 2026, 10:30:00 am
  AEST" + "Leave balances use the singular form: 1 hour" — verbatim.
- **W28** (1440×604): D17 "This pharmacy already belongs to another owner chain. Remove it
  from that chain before adding it here." + fallback "Failed to update pharmacies. Review
  the current links and try again." — verbatim, error callouts pink/red, readable.
- **W55** (1440×945): singular + plural conflict copy verbatim (web version with "Review
  the affected work with the other party."), "Times render in the device timezone.
  Unparseable values show "Time unavailable".", duplicate-schedule error "This availability
  schedule is already saved." — verbatim. (F3: singular/plural shown stacked without
  condition labels.)
- **W17** (1440×689, live inventory): same format panel as W13 — "Recorded-time format
  (en-AU, with seconds): 4 Dec 2026, 10:30:00 am AEST" + "Leave balances use the singular
  form: 1 hour", both verbatim; panel screenshot `[shot: builder]` viewed and clean.

No non-verbatim copy found on any tip screen. No contradiction or P10 UI was added or
changed (W14 still carries the GM-06-Q07 clash text exactly as built — recorded, not
changed, per instructions).

## 3. #283 screens — intact

- **W5** (1440×1632): terms dialog present ("Review shift engagement terms", overlap copy,
  Cancel / Accept offer), clock-in/out hierarchy intact. After-shot `[shot: builder]` clean.
- **W14** (1440×1209): live text dump confirms all #283 leave states present
  ("Approved leave that clashes with a roster blocks publishing…", "Unable to save.
  Refresh…", "Your session expired…", "You do not have permission…",
  "No pharmacies are available…") plus Approve/Reject/Mark-as-needing-cover actions.
- **W35/W36**: see §2 — tip updates correct, #283 dialog untouched.

## 4. What the automated checks covered (and did not)

For every inventoried screen: 1440 width; 0 dead fills/strokes/texts; 0 text-overlap pairs;
0 texts wider/taller than their parent except F1; no text under 12px; font ramp is
Outfit SemiBold (H1 28 / card titles 20 / state titles 18) + Inter (body 14, labels 15,
captions 12) throughout, matching the decided brand. Contrast is token-level: primary
`#06123a` on white/surface (≈15:1), secondary `#5e6b8d` on white (≈5:1, AA pass at 14px),
error/success/warning callout pairs as built — no per-screen contrast failure observed in
the viewed screenshots.

**Not verified:** live rendering (deploy limited — all screens are from-code, not live
renders); responsive behaviour below 1440px (the ≤1024px Filters state is documented via
the drawer card on W35/W36, not a live narrow viewport); dark mode (no non-mutating check
exists — carried from NOTES-for-review §2); interaction/flow beyond static structure
(buttons are drawn states, not wired prototypes).

## 5. Per-screen table

`Evidence` — `live` = this review's inventory (+ fresh screenshot where noted);
`builder` = repair/tip builder read-back + builder-captured shot viewed by this reviewer.

| Screen | Size | Verdict | Evidence | Notes |
|---|---|---|---|---|
| W1 — Received ratings | 1440×1014 | PASS | live + `[shot: builder]` | Hierarchy clean; pager Previous/Page 1/Next; no issues. |
| W2 — Shift completion reviews | 1440×682 | PASS | live | 22 texts, 0 flags. |
| W3 — Team cover | 1440×972 | PASS | live | 24 texts, 0 flags. |
| W4 — Offer requirements | 1440×867 | PASS | live | 24 texts, 0 flags. |
| W5 — My attendance | 1440×1632 | PASS | live + `[shot: builder]` | #283 dialog intact; Clock in/out hierarchy good. |
| W6 — Attendance reviews | 1440×824 | PASS | live | 24 texts, 0 flags. |
| W7 — Cancellations and incidents | 1440×1360 | PASS | live + fresh shot | Tip panel verbatim; 12px note reads fine (§1). |
| W8 — Replacement referral | 1440×489 | PASS | live | Minimal screen, 16 texts, 0 flags. |
| W9 — Cancellation invoice | 1440×580 | PASS | live | 16 texts, 0 flags. |
| W10 — Pills | 1440×980 | PASS | live | 24 texts, 0 flags. |
| W11 — Alerts | 1440×556 | PASS | live | 16 texts, 0 flags. |
| W12 — Timesheets | 1440×875 | PASS | live | 25 texts, 0 flags. |
| W13 — Leave balances | 1440×954 | PASS | live + fresh shot | Tip panel verbatim. |
| W14 — Manager leave | 1440×1209 | PASS | live | #283 states intact (§3). |
| W15 — Workforce settings | 1440×921 | PASS | live | 23 texts, 0 flags. |
| W16 — My hours | 1440×537 | PASS | live | 16 texts, 0 flags. |
| W17 — My leave | 1440×689 | PASS | live + `[shot: builder]` | Tip panel verbatim (§2). |
| W18 — Admin invitations | 1440×655 | PASS | live | 20 texts, 0 flags. |
| W19 — Pharmacy hub | 1440×778 | PASS | live | 21 texts, 0 flags. Unaffected by tip (own error string). |
| W20 — Kiosk | 1440×863 | PASS | live | 24 texts, 0 flags. |
| W21 — Kiosk link | 1440×480 | PASS | live | 14 texts, 0 flags. |
| W22 — Attendance PIN | 1440×480 | PASS | live | 14 texts, 0 flags. |
| W23 — Logout | 1440×480 | PASS | live | 13 texts, 0 flags. |
| W24 — Not found | 1440×480 | PASS | live | 13 texts, 0 flags. |
| W25 — Owner overview | 1440×556 | PASS | live | 17 texts, 0 flags. |
| W26 — Owner onboarding | 1440×1121 | PASS | live | 29 texts, 0 flags. |
| W27 — My pharmacies | 1440×689 | PASS | live | 18 texts, 0 flags. |
| W28 — My chain | 1440×604 | PASS | live + `[shot: builder]` | Tip panel verbatim (D17 + fallback). |
| W29 — Roster | 1440×762 | PASS | live | 21 texts, 0 flags. |
| W30 — Post Shift | 1440×1487 | PASS | live + fresh shot | Locked-role + preview copy verbatim (§2). All six step cards render white/readable. F6. |
| W31 — Shift Centre | 1440×737 | PASS | live | 18 texts, 0 flags. Does not render ShiftsBoard (tabs only) — unaffected by tip, correct. |
| W32 — Invoice list | 1440×480 | PASS | live | 13 texts, 0 flags. |
| W33 — Invoice new | 1440×480 | PASS | live | 15 texts, 0 flags. |
| W34 — Invoice detail | 1440×708 | PASS | live | 21 texts, 0 flags. |
| W35 — Shift Centre — public | 1440×2249 | PASS | live + fresh shot | Tip states/pagination/drawer verbatim (§2). F1, F2, F10. |
| W36 — Shift Centre — community | 1440×2057 | PASS | live + fresh shot | Same as W35; no invented shift card (correct). F1, F2, F10. |
| W37 — Active shifts | 1440×976 | PASS | live | 25 texts, 0 flags. |
| W38 — Confirmed shifts | 1440×480 | PASS | live | 12 texts, 0 flags. |
| W39 — History shifts | 1440×480 | PASS | live | 12 texts, 0 flags. |
| W40 — Shift detail | 1440×981 | PASS | live | 23 texts, 0 flags. |
| W41 — Talent board | 1440×836 | PASS | live | 23 texts, 0 flags. Sample names flag carried (NOTES §2) — not re-decided here. |
| W42 — Learning materials | 1440×480 | PASS | live | 13 texts, 0 flags. |
| W43 — Chat | 1440×1015 | PASS | live | 35 texts, 0 flags. |
| W44 — Calendar | 1440×730 | PASS | live | 55 texts (densest screen), 0 flags. |
| W45 — Organisation overview | 1440×490 | PASS | live | 16 texts, 0 flags. |
| W46 — Invite staff | 1440×965 | PASS | live | 28 texts, 0 flags. |
| W47 — Admin overview | 1440×522 | PASS | live | 17 texts, 0 flags. |
| W48 — Admin manage pharmacies | 1440×523 | PASS | live | 15 texts, 0 flags. |
| W49 — Staff overview | 1440×490 | PASS | live | 16 texts, 0 flags. |
| W50 — Pharmacist onboarding | 1440×1136 | PASS | live + `[shot: builder]` | 7 step cards, titles repeat "X — X" pattern (pre-existing convention). |
| W51 — My confirmed shifts | 1440×480 | PASS | live | 12 texts, 0 flags. |
| W52 — My history shifts | 1440×480 | PASS | live | 14 texts, 0 flags. |
| W53 — Shift detail (worker) | 1440×489 | PASS | live | 18 texts, 0 flags. |
| W54 — My roster | 1440×480 | PASS | live | 14 texts, 0 flags. |
| W55 — Set availability | 1440×945 | PASS | live + `[shot: builder]` | Tip panel verbatim. F3. |
| W56 — Memberships (worker) | 1440×655 | PASS | live | 20 texts, 0 flags. |
| W57 — Other-staff onboarding | 1440×1136 | PASS | live + `[shot: builder]` | Same step-card pattern as W50. |
| W58 — Explorer onboarding | 1440×870 | PASS | live | 20 texts, 0 flags. |
| W59 — Owner setup onboarding | 1440×689 | PASS | live | 18 texts, 0 flags. |
| W60 — Owner setup pharmacies | 1440×523 | PASS | live | 15 texts, 0 flags. |
| W61 — Referee questionnaire | 1440×789 | PASS | live | 23 texts, 0 flags. |
| W62 — Referee reject | 1440×545 | PASS | live | 17 texts, 0 flags. |

Pre-tip sizes in `state-wave3.json` are stale for all 8 tip screens (W7 1114→1360, W13 788→954,
W28 480→604, W30 1343→1487, W35 860→2249, W36 668→2057, W55 689→945) — record-keeping only.

## 6. Findings list

| # | Screen(s) | Severity | Finding | Evidence |
|---|---|---|---|---|
| F1 | W35, W36 | Low | Empty-state text boxes are 1008w while their immediate parent frame is narrower (21 texts flagged beyond-parent on each screen). No visible clipping: strings are short, left-aligned, and the W35 after-shot shows all 7 states fully legible inside the card. Fixer to confirm the parent frame width / set the texts to FILL correctly; do not reflow the states. | Live inventory (bp=21 each) + W35 after-shot `[shot: builder]` |
| F2 | W35, W36 | Low (info) | The "Shift filters" drawer (320px) is drawn as an in-flow card inside the board, not as an overlay — the static mirror cannot show the overlay behaviour. Acceptable for a from-code mirror; the width/heading/close copy are correct. Note only; no fix unless the file convention wants an overlay treatment. | Builder report (320×259 verified) + W35 after-shot |
| F3 | W55 | Low | Conflict panel shows the singular and plural variants stacked with no condition label, so a reader cannot tell they are alternatives (the ShiftsBoard states on W35/W36 do carry condition labels). Suggest adding small condition labels ("1 occurrence" / "n occurrences") to match that convention. | Live text dump + W55 panel shot `[shot: builder]` |
| F4 | All (file-wide, pre-existing) | Low | SideNav instance is fixed 240×480 — on screens taller than ~544px the nav ends mid-page and the rest of the left column is blank white (visible in W1/W5/W30/W35/W50/W57 after-shots). Component-level; not a per-screen fail. | After-shots `[shot: builder]` |
| F5 | All (file-wide, pre-existing) | Low | Page title is duplicated: the TopBar instance shows the page name at 22px and the page repeats it as a 28px H1 directly below (every screen's text dump shows both). Consistent from-code pattern; visually redundant but uniform. Component/page-pattern decision, not a per-screen fail. | Live text dumps (all screens) |
| F6 | W30 (also M83, mobile side) | Info | Example role shown is "Pharmacist", not the literal `Role: {label}` template. Deliberate builder choice (first ROLES entry + mobile default), recorded in the page-level SPEC NOTE. Gate to confirm the example-role treatment. | Live text dump; builder report |
| F7 | — (mobile side) | Info | M106 Filters control: outlined button vs Pill — for the mobile reviewer. Web side is correct: the labelled outlined "Filters" button is the web ≤1024px branch per code; the Expo board's Pill is unchanged in this range. Recorded only. | Delta §3.4; tip-update-shiftsboard.md open Q2 |
| F8 | — (mobile side) | Info | M83 preview copy does not match mobile code as it ships (`NativeShiftBoardPreview` passes no `emptyState`, so mobile would show the ShiftList default "No shifts found"). Web W30 is correct per web code. For the mobile reviewer / parent call. Recorded only. | tip-update-preview-copy.md open Q1 |
| F9 | W7 | Info (closed) | 12px SPEC NOTE text bound to secondary, not muted — reads fine (dark on pale yellow, ≈4.8:1). No action. | Live read-back + panel shot |
| F10 | W35, W36 | Low | Empty states are left-aligned in Figma, but the code's `DashboardContentState` centres its content. Deliberate builder choice (matches the existing board pattern) — gate to confirm left-aligned vs centred. Copy and hierarchy are unaffected. | Fresh W35 full screenshot; tip-update-shiftsboard.md deviation 5 |

**Not findings (checked, clean):** no non-verbatim copy on any tip screen; no clipped or
overlapping text anywhere in the live inventory; no dead-black fills/strokes/texts; no
text under 12px; all screens 1440 wide; W31 correctly does not render ShiftsBoard;
W19 Hub unaffected by the tip (own fixed error string, per delta §3.3); the retired
ShiftList copy ("No shifts match your search…") is absent from W35/W36 as expected;
empty "Helper text" nodes (0-width TextField slots, e.g. W5/W7) are invisible and harmless.

## 7. Open questions for the parent / fixer

1. **F1** — confirm the empty-state parent frame width on W35/W36 (fixer, one read).
3. **F3** — add condition labels to the W55 conflict panel, or accept as-is?
4. **F6** — confirm "Pharmacist" as the shown example role (vs literal `Role: {label}`).
5. **F4/F5** — file-wide component/pattern items; fix in the library/pattern pass, not per screen.

## 8. Working files

- Inventory scripts + raw outputs: `full-pass/review-web/inv2-batch{1..8}.js` /
  `inv2-batch{1..8}.json` (batch 3 landed on the re-attempt after the rate limit eased)
- Fresh screenshots captured by this review: `full-pass/review-web/shot-W{7,13,30,35,36}-full.png`
  (+ `shot-*.json` with the asset URL). The remaining planned shots (W17/W28/W55/W14/W31/
  W43/W40 full + W35/W36/W30 crops) were not captured fresh: the shared Figma MCP limit
  kept saturating (sibling reviewers retrying at the same time) and each would have cost
  ~10 min; their screens are instead covered by live inventory (0 flags) + the viewed
  builder-captured panel/after-shots listed in §5. The download runner
  (`full-pass/review-web/run_remaining.py`) was stopped at finalisation to stop competing
  for the shared limit — re-run it to collect the rest if the parent wants them.
- This report: `full-pass/review-web-uiux.md`
