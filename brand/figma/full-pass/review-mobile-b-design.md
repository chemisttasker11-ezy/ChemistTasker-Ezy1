# Design review (trio-a) — MOBILE batch B (M58–M115) — head 567ff208

- **File:** ChemistTasker — Dashboard + Mobile, `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Scope:** M58–M115 (58 screens, 390px), design only (trio-a: impeccable + taste-skill + brand-identity-skill)
- **Review head:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer:** design-review subagent (read-only in Figma; no edits made)
- **Date:** 2026-12-02
- **Method:** see Method note below — live Figma reads were rate-limited for most of the review window, but a single read-only digest call landed at 03:34 UTC and covered **all 58 screens live** (per-screen fonts, unbound-black paint counts, hard-coded colours, tip-screen copy — saved as `full-pass/review-mob-b-digest.json`). Two live calls also succeeded earlier: `get_metadata` M58 and `get_design_context` M58 + M59. Per-screen verdicts rest on that live digest + structural analysis of the Wave-3 build scripts, the black-fill repair verification, post-repair screenshots already on disk, tip-builder read-backs/close-ups, and local-clone code reads for the two gate rulings. "PASS" means no defect found on that evidence; it is NOT a live-screenshot pass for the 47 screens without a viewed post-repair full screenshot.
- **Merge note:** this file merges two parallel design-review passes run on the same task (both hit the same shared rate limit). Both passes independently verified the two gate rulings against the repo clone (Filters Pill, ShiftList default), viewed the same post-repair screenshots, and reached the same verdicts (56 PASS / 2 FAIL). The second pass additionally obtained the live M58/M59 design-context reads and the M106/M113 crops cited below.
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4, `full-pass/tip-update-shiftsboard.md`, `tip-update-postshift-rolelock.md`, `tip-update-copy.md`, `tip-update-preview-copy.md`, `full-pass/black-fill-audit.md`, `full-pass/repair-black-fill-mobile-b.md`, `full-pass/build-missing-screens.md`, `full-pass/rework-m112-ratings-history.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` M58–M111 entries, `violet-scale.md`, `state-library.json`.

## Verdict (one line)

**56 PASS, 2 FAIL out of 58.** Both FAILs are screen-specific representation errors on tip-changed screens (M106 Filters control is the wrong component; M83 preview copy is the web copy, not what the mobile code renders). The black-fill repair is verified rendered (886 bindings rebound, 0 dead remaining). All four new screens (M112–M115) pass full design gating. No new contrast, hierarchy, or token defect was found. Known file-wide items (40px buttons, tab-bar centre clip) are confirmed in scope only, not re-flagged per screen. One new component-level finding: the tab bar's active state is stuck on "Shifts" on every tabbed screen (F-03).

## Per-screen table

Basis codes: **S** = structural (build script + repair binding verification); **D** = live digest (`review-mob-b-digest.json` — per-screen fonts, unbound-black counts, hard-coded colours, tip-screen copy, all read live 03:34 UTC); **L** = post-repair full screenshot viewed (repair report); **T** = tip-builder close-up screenshot viewed in this review; **R** = tip-builder read-back; **live ctx** = live `get_design_context` read in the merged pass. "PASS" = no defect found on that basis. Every S-basis row below is additionally covered by D (0 unbound-black paints, Inter + Outfit only, no hard-coded brand colours — see Black-fill repair).

| Screen | Node | Verdict | Basis | Findings |
|---|---|---|---|---|
| M58 — Finance invoice history + payment | 27:684 | PASS | L + live ctx + D | Live `get_metadata` + `get_design_context`: Inter + Outfit only, all colours via `var(--ct-*)` (bg-page #f7f9fc, surface #ffffff, text-primary #06123a, text-secondary #5e6b8d, border-default #e5ecf7), zero hard-coded paints, zero violet/gradient. |
| M59 — Finance items | 27:703 | PASS | live ctx + D | Live `get_design_context`: same clean token/font profile as M58. |
| M60 — Finance receipt | 27:718 | PASS | S + D | — |
| M61 — Finance received | 27:730 | PASS | S + D | — |
| M62 — Rewards pills | 27:745 | PASS | L + D | — |
| M63 — Settings (mobile) | 27:770 | PASS | S + D | — |
| M64 — Share saved | 27:798 | PASS | S + D | — |
| M65 — Share scan | 27:812 | PASS | S + D | — |
| M66 — Share worker | 27:827 | PASS | S + D | — |
| M67 — Membership apply | 27:840 | PASS | S + D | — |
| M68 — Referee questionnaire | 27:852 | PASS | S + D | — |
| M69 — Referee reject | 27:864 | PASS | S + D | — |
| M70 — Profile network QR | 27:876 | PASS | S + D | — |
| M71 — Profile ratings | 27:890 | PASS | L + D | — |
| M72 — Owner setup onboarding | 27:910 | PASS | S + D | — |
| M73 — Owner setup pharmacies | 27:922 | PASS | S + D | — |
| M74 — Not found redirect | 27:934 | PASS | S + D | — |
| M75 — Owner dashboard | 27:973 | PASS | S + D | — |
| M76 — Owner profile | 27:1010 | PASS | S + D | — |
| M77 — Owner pharmacies | 27:1042 | PASS | S + D | — |
| M78 — Owner chain | 27:1074 | PASS | S + D + T | Tip chain-error panel verbatim, clean. |
| M79 — Owner staff | 27:1106 | PASS | S + D | — |
| M80 — Owner locums | 27:1138 | PASS | S + D | — |
| M81 — Owner subscription seats | 27:1170 | PASS | S + D | F-11 (GM-16-W02 annotation, record only). |
| M82 — Owner onboarding | 27:1205 | PASS | S + D | — |
| M83 — Owner post-shift | 27:1217 | **FAIL** | L + R + D | **F-02** — preview empty copy is the web copy, not the mobile default (digest confirms the mobile default strings are absent). Locked-role block correct (F-06). |
| M84 — Owner More | 27:1264 | PASS | L + D | — |
| M85 — Organisation dashboard | 27:1534 | PASS | S + D | — |
| M86 — Organisation profile | 27:1566 | PASS | S + D | — |
| M87 — Organisation invite | 27:1600 | PASS | S + D | — |
| M88 — Organisation pharmacies | 27:1633 | PASS | S + D | — |
| M89 — Organisation billing | 27:1665 | PASS | S + D | F-11 (GM-16-W02 annotation, record only). |
| M90 — Organisation More | 27:1698 | PASS | S + D | — |
| M91 — Admin home | 27:1730 | PASS | S + D | — |
| M92 — Admin pharmacies | 27:1780 | PASS | S + D | — |
| M93 — Admin More | 27:1812 | PASS | S + D | — |
| M94 — Worker home | 27:1844 | PASS | L + D | — |
| M95 — Worker profile — pharmacist | 27:1892 | PASS | S + D | — |
| M96 — Worker profile — other staff | 27:1935 | PASS | S + D | — |
| M97 — Worker availability | 27:1980 | PASS | S + D + T | Tip duplicate-schedule callout verbatim, clean. |
| M98 — Worker publish availability | 27:2016 | PASS | S + D | Thin by design (talent board + pitch composer; board itself is M44). |
| M99 — Worker roster | 27:2048 | PASS | S + D | Same screen as M14 inside the shell — correct. |
| M100 — Worker interests | 27:2080 | PASS | S + D | Redirect notice by design (route redirects to M44). |
| M101 — Worker learning | 27:2112 | PASS | S + D | — |
| M102 — Worker More | 27:2144 | PASS | S + D | — |
| M103 — Explorer dashboard | 27:2176 | PASS | S + D | — |
| M104 — Explorer profile | 27:2221 | PASS | S + D | — |
| M105 — Explorer More | 27:2260 | PASS | S + D | — |
| M106 — Shifts board | 27:2292 | **FAIL** | L + R + D | **F-01** — Filters control is an outlined button; code renders a Pill (digest confirms no "Sort" string anywhere on the screen). #283 dialog + accept copy intact. |
| M107 — Calendar | 27:2344 | PASS | S + D | — |
| M108 — Chat | 27:2376 | PASS | S + D | — |
| M109 — Pharmacy hub | 27:2408 | PASS | S + D + T | Tip Hub error panel + Retry verbatim, clean. |
| M110 — Invoices | 27:2440 | PASS | S + D | #283 editor states intact per delta (file identical); no post-repair full screenshot viewed — see Not verified. |
| M111 — Pills (in-workspace) | 27:2476 | PASS | S + D | — |
| M112 — Ratings history | 55:1470 | PASS | L + D | Full gate (§3) — clean. All key strings verified verbatim live in the digest. F-08 (cosmetic 2px). |
| M113 — Timesheet detail | 56:1350 | PASS | L + D | Full gate (§3) — clean at viewed scale; top + mid crops viewed in the merged pass: "Back to timesheets", "Reviewed hours", "Daily attendance", correction-request textarea (0/2000) and "Send correction request" all legible, no overlap/clipping. All key strings verified verbatim live in the digest. |
| M114 — Other staff More | 57:1382 | PASS | L + D | Full gate (§3) — clean. All group headings + "Sign out" verified live in the digest. F-09 (notes). |
| M115 — Location attendance | 58:1401 | PASS | L + D | Full gate (§3) — clean. All key strings verified verbatim live in the digest. F-10 (note). |

**Counts: 56 PASS, 2 FAIL (M83, M106).**

## Findings list

### F-01 — Medium (NEW, gate ruling): M106 Filters control is the wrong component — outlined button where the code renders a Pill
- **Screen:** M106 (27:2292), `board-states — paged empty states + Filters` frame (63:3023).
- **Evidence (code, verified this pass):** local clone at `59685a8d` (the delta establishes no Expo change to this control in the `6c8cec4a → 567ff208` range — "already labelled at the old head"): `frontend_mobile/roles/shared/shifts/ShiftsBoard/index.tsx` L679–686 renders `<Pill label={activeFilterCount > 0 ? \`Filters · ${activeFilterCount}\` : 'Filters'} icon={<SlidersHorizontal />} selected={activeFilterCount > 0} onPress={() => setFiltersVisible(true)} />` inside a `chipRow`, next to a `Sort: …` Pill. The icon-button → outlined-button change is in the **web ≤1024px branch** only. Figma M106 instead shows an outlined Secondary button "Filters" (140×44).
- **Ruling:** the Pill is the faithful representation for this mobile (Expo) screen. **Fix: replace the outlined Secondary "Filters" button with a `Pill/Chip` instance** (label "Filters", selected state + "Filters · N" when filters are active), and add the adjacent `Sort: …` Pill the code renders in the same chipRow (currently absent from the Figma board header). The outlined button is not broken-looking, but it misrepresents the shipped Expo UI — a fidelity fail, not a taste call.
- **Live digest confirmation (03:34 UTC):** the only "Filters" strings on M106 are the outlined button's label and its caption ("Labelled outlined Filters button, min. height 44, in the board header. Opens the Filters sheet."); there is **no "Sort" string anywhere** on the screen, confirming the Sort Pill is also absent.
- **Not in this finding:** the 7 empty states, "Back to first page" (Secondary 200×44 — mobile code is `variant="outlined"`, correct), "Clear filters" / "Refresh" actions, and the chips row are all verbatim per the mobile code.

### F-02 — Medium (NEW, gate ruling): M83 preview empty copy is the web copy — the mobile code renders the ShiftList default
- **Screen:** M83 (27:1217), `step-Review — conditional` card (66:2969), `preview-empty` frame (66:2972).
- **Evidence (code, verified this pass):** at the tip, web `ShiftBoardPreview` passes `emptyState = { title: 'No shift preview available', description: 'Enter the shift details to review the job board card.' }`, but mobile `NativeShiftBoardPreview.tsx` passes **no** `emptyState` (verified: zero `emptyState` references in the file), so mobile falls through to the `ShiftList` default (`ShiftList.tsx` L88–94): title **'No shifts found'**, description **'No shifts match what you picked.'**, action **'Reset filters'**. Figma M83 shows the web copy.
- **Ruling:** the mirror must match the code at the locked head as it ships on mobile. **Fix: switch M83's preview-empty frame to "No shifts found" / "No shifts match what you picked."**, with the default Primary "Reset filters" action the mobile default carries (the current frame has no action button). The alternative — keep the web copy as the intended state and wire the code later — is a coordinator/product call, not a design-gate call; if the coordinator takes it, the screen should carry a note that the copy is aspirational, not shipped.
- **Live digest confirmation (03:34 UTC):** M83's 31 live strings contain "No shift preview available" / "Enter the shift details to review the job board card." and **neither** "No shifts found" **nor** "No shifts match what you picked." — the mobile default is absent from the screen, as built.
- **Not in this finding:** the locked-role block ("Role: Pharmacist" + hint, F-06) and the Review step card itself are correct.

### F-03 — Medium (NEW, component-level): ShellTabBar active-tab state is stuck on "Shifts" on every tabbed screen
- **Screens:** all 36 tabbed screens in this batch — M75–M81, M83–M84, M85–M93, M94–M105, M106–M111, M112, M114.
- **Evidence (screenshots viewed this pass):** M83, M84, M94, M106, M112, M114, M115 all render the tab bar with **"Shifts" highlighted** (violet pill + violet label) while showing other screens — M84 and M114 are More screens (active should be "More"), M94 is Worker home (active should be "Home"), M112 is Ratings history (no tab owns it; nothing should read active). The merged pass re-confirmed this independently on its own screenshots: M84, M94, M112 and M114 each show "Shifts" active. The builders always instantiated the tab-bar component's default variant and never set the active tab per screen (web `dashShell` has the same "Active bar stays on the library's 'Shifts' item" record).
- **Fix (for fixers):** one component-level fix — set the active tab per screen (component property or per-screen variant), so the highlight matches the screen the user is on. Do not fix screen by screen. Not counted as a per-screen FAIL: it is one shared component defect, same handling as the batch-A F4 precedent.

### F-04 — Low (KNOWN file-wide, scope verified): tab-bar centre label clipped under the hero circle
- **Scope in this batch: 36 screens** — every screen with a tab bar (same list as F-03). Confirmed visually on M83 ("Post shift" half-hidden), M84, M94 ("Roster" clipped), M106, M112, M114, M115 (repair screenshots viewed this pass). Centre label varies by tab set (owner "Post shift", worker "Roster", org "Pharmacies", explorer "Talent", M106–M111 "Chat") — the clip follows the hero circle, not the label.
- **Not re-flagged per screen** per the brief. Component-level fix on `Nav/ShellTabBar` (11:69), same as batch A F4.

### F-05 — Low (KNOWN file-wide, confirmed — not re-flagged per screen)
- **Mobile buttons 40px vs 44/48pt minima.** Library record (`state-library.json`): Button sizes 48/40/32 (Large/Medium/Small). Medium (40px) is below the iOS 44pt and Android 48dp minima. Every Medium button in the batch inherits this — component-level, one fix. TextFields are 48px and pass. The only free-standing buttons in this batch are single FILL Medium buttons (M63 ×2, M64, M65, M86) — no two-button card-row overflow exists here (see Cross-cutting checks).

### F-06 — Low (record): M83 locked-role example role "Pharmacist"
- The code template is `Role: {label}`; the screen shows `Role: Pharmacist` — the code default (`roleNeeded` initialises to `'PHARMACIST'`) and the first entry in the code `ROLES` list. The SPEC NOTE beside the screen records that this is the example role shown, and records the Explorer label ("New to pharmacy") verbatim. Acceptable; no change recommended. If the gate prefers the literal `Role: {label}` placeholder, that is a one-text change.

### F-07 — Low (record, pre-existing gap): M83 mobile preview header not drawn
- The mobile preview header "Candidate board preview" + subtitle ("How workers see this shift on the board, including hourly rates, dates, and money terms.") exists in `NativeShiftBoardPreview` but is not drawn on M83 (also the Review-step helper "This is how your shift appears on the job board. Go back to change anything." is not drawn on W30). Pre-existing gap, out of the tip's scope; note for a future pass, not a FAIL.

### F-08 — Low (cosmetic): M112 DataRow 2px short of the card inner width
- The Reviews DataRow is 324px vs the card's 326px inner width (FILL set twice, no effect — rework report). Invisible at render scale (screenshot viewed: row reads flush). Leave or fix with the next M112 touch; not a FAIL.

### F-09 — Low (notes, M114 — consistent with M84/M102 precedent)
- Group tones (violet/cyan/blue/magenta) are not visually encoded — group frames carry title + items text only, same as M84/M102. "Manage" items are capability-gated in code (`hidden: !canRoster` / `!canStaff`) but shown in the list, same as M102. The sign-out confirm dialog copy exists in code but is not depicted as a dialog state, same as M84/M102. All three are consistent with the established More-screen pattern; none is a defect. A future pass may want the dialog state drawn.

### F-10 — Low (note, M115 — documented deviation)
- The clock section is shown in its clock-in state only ("Clock in with location"); the code's alternate titles ("Clock out with location", "Confirm the existing request") and the confirm/cancel button pair live in the States card as copy, not as a second depicted state. Acceptable for a from-code mirror; a second depicted state is optional.

### F-11 — Info (record only): contradiction annotations on-canvas
- M81 and M89 carry the GM-16-W02 annotation ("Seats are changeable on mobile — … CONTRADICTION GM-16-W02: decided text said website-only; code ships seats on mobile. Built as code ships it."); M83 carries GM-10-OD-10 ("phone drafts shipped"); M106 carries the GM-11-Q02 note ("an open offer does NOT pause auto-escalation — do not show widening as paused."). These are build-record annotations, not product UI. Recorded only per the brief — no contradiction or P10 change.

### F-12 — Info (open product-copy item, NOT re-decided): M106 accept-dialog copy
- "Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift." — Figma is faithful to the code (verified present by the tip-update read-back; dialog visible in the M106 post-repair screenshot). The marketer's conditional-wording question (NOTES §1) is still open for Eslam; noted, not re-decided.

### O-01 — Observation (not a finding): SPEC NOTE yellow is annotation, not product UI
- The pale-yellow SPEC NOTE frames (`#FFF8E1` fill / `#D9A321` stroke, literal black 12px text) are the only non-variable-bound fills added by the tip passes (M78/M83/M97/M106/M109 notes + M7/M24 precedent). They are page-level annotations following the #283 precedent, readable, and the black-fill repair deliberately skipped them. Do not "fix" by rebinding.

### O-02 — Observation: M74 / M100 are redirect notices by design
- M74 (+not-found) shows the brand loader then redirects; M100 redirects to the talent board (M44). Both are drawn as redirect cards, matching the code. Not rendered screens, not defects.

## §3 — New screens M112–M115: full design gating

| Screen | Node | Size | Verdict | Gate notes |
|---|---|---|---|---|
| M112 — Ratings history | 55:1470 | 390×698 | PASS | Title "Rating history" + subtitle verbatim from `trustRewards.tsx` (`screen='ratings-history'`); Reviews card with one labelled DataRow ("Stars / 5 stars", "Rating comment · Date received", status "Received" muted = neutral tone per `statusTone.ts`, chevron); States card ("No ratings yet" / "Ratings appear after eligible pharmacy relationships submit feedback.", "Unable to load" / "Unable to load trust and rewards data." + Retry, "Loading…") — all verbatim. All fills/font sizes bound to the file's variables (repair report: 37 bound paints / 9 var IDs, zero non-`2:x`). Inter + Outfit throughout. Screenshot viewed: clean, no clip/overlap. F-08 only. |
| M113 — Timesheet detail | 56:1350 | 390×2620 | PASS | Worker view (`managerMode=false`): "Back to timesheets", "Timesheet detail", "Review worked and rostered hours", Reviewed hours / Daily attendance (Brisbane timezone note) / Approved leave / Checks and exceptions / Shift correction requests / Comments / "Submit reviewed hours" / States card — all per `TimesheetDetailScreen.tsx`, verbatim (key strings also confirmed live in the digest). Manager-only controls correctly omitted with an on-screen note. Tokens bound (92 paints / 12 var IDs). Screenshot viewed at full-screen downscale: structure clean, no overlap visible; top + mid crops viewed in the merged pass — all sections legible, no clipped text. |
| M114 — Other staff More | 57:1382 | 390×1273 | PASS | Groups rebuilt from `useWorkerShell('otherstaff')` in `MoreScreen` code order ("This week", "Find work", "Manage", "Money", "Community", "Explore", Recent activity, "Mobile tools", "Account"); tab-bar hero label "Roster" (worker shell tab 3, cf. M102) instead of the owner's "Post shift" — correct. Tokens bound (55 / 8). Screenshot viewed: clean. F-09 only. |
| M115 — Location attendance | 58:1401 | 390×2099 | PASS | "Location attendance", "Your choice" note, Confirmed booking (booking button + warnings), "Clock in with location" (Primary button, optional note field, "Open device settings", "Refresh attendance"), Attendance options, Attendance history, States card — all per `LocationAttendanceScreen.tsx`, verbatim. Warning texts in the warning tone, readable. Tokens bound (73 / 13). Screenshot viewed: clean, no clip/overlap. F-10 only. |

## Tip-changed screens — verification

| Screen | Tip change (delta §3–§4) | Check |
|---|---|---|
| M78 | D17 + fallback chain error copy (§3.2) | Panel `63:2998`, screenshot viewed — both callouts verbatim ("This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here." / "Could not update this chain pharmacy. Review the current links and try again."), error tone, no clip. Digest confirms both strings live. PASS. |
| M83 | Locked-role state (§3.1) + preview empty copy (§3.4) | Locked-role block `63:2963` ("Role: Pharmacist" / "To advertise a different role, create a new post.") renders correctly in the post-repair screenshot; card grew 913 → 1163, steps reflowed cleanly. Digest confirms the locked-role strings and the preview web copy live, and the mobile default strings absent. Preview copy FAILs on fidelity — see F-02. |
| M97 | Duplicate-schedule error (§3.7) | Callout `63:3004`, screenshot viewed — "This availability schedule is already saved." verbatim, error tone, no clip. Digest confirms the string live. PASS. |
| M106 | Paged empty states + Filters + pagination (§3.4) | Board-states frame `63:3023`: all 7 states verbatim per the mobile code (mobile action labels "Clear filters" / "Refresh"), "Back to first page" Secondary 200×44 (mobile code is outlined — correct), chips row correct. Digest confirms all 7 state titles + "Back to first page" / "Clear filters" / "Refresh" / "Filters" live. Mid-crop viewed in the merged pass: "Clear filters" / "Refresh" / "Back to first page" / "Urgent" + "Clear all" pills all render correctly. **Filters control FAILs — see F-01.** #283 items intact: accept-dialog copy present, terms-dialog frame `32:1314` present (tip-update read-back + M106 post-repair screenshot shows the "Review shift engagement terms" dialog; dialog close-up `pr283-recheck-m106-dialog.png` viewed — clean). |
| M109 | Hub fixed error + Retry (§3.3) | Panel `63:3006` + Retry `63:3010`, screenshot viewed — "Could not load the Hub. Please try again." verbatim, navy full-width Retry (324×48, clone of M7 Button/Primary), SPEC NOTE on the removed placeholder. Digest confirms both strings live. `HubPlaceholder` was never drawn — nothing to remove. PASS. |
| M30 / M110 | #283 screens — verify intact | M30 is batch A (out of this batch's scope). M110: delta says `FinanceInvoiceEditor.tsx` identical — no change in this range; repair rebound its 17 dead bindings (0 remaining). The #283 recheck close-up (`pr283-recheck-m110-frame.png`, pre-repair) shows the two error callouts + Retry buttons clean. PASS with the screenshot caveat in Not verified. |

No non-verbatim copy was spotted on any tip screen except F-02. No contradiction / P10 UI was touched (record only, per brief).

## Black-fill repair — rendering verified (live digest, 03:34 UTC)

- Repair rebound **886 dead bindings on M58–M111** (337 fills + 121 strokes + 428 texts); full-batch idempotent re-probe afterwards: **54/54 screens, 0 dead paints remaining** (`repair-black-fill-mobile-b.md`). M106 contributed +30 over the audit (tip-built board-states + terms-dialog texts); M109 +1; M83 −2 (one role-lock card had been rebuilt by later tip work — re-verified clean).
- **Live digest (this pass, all 58 screens): M58–M111 show 0 unbound-black fills, 0 unbound-black strokes and 0 unbound-black texts on every screen** — the repair is confirmed live, not just by the re-probe. M112–M115 show exactly **1 unbound-black fill + 1 unbound-black text each** — the documented header pattern (avatar ellipse + 🔔 bell text), not dead bindings: the bell is an emoji that renders gold regardless of fill and the avatar is the file's intentional black placeholder (audit §4 — leaving it literal black is acceptable; batch-B screens were rebound to `2:127 #06123a` per the coordinator's ruling, visually equivalent).
- **Live digest fonts (all 58 screens): only Inter Regular (493), Inter Semi Bold (117), Inter Medium (122) and Outfit SemiBold (219)** — Inter + Outfit only, no other family anywhere in the batch. Inter Medium appears only on tabbed screens (the tab-bar instance text).
- **Live digest hard-coded colours (all 58 screens): only `#ffffff`** (the white `spacer` frame inside `MobileHeader` — default white fill, not a dead binding, per the repair report) **plus M109's SPEC NOTE yellow `#fff8e1` / `#d9a321`** (annotation, O-01). No hard-coded brand colour, no old code colour, no violet anywhere in the batch's own paints.
- Spot checks (repair report): M58 pilot read-back resolves `bg/page #f7f9fc`, `bg/surface #ffffff`, `border/default #e5ecf7`, `text/primary #06123a`, `text/secondary #5e6b8d` — all correct.
- Post-repair full screenshots viewed in this review: M58, M62, M71, M83, M84, M94, M106, M112, M113, M114, M115 — all white/readable, navy titles, grey-blue body, no black fills. The two intentional literal-black items (header avatar ellipse, 🔔 bell text) are the pre-existing header pattern: the avatar is the file's intentional black placeholder (audit §4 — leaving it literal black is acceptable; batch-B screens were rebound to `2:127 #06123a` per the coordinator's ruling, visually equivalent) and the bell is an emoji that renders gold regardless of fill.
- M112–M115 were built already-bound (verify only, not rebound): 37/92/55/73 bound paints, zero non-`2:x` IDs.

