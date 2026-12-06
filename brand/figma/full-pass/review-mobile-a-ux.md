# Per-page UX review — Mobile batch A (M1–M57)

- **File:** ChemistTasker — Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (26:2138)
- **Branch tip:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** Step 2 per-page UX review — read-only, no Figma edits made
- **Date:** 2026-12-02 (AEST)
- **Result: 38 PASS / 19 FAIL out of 57**

## How this review was done (evidence + limits)

- **Live Figma metadata (`use_figma`, read-only):** M1–M19 and M39–M57 — full text/layout inventory per screen (node sizes, positions, font sizes, instance sizes). Post-tip heights confirmed live: M2 390×751, M7 390×992, M12 390×619, M16 390×714, M47 390×605 — all match `tip-update-copy.md` / `tip-update-p14-m47.md`.
- **Live Figma metadata (`use_figma`, read-only): all 57 screens.** M20–M38 were pulled on a retry after the Figma MCP Education-plan quota (shared across agents; sibling reviewers active at the same time) cleared — 55 KB inventory, saved at `full-pass/ux-a/dump1.out` (+ parsed `dump1.txt`). Every verdict below now rests on live node geometry, not only on build scripts. (M1–M19: `dump0` equivalent was in /tmp and lost in a runtime restart; M39–M57 likewise — the verdicts stand on the inventories read at the time. The M20–M38 raw dump is preserved in the workspace.)
- **Screenshots viewed by this reviewer:** tip-shot crops for M2, M7, M12, M16, M24, M29 (all clean — see §4), plus a full-screen M47 shot taken for this review (`full-pass/ux-a/shots/M47.png`, viewed — Scheduled widening rows render cleanly, see F-7). Full-screen shots for the other 56 screens were not taken (shared MCP quota; triage per the brief).
- **Black-fill repair:** verified by the repair report, not re-proven here — 831 bindings rebound on M1–M57, 57/57 screens 0 dead remaining, post-repair screenshots of M1, M2, M7, M15, M19, M21, M49 viewed with 0.00% black pixels. The live metadata I pulled is consistent with a repaired render (sane sizes/positions, no zero-size text).
- **Not verified here:** live renders (deploy still limited), dark mode, focus states (no focus ring drawn — known, NOTES §2).
- **Contradictions / P10:** recorded only, not changed — GM-06-Q07 (M16/M36) and GM-08-Q11 (M28) appear on screens exactly as shipped; P10 has no UI in this batch.

## Verdict scale

- **PASS** — the screen's job is demonstrable at 390px: path clear, states present as drawn, no clipping/overflow.
- **FAIL** — a concrete defect: a missing essential control/input, a clipped/overflowing button row, or a path that cannot be followed as drawn. Severity: **Medium** = job blocked or seriously ambiguous; **Low** = real defect, narrow scope / one fix clears it.

## Per-screen table

