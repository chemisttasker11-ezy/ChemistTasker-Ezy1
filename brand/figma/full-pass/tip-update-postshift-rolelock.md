# Tip update — Post Shift locked-role state (W30 + M83)

- **Source of truth:** `full-pass/delta-567ff208.md` §3.1 + §4 (per-screen table).
- **Code head:** `567ff208` (branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`), verified live via GitHub reviewed reads before editing.
- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), account `asy019@mhs.uwks.ac.id`.
- **Scope:** BUILD ONLY. No gates run; Step 2 pass gates these screens afterwards with separate reviewers.
- **Files NOT touched:** `state-wave3.json`, `locked-head.json`, any other screen, no new tokens/variables.

## Code verified at 567ff208 (before editing)

- Web `frontend_web/shared/postShift/PostShiftDetailsStep.tsx` L92–97: when `roleLocked`, the role radiogroup is replaced by
  `Role: {ROLES.find(role => role.value === roleNeeded)?.label ?? roleNeeded}` (semibold body2) +
  `To advertise a different role, create a new post.` (secondary body2). `ROLES` starts with PHARMACIST → `Pharmacist`; EXPLORER → `New to pharmacy` (web already had it).
- Mobile `frontend_mobile/roles/shared/shifts/PostShiftDetailsStep.tsx` L94–97: identical locked state; `ROLE_LABELS` includes `EXPLORER: 'New to pharmacy'` (new — brings mobile in line with web). Mobile default `roleNeeded` is `'PHARMACIST'` (`PostShiftScreen.tsx` L132).
- Plumbing (both): `roleLocked = editingId != null && lockedRoleScope === roleEditScope`, from `detail.roleChangeRequiresNewPost`.
- No re-confirmation UI for changed advertisement terms — the code explicitly does not implement it (GM-10-Q06). None added.

## What the screens had before (important)

Neither screen draws the role radio group — both are summary-level wizard representations (W30 Details card lists field names + one Description TextField; M83 Step 1 card is title + `Shift details.`). So there was **no drawn radio group to remove**; the change is the **addition** of the locked-role state block in the Details step, in code order (role sits before Description / Type-of-work content). Everything else on both screens is unchanged.

## W30 — Post Shift (web, dashboard page 23:2, screen 25:761)

**What changed** — inside `step-details` card (25:791), inserted at index 2 (between the summary line and the Description TextField) a new auto-layout frame `locked-role`:

| Node | Content | Style |
|---|---|---|
| `63:2960` frame `locked-role` | container, vertical, gap 4, FILL | 1054×46 at card (25, 96) |
| `63:2961` text | `Role: Pharmacist` | Inter Semi Bold 14/21, fill bound `color/text/primary` (`VariableID:2:127`) |
| `63:2962` text | `To advertise a different role, create a new post.` (verbatim from delta §3.1) | Inter Regular 14/21, fill bound `color/text/secondary` (`VariableID:2:128`) |

- Card 25:791 grew 231 → 289; screen 25:761 grew 1343 → 1401; steps 2–Review shifted down 58px by auto-layout reflow; Description TextField (25:794) now at y=154. No other node in the screen was edited.
- Page-level annotation `63:2981` `SPEC NOTE — not user-visible copy (W30 locked-role state)`, 400×63 at (1464, 25949), beside the screen, aligned with the block: `SPEC NOTE — locked-role state (editing an advertised post): role selector replaced by static role + hint below. Example role shown: Pharmacist.` Text node `63:2982`, Inter Regular 12/15. Fill bound `color/status/warning-bg` (2:145), stroke bound `color/status/warning-fg` (2:146), text bound `color/text/primary` (2:127). Follows the #283 M110 SPEC NOTE precedent, but variable-bound instead of hard-coded (see Deviations).

**Verification**
- `get_metadata` on 25:761 after edit: `locked-role` frame + both texts present in the expected order/position; card 289 tall.
- Binding read-back: role line `VARIABLE_ALIAS VariableID:2:127`; hint `VariableID:2:128`; card fill `VariableID:2:120` (`color/bg/surface`), stroke `VariableID:2:132` (`color/border/default`).
- Screenshots viewed: full screen after edit (1440×1401) — white Details card now readable, `Role: Pharmacist` semibold + hint visible, no clipping/overlap; SPEC NOTE frame screenshot (400×63) — pale yellow, readable, no clipping.
- Before-edit screenshot (1440×1343) on file for comparison — see Deviations §1.

## M83 — Owner post-shift (mobile, mobile page 26:2138, screen 27:1217)

**What changed** — inside `step-Step 1 — Details` card (27:1246), inserted at index 2 (after `Shift details.`) a new auto-layout frame `locked-role`:

| Node | Content | Style |
|---|---|---|
| `63:2963` frame `locked-role` | container, vertical, gap 4, FILL | 324×42 at card (17, 78) |
| `63:2964` text | `Role: Pharmacist` | Inter Semi Bold 13/19, fill bound `color/text/primary` (`VariableID:2:127`) |
| `63:2965` text | `To advertise a different role, create a new post.` (verbatim from delta §3.1) | Inter Regular 13/19, fill bound `color/text/secondary` (`VariableID:2:128`) |

- Card 27:1246 grew 85 → 137; screen 27:1217 grew 913 → 965; steps 2–5 + drafts shifted down 52px by auto-layout reflow. No other node in the screen was edited. The private-drafts surface (GM-10-OD-10) is untouched.
- Page-level annotation `63:2983` `SPEC NOTE — not user-visible copy (M83 locked-role state)`, 360×78 at (414, 49252), beside the screen, aligned with the block: `SPEC NOTE — locked-role state (editing an advertised post): role selector replaced by static role + hint below. Example role shown: Pharmacist. Role labels per code include Explorer → “New to pharmacy”.` Text node `63:2984`, Inter Regular 12/15. Same variable bindings as the W30 note (2:145 / 2:146 / 2:127). This is where the mobile EXPLORER label is carried on-canvas: the locked state shows one example role, and the note records the Explorer label verbatim from the code.

**Verification**
- `get_metadata` on 27:1217 after edit: `locked-role` frame + both texts present in the expected order/position; card 137 tall; step 2 now at y=275.
- Binding read-back: role line `VARIABLE_ALIAS VariableID:2:127`; hint `VariableID:2:128`; card fill `VariableID:2:120`, stroke `VariableID:2:132`.
- Screenshots viewed: full screen after edit (390×965) — white Step 1 card readable, `Role: Pharmacist` + hint visible, no clipping/overlap; SPEC NOTE screenshot (360×78) — readable, `Explorer → “New to pharmacy”` visible, no clipping.
- Before-edit screenshot (390×913) on file for comparison — see Deviations §1.

## Deviations / decisions (all deliberate, flag for the Step 2 gate)

1. **Minimal card-fill repair on the two touched cards only (pre-existing defect).** Before this edit, BOTH screens rendered almost entirely black: the Wave 3 build bound screen/card/text fills to `VariableID:3:x` IDs, which do not exist in this file (its collections are `2:x` — verified by listing local collections; `getVariableByIdAsync("VariableID:3:10")` returns null, while `2:127` resolves to `color/text/primary`). The dead bindings fell back to solid black, so every non-instance card and text on both screens was black-on-black in the render (only library instances — SideNav, TopBar, tab bar, TextField — rendered correctly). I bound ONLY the two cards containing the new state to the file's own semantic variables (`color/bg/surface` 2:120 + `color/border/default` 2:132) so the tip update is visible and verifiable. No other fill on either screen was touched; the rest of both screens still renders black. **This is a file-wide defect, not a tip issue — it needs a separate repair pass (likely every dashboard/mobile screen built with the 3:x IDs), and the Step 2 gate cannot visually pass the rest of W30/M83 until it is fixed.** My new texts are variable-bound (2:127/2:128), so they will render correctly once that repair lands. Before/after screenshots document the before-state.
2. **Example role `Pharmacist`, not the literal template.** The delta's copy is `Role: {label}` — a template slot. The screens show no specimen role, so I used `Pharmacist`: first entry in the code `ROLES` list and the mobile form's default (`roleNeeded` initialises to `'PHARMACIST'`). The SPEC NOTEs record that this is the example role shown. If the gate prefers the literal `Role: {label}` placeholder, that is a one-text change.
3. **SPEC NOTEs are annotation, not product copy.** Wording is mine (annotation voice), following the #283 M110 precedent (`SPEC NOTE — not user-visible copy (…)` naming + pale-yellow note beside the screen). Unlike the precedent, fill/stroke/text are variable-bound (2:145/2:146/2:127) per the no-hard-coded-colours standard — visually near-identical to the precedent (verified by screenshot). One fix was needed during the build: the W30 note was first created with `resize()` after auto-layout was set, which collapsed its height to 18px; repaired by setting `primaryAxisSizingMode = AUTO` (now 400×63, text 45px, no clipping). The M83 note was built with the correct order from the start.
4. **No re-confirmation UI** added for changed advertisement terms (GM-10-Q06 — code explicitly does not implement it).
5. **No contradiction or P10 UI.** No restriction UI, no seats/subscription, no drafts change.

## Open questions

- **Black-fill defect:** confirm the parent schedules a file-wide repair of the dead `VariableID:3:x` bindings (screens, content columns, cards, texts) before the Step 2 visual gate on W30/M83 — or explicitly scope the gate to the two repaired cards + new blocks only.
- **Example role:** confirm `Pharmacist` as the shown example is acceptable (vs. literal `Role: {label}`).
- **Note placement:** the SPEC NOTEs sit on the page beside the screens (x=1464 / x=414), not inside them — confirm that is acceptable for the gate, or move them if the file convention prefers in-screen notes.
