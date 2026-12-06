# Tip-3 update — mobile (ae7c5175 → 8f25af2c): M83, M106, M77, M97 + M9 confirmation

- **Heads:** `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` → `8f25af2c1da8235ac077b53dbc6b11c5419272f6` (branch `phase3/acceptance-20261202`, PR #283).
- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), mobile page `03 — Mobile screens` (26:2138), account `asy019@mhs.uwks.ac.id`.
- **Scope:** ONLY the mobile items in this brief (delta-ae7c5175.md §3.1/§3.3/§3.4/§3.6/§3.7 + delta-8f25af2c.md §3.1/§3.2/§3.4). Web screens and the Public file untouched. Library untouched (the Mobile A fixer follow-up owns the ShellTabBar work running in parallel — no library node was edited here). No code changed (read-only GitHub reads). No contradiction or P10 UI. `state-wave3.json` / `locked-head.json` NOT edited.
- **Code verification:** every string below was read at `8f25af2c` via GitHub `get_file_contents` (reviewed read tool) before drawing — the local clone was NOT used. Helper: `full-pass/tip3-gh.py`.
- **Completed:** 2026-12-02 (AEST). Builder: subagent session `b247f4e7-337e-4853-80df-184c43c7d61e` (build only — senior frontend re-review follows).
- **Screens touched:** 4 (M83, M106, M77, M97) + M9 confirmed no-change. Screen count unchanged: no top-level frame added or removed.

## How the copy was applied — tip-1/tip-2 convention

Verified by full text dumps before building (`tip3-dump2.js`, `tip3-dump3.js`): the old strings are NOT drawn on M83, M77 or M97, so the new copy was applied as **new local state panels/callouts appended inside the existing auto-layout content**; nothing pre-existing moved or was reworded. Two exceptions, both deliberate:

- **M106 empty state:** the old description WAS drawn (`63:3059` "New shifts show here as pharmacies post them."), so it was **edited in place** to the new copy — the correct representation of a copy change, not an appended panel.
- **M106 Pay summary:** inserted **inside** the existing terms dialog (`32:1314`, VERTICAL auto-layout), before the actions row — not as a standalone panel — because the dialog is the component that gains the section in code.

M83 and M106 were built ON TOP of the fixer-wave state (M83 mobile-default preview copy, M106 Filters + Sort pills, drawer, empty-state resize) — none of that was rebuilt or reworded. The Filters pill has NO Sliders icon (accepted omission — no glyph in the library); none was added.

## Per-screen build table

