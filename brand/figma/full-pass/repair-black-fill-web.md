# Black-fill repair — web batch (W1–W62)

**Date:** 2026-12-02 (AEST) · **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "02 — Dashboard screens" (23:2)
**Scope:** W1–W62 only. Public file NOT touched. Mobile screens NOT touched (separate repair agents).
**Source of truth:** `full-pass/black-fill-audit.md` (root cause, 7 mappings, scope).
**Result: all 62 web screens repaired — 997 dead bindings rebound, 0 remaining.**

## Method

Scripted rebind via `use_figma` (same route as the Wave-3 builders, `run_figma.sh`), in 6 runs:
pilot W1, then batches W2–W12, W13–W24, W25–W36, W37–W48, W49–W62.
Scripts: `full-pass/repair-web-template.js` (template) and `repair-web-pilot-w1.js` /
`repair-web-b1-w2-w12.js` … `repair-web-b5-w49-w62.js` (generated batch files);
`repair-web-inspect.js`, `repair-web-inventory.js`, `repair-web-inventory-all.js`,
`repair-web-readback.js` are the read-only inspection/verification scripts.

**How the target variable was chosen — the live file lost the original IDs.**
A dead paint has empty `boundVariables`, so the original `3:x` ID is unrecoverable from the
node itself. The target was therefore inferred from node role + font, which is deterministic
for web screens because they are built almost entirely through the dash helpers
(`w3-dash.js`: `dashShell`, `dashH1`, `dashCard`, `dashCardTitle`, `dashBody`, `dashPager`, `chip`),
each of which binds exactly one variable per role:

| Dead paint | Role / signature | Rebound to (resolved **by name** at runtime) |
|---|---|---|
| Screen-root frame fill (`W*`, parent = page) | `3:2` screen bg | `color/bg/page` — `VariableID:2:119` |
| `content` frame fill | `3:5` content bg (audit precedent: `bg/page`) | `color/bg/page` — `VariableID:2:119` |
| Any other dead frame fill (card / `step-*` / `list` / `board` / `form` / `tabs` / …) | `3:3` surface | `color/bg/surface` — `VariableID:2:120` |
| Dead stroke (all frames) | `3:15` border | `color/border/default` — `VariableID:2:132` |
| Text, Outfit SemiBold 28/20, or Inter Semi Bold/Medium 14 | `3:10` primary | `color/text/primary` — `VariableID:2:127` |
| Text, Inter Regular 14 (or 12) | `3:11` secondary | `color/text/secondary` — `VariableID:2:128` |
| Ellipse `avatar` fill | `3:10` (coordinator ruling) | `color/text/primary` — `VariableID:2:127` |
| Divider / thin rectangle fill | `3:15` | `color/border/default` — `VariableID:2:132` |

The script resolved all five target variables **by name** via `getLocalVariablesAsync`
in every run and returned their IDs (page `2:119`, surface `2:120`, primary `2:127`,
secondary `2:128`, border `2:132` — matching the audit's verified IDs; `2:119` confirms the
audit's inferred `bg/page` ID). No ID arithmetic was used anywhere.
Only paints that were SOLID `{r:0,g:0,b:0}` **and** had no `boundVariables` entry were
rebound. `INSTANCE` subtrees were skipped entirely (library instances render correctly).
No text, copy, layout, geometry, or screen size was changed. Fonts were loaded first
(canonical text-edit recipe) before rebinding text fills. The script is idempotent:
a re-run finds nothing to rebind.

**Judgment calls (all in the open, for the Step 2 gate):**
- **No text was mapped to `color/text/muted` (`2:129`).** No dash helper and no W script
  ever binds `3:12` — the only `3:12` user in the shared helpers is the Public `footerBar`,
  which web screens don't use. The single 12px Inter Regular text (W7, 1 occurrence) was
  mapped to secondary; secondary vs muted differ by one shade and both read on white/surface.
- **W35/W36 carry 21 extra dead texts each vs the audit's as-built counts** (audit: 5 texts
  each; live before repair: 26 each). They are free-standing texts added after Wave 3
  (empty-states / pagination / active-filters / shift-filters / review-terms blocks inside
  the board card), all unbound black, all rebound by the same font rule. They render
  correctly in the W35 after-screenshot.
