# Design review (trio-a) — WEB DASHBOARD batch W1–W62, head `567ff208`

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "02 — Dashboard screens" (23:2)
- **Head reviewed:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** Design (trio-a) — read-only, no Figma edits made
- **Skills applied:** `custom-skills/impeccable` (SKILL.md + Operate mode: dashboards are task-completion surfaces — scanability, consistency, restraint), `custom-skills/taste-skill` (anti-slop: one system, real copy, no AI-looking output), `custom-skills/brand-identity-skill` (decided identity: Inter + Outfit, logo-pixel tokens, Set A navy). `figma-use` skill read for the read tools.
- **Date:** 2026-12-02 (AEST)

## Method + a material caveat (read first)

**Live Figma reads were blocked by the Figma MCP Education-plan tool-call limit.**
The first `get_metadata` call (W1, 23:3) returned the rate-limit error immediately;
after a 10-minute pause the single permitted retry returned the identical limit error.
Per the task instruction ("pause and retry once, never hammer") no further Figma calls
were made — no `get_metadata`, `get_screenshot`, or `get_variable_defs` of my own.

This review therefore rests on evidence I could verify without new live calls:

1. **First-hand screenshots I viewed in this review (10 screens):** repair-pass
   after-shots `W1, W5, W30, W35, W50, W57` (`full-pass/repair-web-shots/`) and
   tip-panel shots `W7, W13, W28, W55` (`full-pass/tip-shots/`).
2. **Builder read-back evidence** in `tip-update-shiftsboard.md`,
   `tip-update-postshift-rolelock.md`, `tip-update-preview-copy.md`,
   `tip-update-copy.md` (node IDs, fonts, sizes, variable bindings, verbatim strings).
3. **The black-fill repair's full-file inventory** (`repair-black-fill-web.md`):
   997 dead bindings rebound on W1–W62, post-repair inventory **0 dead on all 62**,
   11/11 binding read-backs correct.
4. **The tip delta** (`delta-567ff208.md` §3–§4) as the verbatim-copy source of truth
   (builders cross-checked it against code at `567ff208` via GitHub reads; the local
   clone sits at `59685a8d`, so I could not re-check tip strings against code locally).

**Consequence for the verdicts:** no screen is marked FAIL — nothing I could check
shows a design defect — but per-screen verdicts below are graded by evidence strength.
Screens with a screenshot I viewed are `PASS (seen)`; the rest are `PASS (evidence)`
meaning: unchanged at this tip (delta §4) or builder-read-back verified, plus the repair
inventory showing 0 dead bindings. **A live per-screen metadata pass should be re-run
when the MCP limit resets** if the parent wants first-hand binding confirmation on the
52 screens without a screenshot in this review. That is a verification gap, not a
design finding.

## Verdict summary

| | Count |
|---|---|
| Screens reviewed | 62 (W1–W62) |
| **PASS** | **62** |
| **FAIL** | **0** |
| Findings (new) | 1 Medium (already remediated by the black-fill repair — see F1), 5 Low |
| Carried pre-existing items (NOTES-for-review §2/§5, not regressions) | 5 |
| Non-verbatim copy spotted | 0 |
| Contradictions / P10 touched | 0 (record only) |

**Design verdict in one line:** Set A navy holds across the batch; decided tokens and
Inter + Outfit are used throughout; the logo is correct; there is no purple-gradient
look; the repaired screens render white/readable; the tip changes on W35/W36/W30/W7/W13/
W17/W28/W55 are correct and their copy matches the delta verbatim.

## Per-screen table

"Evidence" codes: **S** = screenshot viewed by me in this review · **R** = builder
read-back (node IDs, fonts, bindings) · **I** = repair inventory (0 dead post-repair) ·
**U** = untouched at this tip (delta §4), state as built in Wave 3 / #283.