| Screen | Node(s) | Change | Code citations (all at 8f25af2c) | Verification |
|---|---|---|---|---|
| M83 — Owner post-shift (27:1217) | Panel `134:1832` "named shift patterns (tip 8f25af2c)" | New "My shift patterns" panel: form buttons "My shift patterns" / "Save as a shift pattern"; dialog titles "My shift patterns" / "Save as a shift pattern" / "Start a new draft?" / "Rename shift pattern" / "Delete shift pattern?"; row buttons "Use pattern" / "Rename" / "Delete"; actions "Close" / "Cancel" / "Reload" / "Delete pattern" / "Start new draft" / "Save pattern"; save explanation, empty state, apply/delete confirms, notices ("Shift pattern saved privately." / "Shift pattern renamed." / "Shift pattern deleted."), 8 error strings (red callout) | `PostingPatterns.tsx:116–156` (+ :45–56, :86–97 errors/notices) | Read-back: all strings verbatim in full; panel 358×997. Screenshot `tip3-shots/M83.png` viewed (panels render at the foot of the screen). |
| M83 | Panel `134:1846` "review automatic widening + new draft (tip 8f25af2c)", buttons `134:1851` / `134:1859` / `134:1864` (clones of Button/Primary `26:2293`) | "Review automatic widening" + "Starts with: {audience}", "These times are for this new draft only. Times are shown in UTC.", per-tier "{audience}: {date time} UTC", button "Confirm widening times" (→ "Widening times confirmed" once approved); "New draft from {name}" + "Add new dates and review pay, audience and fees. This does not change any saved draft." + "Saved time hints only: {startTime}–{endTime}"; alert "Start a blank draft?" / "This clears the pattern from this form. Saved shifts and drafts will not change." + "Start blank" (actions "Keep editing" / "Start blank"); "There is no later audience to widen to from this selection." + "Don't widen"; purchase-panel line "New posting purchases are not enabled." (tail + saved-purchases list hidden in copy flow) | `PostShiftScreen.tsx:1979, :1989, :2088–2096`; `PostShiftVisibilityStep.tsx:222–223`; `PostingPurchasePanel.tsx:43, :82` | Read-back: all strings verbatim in full; panel 358×893. Close-up screenshot `tip3-shots/M83-widening.png` viewed — navy buttons with white text, no clipping, no black-on-black. |
| M106 — Shifts board (27:2292) | Text `63:3059` edited in place | Empty-state description → "Set your availability and turn on notifications to hear about new shifts." (genuine empty board only, title "No open shifts right now" unchanged) | `ShiftsBoard/index.tsx:618–620` | Read-back: full string verbatim. |
| M106 | Panel `134:1867` "explorer — Browse all public shifts (tip 8f25af2c)" | Explorer-only link card: title "Browse all public shifts", detail "See other roles. You can apply for New to Pharmacy shifts." + SPEC NOTE (Explorer only, reuses rosterLink/rosterTitle/rosterDetail styles, → existing route /shifts/public-board; no new screen/route) | `ShiftsScreen.tsx:92–107` | Read-back: all strings verbatim in full; panel 358×221. Close-up screenshot NOT taken — Figma MCP rate limit hit on the 4th node-shot call (see Rate limit); verified by read-back only. |
| M106 | Panel `134:1872` "role eligibility — board cards (tip 8f25af2c)" | Ineligibility note "You can view this shift, but your account isn't eligible for this role." + Apply disabled (except Offers/Confirm mode) / slot selection disabled / counter-offer hidden; counter-offer reason "You can review the offer, but your account can't send a new counter offer for this role." (shown in Offers mode; same guard on public view + pharmacist detail) | `publicApplicationEligibility.ts:3–4`; `ShiftList.tsx:157, :163, :284`; `PublicShiftsView.tsx:305–309, :364–371`; `[id].tsx:242–251` | Read-back: verbatim in full; panel 358×492. Close-up `tip3-shots/M106-eligibility.png` viewed — clean. |
| M106 | Panel `134:1882` "anonymous board sheet — explorer hints (tip 8f25af2c)", button `134:1887` | Sheet title "View shift"; hints "You can apply for shifts marked New to Pharmacy." / "Refresh the board to check if you can apply."; outlined "Refresh shifts" button (unknown-eligibility case only) | `AnonymousShiftBoardScreen.tsx:47–48, :206, :290–295` | Read-back: verbatim in full; panel 358×425. |
| M106 | Panel `134:1891` "shared shift landing — eligibility notice (tip 8f25af2c)" | Action body replaced by the role reason when signed-in + PLATFORM + ineligible: "You can view this shift, but your account isn't eligible for this role." | `SharedShiftLandingScreen.tsx:170–171, :206` | Read-back: verbatim in full; panel 358×226. |
| M106 | Panel `134:1896` "confirmed shifts — error states (tip 8f25af2c)" | Error state title "Could not load confirmed shifts" + "Try again to check your confirmed shifts."; refresh notice "Could not refresh your confirmed shifts." (failed refresh keeps displayed bookings) | `WorkerConfirmedShiftsView.tsx:38, :64–65` | Read-back: verbatim in full; panel 358×236. |
| M106 | Panel `134:1902` "pay summary (tip 8f25af2c)" inside dialog `32:1314` (dialog 358×226 → 358×710, inserted before actions row `32:1318`) | "Pay summary" section: "No shift total: this vacancy has no scheduled shift." / "Estimated scheduled base pay (AUD): $X" / "Estimated scheduled base pay is unavailable."; "GST: Not applicable" / "GST: Not confirmed"; "Super: {n}% advertised" / "Super: Amount not confirmed"; footnote "Uses the quoted rates and scheduled time less unpaid breaks. It does not calculate GST, super or final pay." + SPEC NOTE (heading "Offer #{id} · Pay summary" when several offers shown; mobile renders only when terms preview is fresh — isFresh; estimate is read-only, not terms/payroll/invoice). The M106 accept-dialog copy from #283 is UNCHANGED — not touched. | `ShiftEngagementTermsDialog.tsx:193–203` (fresh-terms only, `:188`) | Read-back: verbatim in full; panel 324×472. Close-up `tip3-shots/M106-terms-dialog.png` viewed — Pay summary sits between the overlap warning and Cancel / Accept offer, no clipping, no black-on-black. |
| M77 — Owner pharmacies (27:1042) | Panel `134:1912` "invite-link expiry error (tip 8f25af2c)" | "Custom days" error "Enter a whole number of at least 1 day." (red callout) in the "Invite link for favourite locums" / "Invite link for staff" dialogs | `LocumManager.tsx:411`, `StaffManager.tsx:501` (mobile) | Read-back: verbatim; panel 358×205. Screenshot `tip3-shots/M77.png` viewed — clean. |
| M97 — Worker availability (27:1980) | Panel `134:1917` "notify toggle — matching alerts (tip 8f25af2c)" | Toggle label "Notify me when new public shifts match my availability" + description "Turn this on before you save a time slot to hear about matching public shifts." + SPEC NOTE recording the replaced old description (same string as W55) | `SetAvailabilityScreen.tsx:1081–1085` | Read-back: verbatim in full; panel 358×243. Screenshot `tip3-shots/M97.png` viewed — clean. |
| M9 — Notifications (26:2327) | — no change — | **CONFIRMED: no wording change needed.** The kiosk push/in-app bodies are now "Check your email for your kiosk pairing code." / "Check your email for your kiosk PIN verification code." (`credentials.py:413, :990`), and the withdrawal notice lists only the affected dates with the wording template unchanged — but M9 draws no such body: its inbox (`26:2356`) renders only "Notifications are loaded on every focus…" and "Notification rows are API data — shown as labelled dynamic structure, no invented notifications." No kiosk/withdrawal body is drawn on the screen, so there is nothing to reword. | `backend/attendance/credentials.py:413, :990`; `backend/shifts/post_lifecycle_alerts.py` (§3.8, delta-ae7c5175) | Verified by dump3 read of the M9 inbox subtree; screen size unchanged 390×948. |