| Screen | Verdict | Reason (one line) |
|---|---|---|
| M1 — Welcome | PASS | Clear hero, two 48px CTAs, explore card; no tab bar (signed-out, correct). |
| M2 — Login | PASS | Fields + 48px Log in + 2FA card; tip error "Sign-in was cancelled." present verbatim. |
| M3 — Create account | **FAIL (Medium)** | Three role cards with no selection affordance/state; "Create account" with no visible selected role. |
| M4 — Forgot password | PASS | Email field + 48px CTA; validation + sent states listed. |
| M5 — Reset password | PASS | Two fields + 48px CTA. No mismatch error state drawn (Low note, F-14). |
| M6 — Verify OTP | **FAIL (Medium)** | No code-entry input drawn anywhere — title + helper lines + Verify/Resend only; the screen's whole job is entering the code. |
| M7 — Mobile verify | PASS | Four fields + 48px CTA; tip success "Mobile verified." + SPEC NOTE present. |
| M8 — Contact | PASS | Four fields + 48px CTA. No sent-confirmation state drawn (Low note, F-14). |
| M9 — Notifications | PASS | Inbox behaviour explained; rows are API data. No empty state drawn (Low note). Tab-bar centre clip is the known file-wide issue (G-3). |
| M10 — Access denied | PASS | Clear explanation + Request access CTA. No "request sent" state (Low note). |
| M11 — Saved changes | PASS | Queue card + sync explanation; rows labelled dynamic. |
| M12 — Personal calendar | PASS | Tip conflict panel present verbatim (screenshot viewed); zoned-time + "Time unavailable" copy present. |
| M13 — Next shifts | PASS | Good empty state: "No upcoming confirmed shifts". |
| M14 — My roster | **FAIL (Low)** | Two-button row overflows: 160+12+160=332px vs 326px card inner width; "Find team cover" runs 6px past the card edge (live metadata). |
| M15 — My hours | PASS | Summary + "Unable to load your hours." error line; repair screenshot verified readable. |
| M16 — My leave | PASS | Roster-relationship card (GM-06-Q07, recorded only) + Request leave + tip recorded-time panel verbatim. |
| M17 — Attendance PIN | PASS | Fields + mismatch error + saved/not-saved states + 48px CTA. |
| M18 — Kiosk link | PASS | Loading + expired states present; code value correctly not invented. |
| M19 — Attendance hub | **FAIL (Low)** | Known item, verified: "Clock out" secondary 160px at x=172 → 332px vs 326px, right edge at/clipped by the card edge (live metadata). |
| M20 — Ratings received | PASS | Empty state "No ratings yet / 0 reviews" present (live metadata). |
| M21 — Shift reviews | PASS | Question + single "Save shift review" 160px button, no overflow (live metadata); repair screenshot verified readable. State record wrong in `state-wave3.json` (says `/profile/ratings/history`; live copy is `/shift-reviews`) — record only, see F-13. |
| M22 — Team cover | PASS | Cover rules + pharmacy-chooser + load-error states present (live metadata). No CTA drawn (flow is via roster/invitation) — acceptable. |
| M23 — Booking requirements | **FAIL (Low)** | "Review requirements" + "Decline offer" row overflows 332px vs 326px (live metadata: second button at x=172 → 332px; first button's label fills 153/160px of its width). |
| M24 — Cancellations | PASS | Tip refund panel present verbatim (tip screenshot viewed; live metadata: screen 390×837, all panel lines present): "Worker cancellation pay", partial-refund copy, fallback, "Total cancellation pay", SPEC NOTE. |
| M25 — Manage memberships | **FAIL (Low)** | "Accept" + "Decline" row overflows 332px vs 326px (live metadata: second button at x=172 → 332px). |
| M26 — App preferences | **FAIL (Low)** | One vague card, no controls drawn at all — notification permission / preferences have nothing settable on screen (live metadata confirms: no instances under the card). |
| M27 — Workforce settings | PASS | Three config areas with values shown (payroll Enabled/Disabled, coverage, 0–168 validation). Toggles shown as text, not controls (Low note, F-15). |
| M28 — Timesheets | **FAIL (Low)** | "Approve" + "Recalculate" row overflows 332px vs 326px (live metadata: second button at x=172 → 332px). Strict-completion card present (GM-08-Q11, recorded only). |
| M29 — Leave balances | PASS | Admin-gate + load-error lines; tip recorded-time panel present verbatim (tip screenshot viewed; live metadata: screen 390×583, panel lines present). |
| M30 — Leave requests | **FAIL (Low)** | "Approve leave" + "Reject leave" row overflows 332px vs 326px (live metadata: second button at x=172 → 332px). Invalid-link + approved/rejected states present, plus 401/403 error callouts (see F-20). |
| M31 — Award preview | PASS | Preview card; no rates drawn (API/labelled). No Save/confirm action drawn (Low note). |
| M32 — Payroll configuration | PASS | Single config card, state as text. Same text-state pattern as M27. |
| M33 — Payroll export | PASS | Good empty state with a next step: "No timesheet periods — Open a timesheet period before exporting…". |
| M34 — Work settings | PASS | Contracted hours + 0–168 validation. No input drawn for the value (Low note). |
| M35 — Employment engagements | PASS | List + detail cards; single "Create engagement" 160px button (no overflow, live metadata). |
| M36 — Roster workspace | **FAIL (Low)** | "Publish revision" + "Validate revision" row overflows 332px vs 326px (live metadata: second button at x=172 → 332px). Leave-clash blocking-error copy present (GM-06-Q07, recorded only). |
| M37 — Explore home | PASS | Five section cards + webview error line; no tab bar (signed-out, correct). Cards have no chevron/tap affordance (Low note). |
| M38 — Explore blog | PASS | Stub: feed card labelled API data. No empty/loading state drawn (Low note, G-4). |
| M39 — Explore news | PASS | Stub, same as M38. |
| M40 — Explore learning | PASS | Stub, same as M38. |
| M41 — Explore article | PASS | Stub: detail labelled; byline/read time/comments/share noted. |
| M42 — Explore hubs | PASS | Stub, same as M38. |
| M43 — Explore organisation | PASS | Stub: profile labelled dynamic from slug, nothing invented. |
| M44 — Explore talent board | PASS | Example card Sara Ahmed (code sample — known flag, record only) + "View profile". |
| M45 — Marketplace home | **FAIL (Low)** | Three two-button rows overflow (Filters/My listings; Exchanges/Internal transfers; Clear filters/Show results) — each 332px vs 326px (live metadata). Empty + load-error states present. |
| M46 — Marketplace item detail | **FAIL (Medium)** | Report flow has a "Submit report" button but NO reason input drawn — nothing to submit. P14 (tip) now has the full form (label + textarea + Submit); M46 was not given one. If mobile code has a reason field, Figma is missing it; if it doesn't, the product flow is broken — verify in code. |
| M47 — My listings | PASS | Tip "Scheduled widening" section present (title + caption verified live; rows verified by tip builder's read-back — my screenshot still pending). Findings F-10/F-11/F-12 below; none blocks the job as drawn. |
| M48 — Marketplace exchanges | PASS | Empty state + exchange-detail card. |
| M49 — New listing wizard | **FAIL (Medium)** | Six step cards but NO navigation/progress controls drawn: no step indicator, no Back/Next/Continue — the wizard cannot be advanced as drawn. Trailing closed-state line ("Check back soon to list your own.") contradicts the open wizard. |
| M50 — Ethical access | PASS | Gate + approval + grants cards; closed-service + no-contexts states present; "Submit / update approval" CTA. |
| M51 — Ethical inventory | PASS | Top row fits (332px vs 358px content width — NOT an overflow; verified live). Two-stage import explained; lot-not-found state present. |
| M52 — Ethical listings | **FAIL (Low)** | No CTA to create a listing: "New ethical listing" card describes allocation but offers no button; S8 workflow is text only. |
| M53 — Ethical transfers | **FAIL (Low)** | "Documents" + "Transfer actions" row overflows 332px vs 326px. Legal-basis gating + not-found state present. |
| M54 — Finance home | **FAIL (Low)** | Section list is one plain-text line ("Customers · Reusable items · Expenses · …") with no tappable rows — no way to reach the five sections. |
| M55 — Finance BAS | **FAIL (Medium)** | No inputs drawn: "Start date · End date · Cash / accrual basis" as body text only — no date pickers, no basis selector, no Generate/Calculate CTA. The job cannot be performed from what's drawn. |
| M56 — Finance customers | **FAIL (Low)** | "New customer" card describes the form (incl. ABN verification) but no fields or CTA drawn; list is labelled dynamic. |
| M57 — Finance expenses | **FAIL (Low)** | Same pattern: "New expense" described, no fields/CTA; receipt card described only. |

**Counts: 38 PASS, 19 FAIL (5 Medium, 14 Low).**

## Findings list

### File-wide (do not re-flag per screen)

- **G-1 — Two-button rows overflow the card (root cause of 9 FAILs).** `Button` variants are FIXED 160px wide (`w3-dash.js`: "Button variants are FIXED 160w — long verbatim labels clip"). A `dashRow` inside a card is 326px wide (358 − 2×16 padding); two buttons + 12px gap = 332px, so the second button runs 6px past the card edge. Affects M14, M19, M23, M25, M28, M30, M36, M45 (×3 rows), M53. One component-level fix clears all nine: make row buttons FILL (pair shares the row) or shrink the pair to fit 326px. Evidence: live metadata — e.g. M19 "Clock out" instance at x=172, 160 wide (172+160=332); M14, M45 same geometry. M51 is the exception that proves the rule: its row sits directly in the 358px content column, so 332px fits — PASS.
- **G-2 — Medium buttons are 40px (known, file-wide — not re-flagged per screen).** Below the 44/48pt minima (NOTES §2). Affects every screen with a Medium CTA. Component-level fix, not a per-screen verdict driver.
- **G-3 — Tab-bar centre slot clipped/offset (known — scope verified).** Live metadata on tabbed screens: centre label at y=50 vs y=37 for siblings, and no icon glyph (other tabs show a ● glyph at 14px). Scope: all 26 tabbed screens — M9, M11, M12–M36 (M9/M11 use owner tabs, M12–M36 worker tabs; centre label is "Post shift" or "Roster"). Screens without a tab bar (M1–M8, M10, M37–M57) are unaffected. Library-instance fix.
- **G-4 — Builder meta-notes render as grey body text.** Lines like "…shown as labelled dynamic structure, no invented shifts", "…as in code", "Talent example uses the code's sample profile…" are drawn as 13px secondary body copy (M9, M13–M15, M22, M24, M38–M44, M56, M57 and others). They read as product copy. They are annotation, not UI — convert to the yellow SPEC NOTE treatment (the #283/tip precedent) or strip before handoff. Not a per-screen FAIL; the underlying structure is correct.
- **G-5 — Mutually exclusive states stacked on one screen (schematic convention).** M2 (password-updated + email-verified), M4, M6, M17 (mismatch + saved + not saved), M50 (not-open + no-contexts + approval form), M47 (empty list + manage detail). Acceptable as documentation of states, confusing as a user flow. Recommend a "States" frame or per-state labels where it matters; not a FAIL driver.
- **G-6 — Header chrome is schematic.** Bell is an emoji glyph (🔔, 18px) and the avatar is a solid navy disc (32px, rebound to `color/text/primary` by the black-fill repair). Fine for a mirror; replace with real assets before handoff.
- **G-7 — Contrast passes where checked.** Computed on the repaired variable values: text/primary #06123a on white 18.18:1; text/secondary #5e6b8d 5.30:1 (AA pass); text/muted #525d7a 6.55:1; white on navy #021F4C 16.12:1; white on violet #421CAD 10.49:1. Violet/400 #997AE0 on white is 3.38:1 — fails body text, correctly restricted to fills/borders (known). No contrast FAILs in this batch. 13px body is small but legible at 390px; 11.5px tab labels are the smallest text on screen.

### Tip-changed screens (branch tip 567ff208)

- **F-1 — M2 (copy) — PASS.** Error callout "Sign-in was cancelled." present verbatim, 14px, inside the form card (live metadata + tip-shot viewed — clean green/red rendering, no clipping). Routing-only otherwise; no layout change needed.
- **F-2 — M7 (copy) — PASS.** Success callout "Mobile verified." present verbatim (tip-shot viewed); SPEC NOTE "Verified state only — no delayed redirect…" present, yellow ground, readable black text (intentional literal black, not a dead binding — per the repair report). Old "Redirecting…" copy is gone.
- **F-3 — M12 (copy) — PASS.** Conflict panel present verbatim, singular + plural + zoned-time/"Time unavailable" lines (tip-shot viewed). No "Review the affected work…" sentence — correct per mobile copy in the delta.
- **F-4 — M16 (copy) — PASS.** Recorded-time panel present verbatim: "4 Dec 2026, 10:30:00 am AEST" + "1 hour" singular (tip-shot viewed, identical panel on M29).
- **F-5 — M24 (copy) — PASS.** Refund panel present verbatim (tip-shot viewed): "Worker cancellation pay: {amount} AUD", partial-refund copy, fallback "Request the approved platform remedy for this booking.", "Total cancellation pay: {amount} AUD", "Platform booking-fee refunds are separate.", SPEC NOTE on remedy hiding. The `{amount}` placeholders are correct — no invented figures.
- **F-6 — M29 (copy) — PASS.** Same recorded-time panel as M16, present verbatim (tip-shot viewed).
- **F-7 — M47 (layout) — PASS with findings.** New "Scheduled widening" section is present inside the "Manage listing" card (frame 390×605, up from 432) and renders cleanly — verified by a full-screen screenshot taken for this review (`full-pass/ux-a/shots/M47.png`): nested white card, title "Scheduled widening", rows "Organisation / 12 Dec 2026, 09:00 am" and "Platform owners / 19 Dec 2026, 09:00 am", caption below, no clipping or overlap. The header logo renders, the bell is an emoji and the avatar a solid navy disc (G-6, confirmed visually).

### Per-screen findings (numbered for the fixer)

- **F-8 — M3 (Medium, FAIL).** Role cards are plain `mobCard` frames — no radio, check, border or selected state, and no hint that tapping selects. Add a selection state (selected card treatment + "Selected" marker) and/or move "Create account" to act on the chosen card. Until then the user cannot tell what "Create account" will create.
- **F-9 — M6 (Medium, FAIL).** No OTP input drawn. Add the 6-digit code entry (six boxes or one field, per code) above the Verify button; keep the "Please enter the complete 6-digit code" validation and the resend confirmation lines.
- **F-10 — M47 (Medium, completeness).** "Audience widening" section does not exist in the Figma build (tip-update-p14-m47.md deviation 1) — the delta places "Scheduled widening" above it, but the Manage listing card previously held only heading + subtitle. The new section is therefore the first/only content section. Build the missing "Audience widening" section (or confirm with the parent that M47 stays Scheduled-only).
- **F-11 — M47 (Low).** Contradictory states stacked: "No listings yet — Create your first Marketplace listing." + "Add item" in the Listings card, while the Manage listing card below (with Scheduled widening) implies a listing exists to manage. Split into empty vs has-listings states, or label the Manage card as an example state.
- **F-12 — M47 (Low).** Caption "Shown only when widening steps are pending." is builder annotation rendered as product copy (see G-4). Convert to SPEC NOTE or drop it — the code already gates the section on pending steps.
- **F-13 — M21 (record only, not a defect).** `state-wave3.json` records M21 as `/profile/ratings/history` (source `trustRewards.tsx`); the live Figma copy ("Did this worker fill the shift?", "Open shift reviews from a pharmacy notification.") proves M21 is `/shift-reviews` (NOTES §5). Fix the state record when it is next updated. M112 was built as the fuller shift-reviews screen and duplicates M21 — that rework is already tracked elsewhere.
- **F-14 — Missing drawn states (Low, PASS screens).** M5 has no password-mismatch error; M8 has no sent-confirmation; M9 has no "No notifications" empty state; M10 has no "request sent" state; M31 has no Save/confirm action; M34 has no input for the contracted-hours value; M37's section cards have no chevron/tap affordance. Each is a small addition, none blocks its screen's verdict.
- **F-15 — Settings screens show state as text, not controls (Low).** M27/M32/M34 (PASS) describe toggles/values in body text ("Enabled · Disabled", "Contracted hours must be between 0 and 168 per week") with no switch, stepper or field drawn. Acceptable as a schematic; draw the actual controls before handoff.
- **F-16 — M46 (Medium, FAIL).** See table: report form missing. Verify against `frontend_mobile` report UI at the tip, then draw the reason field + submit flow to match (P14 is the reference treatment).
- **F-17 — M49 (Medium, FAIL).** See table: wizard has no navigation. Draw the step indicator + Back/Continue controls per code, and remove or relocate the closed-state line ("Check back soon to list your own.") so it does not sit alongside the open wizard.
- **F-18 — M55 (Medium, FAIL).** See table: worksheet has no inputs. Draw start/end date pickers, cash/accrual selector and a Generate/Calculate action per code.
- **F-19 — M54 / M52 / M56 / M57 (Low, FAIL).** See table: each describes an action (navigate / create listing / new customer / new expense) with no CTA or fields drawn. Add the missing CTA (and, for M56/M57, the form fields) per code.
- **F-20 — M30 (Low, live-verified).** The 401/403 leave error callouts ARE drawn on M30 (found in live metadata — the #283 update added them): "Your session expired. Sign in again and review the request." and "You do not have permission to manage leave for this pharmacy." Two defects: (a) the 401 callout tells the user to sign in again but offers no sign-in button or link — the user is stuck on the screen; (b) the Approve/Reject button row stays drawn alongside the error states, i.e. tappable under an error that says the user cannot manage leave. Fix: add a "Sign in" action to the 401 callout and disable/hide Approve/Reject while an error callout is shown. (This supersedes the earlier draft note that no error state was drawn on M30.)

### Recorded only (no action in this review)

- GM-06-Q07 (M16, M36): approved-leave clash blocks roster publish — shown as shipped; contradiction stands, Eslam to rule.
- GM-08-Q11 (M28): strict timesheet completion, no set-as-rostered control — shown as shipped; contradiction stands.
- M30 401/403 leave copy notes (NOTES §1): 403 copy should state the review was discarded; 401 copy has no sign-in affordance and Approve/Reject stays tappable under the error — now live-verified as drawn on M30, see F-20 (product wording + Figma state treatment, not just code).
- P10 restriction ladder: no UI in this batch; still blocked on Eslam's ruling.
- M44 "Sara Ahmed" is the code's sample profile — known flag (NOTES §2); replace with live data when captured, do not invent identities.
- Route-label mismatches (NOTES §5): M6/M7 vs the single `/verify-otp` route; M18 `/kiosk-pairing` vs `/kiosk-link`; M23–M26/M28–M36 short labels vs `/workforce/…` role routes — labelling only.

## What the fixer should do first

1. **One component fix clears 9 FAILs:** make paired row buttons share the row (FILL) instead of fixed 160px — M14, M19, M23, M25, M28, M30, M36, M45, M53.
2. **Draw the five missing-job screens:** M6 (OTP input), M46 (report reason field), M49 (wizard navigation), M55 (BAS inputs), M3 (role selection state).
3. **Add the five missing CTAs/fields:** M52 (create listing), M54 (section rows), M56 (new-customer form), M57 (new-expense form), M26 (preference controls).
4. **Complete M47:** build the missing "Audience widening" section (F-10); fix the stacked empty/manage states (F-11).
5. **File-wide polish (separate from verdicts):** 40px Medium buttons → 44/48pt (G-2); tab-bar centre slot (G-3); meta-notes → SPEC NOTE treatment (G-4).

## Coverage caveat

- Live metadata is complete for all 57 screens (see evidence section). Full-screen screenshots were viewed by this reviewer only for M47, plus the tip-shot crops (M2/M7/M12/M16/M24/M29) and the repair agent's post-repair shots (M1, M2, M7, M15, M19, M21, M49 at 0.00% black) — the remaining 50 screens were judged from live node geometry + build scripts, not from a rendered image. If the parent wants full visual coverage, that needs a screenshot pass once the shared MCP quota allows.
- A runtime restart during this review wiped /tmp, losing the M1–M19 and M39–M57 raw metadata dumps and the first background retry loops; the report itself (workspace) survived, and the M20–M38 raw dump is preserved at `full-pass/ux-a/dump1.out`.
- **Branch moved during this review.** While this review was running, the branch moved again to `f74eaa08` (PR #284 merged + 6 more commits; see `full-pass/delta-f74eaa08.md`). This review is scoped to `567ff208` as briefed, and its verdicts stand for the Figma build at that head. The new delta touches batch-A screens **M9, M14, M15, M28, M36** — most materially **M15** (paged history, "Try again" retry, "Load earlier timesheets" pager, new error copy, invoice-track empty-state line — a small layout change), plus roster-notice copy on M14, republish-review state on M36, timesheet-detail own-only error via M28, and one conditional sentence on M9. Those five screens need a tip update at the new head and a re-review afterwards; do not treat this report's M15 PASS (or the M14/M28/M36 verdicts) as covering `f74eaa08`.
- Live verification against the running app is still pending (deploy limited) — this review is from-code + Figma, as briefed.
