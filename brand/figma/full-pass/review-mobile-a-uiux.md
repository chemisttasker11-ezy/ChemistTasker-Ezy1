# UI/UX review — Mobile batch A (M1–M57) — Front Package Step 2 (trio-b)

- **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Branch tip:** `567ff208` (PR #283, `phase3/acceptance-20261202`)
- **Reviewer role:** UI/UX only (trio-b). Read-only in Figma; no edits made.
- **Skill applied:** `custom-skills/ui-ux-pro-max-skill` (CLAUDE.md — no SKILL.md exists in that skill;
  searched its `ux-guidelines.csv` / `app-interface.csv`: touch targets 44pt iOS / 48dp Android,
  bottom tabs max 5 items, back behaviour predictable, modals need a clear close).
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4, `full-pass/tip-update-p14-m47.md`,
  `full-pass/tip-update-copy.md`, `full-pass/black-fill-audit.md`,
  `full-pass/repair-black-fill-mobile-a.md`, `NOTES-for-review.md` §2/§5,
  `state-wave3.json` entries M1–M57, and the Wave-3 build scripts `_build/w3-m01-m08.js`,
  `w3-m09-m18.js`, `w3-m19-m28.js`, `w3-m29-m36.js`, `w3-m37-m44.js`, `w3-m45-m53.js`,
  `w3-m54-m61.js` + `w3-dash.js` / `w3-helpers.js` (the scripts are the ground truth for
  structure where live Figma reads were unavailable — see Method note).

## Method note — Figma live reads were blocked for the whole review window

Every `get_metadata` / `get_screenshot` call in this window returned the Figma MCP
Education-plan rate limit ("You've reached the Figma MCP tool call limit on the Education plan"),
including a retry after a 3-minute pause and a background retry loop (one attempt every 5 min,
still limited at the time of writing). Per the task instruction the limit was never hammered:
each attempt was a single call, spaced minutes apart.

So **no new live metadata or screenshot was obtained in this review**. Per-screen verdicts rest on:
1. **Structural analysis of the build scripts** (exact node construction: shell, card widths,
   button instances, text widths, auto-layout parents) — deterministic for layout/overflow questions.
2. **The black-fill repair verification** (`repair-black-fill-mobile-a.md`): 831 bindings rebound,
   full-batch re-probe 57/57 screens, 0 dead paints remaining; post-repair screenshots viewed for
   M1, M2, M7, M15, M19, M21, M49 (0.00% black pixels; M7 0.01% = the intentional SPEC NOTE text).
3. **Tip-builder screenshots** (close-ups, viewed in this review): M2 callout, M7 callout + SPEC NOTE,
   M12 / M16 / M24 / M29 panels; P14/M47 section screenshots recorded in `tip-update-p14-m47.md`.
4. **`state-wave3.json`** M1–M57 entries (names, routes, sizes, source files, verbatim-copy notes).

**Consequence for the counts below:** "PASS" means no defect found on the evidence above.
It is NOT a live-screenshot pass for the 50 screens without a post-repair full screenshot.
A live visual re-check (one screenshot per screen, or at minimum per FAIL screen + a sample of
PASS screens) is still owed once the Figma rate limit clears — see "Not verified live" at the end.
Nothing in this report invents a live observation.

## Verdict (one line)

**48 PASS, 9 FAIL out of 57.** All 9 FAILs are one shared layout defect (two fixed-width
Medium buttons in a 326px card row overflow the card) plus one probable label clip on M45.
The black-fill repair is verified rendered (0 dead bindings, screenshots clean). All six
tip-changed screens in this batch (M2, M7, M12, M16, M24, M29) pass on copy + layout;
M47 passes with one hierarchy note. No new contrast, hierarchy, or navigation defect was found.
Known file-wide items (40px buttons, tab-bar centre clip) are confirmed in scope only, not
re-flagged per screen.

## Per-screen table

Basis codes: **S** = structural (build script + repair binding verification);
**L** = live post-repair full screenshot viewed (repair report); **T** = tip-builder
close-up screenshot viewed in this review. "PASS" = no defect found on that basis.

| Screen | Node | Verdict | Basis | Findings |
|---|---|---|---|---|
| M1 — Welcome | 26:2139 | PASS | L | — |
| M2 — Welcome back / login | 26:2156 | PASS | L + T | Tip callout "Sign-in was cancelled." verbatim, clean. |
| M3 — Create account | 26:2183 | PASS | S | — |
| M4 — Forgot password | 26:2203 | PASS | S | — |
| M5 — Reset password | 26:2222 | PASS | S | — |
| M6 — Verify OTP | 26:2244 | PASS | S | — |
| M7 — Verify your mobile | 26:2261 | PASS | L + T | "Mobile verified." verbatim; SPEC NOTE black-on-yellow by design, readable (F6). |
| M8 — Contact | 26:2295 | PASS | S | — |
| M9 — Notifications | 26:2327 | PASS | S | F5 (Low, verify tab set). |
| M10 — Access denied | 26:2360 | PASS | S | — |
| M11 — Saved changes | 26:2374 | PASS | S | F5 (Low, verify tab set). |
| M12 — Personal calendar | 26:2406 | PASS | S + T | Tip conflict panel verbatim, clean. |
| M13 — My next shifts | 26:2438 | PASS | S | — |
| M14 — My roster | 26:2470 | **FAIL** | S | F1 — "Request leave" + "Find team cover" overflow card. |
| M15 — My Hours | 26:2507 | PASS | L | — |
| M16 — My leave | 26:2540 | PASS | S + T | Tip format panel verbatim, clean. |
| M17 — Attendance PIN | 26:2577 | PASS | S | Long H1 subtitle wraps cleanly (see notes). |
| M18 — Kiosk link | 26:2623 | PASS | S | — |
| M19 — Attendance hub | 26:2657 | **FAIL** | L | F1 — "Clock in" + "Clock out" overflow card (known item, confirmed). |
| M20 — Ratings received | 26:2700 | PASS | S | — |
| M21 — Shift reviews | 26:2733 | PASS | L | — |
| M22 — Team cover | 26:2768 | PASS | S | — |
| M23 — Offer requirements | 26:2802 | **FAIL** | S | F1 — "Review requirements" + "Decline offer" overflow card. |
| M24 — Cancellations and incidents | 26:2840 | PASS | S + T | Tip refund panel verbatim, clean; SPEC NOTE by design (F6). |
| M25 — Manage memberships | 26:2876 | **FAIL** | S | F1 — "Accept" + "Decline" overflow card. |
| M26 — App preferences | 26:2918 | PASS | S | — |
| M27 — Workforce settings | 26:2950 | PASS | S | — |
| M28 — Timesheets | 26:2990 | **FAIL** | S | F1 — "Approve" + "Recalculate" overflow card. |
| M29 — Leave balances | 26:3032 | PASS | S + T | Tip format panel verbatim, clean. |
| M30 — Leave requests | 26:3066 | **FAIL** | S | F1 — "Approve leave" + "Reject leave" overflow card; F7 (Low). |
| M31 — Award preview | 26:3105 | PASS | S | — |
| M32 — Payroll configuration | 26:3137 | PASS | S | — |
| M33 — Payroll-ready export | 26:3169 | PASS | S | — |
| M34 — Work settings | 26:3201 | PASS | S | — |
| M35 — Employment engagements | 26:3234 | PASS | S | Single "Create engagement" button, no overflow. |
| M36 — Roster workspace | 26:3274 | **FAIL** | S | F1 — "Publish revision" + "Validate revision" overflow card. |
| M37 — Explore home | 26:3316 | PASS | S | No tab bar (signed-out browsing) — correct. |
| M38 — Explore blog | 26:3341 | PASS | S | — |
| M39 — Explore news | 26:3353 | PASS | S | — |
| M40 — Explore learning | 26:3365 | PASS | S | — |
| M41 — Explore article | 26:3377 | PASS | S | — |
| M42 — Explore hubs | 26:3389 | PASS | S | — |
| M43 — Explore organisation | 26:3401 | PASS | S | — |
| M44 — Explore talent board | 26:3413 | PASS | S | Sara Ahmed sample profile — known flag, not a defect (F8). |
| M45 — Marketplace home | 26:3431 | **FAIL** | S | F1 — three two-button rows overflow card; F2 — "Catalogue suggestions" probable label clip. |
| M46 — Marketplace item detail | 26:3472 | PASS | S | — |
| M47 — My listings | 26:3490 | PASS | S + T | New "Scheduled widening" section clean; F9 (Info) on missing "Audience widening". |
| M48 — Marketplace exchanges | 26:3507 | PASS | S | — |
| M49 — New listing wizard | 26:3522 | PASS | L | 6 step cards, hierarchy consistent. |
| M50 — Ethical marketplace access | 26:3550 | PASS | S | "Submit / update approval" is FILL, no clip. |
| M51 — Ethical inventory | 26:3573 | PASS | S | Two-button row sits in content (358), not a card — fits. |
| M52 — Ethical listings | 26:3606 | PASS | S | — |
| M53 — Ethical transfers | 26:3623 | **FAIL** | S | F1 — "Documents" + "Transfer actions" overflow card. |
| M54 — Finance home | 27:625 | PASS | S | — |
| M55 — Finance BAS | 27:638 | PASS | S | — |
| M56 — Finance customers | 27:650 | PASS | S | — |
| M57 — Finance expenses | 27:666 | PASS | S | — |

**Counts: 48 PASS, 9 FAIL (M14, M19, M23, M25, M28, M30, M36, M45, M53).**

## Findings

### F1 — Medium (NEW scope — same root cause as known M19): two fixed-width Medium buttons overflow their card
- **Screens:** M14, M19, M23, M25, M28, M30, M36, M45 (3 rows), M53.
- **Evidence (structural, deterministic):** `w3-dash.js` — "Button variants are FIXED 160w — long
  verbatim labels clip"; `btn()` creates the library instance with no resize. `dashRow` gap is 12.
  `mobCard` inner width is 326 (358 card − 2×16 padding). Two Medium buttons in one card row =
  160 + 12 + 160 = **332 > 326 — 6px overflow**; the second button's right edge runs past the
  card edge (and past the card's 1px border). Rows in `content` (358 wide) fit — that is why M51
  passes and only card rows fail. M19 is the screenshot-confirmed precedent: the repair report
  records "Clock out" looking clipped at the card edge on the viewed post-repair screenshot.
  The same arithmetic applies verbatim to the other eight screens; the only difference is that
  their full screenshots were not re-taken in this window (rate limit), so each still needs a
  live-screenshot confirm — but the overflow follows from the construction, not from rendering.
- **Rows:** M14 "Request leave" / "Find team cover"; M19 "Clock in" / "Clock out";
  M23 "Review requirements" / "Decline offer"; M25 "Accept" / "Decline";
  M28 "Approve" / "Recalculate"; M30 "Approve leave" / "Reject leave";
  M36 "Publish revision" / "Validate revision";
  M45 "Filters" / "My listings", "Exchanges" / "Internal transfers",
  "Clear filters" / "Show results"; M53 "Documents" / "Transfer actions".
- **Fix (for fixers):** use the existing `btnWide` + FILL pattern (`w3-dash.js` L61–66) so the
  pair shares 326px, or stack the two buttons vertically FILL (the pattern already used for
  Large buttons on M1/M2). Do not shrink the labels — copy is verbatim. Component-level fix
  preferred: one fix covers all nine screens. Single-button rows and FILL buttons are unaffected.
- **Not in this finding:** M21 "Save shift review", M35 "Create engagement", M51 "Lookup catalogue"
  are single Medium buttons in a row/card — 160 ≤ 326, no overflow.

### F2 — Medium (NEW, needs live confirm): M45 "Catalogue suggestions" button label probably clips inside the button
- **Screen:** M45, actions card, third row (single Medium button, no FILL).
- **Evidence:** same fixed-160w premise as F1. "Catalogue suggestions" is 21 chars; at Inter
  SemiBold 14 (≈7.4px/char) the text alone is ≈155px, +32px button padding ≈ **187px > 160px**.
  The builder's own note says long verbatim labels clip on these variants. By the same estimate
  the other long single labels fit ("Save shift review" / "Validate revision" ≈158px, borderline
  but inside; "Lookup catalogue" / "Transfer actions" ≈150px). This one is the only clear
  over-budget single label in the batch.
- **Fix:** same as F1 — FILL the button in its row (it is alone in the row, so FILL costs nothing),
  or use `btnWide`. Confirm with a live screenshot before/after; if the variant actually hugs
  content, the finding is void and the button simply renders wider than 160.

### F3 — Low (KNOWN file-wide, confirmed — not re-flagged per screen)
- **Mobile buttons 40px vs 44/48pt minima.** Library record (`state-library.json`):
  Button sizes 48/40/32 (Large/Medium/Small). Medium (40px) is below the iOS 44pt and Android
  48dp minima from the ui-ux-pro-max skill; Large (48px) passes. Every Medium button in the
  batch inherits this — component-level, one fix. TextFields are 48px and pass.
  Not counted as a per-screen FAIL because the task brief says not to re-flag it per screen.

### F4 — Low/Medium (KNOWN, scope verified): tab-bar centre "Post shift" label clipped
- **Scope in this batch: 27 screens** — every screen whose `mobShell` call passes a tab set:
  M9, M11, M12–M36 (M9/M11 use the default owner order; M12–M36 use WORKER_TABS
  Home/Shifts/Roster/Chat/More). **Not affected:** M1–M8, M10 (tabs=false), M37–M57 (tabs=false).
- **Evidence:** `Nav/ShellTabBar` (11:69) is a single component with a "centre hero raised navy
  circle" (library record; code-verified hero rule). The repair report records the middle tab
  rendering as a large dark-navy circle with its label clipped/overlapped beneath it on M15, M19,
  M21 (viewed screenshots) "and presumably all tabbed screens" — the construction is identical
  on all 27, so the scope holds. Component-level fix (one component, 27 screens).
- **Note:** the hero circle itself is by design (code rule: hero only when 5 tabs and middle tab
  is hero); only the label clipping is the defect.

### F5 — Low (verify): M9 / M11 use default owner tab labels while neighbours use worker tabs
- **Screens:** M9 (Notifications), M11 (Saved changes) — `mobShell` with no tabs argument, so the
  default owner order (Home/Shifts/Post shift/Chat/More) renders, while M12–M36 render WORKER_TABS
  (Home/Shifts/Roster/Chat/More). A worker moving from Notifications to My roster would see the
  centre tab change from "Post shift" to "Roster" — inconsistent navigation within one persona's flow.
- **Caveat:** M9/M11 may be intentionally role-agnostic (Notifications is all-roles). Flagged as
  verify-only: confirm the intended persona/tab set; if role-agnostic is intended, no change.
  Not a FAIL — no clipping or breakage, only a consistency question.

### F6 — Not a defect (confirmed): M7 / M24 SPEC NOTE black-on-yellow text
- M7 node `63:2971` ("Verified state only — no delayed redirect…") and the M24 note
  ("SPEC NOTE — refund remedy gating") are literal black 12px text on a pale-yellow note
  (`#FFF8E1` fill), by design — annotation, not product UI, readable, and the black-fill repair
  deliberately skipped SPEC NOTE subtrees. The M7 post-repair screenshot shows the note intact
  and readable. Do not "fix" by rebinding.

### F7 — Low (record only): M30 Approve/Reject row stays tappable under the error state
- Per NOTES-for-review §1 (product decision owed): the 401 leave copy has no sign-in affordance
  and on M30 the Approve/Reject row stays tappable under the error. UI/UX note only — the
  destructive action should be disabled or the error should carry the sign-in path; needs
  Eslam's product decision, not a Figma fix in this pass. M30 already FAILs on F1.

### F8 — Info (known flag, not a defect): M44 sample profile
- "Sara Ahmed — Pharmacist · Gold Coast QLD · AHPRA verified" is the code's sample profile;
  the screen itself labels it as an example to replace with live board data when captured.
  Hierarchy and layout are fine. Same flag as P03 (NOTES §2).

### F9 — Info: M47 "Scheduled widening" hierarchy note
- The new section (title Outfit SemiBold 15, two DataRows, caption "Shown only when widening
  steps are pending.") renders cleanly per the tip builder's screenshot; frame grew
  390×432 → 390×605 with no overlap. **But** the delta places it *above* the existing
  "Audience widening" section, and that section does not exist in the Figma build — the Manage
  listing card previously held only heading + subtitle, so "Scheduled widening" is now the first
  (only) content section. The intended order can't be verified until "Audience widening" is
  built; as drawn, the hierarchy reads correctly on its own. Row dates ("12 Dec 2026, 09:00 am",
  "19 Dec 2026, 09:00 am") are example values in the code's `dateLabel` en-AU format, not real data.
  Not a FAIL.

## Tip-changed screens in this batch — verification

| Screen | Tip change (delta §3–§4) | Check |
|---|---|---|
| M2 | Error "Sign-in was cancelled." (AuthContext) | Callout `63:2966`, 326×45 inside form card (exact fit), screenshot viewed — clean, copy verbatim. PASS. |
| M7 | "Mobile verified." (was "Mobile verified! Redirecting..."); no delayed redirect | Callout `63:2968` + SPEC NOTE `63:2970`, screenshots viewed — clean, copy verbatim. PASS. |
| M12 | Zoned times, "Time unavailable", conflict copy (singular/plural, mobile wording without "Review the affected work…") | Panel `63:2972`, 358×233, screenshot viewed — all three lines verbatim, no clip. PASS. |
| M16 | Recorded-time en-AU format + "1 hour" singular | Panel `63:2977`, 358×139, screenshot viewed — "4 Dec 2026, 10:30:00 am AEST" and "1 hour" verbatim. PASS. |
| M24 | "Worker cancellation pay", refund copy, fallback "Request the approved platform remedy…", "Total cancellation pay", "Platform booking-fee refunds are separate." | Panel `63:2985`, 358×342, screenshot viewed — all lines verbatim, no clip; SPEC NOTE on remedy hiding is annotation (F6). PASS. |
| M29 | Same format panel as M16 | Panel `63:2994`, 358×139, screenshot viewed — identical, verbatim. PASS. |
| M47 | NEW "Scheduled widening" section (layout change) | Section `63:3014`, 324×163 inside Manage listing card; rows "Organisation" / "12 Dec 2026, 09:00 am", "Platform owners" / "19 Dec 2026, 09:00 am"; tip screenshot viewed — clean white card, no clip/overlap; rest of screen unchanged. PASS (see F9). |

No non-verbatim copy was spotted on any tip screen. No contradiction / P10 UI was touched
(record only, per brief). M47's section title size (Outfit SemiBold 15) is a documented
judgement call (no nested-section-title precedent in the mobile build) and reads correctly
between the 13px body and 17px card title — no change recommended.

## Black-fill repair — rendering verified

- Repair rebound **831 dead bindings on M1–M57** (326 fills + 98 strokes + 407 texts);
  full-batch re-probe afterwards: **57/57 screens, 0 dead paints remaining**.
- Spot check: M2 "Welcome back" text `26:2163` now resolves `var(--ct-text-primary) #06123a`
  (was `{}` dead before repair); M2 root resolves bg/page `#f7f9fc`, bg/surface `#ffffff`,
  border/default `#e5ecf7`, text/primary `#06123a`, text/secondary `#5e6b8d`, text/muted `#525d7a`.
- Post-repair screenshots viewed (repair report): M1, M2, M7, M15, M19, M21, M49 — all
  white/readable, 0.00% black pixels (M7 0.01% = intentional SPEC NOTE text, F6).
- The repaired rendering is therefore verified as far as the evidence goes; the only
  rendering item still open is the live-screenshot re-check per screen (rate limit, below).

## Cross-cutting checks (all 57 screens)

- **Layout / shell:** every screen is 390 wide; shell is header 56px + content (16px sides,
  20px top, 16px gaps) + optional tab bar. Cards 358 wide, 16px padding, 16px radius, 10px gaps.
  H1 Outfit SemiBold 24/28, subtitle Inter 14/21 secondary, card title Outfit SemiBold 17/22,
  body Inter 13/19 secondary — consistent hierarchy across the batch, no screen breaks it.
- **Readability / contrast (computed from the resolved variable values):** text/primary
  `#06123a` on white **18.18:1**; text/secondary `#5e6b8d` on white **5.30:1** (5.02:1 on
  bg/page `#f7f9fc`); text/muted `#525d7a` on white **6.55:1**; white on navy `#021f4c`
  **16.12:1**; violet `#421cad` on white **10.49:1**. All pass WCAG AA (4.5:1) for body text.
- **Touch targets:** Large buttons 48px and TextFields 48px pass; Medium buttons 40px do not
  (F3, known file-wide). No other sub-44px tappable element was found in the construction.
- **Flow / navigation:** auth flow M1 → M2/M3 → M4/M5/M6/M7 is ordered and consistent (no tab
  bar while signed out — correct); worker screens M12–M36 share one tab set; explore M37–M44
  and marketplace/finance M45–M57 correctly have no tab bar (signed-out / parity screens).
  No dead-end or trapped screen found; no modal without a close was built in this batch.
- **Clipped / overlapping text:** none found except F1/F2/F4. All free text is width-358 (or
  326 in cards) with HEIGHT auto-resize, so long copy wraps rather than clips — e.g. M17's
  long subtitle and M22's long card title wrap cleanly by construction.
- **Dynamic-structure honesty:** screens whose content is API data (M9, M13, M15, M20, M38–M43,
  M48, M54–M57, etc.) label rows as dynamic structure and invent no specimen data — correct
  per the build convention; real content density can't be judged until live data is captured.
- **Route-label mismatches (NOTES §5, labelling only):** M6/M7 vs the single `/verify-otp` route,
  M18 `/kiosk-pairing` vs `/kiosk-link`, M21 recorded as `/profile/ratings/history` while live
  Figma copy proves it is `/shift-reviews`, M23–M26/M28–M36 short labels vs `/workforce/…`
  routes. None of these is a screen defect; fix the labels/records when the state file is next updated.

## Not verified live (owed once the Figma rate limit clears)

1. **Full screenshots for 50 of 57 screens** — only M1, M2, M7, M15, M19, M21, M49 have a
   viewed post-repair full screenshot. The rest passed structurally; a live screenshot per
   screen (or at minimum per FAIL screen + a PASS sample) is still needed to close the gate.
2. **F1 live confirm per screen** — the overflow is proven by construction, but each of the
   eight screens other than M19 should have its clipped edge seen on a screenshot.
3. **F2 live confirm** — whether the M45 "Catalogue suggestions" label actually clips depends
   on the Button variant's text behaviour; one screenshot settles it.
4. **Live-app verification** — all screens are from-code, not live renders (deploy limited);
   unchanged from the standing position in NOTES-for-review §3.

## For fixers (priority order)

1. **F1 (9 screens):** make the two-button card rows share the 326px inner width (btnWide+FILL)
   or stack them — one component/pattern fix, nine screens.
2. **F2 (M45):** FILL the "Catalogue suggestions" button; confirm on screenshot.
3. **F4 (27 screens, component-level):** fix the ShellTabBar centre label clipping (11:69).
4. **F3 (file-wide, component-level):** raise Medium buttons from 40px toward 44/48pt (separate
   decision — touches the whole library, not just this batch).
5. **F5 / F7:** product decisions (tab set for M9/M11; M30 error-state affordance) — Eslam, not Figma.
