# Tip-2 copy update — Figma build report (head f74eaa08)

- **File:** "ChemistTasker — Dashboard + Mobile", fileKey `v27mvg0NQIkUEWwxCAz7jG`
  (dashboard page `23:2`, mobile page `26:2138`)
- **Source of truth:** `full-pass/delta-f74eaa08.md` §3.2, §3.5, §3.6, §4
  (branch `phase3/acceptance-20261202`, tip `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214`).
  Every string below was confirmed verbatim by reading the host file at the full
  SHA via the GitHub reviewed read tools — the local clone was NOT used.
- **Completed:** 2026-12-02 (AEST). Builder: subagent session
  `b9162627-9a24-4d30-aec0-18350e5d9d2d` (build only — no gates run; a fixer wave
  and senior frontend re-review follow).
- **Screens touched:** 5 (M14, M9, W12, M28, M19) + the published-roster sub-view
  (shown as a panel on M14 — it has no standalone Figma frame). Screen count
  unchanged: no top-level frame was added or removed by this pass.
- **Standards:** library components + variables only; no hard-coded colours or font
  sizes in product UI (new fills bound to `color/bg/surface` 2:120,
  `color/border/default` 2:132, `color/status/error-bg` 2:147 / `error-fg` 2:148,
  `color/status/success-bg` 2:143 / `success-fg` 2:144, text to `color/text/primary`
  2:127); no new tokens/variables; Inter body + Outfit display; Set A navy;
  violet/400 not used for text. All copy verbatim from code at `f74eaa08`.
  No contradiction or P10 UI. `state-wave3.json` and `locked-head.json` NOT edited,
  as instructed.

## How the copy was applied — same deviation as tip-1 (no in-place edits possible)

**None of the 5 screens carried the old strings as editable text.** Verified by a
full text dump of all 5 screens before building (`tip2-dump-mob.js`,
`tip2-dump-web.js`): no "Roster acknowledgement needed", no "Review and
acknowledge", no employment-terms row, no timesheet-detail error, and M19 does not
draw the "Published shifts" link at all (only the summary line "Published roster ·
Kiosk status · …"). So the tip-2 copy was applied the way the #283 update and the
tip-1 pass did it: **new local state panels / callouts per host screen**, appended
inside the existing auto-layout content (screens grew in height; nothing
pre-existing moved or was reworded). M14's button row was NOT touched (M14 is in
the two-button-overflow set — fixers handle that). The M14 "Review roster" and
"Mark this week as seen" buttons are clones of the M7 `Button/Primary` instance
(`26:2293`), relabelled — the same clone method tip-1 used for M109's Retry button.

## Per-screen changes