## Cross-cutting checks (all 58 screens)

- **No batch-A F1 overflow in this batch.** Structural scan of all seven Wave-3 mobile build scripts (`w3-m54-m61.js`, `w3-m62-m66.js`, `w3-m67-m74.js`, `w3-m75-m84.js`, `w3-m85-m93.js`, `w3-m94-m102.js`, `w3-m103-m111.js`): **zero** two-button card rows exist in M58–M111. The only free-standing buttons are single FILL Medium buttons (M63 "Manage device PIN, Face ID or fingerprint" and "Allow notifications"; M64 "Scan another code"; M65 "Close camera"; M86 "Billing") — FILL, so the 160px fixed-width clip cannot occur. The long M63 label is FILL and fits the 326px card inner width by construction.
- **Layout / shell:** every screen 390 wide; header 56px + content (16px sides, 20px top, 16px gaps) + optional tab bar. Cards 358 wide, 16px padding, 16px radius, 10px gaps. H1 Outfit SemiBold 24/28, subtitle Inter 14/21 secondary, card title Outfit SemiBold 17/22, body Inter 13/19 secondary — consistent hierarchy across the batch, no screen breaks it. (Type ramp comes from `mobH1` / `mobCardTitle` / `mobBody` in `w3-dash.js` — one pattern, all screens.)
- **Set A navy applied** — navy primary buttons, navy tab-bar hero circle, navy titles (`text/primary #06123a`); no purple/magenta gradient look (0 gradient fills in any batch script; no purple fills — the only violet is the tab bar's flat selected-state tint, a library treatment).
- **Decided tokens only** — Wave-3 scripts use only `3:2/3:3/3:5/3:10/3:11/3:12/3:15` (now rebound to `2:119/2:120/2:127/2:128/2:129/2:132` by role); tip frames use `2:120/2:127/2:128/2:132/2:143–2:148` plus SPEC NOTE yellow (O-01). No literal brand colour, no old code colour (`#5222B8`, `#D600C8`, `#00BDD2`, `#008DDB`, `#06214A`) anywhere in the batch scripts. No hard-coded font sizes outside the token-bound type ramp.
- **Violet/400 text rule:** no body text sits on violet/400 anywhere in the batch — no violet variable is used by any Wave-3 mobile script or tip frame (verified by grep). M114's "(violet)" group tone is not visually encoded.
- **Fonts** — Inter (body) + Outfit (display) only, via the shared helpers; no other family in any batch script or tip frame. Outfit is SemiBold 600 throughout (same code-vs-guide note as the public review O-01: the brand guide says display 700, the code sets headings at 600, Figma follows the code).
- **Logo** — every screen carries the logo image (120×28, image hash `82530f301bc4592d410306c8f63ce291570353bd`, same asset as the public file) in `MobileHeader` via `mobShell`; M112–M115 clones kept it. Visible in all 11 screenshots viewed.
- **Library components** — every screen uses instances (header logo, tab bar where present, buttons/TextFields/radios where drawn). M106's board-states frame uses `Button/Primary`, `Button/Secondary`, `Pill/Chip` instances; M109's Retry is a `Button/Primary` clone.
- **Readability / contrast (computed from the resolved variable values):** text/primary `#06123a` on white **18.18:1**; text/secondary `#5e6b8d` on white **5.30:1** (5.02:1 on bg/page `#f7f9fc`); text/muted `#525d7a` on white **6.55:1**; white on navy `#021f4c` **16.12:1**; violet `#421cad` on white **10.49:1**. All pass WCAG AA (4.5:1) for body text. (Same resolved values as the mobile-A review; the repair binds SemiBold/Bold texts to primary and Regular texts to secondary, and the audit confirms no muted `3:12` text exists in any mobile Wave-3 script, so no text was mis-bound to the wrong role.)
- **Dynamic-structure honesty:** screens whose content is API data (M58–M62, M71, M79–M80, M85, M88, M92, M94, M112–M115, etc.) label rows as dynamic structure and invent no specimen data — correct per the build convention; real content density can't be judged until live data is captured.
- **Flow / navigation:** auth-adjacent screens M58–M74 correctly have no tab bar (parity / signed-out / setup screens); owner M75–M84, org M85–M90, admin M91–M93, worker M94–M102, explorer M103–M105, shared M106–M111, M112/M114 carry their role's tab set. No dead-end or trapped screen found; no modal without a close was built in this batch.
- **Route-label mismatches (NOTES §5, labelling only):** M89 billing query-param label; M6/M7-style short labels on M23–M26/M28–M36 are batch A. M21's state record (wrongly `/profile/ratings/history`) is corrected by the M112 rework — `state-wave3.json` still needs the record fix when next updated. None is a screen defect.
- **State-file staleness (record-keeping, not a screen defect):** `state-wave3.json` sizes are stale for the tip-changed screens (M78 now 390×615, M83 390×1163, M97 390×575, M106 390×2702, M109 390×617) and its `sourceFile` values are wrong for several screens (NOTES §5). Fix the records when the state file is next updated.

## Method note (for the parent / fixers)

- **Figma live reads were blocked for most of the review window.** Every `use_figma` call returned the Figma MCP Education-plan rate limit ("You've reached the Figma MCP tool call limit on the Education plan") — first attempt, a retry after a 150 s pause, and a background retry after a 300 s pause. Per the task instruction the limit was never hammered: each attempt was a single call, spaced minutes apart. The merged pass obtained two live reads before the cap closed (`get_metadata` M58, `get_design_context` M58 + M59 — Inter + Outfit only, all colours via `var(--ct-*)` with correct fallbacks, zero hard-coded paints) and a **single read-only digest call landed at 03:34 UTC after a 20-minute pause, covering all 58 screens live** (`/tmp/design_digest_b.js` → `full-pass/review-mob-b-digest.json`). The prepared inventory scripts are saved for a later pass: `full-pass/review-mob-b-shots/audit-b1-m58-m75.js` (attempted 3×, all limited), `audit-b2-m76-m95.js`, `audit-b3-m96-m115.js` (prepared, not attempted — superseded by the digest for this batch); node list `mob-b-nodes.tsv`. The previous dispatch of this exact review failed the same way (exec output-drain timeout, no report left behind) — this pass avoided that by writing all Figma output to files instead of stdout.
- **What the verdicts rest on instead:** (1) structural analysis of the seven Wave-3 mobile build scripts + `w3-dash.js` / `w3-helpers.js` (exact node construction — deterministic for layout, fonts, colours, overflow); (2) the black-fill repair verification (886 rebound, full-batch re-probe 0 dead); (3) 11 post-repair full screenshots viewed (M58, M62, M71, M83, M84, M94, M106, M112–M115) + 3 tip close-ups (M78, M97, M109) + 2 #283 recheck images (M106 dialog, M110 frame); (4) tip-builder read-backs in `tip-update-*.md`; (5) local-clone code reads for the two gate rulings (mobile `ShiftsBoard/index.tsx` Pill at `59685a8d` + delta's no-Expo-change-in-range; `ShiftList.tsx` default empty copy + `NativeShiftBoardPreview.tsx` passing no `emptyState`); (6) `state-wave3.json` entries. Nothing in this report invents a live observation.
- **Skills applied:** `impeccable` (critique/audit — Operate mode: precision and restraint, scanability, native expectations), `taste-skill` (one system, real product UI, no AI-looking output — its landing-page rules on gradients/violet are superseded here by the decided brand: Set A navy + logo violet #421CAD are the brief, and the brief wins), `brand-identity-skill` (decided tokens/fonts/logo only; measured contrast from the verified variable values).

## Not verified live (owed once the Figma rate limit clears)

1. **Per-screen live metadata inventory** (fonts, bindings, texts per screen) — ✅ **DONE by the live digest** (`review-mob-b-digest.json`, 03:34 UTC): all 58 screens, 0 unbound-black on M58–M111, fonts Inter + Outfit only, hard-coded colours white-spacer + SPEC NOTE yellow only, all tip copy verbatim (M78/M83/M97/M106/M109/M112–M115 strings checked). The `audit-b1/b2/b3` scripts are no longer needed for this batch.
2. **Fresh full screenshots for 47 of 58 screens** — only 11 have a viewed post-repair full screenshot. At minimum: M83 and M106 after the F-01/F-02 fixes, M110 (post-repair), and a PASS sample (M63, M75, M91, M95, M103).
3. **`get_variable_defs` re-read** — token *values* rest on the 2 Dec verified read-backs (`violet-scale.md`, `state-tokens-decided.json`); bound-variable *names* are established structurally, values were not re-read this pass.
4. **M113 line-by-line readability** — the top + mid crops were viewed in the merged pass (no clipped text, no overlap in the sections checked); the full 2,620px length was viewed at downscale only. A live inventory's text bounds would still be the complete check.
5. **Live-app verification** — all screens are from-code, not live renders (deploy limited); unchanged from the standing position in NOTES-for-review §3.

## For fixers (priority order)

1. **F-01 (M106):** swap the outlined "Filters" button for a `Pill/Chip` instance ("Filters" / "Filters · N", selected when active) and add the adjacent `Sort: …` Pill from the same code chipRow.
2. **F-02 (M83):** switch the preview-empty frame to the mobile default ("No shifts found" / "No shifts match what you picked." + Primary "Reset filters" action) — or take the coordinator's call to keep the web copy as aspirational and note it on-screen.
3. **F-03 (36 screens, component-level):** set the ShellTabBar active tab per screen (currently stuck on "Shifts").
4. **F-04 (36 screens, component-level):** fix the tab-bar centre label clipping under the hero circle (11:69).
5. **F-05 (file-wide, component-level):** raise Medium buttons from 40px toward 44/48pt (separate decision — touches the whole library, not just this batch).
6. **Record fixes (no Figma work):** `state-wave3.json` — M21 record back to `/shift-reviews`, stale sizes for M78/M83/M97/M106/M109, stale `sourceFile` values (NOTES §5).