## Screen-size changes

| Screen | Before | After | Delta |
|---|---|---|---|
| M83 | 390×1351 | 390×3273 | +1922 (two panels: 997 + 893 + gaps) |
| M106 | 390×3968 | 390×6151 | +2183 (six panels + Pay summary 484 inside the dialog + empty-state text growth) |
| M77 | 390×313 | 390×534 | +221 |
| M97 | 390×481 | 390×740 | +259 |
| M9 | 390×948 | 390×948 | 0 — untouched |

No overflow: the verify script checked every top-level child against its screen bounds — 0 children extend past any screen. No pre-existing node was moved or reworded except the M106 empty-state text `63:3059` (see above). Tab bars were not touched (Mobile A fixer domain); the M106/M83 tab-bar geometry seen in the shots is as the fixer left it.

## Tokens / components used

- Library `Button/Primary` clones (`26:2293`, same method as tip-2) for "Confirm widening times", "Start blank", "Don't widen", "Refresh shifts".
- Variables bound **by name** via `getVariableByIdAsync` on the Dashboard file's own 2:x collections — surface (2:120), border (2:132), text-primary (2:127), error-bg (2:147) / error-fg (2:148), success-bg (2:143) / success-fg (2:144), warning-bg (2:145, used for the amber "info" callouts — same tone as the existing overlap warning). No Public-file 3:x IDs used. No hard-coded colours in product UI (SPEC NOTEs use the tip-2 yellow fill/stroke, as before).
- Fonts: Outfit SemiBold 17 (panel titles), Inter Regular 14 / Semi Bold (buttons). All new layers are editable (frames + text + component instances); no flattened screenshots.
- Placeholders `{name}`, `{audience}`, `{startTime}`, `{endTime}`, `{n}`, `$X` follow the tip-1/tip-2 convention — no specimen data invented (the `$X` / `{n}%` rows are the two alternative renderings from the same code lines, not invented values).

