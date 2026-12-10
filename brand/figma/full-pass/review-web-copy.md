# Copy / humanizer review — WEB DASHBOARD batch (W1–W62)

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "02 — Dashboard screens" (23:2)
- **Code head:** `567ff2081726161590b4cc8e980d64bd5a6a3992` (branch `phase3/acceptance-20261202`, PR #283)
- **Reviewer role:** trio-c copy/humanizer. Read-only in Figma; no edits made.
- **Date:** 2026-12-02 (AEST)
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4, `tip-update-shiftsboard.md`, `tip-update-postshift-rolelock.md`, `tip-update-copy.md`, `tip-update-preview-copy.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` (all 62 W entries), `custom-skills/humanizer/SKILL.md`.

## Verdict

- **60 PASS, 2 FAIL** (W55, W7) — both fails are in tip-changed copy; both are fixable by editing one panel each.
- **Tip-changed screens checked fully against code:** W35, W36, W30, W7, W13, W17, W28, W55 (8 screens).
- **Untouched screens:** no tip change touches them (delta §4 explicit list); spot-checked against state/manifest records only — see "Evidence tiers" below.
- **No contradiction or P10 UI touched** (recorded only, per brief).

## Evidence tiers (read this before trusting a row)

| Tier | What it is | Screens |
|---|---|---|
| A — code-verified | Code string read live at full SHA `567ff208…` via GitHub reviewed reads, compared character-for-character with the Figma string | W7, W13, W17, W28, W30, W35, W36, W55 (tip copy) |
| B — builder read-back + screenshot | Figma string taken from the builder's post-build `use_figma` read-back (`full-pass/tip-dumps/verify.out.parsed.json`) and, where a PNG exists, confirmed by viewing the screenshot | W7, W13, W17, W28, W55 panels; W30 locked-role + preview blocks (per `tip-update-postshift-rolelock.md` / `tip-update-preview-copy.md` read-backs); W35/W36 frames (per `tip-update-shiftsboard.md` read-back table — no machine-readable dump exists for these four frames) |
| C — record spot-check | No tip change; screen name/route/source from `state-wave3.json` + `manifest-dashboard-mobile.md` checked, copy not re-read live this pass | All other W screens |

**Live Figma read:** the first `get_metadata` call hit the Figma MCP Education-plan rate limit ("You've reached the Figma MCP tool call limit"). Per the brief I paused 4 minutes and retried once — the retry (two `get_metadata` calls, nodes `63:2953` and `63:1519`) hit the same limit. No further retries made, per the brief's "never hammer" rule. All Tier B strings therefore come from the builders' own read-backs and screenshots, not from a fresh live read by this reviewer. Nothing in this report claims a live Figma read that did not happen.

**Screenshots viewed by this reviewer:** `tip-shots/W55-panel.png`, `tip-shots/W7-panel.png`, `tip-shots/W28-panel.png`, `tip-shots/W13-panel.png` — all four render cleanly, no clipping or overlap; the strings in the images match the read-backs exactly, including the W55 sentence flagged in F1.

## Per-screen table

| Screen | Verdict | Findings |
|---|---|---|
| W1 — My ratings received | PASS* | No tip change. |
| W2 — Completed shift reviews | PASS* | No tip change. |
| W3 — Team cover | PASS* | No tip change. |
| W4 — Booking requirements | PASS* | No tip change. |
| W5 — My attendance | PASS* | #283 screen; byte-identical this range (delta §4). No tip change. |
| W6 — Attendance approvals | PASS* | No tip change. |
| W7 — Cancellations and incidents | **FAIL** | F2 (missing trailing refund sentence), F3 (condensed status line — low). |
| W8 — Replacement invitation | PASS* | No tip change. |
| W9 — Cancellation invoice | PASS* | No tip change. |
| W10 — Pills | PASS* | No tip change. |
| W11 — Alerts | PASS* | No tip change. |
| W12 — Timesheets | PASS* | No tip change. |
| W13 — Leave balances | PASS | Recorded-time example verified exactly (Node en-AU render: `4 Dec 2026, 10:30:00 am AEST`); "1 hour" singular verified in `leaveBalance.ts`. |
| W14 — Leave requests | PASS* | #283 screen; byte-identical this range (delta §4). No tip change. |
| W15 — Workforce settings | PASS* | No tip change. |
| W16 — My Hours | PASS* | No tip change. |
| W17 — My leave | PASS | Same panel as W13; read-back + code verified. |
| W18 — Memberships | PASS* | No tip change. |
| W19 — Hub | PASS* | Unaffected — web `HubPage.tsx` renders its own fixed string `Failed to load hub data. Please try again.` (delta §3.3). No tip change. |
| W20 — Kiosk | PASS* | No tip change. |
| W21 — Kiosk pairing code | PASS* | No tip change. |
| W22 — Kiosk PIN verification code | PASS* | No tip change. |
| W23 — Logout | PASS* | No tip change. |
| W24 — 404 | PASS* | No tip change. |
| W25 — Overview | PASS* | No tip change. |
| W26 — Owner onboarding | PASS* | No tip change. |
| W27 — My Pharmacies | PASS* | No tip change. |
| W28 — My chain | PASS | Both error strings verbatim vs code (D17 mapping + fallback). |
| W29 — Workforce roster | PASS* | No tip change. |
| W30 — Post Shift | PASS† | Locked-role hint verbatim; preview empty copy verbatim. Open question F5 (example role vs template) for the gate; pre-existing gap F6. |
| W31 — Shift Centre | PASS* | Explicitly unaffected — Active/Confirmed/History views do not render `ShiftsBoard` (delta §4). |
| W32 — Invoices | PASS* | No tip change. |
| W33 — Generate Invoice | PASS* | No tip change. |
| W34 — Invoice detail | PASS* | No tip change. |
| W35 — Shift Centre — public | PASS | All 7 empty states, `Back to first page`, `Shift filters`, `Close shift filters`, `Reset filters`, `Clear all` verbatim vs `ShiftsBoard/index.tsx` (Tier A code + Tier B builder read-back). |
| W36 — Shift Centre — community | PASS | Same as W35 (shared board). |
| W37 — Active Shifts | PASS* | No tip change. |
| W38 — Confirmed Shifts | PASS* | No tip change. |
| W39 — Shift History | PASS* | No tip change. |
| W40 — Shift Details | PASS* | No tip change. |
| W41 — Find talent | PASS* | No tip change (backend discoverability gating only — no copy change, delta §4). |
| W42 — Learning materials | PASS* | No tip change. |
| W43 — Chat | PASS* | No tip change. |
| W44 — Calendar | PASS* | No tip change. |
| W45 — Organisation overview | PASS* | No tip change. |
| W46 — Invite Staff | PASS* | No tip change. |
| W47 — Admin overview | PASS* | No tip change. |
| W48 — Admin manage pharmacies | PASS* | No tip change. |
| W49 — Staff overview | PASS* | No tip change. |
| W50 — Pharmacist onboarding | PASS* | No tip change. |
| W51 — My confirmed shifts | PASS* | No tip change. |
| W52 — My history shifts | PASS* | No tip change. |
| W53 — Shift detail (worker) | PASS* | No tip change. |
| W54 — My roster | PASS* | No tip change. |
| W55 — Set availability | **FAIL** | F1 (non-verbatim sentence inserted in the conflict copy), F4 (paraphrase line — low). Duplicate-schedule error verbatim. |
| W56 — Memberships (worker) | PASS* | No tip change. |
| W57 — Other-staff onboarding | PASS* | No tip change. |
| W58 — Explorer onboarding | PASS* | No tip change. |
| W59 — Owner setup onboarding | PASS* | No tip change. |
| W60 — Owner setup pharmacies | PASS* | No tip change. |
| W61 — Reference questionnaire | PASS* | No tip change. |
| W62 — Reference request | PASS* | No tip change. |

\* PASS on Tier C evidence (no tip change + record spot-check; copy not re-read live this pass).
† PASS on the copy itself; one open question for the gate (F5).

## Findings

### F1 — W55: "Your bookings remain confirmed." inserted into the WEB conflict copy (High — non-verbatim)

- **Figma (panel `63:2953`, read-back + screenshot):**
  - `1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed. Review the affected work with the other party.`
  - `{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed. Review the affected work with the other party.`
- **Code (web, `frontend_web/src/features/talent/PersonalCalendarBusyPanel.tsx`, at `567ff208`):**
  - `{conflicts === 1 ? '1 confirmed work occurrence overlaps' : `${conflicts} confirmed work occurrences overlap`} personal busy time. Review the affected work with the other party.`
  - There is **no** "Your bookings remain confirmed." sentence in the web panel at all.
- **Correct web copy:**
  - `1 confirmed work occurrence overlaps personal busy time. Review the affected work with the other party.`
  - `{n} confirmed work occurrences overlap personal busy time. Review the affected work with the other party.`
- **Fix:** delete the middle sentence from both lines on panel `63:2953`.
- **Root cause note:** delta §3.7 misstates the web copy — it gives the mobile sentence ("Your bookings remain confirmed.") and appends "(web: '…Review the affected work with the other party.')" as if the web line were the mobile line plus that sentence. The mobile line (`frontend_mobile/features/personalCalendar/PersonalCalendarScreen.tsx` L121) **does** end "Your bookings remain confirmed." and has no "Review…" sentence. The delta needs correcting, not just the Figma panel. Do **not** "fix" the mobile panel — it is correct as built.

### F2 — W7: trailing refund sentence missing (Medium — incomplete copy)

- **Figma (panel `63:1519`):** `{amount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice.`
- **Code (web, `frontend_web/src/features/cancellations/CancellationCaseCard.tsx` L153):** the same sentence is followed, in the same `<Typography>`, by ` The case will show whether the provider confirmed it or support must review it.`
- **Fix:** append ` The case will show whether the provider confirmed it or support must review it.` to the refund line on panel `63:1519` (same text node, or a second line in the same panel).
- **Note for the mobile reviewer:** the same trailing sentence is absent from the M24 panel read-back too — I did not check the mobile `BookingCancellationsScreen` code, so that is a flag, not a finding.

### F3 — W7: status line is a condensed specimen, not the full code line (Low)

- **Figma (panel `63:1519`):** `Worker cancellation pay: {amount} AUD`
- **Code (`CancellationCaseCard.tsx` L92):** `Status: {humanize(item.state)} · {fee_recipient === 'worker' ? 'Worker cancellation pay' : 'Cancellation pay'}: {money(item.fee_amount)} ({humanize(item.fee_state)})`
- The label itself matches; the panel drops the status/fee-state parts. This reads as a deliberate specimen, not an error — **gate to confirm** the condensed form is acceptable, or draw the full line. No change made.

### F4 — W55: behaviour paraphrase presented as panel copy (Low)

- **Figma (panel `63:2953`):** `Times render in the device timezone. Unparseable values show "Time unavailable".`
- **Code:** there is no such sentence. The code renders `calendarZonedTime(value, timezone)` and falls back to the literal value `'Time unavailable'` (`PersonalCalendarBusyPanel.tsx`: `displayTime = … ? calendarZonedTime(value, timezone) : 'Time unavailable'`). The panel line is the builder's paraphrase of that logic, sitting in the product panel as if it were copy.
- **Fix (annotation rewording, facts unchanged — see Humanizer §B):** `Times show in the device timezone. A time that can't be read shows as "Time unavailable".`
- The literal `'Time unavailable'` itself is verbatim and stays.

### F5 — W30: example role "Pharmacist" vs literal template "Role: {label}" (Open question for the gate — NOT decided here)

- **Figma (block `63:2960`):** `Role: Pharmacist`
- **Code (web, `frontend_web/shared/postShift/PostShiftDetailsStep.tsx` L92–97):** `Role: {ROLES.find(role => role.value === roleNeeded)?.label ?? roleNeeded}` — a template slot, not a fixed string. Hint verbatim: `To advertise a different role, create a new post.`
- **Confirmed:** the template is literally `Role: {label}`; `ROLES` starts with `PHARMACIST → Pharmacist` (first entry) and the mobile form defaults `roleNeeded` to `'PHARMACIST'` — so "Pharmacist" is the natural example, and the SPEC NOTE records it as the example shown. Per the brief I record the example-vs-template question for the gate; I do not decide it. If the gate prefers the literal, the fix is a one-text change to `Role: {label}`.
- **Adjacent code inconsistency (not Figma's):** `ShiftBoardPreview.tsx` capitalises role labels differently from `PostShiftDetailsStep.tsx` (`Intern Pharmacist` vs `Intern pharmacist`; `Dispensary Technician` vs `Dispensary technician`; `Pharmacy Student` vs `Pharmacy student`). Figma is unaffected (it shows only "Pharmacist"). Flag for code, not for the Figma fixer.

### F6 — W30: Review-step helper not drawn (Low — pre-existing gap, not a fail)

- **Code (`PostShiftForm.tsx`, review case):** helper `This is how your shift appears on the job board. Go back to change anything.` sits above the preview. It is not drawn on W30 (already noted by the preview builder). The preview empty copy itself (`No shift preview available` / `Enter the shift details to review the job board card.`) **is** verbatim vs `ShiftBoardPreview.tsx`. Record only; adding the helper is out of this tip's scope.

### F7 — W35/W36: verified verbatim (no finding — recorded for the audit trail)

- Code (`ShiftsBoard/index.tsx` L575–585, L697, L740, L798–799) vs Figma (frames `63:3081` / `63:3172` and siblings, builder read-back):
  - `No saved shifts on this page` / `Look on another page for saved shifts.` ✓
  - `No open shifts on this page` / `Look on another page for open shifts.` ✓
  - `No saved shifts` / `Tap the heart on a shift to keep it here.` ✓
  - `No interest shown yet` / `Shifts you apply for or counter show here.` ✓
  - `Nothing rejected` / `Shifts and dates you turn down show here.` ✓
  - `No shifts match your filters` / `Try fewer filters to see more shifts.` + `Reset filters` ✓
  - `No open shifts right now` / `New shifts show here as pharmacies post them.` ✓
  - `Back to first page` ✓ (plain MUI Button in code; Ghost button in Figma — presentation, not copy)
  - Drawer heading `Shift filters` ✓, close `Close shift filters` (aria-label) ✓, `Filters` outlined button `minHeight: 44` ✓ (`variant="outlined"`, L650–653), `Clear all` ✓ with gating `(loading || displayShifts.length > 0 || !emptyState.actionLabel)` ✓.
  - Condition labels (`Saved shifts · page > 1`, etc.) and captions are builder annotation, not product copy — correctly labelled as such.
  - The retired copy (`No shifts match your search` / `Try another location, role, date or rate…`) is absent from Figma, as the builder verified — retirement is a no-op here.

### F8 — W28 / W13 / W17: verified verbatim (no finding)

- **W28 (panel `63:1526`, read-back + screenshot):** D17 `This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here.` ✓ (mapped by `chainPharmacyUpdateMessage` in `shared-core/src/domains/organizations/chainPharmacyUpdates.ts` L12); fallback `Failed to update pharmacies. Review the current links and try again.` ✓ (`ChainPage.tsx` L223). Note the raw backend message (`A pharmacy can belong to only one active owner chain. Remove its existing chain link before adding it here.`) is correctly **not** shown — the frontend maps it to the public message.
- **W13/W17 (panels `63:2945` / `63:2949`, read-back + screenshot):** example `4 Dec 2026, 10:30:00 am AEST` reproduced exactly by Node rendering of the code's `toLocaleString('en-AU', {day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit', second:'2-digit', timeZoneName:'short'})` ✓; singular `1 hour` ✓ (`leaveBalance.ts` L7: `unit === 'hours' && /^-?0*1$/` → `'hour'`). Panel heading/labels are builder annotation, not product copy.

### F9 — W7 case-history line: verified (closes the check I could not close at first)

- **Figma:** `Support recorded an initial review.`
- **Code:** `backend/shifts/cancellation_views.py` L87 — `'summary': 'Support recorded an initial review.' if action.kind == 'support_first_review' else action.summary`. Verbatim ✓. (It is not in `CancellationCaseCard.tsx` or `support_history.py` — it is written at the views layer, which is why the first grep missed it.)

### F10 — W55 duplicate-schedule error: verified

- **Figma:** `This availability schedule is already saved.` ✓
- **Code:** `backend/talent/serializers/availability.py` L123 — `raise serializers.ValidationError({'date': 'This availability schedule is already saved.'})`. Verbatim ✓. (The delta's cited path `backend/shifts/serializers/availability.py` 404s; the file lives under `backend/talent/serializers/`.)

## Humanizer review (skill `custom-skills/humanizer` v4.0.0)

**Governing rule applied:** product copy must stay **verbatim to the code at `567ff208`**. Where the humanizer skill would reword a product string, the verbatim rule wins — so **no product string was reworded in Figma and none is proposed for Figma**. The rewordings below are of two kinds only: (a) builder-written annotation, which is safe to change in Figma because it is not product copy; (b) code-copy suggestions for the product owner, which would need a code change and a product decision — they are **not** Figma fixes and I did not invent replacement product copy for the screens.

### A. AI tells in the tip-changed product copy — none that justify a Figma edit

Checked against the skill's strongest patterns (§1 not-X-but-Y, §2 one-line closers, §3 deep sayings, §4 staged run-ups, §5 arguing with no one, §6 forced triads, §8 dashes, §12 overused AI words, §13 inflated significance, §16 sales language, §22 chatbot residue): the tip copy is plain, short, and concrete throughout — `Look on another page for saved shifts.`, `Try fewer filters to see more shifts.`, `To advertise a different role, create a new post.`, `Enter the shift details to review the job board card.` No contrasts, no closers, no triads, no dashes, no inflated words. It reads like the codebase's own voice, which is what verbatim requires.

### B. Annotation rewording (safe to apply in Figma — facts unchanged)

1. **W55 panel, `Times render in the device timezone. Unparseable values show "Time unavailable".`** → `Times show in the device timezone. A time that can't be read shows as "Time unavailable".`
   - Why: "render" and "Unparseable" are implementer jargon (skill §18 plain verbs, §12 overused words); the rewrite says the same thing in the reader's words. The literal `'Time unavailable'` is untouched.