| Screen | Node(s) | What changed | Verification |
|---|---|---|---|
| M14 — My roster (26:2470) | Notice panel `98:1427`, button `98:1430` (clone of `Button/Primary` `26:2293`); sub-view panel `98:1432`, button `98:1437` | New "Roster ready to review" notice panel: title "Roster ready to review"; body "A published roster week at one of your pharmacies is ready. Marking it as seen is optional."; navy button "Review roster". New "Published shifts" sub-view panel (see placement below): subtext "Review your published pharmacy shifts. Marking a roster as seen is optional. It does not confirm or change your shifts."; green success callout "Your manager can now see that you’ve seen this roster."; navy button "Mark this week as seen"; yellow SPEC NOTE on the placement. Pre-existing button row untouched. | Read-back: all strings verbatim, Outfit 17 / Inter 14, panels 358×187 and 358×342, no overflow. Screen 390×420 → 390×981. Screenshot `tip2-shots/M14.png` viewed — clean, no black-on-black, buttons navy with white text. |
| M9 — Notifications (26:2327) | Panel `98:1441` | New "Employment terms need review" panel: full notice body with the conditional junior-rate sentence ("{name}'s employment terms at {pharmacy} end on {effective_to}. The junior Award rate is due for review on {review}. Review or renew the dated terms before rostering work beyond that date. Existing assignments and their agreed pay are retained."); yellow SPEC NOTE with the exact condition (ASSISTANT + frozen junior review date exactly one day after term end; 14 days before review vs 7 days before term end otherwise). | Read-back: full body + SPEC NOTE verbatim (full-text re-read), Outfit 17 / Inter 14, panel 358×356, no overflow. Screen 390×418 → 390×790. Screenshot `tip2-shots/M9.png` viewed — clean, no black-on-black. |
| W12 — Timesheets (24:455) | Panel `98:2993` (appended inside `detail-drawer` `24:496`, the parent of the "Timesheet detail" text `24:497`) | New "Timesheet detail — own history" panel: red error callout "That timesheet is not available in your own history."; check line "Attendance session has no clock-out event. Displayed time is capped at the scheduled finish until the missing punch is reviewed."; yellow SPEC NOTE (worker-mode scoping; cap sentence only when a linked scheduled finish exists). | Read-back: all strings verbatim, Outfit 20 / Inter 14, panel 1054×247 (FILL inside the drawer), no overflow. Screen 1440×875 → 1440×1134. Screenshot `tip2-shots/W12.png` viewed — clean, panel nested inside the "Timesheet detail" section, no black-on-black. |
| M28 — Timesheets (26:2990) | Panel `98:1446` | New "Timesheet detail — own history" panel: same error callout + cap sentence as W12; yellow SPEC NOTE (worker-mode scoping + worker-visible comments only). | Read-back: all strings verbatim (full-text re-read), Outfit 17 / Inter 14, panel 358×352, no overflow. Screen 390×600 → 390×968. Screenshot `tip2-shots/M28.png` viewed — clean, no black-on-black. |
| M19 — Attendance hub (26:2657) | SPEC NOTE `98:1453` | No copy changed: the stale "Published shifts" subtitle is not drawn on M19, and no verbatim replacement string exists in code. Yellow SPEC NOTE added flagging the stale subtitle (see outcome below). | Read-back: SPEC NOTE verbatim, Inter 12, 358×137, no overflow. Screen 390×681 → 390×834. Screenshot `tip2-shots/M19.png` viewed — clean, no black-on-black. |

### Code citations (all verified verbatim at f74eaa08)

- **M14 notice** — `frontend_mobile/features/parity/PublishedRosterNotice.tsx`
  L27–28: title "Roster ready to review"; body "A published roster week at one of
  your pharmacies is ready. Marking it as seen is optional."; button "Review
  roster" (accessibility label "Review published roster").
- **Published-roster sub-view** — `frontend_mobile/app/attendance/published-roster.tsx`:
  title "Published shifts"; subtext "Review your published pharmacy shifts.
  Marking a roster as seen is optional. It does not confirm or change your shifts."
  (L81); success "Your manager can now see that you’ve seen this roster." (L64);
  button "Mark this week as seen" (L100). **Placement:** no standalone Figma frame
  exists for this sub-view (confirmed in `state-wave3.json` — no entry — and in
  delta §4); it is shown as a state panel on **M14**, the screen that renders the
  notice and links to the sub-view (also reached from M19).
- **M9 junior-rate sentence** — `backend/workforce/employment_lifecycle.py:123`:
  `review_note = f'The junior Award rate is due for review on {review}. ' if review else ''`,
  inserted before "Review or renew…". Full body (L124–126): "{name}'s employment
  terms at {pharmacy} end on {effective_to}. {review_note}Review or renew the dated
  terms before rostering work beyond that date. Existing assignments and their agreed
  pay are retained." Catalogue title verified in `backend/notifications/alerts.py:65`:
  `'employment_terms_expiring': ('roster', False, 'Employment terms need review')`,
  and the kind is NOT in `EMAIL_ONLY_KINDS` (L97 — only
  `public_shift_availability_match`), so the notice is created in-app on M9.
  **Condition** (L59–71, L22/L21): shown only for an assistant (role `ASSISTANT`)
  whose frozen Award snapshot has `rate_scope == 'junior'` with a
  `next_rate_review_date` exactly one day after the inclusive term end; the
  reminder then fires 14 pharmacy-local days before the review
  (`JUNIOR_RATE_REVIEW_REMINDER_DAYS = 14`, L22) vs 7 days before term end
  (`REMINDER_DAYS = 7`, L21) otherwise. Recorded as a SPEC NOTE on M9 — the Figma
  screen cannot show both branches.