- **Live totals differ from the audit's as-built totals in the expected direction:**
  audit as-built web = 958 (276 fills / 152 strokes / 530 texts). Live before repair =
  **997 (274 fills / 150 strokes / 573 texts)**: fills/strokes are 2 lower each because
  W30's 2 role-lock cards were already rebound (4 bindings), and texts are 43 higher
  (W35/W36 +21 each, W7 +1 — post-Wave-3 additions, see above).
- **No avatar ellipses, divider rectangles, or non-FRAME dead fills exist on any web
  screen** (full-signature inventory) — the avatar/divider rows in the mapping table are
  guards that never fired. No flagged/ambiguous nodes in any batch (0 flags total).

## Verification

- **Pilot first:** W1 rebound 23/23, then read-back inventory showed 0 dead on W1 while
  W30 still showed 29 (correct scoping) — only then was the full batch run.
- **Per-screen rebound counts exactly equal the pre-repair live inventory counts** on all
  62 screens (see table). No screen gained or lost a binding vs inventory.
- **Post-repair full inventory (all 62 screens): 0 dead bindings remaining**
  (0 fills / 0 strokes / 0 texts).
- **Binding read-back, 11/11 correct:** W1 root fill → `2:119 color/bg/page`; W1 content
  fill → `2:119`; W1 H1 text → `2:127 color/text/primary`; W1 sub text → `2:128
  color/text/secondary`; W1 card fill → `2:120 color/bg/surface`; W1 card stroke →
  `2:132 color/border/default`; W30 root → `2:119`; W30 stepper fill → `2:120`;
  W30 stepper stroke → `2:132`; W30 step title → `2:127`; W30 step body → `2:128`.
- **Screenshots viewed before/after (6 screens, incl. the worst):** W1, W30 (29, worst),
  W5 (28), W50 (32), W57 (32), W35 (32, extra-texts case). All six render white/readable
  after repair: light page ground, white cards with visible borders, navy headings,
  secondary body text. Before-shots show the black content area with invisible free text.
  Files: `full-pass/repair-web-shots/` (`W1/W30/W5/W50/W57` before+after, `W35` after).
  W30's before-shot confirms only the SideNav/TopBar + the 2 role-lock-rebound cards
  rendered; its after-shot shows all six step cards.
- **Not touched:** Public file (no call made against it), mobile screens M1–M111,
  SPEC NOTE frames, library components, tip-builder frames (already `2:x`-bound — skipped
  by the dead-paint test), `#283` dialog frames (`32:28xx`, already bound).
  `state-wave3.json` and `locked-head.json` were NOT edited.

## Per-screen results

"Found" = dead bindings in the pre-repair live inventory; "Rebound" = rebound by this
repair (fills / strokes / texts). Every screen: found == rebound, verification = post-repair
inventory 0 dead (full-file re-inventory, not per-screen sampling).