2. **W13/W17 panel, `Leave balances use the singular form: 1 hour`** — no change needed. Plain already.
3. **W7 SPEC NOTE, `Refund remedy hidden when a pharmacy cancellation has no refund amount.`** — no change needed. Plain already.
4. **W30 SPEC NOTEs** (`locked-role state (editing an advertised post): role selector replaced by static role + hint below. Example role shown: Pharmacist.`) — no change needed. Plain already.
5. **W35/W36 drawer caption, `Heading was Filters. The drawer opens from the labelled outlined Filters button (min. height 44) at 1024 px and below.`** — no change needed. It is change-log voice inside the canvas (skill §25), but it is a caption on an annotation frame, not reader-facing copy; rewording it would not change what any user reads.

### C. Code-copy suggestions for the product owner (code change only — NOT Figma fixes)

These are humanizer observations on the code's own wording. Do not apply them in Figma; they would break verbatim. They need a product decision and a code change first, after which Figma follows the code.

1. `Shifts you apply for or counter show here.` — "counter" as a verb is product jargon; a plain-English version would be `Shifts you apply for or make a counter-offer on show here.`
2. `1 confirmed work occurrence overlaps personal busy time.` — "occurrence" is stiff/formal; a plainer version would be `1 confirmed shift overlaps your busy time.` (Same for the plural.)
3. `Nothing rejected` — a terse fragment as an empty-state title; acceptable as a title, no change proposed.