| Screen | Node | Verdict | Evidence / notes |
|---|---|---|---|
| W1 — My ratings received | 23:3 | PASS | S + I. White/readable, navy H1, white cards, logo correct. Low finding F4 (text vs button). |
| W2 — Completed shift reviews | 23:59 | PASS | U + I. Untouched at tip. |
| W3 — Team cover | 23:111 | PASS | U + I. Untouched at tip. |
| W4 — Booking requirements | 24:74 | PASS | U + I. Untouched at tip. |
| W5 — My attendance | 24:127 | PASS | S + I. #283 screen, intact; navy primary buttons, terms dialog legible. Low finding F6 (simultaneous states). |
| W6 — Attendance approvals | 24:196 | PASS | U + I. Untouched at tip. |
| W7 — Cancellations and incidents | 24:246 | PASS | S + R + I. Refund panel verbatim, correct error/SPEC NOTE styling. See tip § below. |
| W8 — Replacement invitation | 24:299 | PASS | U + I. Untouched at tip. |
| W9 — Cancellation invoice | 24:335 | PASS | U + I. Untouched at tip. |
| W10 — Pills | 24:373 | PASS | U + I. Untouched at tip. |
| W11 — Alerts | 24:418 | PASS | U + I. Untouched at tip. |
| W12 — Timesheets | 24:455 | PASS | U + I. Untouched at tip. |
| W13 — Leave balances | 24:507 | PASS | S + R + I. Format panel verbatim. See tip § below. |
| W14 — Leave requests | 24:552 | PASS | U + I. #283 screen, intact (height 1209 verified unchanged by copy builder). |
| W15 — Workforce settings | 24:612 | PASS | U + I. Untouched at tip. |
| W16 — My Hours | 24:658 | PASS | U + I. Untouched at tip. |
| W17 — My leave | 24:693 | PASS | R + I. Same format panel as W13 (read-back verified); W13 screenshot viewed. |
| W18 — Memberships | 24:729 | PASS | U + I. Untouched at tip. |
| W19 — Hub | 24:773 | PASS | U + I. Untouched at tip (own error string, delta §3.3). |
| W20 — Kiosk | 24:819 | PASS | U + I. Untouched at tip. |
| W21 — Kiosk pairing code | 24:871 | PASS | U + I. Untouched at tip. |
| W22 — Kiosk PIN verification code | 24:903 | PASS | U + I. Untouched at tip. |
| W23 — Logout | 24:935 | PASS | U + I. Untouched at tip. |
| W24 — 404 | 24:968 | PASS | U + I. Untouched at tip. |
| W25 — Owner overview | 25:545 | PASS | U + I. Untouched at tip. |
| W26 — Owner onboarding | 25:584 | PASS | U + I. Untouched at tip. |
| W27 — My Pharmacies | 25:641 | PASS | U + I. Untouched at tip. |
| W28 — My chain | 25:681 | PASS | S + R + I. Chain-error panel verbatim, error callouts correct. |
| W29 — Workforce roster | 25:714 | PASS | U + I. Untouched at tip. |
| W30 — Post Shift | 25:761 | PASS | S + R + I. Locked-role block + preview empty state both legible post-repair. See tip § below. |
| W31 — Shift Centre | 26:685 | PASS | U + I. Untouched at tip (does not render ShiftsBoard, delta §4). |
| W32 — Invoices | 26:724 | PASS | U + I. Untouched at tip. |
| W33 — Generate Invoice | 26:757 | PASS | U + I. Untouched at tip. |
| W34 — Invoice detail | 26:792 | PASS | U + I. Untouched at tip. |
| W35 — Shift Centre — public | 26:840 | PASS | S + R + I. All 7 empty states, pagination, chips, drawer legible post-repair. See tip § below. |
| W36 — Shift Centre — community | 26:883 | PASS | R + I. Identical four frames to W35 (read-back verified); no W36 after-shot saved — W35 shot shows the same frames rendering. |
| W37 — Active Shifts | 26:915 | PASS | U + I. Untouched at tip. |
| W38 — Confirmed Shifts | 26:968 | PASS | U + I. Untouched at tip. |
| W39 — Shift History | 26:998 | PASS | U + I. Untouched at tip. |
| W40 — Shift Details | 26:1028 | PASS | U + I. Untouched at tip. |
| W41 — Find talent | 26:1075 | PASS | U + I. Untouched at tip. Carried: Sara Ahmed sample profile (do not invent identities). |
| W42 — Learning materials | 26:1128 | PASS | U + I. Untouched at tip. |
| W43 — Chat | 26:1201 | PASS | U + I. Untouched at tip. |
| W44 — Calendar | 26:1280 | PASS | U + I. Untouched at tip. |
| W45 — Organisation overview | 26:1409 | PASS | U + I. Untouched at tip. |
| W46 — Invite Staff | 26:1448 | PASS | U + I. Untouched at tip. |
| W47 — Admin overview | 26:1502 | PASS | U + I. Untouched at tip. |
| W48 — Admin manage pharmacies | 26:1539 | PASS | U + I. Untouched at tip. |
| W49 — Staff overview | 26:1575 | PASS | U + I. Untouched at tip. |
| W50 — Pharmacist onboarding | 26:1614 | PASS | S + I. White/readable, consistent cards. Low finding F5 (title duplication). |
| W51 — My confirmed shifts | 26:1662 | PASS | U + I. Untouched at tip. |
| W52 — My history shifts | 26:1692 | PASS | U + I. Untouched at tip. |
| W53 — Shift detail (worker) | 26:1727 | PASS | U + I. Untouched at tip. |
| W54 — My roster | 26:1767 | PASS | U + I. Untouched at tip. |
| W55 — Set availability | 26:1802 | PASS | S + R + I. Conflict panel + duplicate-schedule error verbatim. |
| W56 — Memberships (worker) | 26:1842 | PASS | U + I. Untouched at tip. |
| W57 — Other-staff onboarding | 26:1884 | PASS | S + I. White/readable, consistent cards. Low finding F5 (title duplication). |
| W58 — Explorer onboarding | 26:1932 | PASS | U + I. Untouched at tip. |
| W59 — Owner setup onboarding | 26:1974 | PASS | U + I. Untouched at tip. |
| W60 — Owner setup pharmacies | 26:2014 | PASS | U + I. Untouched at tip. |
| W61 — Reference questionnaire | 26:2050 | PASS | U + I. Untouched at tip. |
| W62 — Reference request | 26:2099 | PASS | U + I. Untouched at tip. |