## Verification evidence

- **Read-back (`tip3-verify.js`) after building:** every new text node re-read in full (not truncated) — all strings character-identical to code at `8f25af2c`; the M106 empty-state text re-read verbatim; dialog `32:1314` re-read as VERTICAL with children in order title → overlap-warning → pay summary (`134:1902`) → actions; 0 overflow on all 5 screens.
- **Screenshots viewed:** `tip3-shots/M83.png`, `M106.png` (full screens — M106 at 6151 high is heavily downscaled, structure only), `M77.png`, `M97.png`, plus close-ups `tip3-shots/M83-widening.png`, `M106-terms-dialog.png`, `M106-eligibility.png`. All viewed panels render with verbatim copy, correct colours (navy buttons with white text, red error callouts, amber info callouts, yellow SPEC NOTEs), no clipped text, no overlap, nothing black-on-black.
- **Not visually verified at close-up:** the M106 explorer card panel (`134:1867`) — its node screenshot failed on the rate limit (below); it is verified by full-text read-back only and uses the same panel helper as the three close-up-verified panels.

## Rate limit

The Figma MCP Education-plan limit (200 calls/day, shared) was hit twice during this task: first on the dump3 read, then again during the node-screenshot batch (after 3 of 4). Per the brief, work paused 30 minutes after the first hit and retried ONCE — the dump3 retry succeeded. The second hit was not retried (no further retries after the one allowed); the only casualty is the explorer-card close-up screenshot. No Figma edit was ever retried blind: the build script is idempotent (skips if a tip panel already exists) and reported zero skips on its single successful run.

## Deviations / things to know

1. **M106 empty state edited in place** rather than appended as a panel, because the old string IS drawn on the screen (see "How the copy was applied"). If the gate prefers the append-only convention everywhere, this is the one place that differs — but an appended panel would have duplicated a drawn string.
2. **Pay summary rows shown as alternatives:** the code renders one of three total lines, one of two GST lines and one of two Super lines depending on the estimate; the panel lists each alternative on its own line (as the web W35/W36 build does) rather than picking one specimen value.
3. **"info" callouts render amber** (warning-bg 2:145) — the same tone as the existing overlap warning in the terms dialog. They are notices, not errors; if the gate wants a distinct info tone, that is a token decision, not a copy fix.
4. **M83 panels are long** (997 + 893) because the pattern feature carries 5 dialog titles, 6 action labels, 8 error strings and 3 notices verbatim. The screen is now 3273 high; M106 is 6151 high. Both follow the established append-inside-content convention — the page was NOT re-laid out.
5. **Out of scope, not touched:** M14, M36 (republish — byte-identical), M28, M15, M30, M110, M9 (see confirmation above), the ShellTabBar library component, contradictions/P10, and the M106 accept-dialog copy (verified unchanged in the detail frame `32:1323`).

## Build artefacts (in `~/workspace/chemisttasker-figma-build/full-pass/`)

- Build script: `tip3-build-mob.js` (idempotent).
- Inspection/verification: `tip3-dump.js`, `tip3-dump2.js`, `tip3-dump3.js`, `tip3-verify.js`, `tip3-gh.py` (GitHub read helper).
- Screenshots: `tip3-shots/` (`M83.png`, `M106.png`, `M77.png`, `M97.png`, `M83-widening.png`, `M106-terms-dialog.png`, `M106-eligibility.png`; node-shot script `tip3-shots-nodes.py`, full-shot script `tip3-shots.py`).
- This report: `tip3-update-mobile.md`.