## Open questions for the gate

1. **W30 example role (F5):** keep `Role: Pharmacist` as the shown example, or switch to the literal template `Role: {label}`?
2. **W7 condensed status line (F3):** is `Worker cancellation pay: {amount} AUD` an acceptable specimen, or should the panel draw the full code line (`Status: … · Worker cancellation pay: … (…)`)?
3. **W30 Review-step helper (F6):** add `This is how your shift appears on the job board. Go back to change anything.` to W30, or leave the pre-existing gap?
4. **Delta correction (F1):** delta §3.7's web conflict copy is wrong — it attributes the mobile sentence to web. Correct the delta so the next reviewer does not re-introduce the sentence.
5. **M24 trailing sentence (F2 note):** the mobile reviewer should check whether the mobile cancellation card renders `The case will show whether the provider confirmed it or support must review it.` — it is absent from the M24 panel read-back.

## Not verified / limits

- **Live Figma read:** blocked by the Education-plan MCP rate limit on the first call; one retry after a 4-minute pause hit the same limit. No further retries. Figma strings in this report rest on the builders' post-build read-backs and on screenshots I viewed, not on a fresh live read by this reviewer.
- **Untouched screens (Tier C):** copy not re-read live this pass. If the gate wants a full live re-read of all 62 screens, it needs a Figma session after the rate limit clears.
- **Live rendering:** all screens are from-code, not live renders (deploy limited) — same standing limit as the rest of the pass.
- **W35/W36 frames:** no machine-readable read-back dump exists for the four new frames; evidence is the builder's report table plus code comparison. The W35/W36 screenshots in `repair-web-shots/` predate the tip update.
- **Black-fill defect:** the file-wide dead-`VariableID:3:x` defect (NOTES §5) means most W screens render black in screenshots; this review verified copy by read-back, not by screenshot, for that reason. Not a copy finding.
- **Contradictions / P10:** unchanged by this range (delta §5); no restriction, seats, subscription or drafts UI on any W screen. Recorded only.