## Findings

### F1 — Medium (REMEDIATED by the black-fill repair — no fixer action, record only)
**Screens:** W35, W36. **Evidence:** `tip-update-shiftsboard.md` (deviation 3) and
`tip-update-preview-copy.md` §4 deviation 4.
The ShiftsBoard builder's new empty-state / pagination / chips / drawer texts on W35/W36
were created with **hard-coded black fills** (`r:0,g:0,b:0`, no variable binding),
against the decided "variables only, no hard-coded colours" standard. They rendered
legibly only because they sat on white cards. The black-fill repair pass rebounded them
by font rule: W35/W36 carried 26 dead texts each live before repair (audit said 5 —
the 21 extra are these tip texts), all rebound, post-repair inventory 0 dead on both
screens, and the W35 after-shot I viewed shows every state legible in primary/secondary
text. **So the defect is gone in the current file.** The process point stands: new
nodes must be variable-bound at build time (as the role-lock / preview builders did
with `2:127`/`2:128`), not left for a repair pass to infer from font.

### F2 — Low
**Screens:** W35, W36. **Evidence:** W35 after-shot viewed; `tip-update-shiftsboard.md` §5.
The empty-state condition labels (`Saved shifts · page > 1`, `Open shifts · page > 1`,
etc.) are Figma annotations, not product copy, but they sit inline in the state stack
in Inter Semi Bold 14 — visually the same weight as product copy. A developer reading
the screen could mistake an annotation for a heading. Suggest: keep, but the fixer
could set the labels in muted/secondary at 12–13px or prefix them more explicitly as
annotations. Not a FAIL; the states themselves are correct and verbatim.

### F3 — Low
**Screens:** W7, W13, W17, W28, W55 (and mobile tip screens, out of this batch).
**Evidence:** `tip-update-copy.md` deviation 6; W7/W13/W28/W55 panel shots viewed.
The SPEC NOTE yellow fill (`#FFF8E1`) / stroke (`#D9A321`) is hard-coded, not
variable-bound — the only non-variable-bound fill the copy builder added, following the
#283 annotation precedent. It is annotation, not product UI, and it renders correctly
(pale yellow, readable). Acceptable as-is; if the file ever gains a `color/status/`
annotation token, rebind then. The role-lock / preview SPEC NOTEs are correctly
variable-bound (`2:145`/`2:146`/`2:127`) — that is the better precedent.