| Screen | Found (f/s/t) | Rebound (f/s/t) | Total |
|---|---:|---:|---:|
| W1 — Received ratings | 6/4/13 | 6/4/13 | 23 |
| W2 — Shift completion reviews | 4/2/7 | 4/2/7 | 13 |
| W3 — Team cover | 6/4/14 | 6/4/14 | 24 |
| W4 — Offer requirements | 5/3/10 | 5/3/10 | 18 |
| W5 — My attendance | 7/5/16 | 7/5/16 | 28 |
| W6 — Attendance reviews | 5/3/12 | 5/3/12 | 20 |
| W7 — Booking cancellations | 5/3/17 | 5/3/17 | 25 |
| W8 — Replacement referral | 3/1/7 | 3/1/7 | 11 |
| W9 — Cancellation invoice | 3/1/6 | 3/1/6 | 10 |
| W10 — Pills | 5/3/16 | 5/3/16 | 24 |
| W11 — Alerts | 4/2/7 | 4/2/7 | 13 |
| W12 — Timesheets | 5/3/14 | 5/3/14 | 22 |
| W13 — Leave balances | 5/3/12 | 5/3/12 | 20 |
| W14 — Manager leave | 5/3/10 | 5/3/10 | 18 |
| W15 — Workforce settings | 6/4/14 | 6/4/14 | 24 |
| W16 — My hours | 4/2/8 | 4/2/8 | 14 |
| W17 — My leave | 4/2/6 | 4/2/6 | 12 |
| W18 — Admin invitations | 4/2/10 | 4/2/10 | 16 |
| W19 — Pharmacy hub | 5/3/8 | 5/3/8 | 16 |
| W20 — Kiosk | 5/3/9 | 5/3/9 | 17 |
| W21 — Kiosk link | 3/1/6 | 3/1/6 | 10 |
| W22 — Attendance PIN | 3/1/6 | 3/1/6 | 10 |
| W23 — Logout | 3/1/4 | 3/1/4 | 8 |
| W24 — Not found | 3/1/4 | 3/1/4 | 8 |
| W25 — Owner overview | 4/2/7 | 4/2/7 | 13 |
| W26 — Owner onboarding | 5/3/11 | 5/3/11 | 19 |
| W27 — My pharmacies | 5/3/9 | 5/3/9 | 17 |
| W28 — My chain | 3/1/4 | 3/1/4 | 8 |
| W29 — Roster | 5/3/9 | 5/3/9 | 17 |
| W30 — Post shift wizard | 7/5/17 | 7/5/17 | 29 |
| W31 — Shift center | 6/4/10 | 6/4/10 | 20 |
| W32 — Invoice list | 3/1/4 | 3/1/4 | 8 |
| W33 — Invoice new | 3/1/6 | 3/1/6 | 10 |
| W34 — Invoice detail | 5/3/8 | 5/3/8 | 16 |
| W35 — Public shifts | 4/2/26 | 4/2/26 | 32 |
| W36 — Community shifts | 4/2/26 | 4/2/26 | 32 |
| W37 — Active shifts | 6/4/14 | 6/4/14 | 24 |
| W38 — Confirmed shifts | 3/1/4 | 3/1/4 | 8 |
| W39 — History shifts | 3/1/4 | 3/1/4 | 8 |
| W40 — Shift detail | 6/4/14 | 6/4/14 | 24 |
| W41 — Talent board | 5/3/8 | 5/3/8 | 16 |
| W42 — Learning materials | 3/1/4 | 3/1/4 | 8 |
| W43 — Chat | 4/2/6 | 4/2/6 | 12 |
| W44 — Calendar | 2/0/3 | 2/0/3 | 5 |
| W45 — Organisation overview | 4/2/5 | 4/2/5 | 11 |
| W46 — Invite staff | 4/2/12 | 4/2/12 | 18 |
| W47 — Admin overview | 3/1/8 | 3/1/8 | 12 |
| W48 — Admin manage pharmacies | 4/2/6 | 4/2/6 | 12 |
| W49 — Staff overview | 4/2/5 | 4/2/5 | 11 |
| W50 — Pharmacist onboarding V2 | 9/7/16 | 9/7/16 | 32 |
| W51 — My confirmed shifts | 3/1/4 | 3/1/4 | 8 |
| W52 — My history shifts | 3/1/4 | 3/1/4 | 8 |
| W53 — Shift detail worker | 3/1/7 | 3/1/7 | 11 |
| W54 — Roster worker | 3/1/4 | 3/1/4 | 8 |
| W55 — Set availability | 5/3/9 | 5/3/9 | 17 |
| W56 — Memberships | 4/2/10 | 4/2/10 | 16 |
| W57 — Other-staff onboarding V2 | 9/7/16 | 9/7/16 | 32 |
| W58 — Explorer onboarding V2 | 7/5/12 | 7/5/12 | 24 |
| W59 — Owner setup onboarding | 5/3/9 | 5/3/9 | 17 |
| W60 — Owner setup pharmacies | 4/2/6 | 4/2/6 | 12 |
| W61 — Referee questionnaire | 3/1/5 | 3/1/5 | 9 |
| W62 — Referee reject | 3/1/5 | 3/1/5 | 9 |
| **TOTAL (62 screens)** | **274/150/573** | **274/150/573** | **997** |

**Screens that could not be repaired: none.** Every screen's dead bindings were rebound;
post-repair inventory is 0 on all 62. No copy, layout, geometry, or screen size was changed
by this repair — any pre-existing layout/copy issue on these screens is out of scope and
left for the Step 2 gate.
