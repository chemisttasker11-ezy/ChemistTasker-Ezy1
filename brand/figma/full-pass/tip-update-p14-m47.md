# Tip update — P14 Report listing + M47 Scheduled widening (head 567ff208)

- **Source of truth:** `full-pass/delta-567ff208.md` §3.6 + §4, read in full. Code verified live via GitHub reviewed reads at ref `567ff2081726161590b4cc8e980d64bd5a6a3992` (branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`):
  - P14 host `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx` — `MarketplaceReport` renders after `MarketplaceEnquiry`; old placeholder confirmed `Image awaiting approval` at `59685a8d`, now `No photo available`.
  - M47 host `frontend_mobile/features/parity/marketplace.tsx` — `Scheduled widening` Section renders `pendingSteps` as `DataRow` (title = circle label, subtitle = `dateLabel(due_at)`, en-AU `12 Dec 2026, 09:00 am` format), above the `Audience widening` Section.
- **Scope:** BUILD ONLY. No gates run. No other screen touched. `state-wave3.json` and `locked-head.json` NOT edited.
- **Standards kept:** library components + variables only; no hard-coded colours or font sizes; no new tokens/variables; Inter body + Outfit display; copy verbatim from the delta; editable layers only, no screenshot/flattened content, no faked photo.

## P14 — Marketplace listing detail (Public file `vEWO5rnUbT3nrjBQsH99TY`, node `35:261`)

### What changed
1. **NEW "Report listing" section** (`51:577`, 680×331) appended inside "Listing details" (`35:280`) directly after "Enquiry CTA" (`35:302`) — the same position as code (after the enquiry form). Styled like the Enquiry CTA card: `color/bg/subtle` fill, 24px padding, 12px gap, 12px radius. Contents, in order:
   - `Button/Secondary` instance (`51:578`, 632×40, main component `9:62` Style=Secondary, Size=Medium, State=Default), label **"Report listing"** — the closed state.
   - Label text (`51:580`, Inter Medium 14, `color/text/primary`): **"Why are you reporting this listing?"**
   - Textarea (`51:581`, 632×150 rectangle, `color/bg/surface` fill, `color/border/default` 1px stroke, 10px radius). Built as a variable-bound rectangle, NOT the `Form/TextArea` component (9:305), because that component carries fixed "Notes" label and "0 / 500" counter copy — the report form has no counter in code and a 2,000 max.
   - `Button/Secondary` instance (`51:582`, 632×40, main component `9:62`), label **"Submit report"**.
2. **States frame** (`35:307`) gained 4 verbatim lines (Inter Regular 14, `color/text/secondary`, 1344 wide):
   - `51:584` — No photo: "No photo available".
   - `51:585` — Report — success: "Report submitted. Reference: {reference}"
   - `51:586` — Report — errors: "Enter a reason of up to 2,000 characters." / "Check your reason and try again." / "Too many reports. Try again later." / "This request could not be verified. Refresh the page before trying again." / "This listing can no longer be reported here." / "We could not confirm this report. Please avoid submitting it again."
   - `51:587` — Report — while sending: the submit button reads "Sending report…".
3. **Gallery untouched.** The old placeholder copy "Image awaiting approval" has **no node in the Figma build** (all 46 P14 text nodes inventoried — the gallery `35:278` holds only the structural caption "Listing photos — up to 6, from the seller", left unchanged). The new "No photo available" copy is therefore recorded in the States frame (line `51:584`), where this screen documents states.

### New sizes
- P14 frame: 1440×1129 → **1440×1609** (auto-layout grew; States/Footer pushed down, nothing overlaps).
- "Listing details" (`35:280`): 497 → **837**. Report section: **680×331**. "States" (`35:307`): 155 → **288**.

### Verification
- Read-back (`use_figma`): section parent is `35:280`; details child order ends `… 35:302, 51:577`; both buttons resolve to main component `9:62` with labels "Report listing" / "Submit report"; label and textarea fills/strokes bound to `VariableID:3:10` / `3:3` / `3:15`; all 4 state lines present verbatim.
- Screenshot viewed: section renders correctly — both secondary buttons, label, empty textarea, no clipping or overlap; States lines legible, errors line wraps to 2 lines cleanly. No other P14 element moved or changed (header, gallery, detail rows, footer identical to the pre-edit screenshot).

## M47 — My listings (Dashboard + Mobile file `v27mvg0NQIkUEWwxCAz7jG`, node `26:3490`)

### What changed
- **NEW "Scheduled widening" section** (`63:3014`, 324×163) appended inside the "Manage listing" card (`26:3504`), after its subtitle (`26:3506`) — i.e. the first (only) content section of the Manage listing detail area. Frame: `color/bg/surface` fill, `color/border/default` 1px stroke, 12px radius (matches `Card/Section`), 16px padding, 8px gap. Contents:
  - Title (`63:3015`, Outfit SemiBold 15, `color/text/primary`): **"Scheduled widening"**
  - Row 1 (`63:3016`): **"Organisation"** (Inter Medium 14) / **"12 Dec 2026, 09:00 am"** (Inter Regular 13, `color/text/secondary`)
  - Row 2 (`63:3019`): **"Platform owners"** (Inter Medium 14) / **"19 Dec 2026, 09:00 am"** (Inter Regular 13)
  - Caption (`63:3022`, Inter Regular 13, `color/text/muted`): "Shown only when widening steps are pending."
- Variables resolved by name at build time in the mobile file (`color/bg/surface` → `VariableID:2:120`, `color/border/default` → `2:132`, `color/text/primary` → `2:127`, `color/text/muted` → `2:129`).

### New sizes
- M47 frame: 390×432 → **390×605**. "Manage listing" card (`26:3504`): 85 → **258**. Section: **324×163** (324 = 326 inner width minus 1px stroke per side).

### Verification
- Read-back (`use_figma`): section parent is `26:3504 manage`; manage child order is `26:3505, 26:3506, 63:3014`; fill/stroke/text fills bound to the variables above; rows and caption verbatim.
- Screenshot viewed: the new section renders as a clean white card with title, two rows and caption, no clipping or overlap. The rest of the screen is unchanged.

## Deviations / open questions (for the Step 2 gate)
1. **M47 — "Audience widening" does not exist in the Figma build.** The delta places "Scheduled widening" above it, but the Manage listing card previously contained only its heading + subtitle (no MetricGrid, DataRow, actions, or Audience widening section — none of that detail content was ever built for M47). The new section is therefore the first content section inside Manage listing. Building the missing "Audience widening" section was out of scope for this tip update.
2. **M47 row values are examples, not real data.** Circle labels ("Organisation", "Platform owners") are the code's labels; due dates ("12 Dec 2026, 09:00 am", "19 Dec 2026, 09:00 am") are example values in the code's `dateLabel` en-AU format. Two rows shown to demonstrate the list.
3. **M47 nested title size is a judgement call.** "Scheduled widening" is Outfit SemiBold 15 — between the 13px body and the 17px card title — because the mobile build has no nested-section-title precedent.
4. **P14 textarea is a manual rectangle, not the `Form/TextArea` component** (see above — the component's fixed "Notes" / "0 / 500" copy is wrong for this form).
5. **Pre-existing defect, NOT fixed here (flagged for the gate/parent): the mobile file renders black-on-black.** M47's and M24's frames and text carry literal black fills (`{r:0,g:0,b:0}`, no variable bindings), so the screens render as a black field with only button instances and images visible — confirmed by screenshot on both M47 (before edit) and M24 (`26:2840`). This is a Wave 3 mobile-build defect, file-wide as far as observed, and out of scope for this two-screen tip update. The new M47 section is the exception: built to standard with variable bindings, so it renders visibly (white card) against the black card. If the gate wants visual consistency, the mobile file's fills need a separate fix pass; do not "fix" it by recolouring just M47.
6. **Build incident, resolved:** the first P14 write failed on a guard that read `.error` off an INSTANCE node (`TypeError: no such property 'error'`); the script rolled back cleanly with no orphan node (verified by re-read), and the retry with the guard removed succeeded. All 9 new text nodes initially rendered 10px tall (a `resize(width, 10)` mistake in HEIGHT autoresize mode); repaired in place via a WIDTH_AND_HEIGHT reset + `resize(width, naturalHeight)` reflow and re-verified (label 17px, state lines 17/17/34/17px, M47 title 19px, rows 17/16px, caption 16px). Final screenshots confirm no clipped or overlapping text on either screen.