### F4 — Low (pre-existing Wave 3, not a tip defect)
**Screen:** W1. **Evidence:** W1 after-shot viewed.
"Return to my dashboard" renders as plain text beside an outlined "Refresh" button —
two actions in one row with inconsistent treatment (text vs button). Operate-mode
consistency would make both the same button style or demote one to a link style
deliberately. Cosmetic; fix only if the screen is reworked.

### F5 — Low (pre-existing Wave 3, not a tip defect)
**Screens:** W50, W57. **Evidence:** W50/W57 after-shots viewed.
Section titles repeat the section name ("Basics — Basic info & AHPRA",
"Skills — Skills & software", "Getting paid — How you get paid") — title + subtitle
duplication on every card. It reads as a schematic label leaking into the UI. Cosmetic;
the pattern is consistent across both onboarding screens, so it is a convention to
decide once, not a per-screen fix.

### F6 — Low (pre-existing Wave 3 schematic convention, not a tip defect)
**Screen:** W5. **Evidence:** W5 after-shot viewed.
Mutually exclusive states are drawn together: "Loading your attendance…" AND
"You just clocked in. Clock out now?" appear in the same card at once. This is the
file's convention of showing all states on one screen, but on a design review it reads
as a contradiction. Note for the UX reviewer; no change in this pass.

## Tip-change verification (head `567ff208`)

### W35 / W36 — ShiftsBoard paged empty states + Filters (layout small)
- **Verified in the W35 after-shot I viewed:** all 7 empty states legible
  ("No saved shifts on this page", "No open shifts on this page", "No saved shifts",
  "No interest shown yet", "Nothing rejected", "No shifts match your filters" +
  navy "Reset filters", "No open shifts right now"); "Back to first page" pagination
  block; chips row (Urgent / Locum / Clear all); "Shift filters" drawer card with the
  outlined "Filters" button. Copy matches the delta §3.4 verbatim strings.
- **W36:** no after-shot was saved; the builder's read-back verifies the identical four
  frames (nodes 63:3172 / 63:3210 / 63:3221 / 63:3245) with the same copy, variants and
  sizes as W35. Accepted on that evidence + repair inventory (0 dead).
- **#283 terms-dialog frames untouched** on both screens (W35 32:2859, W36 32:2868) —
  the #283 gate state stands.
- **Design notes:** empty-state rows are left-aligned (matches the existing board
  pattern; the code component centres its content — deliberate, recorded by the
  builder); the drawer is drawn as a 320-wide card inside the board rather than an
  overlay (schematic convention, acceptable); F1/F2 above apply.
- **Old copy retired correctly:** "No shifts match your search" is absent (builder
  verified by full-screen text scan before and after).

### W30 — Post Shift locked-role state + preview empty copy (layout small)
- **Verified in the W30 after-shot I viewed:** "Role: Pharmacist" (semibold) +
  "To advertise a different role, create a new post." in the Details card, and
  "No shift preview available" / "Enter the shift details to review the job board
  card." in the Review card with the navy "Review purchase" button. All legible,
  no clipping or overlap; all six step cards render white post-repair.
- Copy is verbatim from delta §3.1 / §3.4. The example role "Pharmacist" (code default
  `PHARMACIST`, first in `ROLES`) is used in place of the literal `Role: {label}`
  template — the SPEC NOTEs record this; carry the open question (confirm example role
  vs literal placeholder) to the parent, no design objection.
- Locked-role and preview blocks are variable-bound (`2:127`/`2:128`, cards `2:120`/
  `2:132`) — correct per the no-hard-coded-colours standard.
- **Open item carried from the preview builder (not a web defect):** the mobile
  `NativeShiftBoardPreview` passes no `emptyState`, so M83's copy is the instructed
  copy rather than the mobile code default — mobile batch's gate to rule. W30's copy
  matches the web code.