- **W12 + M28 own-history error** — `frontend_mobile/roles/shared/timesheets/TimesheetDetailScreen.tsx`
  L80 ("That timesheet is not available in your own history." thrown when the
  fetched timesheet belongs to another worker) and L88 (same string substituted
  for a 404 in worker mode); `frontend_web/src/features/workforce/TimesheetDetailDrawer.tsx`
  L170 and L185 (same two sites), error state L266 (renders the string as the
  error description in worker mode).
- **W12 + M28 missing-clock-out cap** — `backend/workforce/timesheet_data.py:270`:
  "Attendance session has no clock-out event. Displayed time is capped at the
  scheduled finish until the missing punch is reviewed." **Nuance:** the cap
  sentence is appended only when a linked scheduled finish exists (L265–270);
  otherwise the check reads "Attendance session has no clock-out event." only.
  Recorded as a SPEC NOTE on both screens. Display-only cap; no payment
  determination, no set-as-rostered (GM-08-Q11 stands).
- **M19 stale subtitle** — `frontend_mobile/features/parity/attendance.tsx:232`:
  the "Published shifts" link still reads subtitle "View this week's shifts and
  acknowledge your roster." while the destination now says marking as seen is
  optional. **Outcome: subtitle left unchanged + SPEC NOTE on M19.** The code has
  NO exact replacement string for that link (the destination subtext is a page
  subtext, not a link subtitle), so per the brief no wording was invented. The
  replacement wording needs a product-copy decision; fixers to confirm.

## Delta-567ff208.md corrections — APPENDED (verified)

A "Corrections (verified at f74eaa08)" note was appended to the end of
`full-pass/delta-567ff208.md` (body left as written, not rewritten silently):

