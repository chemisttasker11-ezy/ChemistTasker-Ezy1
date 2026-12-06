# Tip-3 update — WEB screens (head 8f25af2c) — Figma build report

- **File:** "ChemistTasker — Dashboard + Mobile", fileKey `v27mvg0NQIkUEWwxCAz7jG`
  (dashboard page `23:2`)
- **Source of truth:** `full-pass/delta-ae7c5175.md` (§3.1 W30, §3.2–3.4 W35/W36, §3.5 W39,
  §3.6 W6, §3.7 W27) + `full-pass/delta-8f25af2c.md` (W55 notify-toggle, W20 kiosk
  overhaul), branch `phase3/acceptance-20261202`, tip `8f25af2c1da8235ac077b53dbc6b11c5419272f6`
  (PR #283). Every string below was confirmed verbatim against the host file at the full SHA
  via GitHub reviewed read tools — the local clone was NOT used for contents (repo identity
  only). The ae7c5175 strings were confirmed byte-identical at 8f25af2c per the deltas; the
  8f25af2c-only files (SetAvailabilityPage, KioskPage, KioskActivationView) were re-read
  directly at `8f25af2c` via `github call-read-tool get_file_contents`.
- **Status: COMPLETE — built + verified by read-back and viewed screenshots.**
- **Screens in scope:** W30, W35, W36, W39, W6, W27, W55, W20 (dashboard page only).
  No other screen's nodes touched; no mobile screens; no Public file; no library edits; no
  code changed; `state-wave3.json` / `locked-head.json` NOT edited, as instructed.
  Screen count unchanged (226: no top-level frame added or removed).
- **Builder:** subagent session `af8c8d1e-9ff3-45f2-bbd8-dec8ac2bd4b4`.

## 1. Code verification (every string confirmed verbatim at 8f25af2c)

### W30 — Post Shift
`PostingPatterns.tsx`, `PostShiftForm.tsx`, `PostShiftPage.tsx`, `PostShiftDetailsStep.tsx`,
`PostShiftVisibilityStep.tsx`, `PostingPurchasePanel.tsx`, `PrivatePostingDrafts.tsx`.
Dialog titles "My shift patterns" / "Save as a shift pattern" / "Rename shift pattern" /
"Delete shift pattern" (`:103–104`); buttons "My shift patterns" / "Save as a shift
pattern" (`:107–108`); row actions "Use in a new draft (new tab)" / "Rename" / "Delete"
(`:129`); empty state "No shift patterns yet. Save one from Review when creating a new
shift." (`:121`); footer "A new draft still needs new dates and a review of pay, audience,
widening and any fees." (`:143`); save explanation (`:137`); delete confirm "Delete
“{name}”? This does not change any draft, posted shift or payment." (`:141`); notices
"Shift pattern saved." / "Shift pattern renamed." / "Shift pattern deleted." (`:86, :91,
:97`); errors "You already have a pattern with this name at this pharmacy." / "Check the
pattern name, Pay and Who sees it settings before saving. No pattern was changed." /
"Could not load shift patterns. Try again." / "This pattern changed or is no longer
available. Reload the list before trying again." / "Could not confirm the change. Reload
the list to check before trying again." / "Enter a name of 1 to 80 characters." / "Reload
My shift patterns to check the previous change." (`:39, :41, :44, :46, :49, :78, :110`).
Seed alerts: invalid-seed warnings "This shift pattern cannot be used in the selected
pharmacy." / "This shift cannot be copied in the selected pharmacy." + " No existing post
or draft was changed." (`PostShiftPage.tsx:46–47`); loading "Opening this shift pattern…"
/ "Checking whether this completed shift can be copied…" (`PostShiftForm.tsx:1078`);
success "Shift pattern opened in a new draft." / "Job details copied into a new draft." +
" Add new dates and review pay, audience and fees before posting." (`:1087`); prior-clock
info "Previous clock windows: {startTime}–{endTime}, … No dates or times were scheduled.
Choose new dates and review their actual times." (`:930`); seed errors (`:652–653, :658`
and blocked-state strings, incl. "This browser cannot safely open a new copy." / "The
selected pharmacy is not available for this new draft." / "Review the existing posting
purchase or unresolved draft before opening another draft. Nothing has been changed." /
"…before copying another shift. Nothing has been changed." / "Could not safely check for
earlier posting recovery. No draft was changed." / "Review the earlier posting before
submitting this new copy."); blocked buttons "Retry check" / "Review earlier posting" /
"Start a blank shift"; confirm "Leave this new draft to review the earlier posting?
Unsaved edits will not be kept." Review block (`:1130–1141`): heading "Automatic
widening"; "Starts with {audience} when you post. The times below use a {n}-hour interval
calculated when you opened this review. Times are shown in your local time:"; per-tier row
"{audience}: {ddd D MMM, h:mm A}"; checkbox "I reviewed these automatic widening
audiences and times."; review problems "Choose who sees this shift first." / "Choose a
current organisation region." / "Review the new dates and automatic widening times before
posting." / "The automatic times have expired. Check the updated times before continuing."
/ "Confirm the widening audiences and times in Review before continuing." (`:538, :540,
:563, :567, :570`); widening issues "Choose a current starting audience with another
group to open to, or turn automatic widening off." / "Choose a current organisation region
before automatic widening, or turn it off." / "Automatic widening cannot open to the
public until the current proprietor is verified. Turn it off or complete verification."
(`namedPatterns.ts`); pattern notices "A saved rate is below the current locum pharmacist
minimum. Update it in Pay before posting." / "The saved starting audience is not currently
available. Choose who sees this shift first." / "The saved organisation region is no
longer available." / "Automatic widening was not restored. {issue}" (`:689, :706, :708,
:718`). "Casual" toggle (`PostShiftDetailsStep.tsx:124–125`); "Calculated during Review"
(`PostShiftVisibilityStep.tsx:176`); disabled-purchases line "New posting purchases are
not enabled." (`PostingPurchasePanel.tsx:55`); draft 409 error "This copy changed
elsewhere. Your current edits are still visible. Open a fresh copy from Shift History
before saving again." (`PrivatePostingDrafts.tsx:39`).

### W35 / W36 — Shift Centre
`DatedWorkerOffers.tsx` (new file), `PublicShiftsPage.tsx`, `CommunityShiftsPage.tsx`,
`ShiftEngagementTermsDialog.tsx`, `ShiftsBoard/index.tsx`. Section heading "Offers for
specific dates" (`:21`); row: pharmacy name, role label, date "Sat, 6 Dec 2026, 09:00 to
17:00" (en-AU format from `recurringWorkerOffers.ts` `formatWorkerOfferOccurrence`, with
" (ends next day)" when end < start), rate "$X / hour" when visible, buttons "Confirm
offer" / "Decline offer" (`:37, :39`); unavailable fallback "The offered date or time is
unavailable. Refresh Offers before responding." (`:30`); decline dialog title "Decline
this offer?" (`:46`), body "This declines only the offer for {date}." (`:48`), buttons
"Cancel" / "Decline offer" (`:51, :56`). Stale-offer errors: "The offered date, time or
rate changed. Refresh Offers and check the new details before confirming." / "The shift
terms changed. Reopen this offer and review the updated details." / "This offer is no
longer available. Refresh Offers." / "The offered date, time or rate changed. Refresh
Offers and check the new details before declining." (`PublicShiftsPage.tsx:502, :508,
:551, :565, :575`; `CommunityShiftsPage.tsx:493, :499, :542, :556, :566`).
Started-date refusals: "The selected shift date has already started." / "A selected shift
date has already started. Review the dates and times." (backend `assignment.py` /
`counter_offers.py`). Pay summary (`ShiftEngagementTermsDialog.tsx:162–172`): heading
"Pay summary" (or "Offer #{id} · Pay summary" when several offers are shown); "No shift
total: this vacancy has no scheduled shift." / "Estimated scheduled base pay (AUD): $X" /
"Estimated scheduled base pay is unavailable."; "GST: Not applicable" / "GST: Not
confirmed"; "Super: {n}% advertised" / "Super: Amount not confirmed"; footnote "Uses the
quoted rates and scheduled time less unpaid breaks. It does not calculate GST, super or
final pay." Empty-state description "Set your availability and turn on notifications to
hear about new shifts." (`ShiftsBoard/index.tsx:585`, was "New shifts show here as
pharmacies post them.").

### W39 — History shifts
`OwnerAssignedShiftBoard.tsx:314`, `HistoryShiftsPage.tsx`. Button "Copy to new draft"
(size small, min. height 44), gated on history mode + `can_copy_for_new_post` +
MANAGE_ROSTER, opens Post Shift with `?copy_from={id}&copy_pharmacy_id={id}`.

### W6 — Attendance reviews
`ManagerAttendanceReviewPage.tsx`. Refresh failure "We couldn't refresh attendance for
this pharmacy. Try again." (`:219`, was "Failed to load pending attendance reviews.");
correction success "Clock time corrected. The original record is unchanged." (`:324`, was
"Manual correction appended to audit history."); session-changed state — title "Your
session changed", description "Reload to check attendance approvals.", action "Reload"
(`:350–351`); pharmacy select disabled while approving/rejecting/submitting a correction.

### W27 — Owner pharmacies
`LocumManager.tsx:429`, `StaffManager.tsx:334`, `teamUi.tsx`. Invite-link "Custom days"
error "Enter a whole number of at least 1 day."

### W55 — Set availability
`SetAvailabilityPage.tsx:454` (re-read directly at `8f25af2c` via GitHub). Notify-toggle
description "Turn this on before you save a time slot to hear about matching public
shifts." (was "By checking this box, you will get an instant notification when a public
shift matches any availability dates and times you add."). Conflict lines untouched.

### W20 — Kiosk
`KioskPage.tsx:398, :411–423`, `KioskActivationView.tsx:224, :230, :273, :338` (re-read
directly at `8f25af2c` via GitHub). Missing-Pharmacy-ID error "Enter your Pharmacy ID to
request a pairing code." (`:398`, was "Please enter your Pharmacy ID to dispatch the code
to the owner's mobile app."). Six feedback lines (`:411–423`): warning "We couldn't send
the email. You can still use the pairing code shown here." / "We couldn't send the email.
Request a new pairing code."; info "Check your registered email for the pairing code, or
use the code shown here." / "Check your registered email for the pairing code." / "Your
pairing code is ready. Use the code shown here." / "Check the signed-in dashboard or
mobile app for the pairing code." Heading "How to get your pairing code:" (`:224`, was
"How to receive the pairing code:"); step 2 "Request a code for this pharmacy and check
your registered email." (`:230`, was "Generate the 6-digit pairing code for this
pharmacy."); button "Request pairing code" (`:273`, was "Send Code Notification to Owner
Phone"); back link "Back to pairing code" (`:338`, was "← Switch back to 6-Digit Mobile
Pairing Code"). Alert severity success → info/warning (`KioskActivationView.tsx:122–125`);
old success line "Pairing code notification sent to owner's mobile device!" is gone.

## 2. Per-screen build table

| Screen | Change | New / changed nodes | Code citations | Verification |
|---|---|---|---|---|
| W30 — Post shift (`25:761`) | New panel "My shift patterns — named patterns + copy-from-history (tip 8f25af2c)" `134:3567`, appended to content `25:785` after the Review step. Sub-panels: dialog (titles, row actions, empty state, footer, save explanation, delete confirm, 3 notices, 7 errors); seed alerts (invalid-seed warnings + "Start a blank shift", loading lines, success lines, previous-clock-windows info, 9 seed errors, 3 blocked buttons, leave-draft confirm); "Automatic widening" review block (heading, interval text, per-tier row format, checkbox "I reviewed these automatic widening audiences and times.", 5 review problems, 3 widening issues, 4 pattern notices); Details/Visibility/Purchases/Drafts (Locum/Casual toggle row, "Calculated during Review", disabled-purchases line, draft 409 error). Nothing pre-existing moved or reworded. | `134:3567` (+82 text nodes) | §1 W30 | Read-back: all 60 expected strings present verbatim (3 only as substrings of combined title/row lines — verified by substring check). Screenshot viewed. |
| W35 — Public shifts (`26:840`) | (a) In-place edit `63:3118`: "New shifts show here as pharmacies post them." → "Set your availability and turn on notifications to hear about new shifts." (b) New panel "Offers for specific dates (tip 8f25af2c)" `134:3461`, inserted in board `26:869` before the empty-states panel (i.e. above the pending-offers list): sample dated-offer row (pharmacy/role/date/rate + Confirm/Decline buttons), unavailable-date fallback, decline dialog sub-panel, 4 stale-offer errors, 2 started-date refusals. (c) "Pay summary (tip 8f25af2c)" `134:3503` inserted in terms-dialog `32:2859` before the actions row. | `134:3461`, `134:3503`; mutated `63:3118` | §1 W35/W36 | Read-back: all 24 expected strings verbatim; empty-state re-read in full. Screenshot viewed. |
| W36 — Community shifts (`26:883`) | Same as W35: in-place edit `63:3209` (same sentence swap); dated-offers panel `134:3514` inserted in board `26:912` before empty-states; pay summary `134:3556` in terms-dialog `32:2868`. | `134:3514`, `134:3556`; mutated `63:3209` | §1 W35/W36 | Read-back: all 24 expected strings verbatim; empty-state re-read in full. Screenshot viewed. |
| W39 — History shifts (`26:998`) | New panel "Copy to new draft (tip 8f25af2c)" `134:3780` appended to content `26:1022`: "Copy to new draft" button (outlined, 44 high) + gating caption + SPEC NOTE that W38 is NOT affected. | `134:3780` | §1 W39 | Read-back: button + caption + SPEC NOTE verbatim. Screenshot viewed. W38 untouched. |
| W6 — Attendance reviews (`24:196`) | New panel "Attendance approvals — pharmacy-scoped (tip 8f25af2c)" `134:3714` appended to content `24:220`: refresh-failure error callout, correction-success callout, session-changed sub-block (title + description + "Reload" contained button), pharmacy-select-disabled caption. Old strings were not drawn, so no in-place edits. | `134:3714` | §1 W6 | Read-back: all 5 expected strings verbatim. Screenshot viewed (incl. cropped panel shot). |
| W27 — My pharmacies (`25:641`) | New panel "Invite-link expiry (tip 8f25af2c)" `134:3730` appended to content `25:665`: error callout + dialog/field caption. | `134:3730` | §1 W27 | Read-back: error string verbatim. Screenshot viewed. |
| W55 — Set availability (`26:1802`) | New panel "Matching-alerts toggle (tip 8f25af2c)" `134:3736` appended to content `26:1826` after the conflict panel: new notify description + caption noting the old sentence and that the conflict lines are unchanged. Conflict panel `63:2953` untouched. | `134:3736` | §1 W55 | Read-back: new sentence verbatim. Screenshot viewed; conflict lines verified unchanged. |
| W20 — Kiosk (`24:819`) | New panel "Pairing-code request (tip 8f25af2c)" `134:3741` appended to content `24:843` after the break section: missing-ID error callout, six severity-labelled feedback callouts (2 warning, 4 info), setup-screen copy (heading, step 2, "Request pairing code" button, "Back to pairing code" link), SPEC NOTE on severity change + email body. Pairing flow was not drawn on the screen, so no in-place edits. | `134:3741` | §1 W20 | Read-back: all 11 expected strings verbatim. Screenshot viewed. |

## 3. Screen-size changes

| Screen | Before | After | Delta |
|---|---|---|---|
| W30 | 1440×1520 | 1440×5146 | +3626 |
| W35 | 1440×2375 | 1440×3666 | +1291 |
| W36 | 1440×2212 | 1440×3503 | +1291 |
| W39 | 1440×353 | 1440×636 | +283 |
| W6 | 1440×824 | 1440×1312 | +488 |
| W27 | 1440×704 | 1440×921 | +217 |
| W55 | 1440×945 | 1440×1159 | +214 |
| W20 | 1440×863 | 1440×1998 | +1135 |

All growth is from appended/inserted panels; nothing pre-existing moved or was reworded
(except the two W35/W36 empty-state sentences, which were updated in place because the
old sentence IS drawn there and is no longer in code).

**Canvas overlap (recorded, not hidden — same precedent as tip-2):** the dashboard page
is single-column (x=0) with small gaps, and several screens already overlapped their
neighbour before this build (W35 ended 32246 vs W36 at y=30621). Growth here increases
those overlaps (e.g. W30 now ends at 25523+5146=30669 vs W31 at y=26986; W35 ends
29871+3666=33537 vs W36 at 30621; W20 ends 17932+1998=19930 vs W21 at 18915). No
neighbour's nodes were touched. A page re-layout (shifting screens down) is a separate
operation, not done here — same as tip-2.

## 4. Tokens / components used

- Variables bound **by name** (resolved live, IDs recorded): `color/bg/surface` `2:120`,
  `color/border/default` `2:132`, `color/text/primary` `2:127`, `color/text/secondary`
  `2:128`, `color/brand/primary` `2:134` (#421CAD), `color/white` `2:76`,
  `color/status/error-bg` `2:147` / `error-fg` `2:148`, `color/status/warning-bg` `2:145` /
  `warning-fg` `2:146`, `color/status/success-bg` `2:143` / `success-fg` `2:144`,
  `status/info` `2:26` (#0369A1). No hard-coded colours; no new tokens/variables; no
  Public-file 3:x IDs.
- Fonts: Outfit SemiBold (panel titles 20, sub-heads 16), Inter Regular 14 (body),
  Inter Semi Bold 14 (buttons, severity labels), Inter Regular 12 (captions, SPEC NOTEs).
- Buttons are manual outlined/contained frames bound to the variables above (the
  `Button/Primary` set has no outlined variant — same as tip-2). All layers editable;
  no flattened screenshots.
- Sample values only where code uses placeholders: dated-offer row shows "{pharmacy
  name}", "{role label}", date "Sat, 6 Dec 2026, 09:00 to 17:00" (format sample from
  `formatWorkerOfferOccurrence`), rate "$60.00 / hour" (format sample); Pay summary
  shows "$X" / "{n}%" placeholders per code; delete confirm keeps "{name}". No invented
  pharmacy, worker, or offer data.

## 5. Verification evidence

- **Read-back** (`tip3-verify-web.js`, full text, saved as `tip3-verify-web2.json`): every
  new/changed text node re-read after the build — all expected strings character-identical
  to code at `8f25af2c` (W30 60/60 incl. 3 verified as substrings of combined lines; W35
  24/24; W36 24/24; W6 5/5; W27 1/1; W55 1/1; W20 11/11; W39 1/1). Final overflow scan:
  **0 overflow on all 8 screens**; no text node at the 10px placeholder height.
- **Screenshots viewed** (`tip3-shots-web/`): `W6.png`, `W20.png`, `W27.png`, `W30.png`,
  `W35.png`, `W36.png`, `W39.png`, `W55.png` — all 8 viewed by the builder after the
  final build state. Copy is verbatim, layout matches the code structure, callouts render
  in the correct severity colours (pink error, amber warning, green success, blue info
  outline), buttons fit their labels (navy contained, violet outlined), nothing renders
  black-on-black, no clipped text, no overlap.
- **Own-defect fixes during verification (both found by read-back/screenshot, both fixed
  and re-verified):**
  1. **Buttons too narrow (19 buttons):** the build script called `resize(10, 40)` after
     setting `layoutSizingHorizontal="HUG"`, and `resize()` reset the sizing mode to
     FIXED — buttons rendered 32–34px wide with labels overflowing (the "Decline offer"
     label's right edge reached x=1451, past the 1440 frame edge). Fixed by
     `tip3-fix-buttons.js` (set HUG after resize): widths corrected to label size
     (e.g. "Decline offer" 34→121, "Request pairing code" 34→178, "Reload" 32→79);
     post-fix overflow scan empty.
  2. **Text nodes 10px tall (193 nodes):** `mkText` called `resize(width, 10)` after
     setting `textAutoResize="HEIGHT"`, and the height stayed 10 — multi-line captions
     overlapped their siblings (caught on a cropped screenshot of the W6 panel: the
     "Pharmacy select…" caption printed over the session-changed caption). Fixed by
     `tip3-fix-textheight.js` (re-applied `textAutoResize="HEIGHT"` after resize):
     all 193 nodes grew to true heights, 0 still at 10px; ancestors re-resized
     (`tip3-resize.js`); final read-back + screenshots confirm no overlap anywhere.
     **Lesson for later builders:** in this MCP environment, call `resize()` BEFORE
     setting `layoutSizing*`/`textAutoResize`, or re-apply the sizing mode after the
     resize — a resize after the mode silently resets it.
- **Untouched:** W38 (no copy button — gated on history mode), W29/M36 republish
  (byte-identical), W12/M28, M14, W55 conflict lines, W13/W17/M16/M29, W7/M24, W28/M78,
  W16/W17 overlap (pre-existing), all other screens. No contradiction or P10 UI built;
  GM-06-Q07/P10 untouched.

## 6. Rate limit

The Figma MCP Education-plan limit (200 calls/day, shared with the parallel Mobile A
fixer follow-up and tip-3 Mobile builder) blocked work 4 times during this task. Each
time work paused 30 minutes and resumed; the 4th pause was interrupted by a runtime
restart ~21 minutes in (sleep `proc_5f8bb9592b8d`, no confirmed final result — the
pause was partial, not the build, which was already complete), and the screenshot retry
after recovery succeeded immediately. No Figma edit was ever retried blind: all three
build scripts are idempotent (skip if the tip panel already exists) and reported zero
skips on their single successful runs; the two fix scripts are idempotent re-applies.

## 7. Deviations / open items

1. **New-state-panel treatment** follows the tip-1/tip-2 precedent: where the old strings
   are NOT drawn on a screen, the new copy is appended as state panels/callouts inside
   existing auto-layout content; nothing pre-existing moves or is reworded. The only
   in-place edits are the two W35/W36 empty-state sentences, which ARE drawn and whose
   old wording is no longer in code.
2. **Dated-offer row is a labelled sample**, not a real offer (pharmacy/role placeholders,
   format-sample date/rate) — the board's shift cards are API data and no real offer was
   available. The decline dialog and error callouts are verbatim.
3. **Pay summary shows one line per state** (all 7 estimate lines + footnote) rather than
   a single state — the dialog shows whichever line matches the offer's estimate status;
   the screen cannot show all branches at once. Caption on the panel records this and
   the "Offer #{id} · Pay summary" multi-offer heading.
4. **W20 "info" callouts** use white surface with an info-coloured stroke/text — no
   `status/info-bg` variable exists (same as tip-2's W16 note). Severity is shown as a
   small "warning"/"info" label above each feedback line.
5. **W6 pharmacy-select disabled state** is recorded as a caption (the select is drawn in
   the review row above; the disabled state applies during approving/rejecting/correction
   writes) — the select itself was not restyled into a disabled look, as the screen shows
   the enabled control.
6. **W30 "Casual" toggle** is drawn as two outlined toggles (Locum/Casual) with a caption
   — no selected state is assumed, since the code only says the toggle appears when the
   draft was seeded from a CASUAL shift.
7. **Not built here:** M83/M106/M77/M97 (parallel Mobile builder), P-series, any
   contradiction/P10 UI, W38, or the page re-layout for the overlaps in §3.

## Build artefacts (in `~/workspace/chemisttasker-figma-build/full-pass/`)

- Build scripts: `tip3-build-w35w36.js` (W35+W36), `tip3-build-w30.js` (W30),
  `tip3-build-copy.js` (W6, W27, W55, W20, W39).
- Fix scripts: `tip3-fix-buttons.js`, `tip3-fix-textheight.js`, `tip3-resize.js`
  (ancestor resize, run twice — after build and after the text-height fix).
- Inspection/verification: `tip3-inspect-page.js`, `tip3-dump-screens.js` (+ `tip3-dump.json`),
  `tip3-struct.js` (+ `tip3-struct.json`), `tip3-verify-web.js` (+ `tip3-verify-web.json`,
  `tip3-verify-web2.json`), `tip3-check-w6bottom.js`, `tip3-inspect-overflow.js`.
- Screenshots: `tip3-shots-web/` (`W6.png`, `W20.png`, `W27.png`, `W30.png`, `W35.png`,
  `W36.png`, `W39.png`, `W55.png`, plus `W6-panel.png` — the cropped shot that caught
  the text-height defect).
- Screenshot script: `tip3-shots-web.py`.
- This report: `tip3-update-web.md`.