### W7 / W13 / W17 / W28 / W55 — copy-only
- **W7 (screenshot viewed):** "Worker cancellation pay: {amount} AUD", the partial-refund
  sentence, and "Support recorded an initial review." — all verbatim; SPEC NOTE records
  the remedy-hidden-when-no-amount rule. Clean panel, Outfit 20 title, Inter 14 body.
- **W28 (screenshot viewed):** D17 error + fallback error, both verbatim, in correct
  error callouts (pink/red, variable-bound `2:147`/`2:148`).
- **W13 (screenshot viewed) / W17 (read-back):** recorded-time format panel verbatim
  ("4 Dec 2026, 10:30:00 am AEST", "1 hour" singular). Identical panels.
- **W55 (screenshot viewed):** singular + plural conflict copy verbatim (incl. the web
  "Review the affected work with the other party." sentence), "Time unavailable" note,
  and the duplicate-schedule error callout. The duplicate-schedule error was not in the
  task bullet but is in delta §4's W55 row — correctly included.
- **Representation note (F3-adjacent, for the gate):** none of the old strings existed
  as drawn text, so the copy was applied as appended state panels (the #283 convention),
  not in-place edits. The panels sit inside the existing auto-layout content and screens
  grew in height only. Acceptable for a from-code mirror; confirm the convention stands.

## #283 screens — intact at this tip

| Screen | Status at `567ff208` |
|---|---|
| W5 — My attendance | Untouched by the tip (delta §4). After-shot viewed: intact, renders white/readable. |
| W14 — Manager leave | Untouched by the tip (file byte-identical). Height 1209 verified unchanged. |
| W35 — Shift Centre — public | Changed via shared ShiftsBoard (§ above); terms-dialog frame untouched. |
| W36 — Shift Centre — community | Same as W35. |

The #283 gates are **not** redone here, per the task. M106's accept-dialog copy
conditional ("If manager confirmation is required…") remains an open product-copy
decision for Eslam — Figma is faithful to the code; no Figma change.

## Black-fill repair — design verification

- Repair claim: 997 dead bindings rebound on W1–W62, 0 remaining. My check: the six
  after-shots I viewed (W1, W5, W30, W35, W50, W57 — including the worst cases W30/W50/
  W57 and the extra-texts case W35) all render white/readable: light page ground
  (`color/bg/page`), white cards (`color/bg/surface`) with visible borders, navy
  headings, secondary body text. No black-on-black remains in any viewed shot.
- The repair rebound by role + font (root/content → `2:119`, surfaces → `2:120`,
  borders → `2:132`, primary text → `2:127`, secondary → `2:128`). One judgment call
  to note for design: **no text was mapped to `color/text/muted` (`2:129`)** — the
  single 12px Inter Regular text (W7) went to secondary. Secondary vs muted differ by
  one shade and both read on white; acceptable.
- Post-repair, the only hard-coded fills I found in the evidence are the SPEC NOTE
  yellows (F3, annotation only) — F1's hard-coded black is gone.
- **Not verified by me live:** the other 56 screens' rendering (no screenshots, no
  live reads — rate limit). The repair inventory asserts 0 dead on all 62; re-check by
  screenshot sample when the MCP limit resets if the parent wants first-hand proof.

## Brand / token / type checks (across the batch)

- **Set A navy:** applied — navy `#021F4C` headings, navy primary buttons, navy logo
  mark, light page ground. No purple-gradient look in any screenshot viewed; the old
  dashboard purple/magenta look is gone.
- **Decided tokens only:** brand/navy `#021F4C`, violet `#421CAD`, magenta `#CD06BA`,
  teal `#01C2D9`, blue `#028DE0` (per `state-tokens-decided.json`); violet scale
  re-derived around `#421CAD`, violet/400 `#997AE0` fills/borders only. No body text
  on violet/400 observed in any viewed screenshot; primary buttons are navy, not violet.
  New tip nodes are variable-bound except F1 (remediated) and F3 (annotation).