- **(a) §3.7 W55 web copy was wrong.** Actual web copy at `f74eaa08`
  (`frontend_web/src/features/talent/PersonalCalendarBusyPanel.tsx:55`) is
  "…overlaps personal busy time. Review the affected work with the other party."
  "Your bookings remain confirmed." is the **mobile M12** copy. "Confirmed bookings
  stay confirmed." appears on W55 only in the intro line (L51), not the conflict
  alert. File byte-identical at both heads (sha256
  `bb05623bb4332f94e3e2291aabd5962f7b4925e8c3547661c53647c9c281224d` at `567ff208`
  and at `f74eaa08`). **Consequence for fixers:** the tip-1 Figma build drew the
  wrong combined wording ("…Your bookings remain confirmed. Review the affected
  work with the other party.") onto the W55 panel (`63:2953`); that panel needs the
  "Your bookings remain confirmed." sentence removed.
- **(b) Duplicate-schedule error path 404s as cited.** No bare
  `serializers/availability.py` exists at repo root (a read at `f74eaa08` resolves
  only to the real file). The file is **`backend/talent/serializers/availability.py`**,
  error at **line 123**: `raise serializers.ValidationError({'date': 'This availability schedule is already saved.'})`
  (verified present at `f74eaa08`).

## Verification summary

- **Read-back (`use_figma`, `tip2-verify-mob.js` / `tip2-verify-web.js` /
  `tip2-verify-fulltext.js`):** every new text node re-read after the build — all
  strings character-identical to code at `f74eaa08` (long texts re-read in full, not
  truncated), fonts/sizes as specified (web titles Outfit SemiBold 20/26, body
  Inter Regular 14/21; mobile titles Outfit SemiBold 17/22, body Inter Regular
  14/21, SPEC NOTEs Inter 12/17). Zero overflow in every panel (no child extends
  past its panel bounds). New screen heights: M14 420→981, M9 418→790, W12
  875→1134, M28 600→968, M19 681→834.
- **Screenshots:** all 5 screens screenshotted and viewed (`tip2-shots/M14.png`,
  `M9.png`, `W12.png`, `M28.png`, `M19.png`): every new panel/callout/button
  renders with verbatim copy, correct colours (navy buttons with white text, green
  success, red error, yellow SPEC NOTEs), no clipped text, no overlap, nothing
  black-on-black.
- **Visual notes from the shots (pre-existing, out of scope):** the tab bar's
  "Roster" label reads clipped at the bottom edge on the mobile shots (the known
  tab-bar clip defect — fixers handle it); on M28 the pre-existing "Recalculate"
  button and on M19 the pre-existing "Clock out" button show a cut bottom border.
  None of the new panels is affected.

## Rate limit

The Figma MCP Education-plan limit (200 calls/day, shared) was exhausted twice
during this pass: first on the W12 deep-structure call, then again during the
screenshot batch (after M14). Each time work paused 30 minutes and resumed; the
mobile + web builds and all read-backs completed. The screenshot retry itself was
interrupted by a runtime restart mid-way (its first call, M9, timed out after
180 s with no file written — read-only call, so no canvas effect was at risk);
after recovery the retry was re-run directly and all 4 remaining screenshots
downloaded and were viewed. No Figma edit was ever retried blind: both build
scripts are idempotent (skip if the tip node already exists) and both reported
zero skips on their single successful runs.

## Deviations / open questions

1. **No in-place edits were possible** (see "How the copy was applied" above):
   the old strings did not exist as drawn text on any of the 5 screens. The fixer
   wave / senior review should confirm the "new local state panel" treatment is
   the wanted representation for these copy-only changes.
2. **M19 subtitle left unchanged + SPEC NOTE** (see M19 outcome above) — no
   verbatim replacement string exists in code; do not invent wording.
3. **Published-roster sub-view has no standalone frame** — shown as a panel on
   M14 (its entry screen). If the gate wants a dedicated frame, that is a layout
   decision for the fixer wave, not a copy edit.
4. **W12 append parent resolved at runtime** in `tip2-build-web.js` (nearest
   ancestor of the "Timesheet detail" text `24:497` with VERTICAL layout and width
   ≥ 1000) — the recorded parent ID is in the build output / verification table.
5. **M9 body uses placeholders** (`{name}`, `{pharmacy}`, `{effective_to}`,
   `{review}`) following the tip-1 `{amount}` convention — no specimen data invented.
6. **Out of scope, not touched:** the two-button overflow on M14, tab-bar clip,
   annotation voice, W16/M15, W29/M36, P14, GM-06-Q07/P10 (record only — no UI
   changes for contradictions), and the W55 panel wording error noted above (flagged
   for fixers, not fixed here — it is outside this task's screen set).

## Build artefacts (in `~/workspace/chemisttasker-figma-build/full-pass/`)

- Build scripts: `tip2-build-mob.js` (M14 notice + sub-view, M9, M28, M19),
  `tip2-build-web.js` (W12).
- Inspection/verification: `tip2-dump-mob.js`, `tip2-dump-web.js`, `tip2-struct-mob.js`,
  `tip2-struct-web.js`, `tip2-struct-w12.js`, `tip2-verify-mob.js`,
  `tip2-verify-web.js`, `tip2-verify-fulltext.js`.
- Screenshots: `tip2-shots/` (`M14.png`, `M9.png`, `W12.png`, `M28.png`, `M19.png`).
  (Note: `tip2-shots/M15-tip2.png` and `W16-tip2.png` in the same folder are a
  parallel builder's tip-2 work, not this pass's.)
- Screenshot scripts: `tip2-shots.py`, `tip2-shots-retry.py`.
- This report: `tip2-update-copy.md`.
