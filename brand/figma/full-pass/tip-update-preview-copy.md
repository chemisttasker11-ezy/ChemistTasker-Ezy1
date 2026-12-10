# Tip update — ShiftBoardPreview empty copy on W30 + M83 (head `567ff208`)

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), account `asy019@mhs.uwks.ac.id`
- **Source of truth:** `full-pass/delta-567ff208.md` §3.4, cross-checked against the code at ref `567ff208` (branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`) via GitHub reviewed reads.
- **Scope:** W30 and M83 only. BUILD ONLY — no gates run; the Step 2 pass gates these screens afterwards with separate reviewers.
- **Files NOT touched:** `state-wave3.json`, `locked-head.json`, any other screen, no new tokens/variables/components. Locked-role blocks untouched (verified below).

## Code verified at 567ff208 (before editing)

- Web `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftBoardPreview.tsx`: passes `emptyState={{ title: 'No shift preview available', description: 'Enter the shift details to review the job board card.' }}` to `ShiftList` (web `emptyState` is a required prop; `ShiftList` renders it via `DashboardContentState kind="empty"`).
- Web `PostShiftPage.tsx`: renders the preview via `renderPreview={draft => <ShiftBoardPreview shift={draft} />}`; `PostShiftForm.tsx` renders it on the **Review step** (`case 'review'`), under the helper `This is how your shift appears on the job board. Go back to change anything.`
- Mobile `PostShiftScreen.tsx` L1729 (`case 'review'`): same helper + `<NativeShiftBoardPreview shift={buildShiftPostingPreview(...)} />`.
- **Mobile discrepancy — see open question 1.** Mobile `NativeShiftBoardPreview.tsx` does **not** pass `emptyState`; mobile `ShiftList`'s `emptyState` is optional with default `{ title: 'No shifts found', description: 'No shifts match what you picked.' }`. So strictly per mobile code at this head, the M83 preview empty state would show the **default** copy, not the new preview copy. The task instructed the new copy on both screens, so that is what was built; the gate needs to rule (see §1).

## What the screens had before

- **W30:** a `step-review` card existed (`Review — conditional` + summary `Job-board-card preview of the draft + fee preview + purchase panel.` + `Review purchase` button row) but **no preview area was drawn** — no job board card, no empty state. Per the task, the empty state was added where the preview belongs (inside the Review step, after the summary texts, before the button row).
- **M83:** **no Review step was drawn at all** (steps 1–5 + drafts only). Per the task, the Review step card was added where it belongs per code order (after Pay, before drafts), carrying the empty state.

## W30 — Post Shift (web, dashboard page 23:2, screen 25:761)

**What changed** — inside `step-review` card (25:811), inserted at index 3 (after the three summary texts, before the button row) a new auto-layout frame `preview-empty — No shift preview available`:

| Node | Content | Style |
|---|---|---|
| `66:1539` frame `preview-empty — No shift preview available` | container, vertical, gap 4, FILL | 1054×74 |
| `66:1540` text | `Preview · no shift details yet` (condition label — annotation, not product copy, following the ShiftsBoard builder's convention) | Inter Semi Bold 14/21, fill bound `color/text/secondary` (`VariableID:2:128`) |
| `66:1541` text | `No shift preview available` (verbatim, delta §3.4) | Outfit SemiBold 18/24, fill bound `color/text/primary` (`VariableID:2:127`) |
| `66:1542` text | `Enter the shift details to review the job board card.` (verbatim, delta §3.4) | Inter Regular 14/21, fill bound `color/text/secondary` (`VariableID:2:128`) |

- Card 25:811 grew 194 → 280; screen 25:761 grew 1401 → 1487 (1440 wide, unchanged). No other node in the screen was edited.
- **Minimal card-fill repair on the touched card only** (role-lock precedent): the review card's fill/stroke were dead solid black; bound to `color/bg/surface` (2:120) + `color/border/default` (2:132) so the new state is visible. The card's pre-existing texts (25:812/813/814) keep their hard-coded black fills — now legible black-on-white — and were not edited.
- Page-level annotation `66:1543` `SPEC NOTE — not user-visible copy (W30 preview empty state)`, 400×93 at (1464, 26827), beside the screen, aligned with the block: `SPEC NOTE — preview empty state (Review step, no shift details yet): the job board card is replaced by “No shift preview available” / “Enter the shift details to review the job board card.” (ShiftBoardPreview emptyState, delta §3.4). No preview card is drawn on this screen.` Text node `66:1544`, Inter Regular 12/15. Fill bound `color/status/warning-bg` (2:145), stroke bound `color/status/warning-fg` (2:146), text bound `color/text/primary` (2:127).

**Verification**
- `get_metadata` / read-back after edit: empty frame 1054×74, parent 25:811, child order title/summary/note/empty/row; all three texts verbatim with the fonts/sizes/bindings tabled above; card fill `VariableID:2:120`, stroke `VariableID:2:132`.
- Locked-role block `63:2960` untouched: same parent (25:791), same size (1054×46), same texts (`Role: Pharmacist` / `To advertise a different role, create a new post.`).
- Screenshots viewed: review card crop (1104×280) — white card, all lines legible, no clipping/overlap, `Review purchase` button intact; full screen (1440×1487) — Details card and Review card white and legible, other step cards still black (pre-existing file-wide defect, untouched); SPEC NOTE crop (400×93) — pale yellow, readable, no clipping.

## M83 — Owner post-shift (mobile, mobile page 26:2138, screen 27:1217)

**What changed** — new card `step-Review — conditional` inserted into `content` (27:1223) at index 6, between `step-Step 5 — Pay` (27:1258) and `drafts` (27:1261):

| Node | Content | Style |
|---|---|---|
| `66:2969` frame `step-Review — conditional` | container, vertical, padding 16, gap 10, cornerRadius 16, FILL | 358×182 |
| `66:2970` text | `Review — conditional` (matches W30's step title) | Outfit SemiBold 17/22, fill bound `color/text/primary` (`VariableID:2:127`) |
| `66:2971` text | `Job-board-card preview of the draft + fee preview + purchase panel.` (copied from W30's step-review summary, 25:813) | Inter Regular 13/19, fill bound `color/text/secondary` (`VariableID:2:128`) |
| `66:2972` frame `preview-empty — No shift preview available` | container, vertical, gap 4, FILL | 324×68 |
| `66:2973` text | `Preview · no shift details yet` (condition label — annotation) | Inter Semi Bold 13/19, fill bound `color/text/secondary` (`VariableID:2:128`) |
| `66:2974` text | `No shift preview available` (verbatim, delta §3.4) | Outfit SemiBold 17/22, fill bound `color/text/primary` (`VariableID:2:127`) |
| `66:2975` text | `Enter the shift details to review the job board card.` (verbatim, delta §3.4) | Inter Regular 13/19, fill bound `color/text/secondary` (`VariableID:2:128`) |

- Card fill bound `color/bg/surface` (2:120), stroke `color/border/default` (2:132) — the card is new, so no pre-existing fill was changed. Card padding/gap/radius mirror the sibling step cards (16/10/16). The summary wraps to two lines (38 high), which is why the card is 182 high.
- Content order verified: Post Shift, intro, Step 1–5, `step-Review — conditional`, drafts. Screen 27:1217 grew 965 → 1163 (390 wide, unchanged); the tab bar reflowed down with the content. Drafts frame untouched.
- Page-level annotation `66:2976` `SPEC NOTE — not user-visible copy (M83 preview empty state)`, 360×93 at (414, 49731), beside the screen, aligned with the card: `SPEC NOTE — Review step (conditional, M83): no Review step was drawn before; added per code order (after Pay, before drafts). Preview empty state: “No shift preview available” / “Enter the shift details to review the job board card.” (ShiftBoardPreview emptyState, delta §3.4).` Text node `66:2977`, Inter Regular 12/15. Same variable bindings as the W30 note (2:145 / 2:146 / 2:127).

**Verification**
- Read-back after edit: card 358×182, parent 27:1223, fill `VariableID:2:120`, stroke `VariableID:2:132`; empty frame 324×68; all copy verbatim with the fonts/sizes/bindings tabled above.
- Locked-role block `63:2963` untouched: same parent (27:1246), same size (324×42), same texts. Drafts frame `27:1261` untouched (142 high, GM-10-OD-10 note still present).
- Screenshots viewed: Review card crop (358×182) — white card, all lines legible, no clipping/overlap; full screen (390×1163) — Step 1 card and Review card white and legible, tab bar at the bottom, other step cards still black (pre-existing defect, untouched); SPEC NOTE crop (360×93) — pale yellow, readable, no clipping.

## Deviations, decisions and open questions

1. **Mobile code does not wire this copy (gate to rule).** At head `567ff208`, `NativeShiftBoardPreview` passes no `emptyState`, so the mobile preview would show the mobile `ShiftList` default `No shifts found` / `No shifts match what you picked.` — not the new preview copy. This task instructed the new copy on both screens, so M83 carries it. The gate should decide: (a) keep the new copy on M83 as the intended state (code to be wired later), or (b) switch M83 to the mobile default copy to match the code as it ships. Related: the mobile preview header `Candidate board preview` + subtitle (`How workers see this shift on the board, including hourly rates, dates, and money terms.`) exists in `NativeShiftBoardPreview` but is not drawn on M83 — pre-existing gap, not added (out of scope for this tip).
2. **W30: no preview area was drawn.** The empty state was added inside the existing Review step card, where the preview belongs per code. The code's Review-step helper (`This is how your shift appears on the job board. Go back to change anything.`) is also not drawn on W30 — pre-existing gap, not added (out of scope; the task was the empty copy only).
3. **M83: no Review step was drawn.** The whole Review step card was added (title + summary + empty state) per code order. The summary line is copied from W30's step-review (25:813), not invented. No button row was added — M83's step cards carry no buttons, and the wizard submit is not drawn anywhere on M83.
4. **Variable bindings, not the ShiftsBoard builder's hard-coded black.** The W35/W36/M106 empty-state condition labels and descriptions carry hard-coded black fills (`r:0,g:0,b:0`, no binding). The new texts here are bound to the file's own semantic variables instead (title 2:127, description + condition label 2:128), per this task's "variables only" standard, while keeping the same type ramp (Outfit SemiBold 18/17 title, Inter 14/13 body, Inter Semi Bold 14/13 condition label) and gap-4 stacking as the ShiftsBoard builder's states.
5. **Card-fill repair on the touched card only (W30).** Same precedent as the role-lock builder: only step-review (25:811) had its dead black fill/stroke repaired (2:120/2:132). The rest of both screens still renders black — the file-wide dead-`VariableID:3:x` defect, needs a separate repair pass before the Step 2 visual gate can pass the rest of W30/M83.
6. **Build bug caught and fixed during the W30 write.** The first W30 write left the empty frame and SPEC NOTE at 40 high: `resize()` called after setting `primaryAxisSizingMode = AUTO` resets the sizing to FIXED (same trap the role-lock builder hit on its note). Repaired live by setting `primaryAxisSizingMode = AUTO` afterwards (frame now 74, note now 93, card 280, screen 1487 — all verified). Both build scripts (`tip-build-preview-w30.js`, `tip-build-preview-m83.js`) were corrected to resize-before-layoutMode, so a re-run is safe; both scripts are idempotent (skip if the frame/note already exists).
7. **No contradiction or P10 UI.** No restriction, seats, subscription or drafts change. No new components, variables or tokens. Fonts Inter (body) + Outfit (display) throughout; no hard-coded colours or font sizes in any new node.