- **Fonts:** Inter (body) + Outfit (display) throughout — Outfit SemiBold titles
  (20 web / 18 empty-state), Inter Regular/SemiBold body and buttons. No Figtree, no
  other face observed.
- **Logo:** ChemistTasker checkmark + wordmark renders correctly top-left in the
  SideNav on every screenshot viewed.
- **Library components:** tip buttons are instances of library variants
  (`Button/Primary`, `Button/Secondary`, `Button/Ghost`, `Pill/Chip`); no new
  components, variables or tokens were created by the tip work. The ShiftsBoard work is
  local frames per screen (no ShiftsBoard library component exists) — consistent with
  the #283 terms-dialog precedent.
- **AI-looking output:** none observed. Copy is verbatim code copy; no invented claims,
  no lorem, no generic stock phrasing in the tip additions. Sample/placeholder data
  (e.g. "Pharmacist · Scarborough QLD", "$60–70/hr") is the file's existing specimen
  content, flagged where it is sample data (W41 talent names).
- **Contrast (eyeballed from screenshots, not measured):** navy on white, secondary
  body on white/surface, error red on pink callout, warning text on pale yellow — all
  comfortably readable in the viewed shots. Violet/400 text rule is respected by
  avoidance (no such text drawn).

## Carried items (NOTES-for-review §2/§5 — not regressions, not re-decided here)

- Real hero/community photos still tint panels — upload real repo assets where screens
  use them; never fake a photo. (Web batch: W41 talent sample names stay flagged.)
- Dark-mode check still has no non-mutating verification method.
- Focus double-ring not drawn; focus blue #0266B3 has no Figma variable.
- Library/CSS drift: actions gap 12 (file) vs 8 (CSS) — recorded file decision;
  warning-fg #8A4B00 vs CSS #8A6D00 (contrast passes); stale instance text-layer names
  ("Find a Shift" / "Find Talent") — invisible, pre-existing.
- Mobile buttons 40px vs 44/48pt minima and the clipped shared mobile tab-bar centre
  tab are mobile-batch items, not web.
- Default (non-overlap) terms-dialog state never drawn (since #281) — carried.
- `state-wave3.json` `sourceFile` values are stale for several screens (W7, W13, W31
  and others name files that don't exist at the tip) — record-keeping, fix when the
  state file is next updated. Screen sizes in `state-wave3.json` are also pre-tip for
  the 8 changed web screens (e.g. W35 860 → 2249, W30 1343 → 1487).

## Contradictions / P10 — record only (per task)

No contradiction or P10 UI was touched by the tip work or by this review: GM-16-W02,
GM-06-Q07, GM-08-Q11, GM-10-OD-10, GM-11-Q02 all stand unchanged (delta §5); P10
remains blocked on Eslam's ruling. The Post Shift role lock (§3.1) is adjacent to
GM-10-OD-10 but does not touch drafts.

## Open questions for the parent / fixer

1. **Live re-verification:** re-run the per-screen `get_metadata` + screenshot sample
   for the 52 screens without a first-hand screenshot once the Figma MCP Education-plan
   limit resets, to convert the `PASS (evidence)` verdicts to first-hand passes.
2. **W30 example role:** confirm "Pharmacist" as the shown example is acceptable vs
   the literal `Role: {label}` placeholder (one-text change if the latter).
3. **F2 annotation labels:** leave the W35/W36 condition labels as-is, or restyle them
   as muted 12–13px annotations?
4. **F4/F5/F6 pre-existing conventions** (W1 text-vs-button, W50/W57 title duplication,
   W5 simultaneous states): decide once as file conventions or leave as schematic
   shorthand — no action in this pass either way.

## What was NOT verified

- Live per-screen metadata / variable bindings in Figma (rate limit, retried once
  after 10 minutes — see Method). Binding evidence is the builders' read-backs and the
  repair inventory.
- Live renders against a deployed app (deploy limited; all screens are from-code, not
  live renders — NOTES-for-review §3).
- Copy against code at `567ff208` by my own read (local clone is at `59685a8d`);
  verbatim-ness was checked against the delta's verbatim strings, which the builders
  verified against code at the tip.
- W36 and W14/W17 by first-hand screenshot (read-back + inventory only).
