# Marketer review — Mobile batch A (M1–M57) — Front Package Step 2 (trio-a)

- **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Branch tip:** `567ff208` (PR #283, `phase3/acceptance-20261202`)
- **Reviewer role:** Marketer only (trio-a). Read-only in Figma; no edits made, no copy changed.
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4, `full-pass/tip-update-p14-m47.md`,
  `full-pass/tip-update-copy.md`, `full-pass/repair-black-fill-mobile-a.md`,
  `NOTES-for-review.md` §2/§5, `state-wave3.json` entries M1–M57.
- **Copy source:** the Wave-3 build scripts `_build/w3-m01-m08.js`, `w3-m09-m18.js`,
  `w3-m19-m28.js`, `w3-m29-m36.js`, `w3-m37-m44.js`, `w3-m45-m53.js`, `w3-m54-m61.js`
  (copy verbatim from code at the locked head — the exact strings drawn on each screen),
  plus the tip-builder reports for the seven tip-changed screens.

## Method note — Figma live reads were blocked for the whole review window

Every Figma MCP call in this window returned the Education-plan rate limit
("You've reached the Figma MCP tool call limit on the Education plan"): one
`use_figma` text-dump call, then a 5-minute pause and one retry, then one single
`get_screenshot` probe on M47 — all three limited. Per the task instruction the
limit was never hammered; no further Figma calls were made.

So **no new live metadata or screenshot was obtained in this review**. Per-screen
verdicts rest on:
1. **Verbatim copy from the build scripts** (deterministic — the strings the scripts
   drew on each screen, taken from code).
2. **Tip-builder close-up screenshots, viewed in this review:** M2 callout, M7 callout
   + SPEC NOTE, M12 panel, M16 panel, M24 panel, M29 panel — all clean and legible.
3. **The black-fill repair verification** (`repair-black-fill-mobile-a.md`): 831 bindings
   rebound, full-batch re-probe 57/57 screens, 0 dead paints remaining; post-repair
   full screenshots viewed for M1, M2, M7, M15, M19, M21, M49 (0.00% black pixels;
   M7 0.01% = the intentional SPEC NOTE text).
4. **The sibling UI/UX review** (`full-pass/review-mobile-a-uiux.md`) for layout evidence
   only (its F1 overflow arithmetic and F4 tab-bar scope); every marketer verdict below
   is my own judgement on the copy and the screen's job — where I rely on its structural
   evidence I say so.

**Consequence for the counts below:** "PASS" means no marketing defect found on the
evidence above. It is NOT a live-screenshot pass for the 50 screens without a viewed
post-repair full screenshot. A live visual re-check (one screenshot per screen, or at
minimum per FAIL screen + a PASS sample) is still owed once the Figma rate limit
clears — see "Not verified live" at the end. Nothing in this report invents a live
observation. No copy was changed; all wording suggestions are for fixers / Eslam.

## Verdict (one line)

**47 PASS, 10 FAIL out of 57.** Nine FAILs are the same clipped two-button card row
the UI/UX review proved structurally (F1: the screen's own actions are cut off, so the
screen cannot do its job); the tenth (M26) is the weakest copy in the batch — a body
line that restates its own title and names nothing. All seven tip-changed screens in
this batch pass on copy; the tip copy is verbatim and reads cleanly. The black-fill
repair is verified rendered (0 dead bindings; every tip close-up I viewed reads
correctly). No new off-brand voice was found — the batch speaks plain Australian
English, names the reader's role on each screen, and states real rules instead of
hiding them. Three screens carry an internal decision tag (`GM-06-Q07` / `GM-08-Q11`)
inside user-facing copy — recorded only, not changed (contradictions, per brief).

## Per-screen table

Basis codes: **C** = verbatim copy from the build script; **T** = tip-builder close-up
screenshot viewed in this review; **L** = post-repair full screenshot viewed (repair
report); **U** = layout evidence from the sibling UI/UX review (F1/F4). "PASS" = no
marketing defect found on that basis.

| Screen | Node | Verdict | Basis | Findings |
|---|---|---|---|---|
| M1 — Welcome | 26:2139 | PASS | C + L | Strongest value line in the batch (K1). |
| M2 — Welcome back / login | 26:2156 | PASS | C + L + T | Tip callout verbatim, clean (K2). K3 (Low). |
| M3 — Create account | 26:2183 | PASS | C | Best role split in the batch. |
| M4 — Forgot password | 26:2203 | PASS | C | — |
| M5 — Reset password | 26:2222 | PASS | C | — |
| M6 — Verify your email | 26:2244 | PASS | C | Route-label mismatch is record-only. |
| M7 — Verify your mobile | 26:2261 | PASS | C + L + T | "Mobile verified." verbatim, clean. K4 (Low). |
| M8 — Contact ChemistTasker | 26:2295 | PASS | C | — |
| M9 — Notifications | 26:2327 | PASS | C | K5 (Low, empty state). |
| M10 — Access denied | 26:2360 | PASS | C | Best error screen in the batch. |
| M11 — Saved changes | 26:2374 | PASS | C | Thin but clear. |
| M12 — Personal calendar | 26:2406 | PASS | C + T | Tip conflict panel verbatim, clean; reassuring copy. |
| M13 — My next shifts | 26:2438 | PASS | C | Good empty state. |
| M14 — My roster | 26:2470 | **FAIL** | C + U | K6 — "Request leave" / "Find team cover" clipped (F1). |
| M15 — My Hours | 26:2507 | PASS | C + L | — |
| M16 — My leave | 26:2540 | PASS | C + T | Tip format panel verbatim, clean. K7 (Medium, internal tag). |
| M17 — Attendance PIN | 26:2577 | PASS | C | Best instructional copy in the batch. |
| M18 — Kiosk link | 26:2623 | PASS | C | Route-label mismatch is record-only. |
| M19 — Attendance hub | 26:2657 | **FAIL** | C + L + U | K6 — "Clock in" / "Clock out" clipped (F1, screenshot-confirmed). K8 (Low, list subtitle). |
| M20 — Ratings received | 26:2700 | PASS | C | K9 (Low, "rating inbox" line). |
| M21 — Shift reviews | 26:2733 | PASS | C + L | Direct question, good. State-record error is record-only. |
| M22 — Team cover | 26:2768 | PASS | C | Key guarantee stated ("stays assigned until replacement"). K10 (Low). |
| M23 — Offer requirements | 26:2802 | **FAIL** | C + U | K6 — "Review requirements" / "Decline offer" clipped (F1). |
| M24 — Cancellations and incidents | 26:2840 | PASS | C + T | Tip refund panel verbatim, clean; pay/refund distinction now explicit. K11 (Medium, consent line). |
| M25 — Manage memberships | 26:2876 | **FAIL** | C + U | K6 — "Accept" / "Decline" clipped (F1). The screen's whole job is that decision. |
| M26 — App preferences | 26:2918 | **FAIL** | C | K12 — only body line restates the title; names no preference. |
| M27 — Workforce settings | 26:2950 | PASS | C | — |
| M28 — Timesheets | 26:2990 | **FAIL** | C + U | K6 — "Approve" / "Recalculate" clipped (F1). K7 (Medium, internal tag). |
| M29 — Leave balances | 26:3032 | PASS | C + T | Tip format panel verbatim, clean. |
| M30 — Leave requests | 26:3066 | **FAIL** | C + U | K6 — "Approve leave" / "Reject leave" clipped (F1). K13 (record-only, 401 affordance). |
| M31 — Award preview | 26:3105 | PASS | C | Thin but clear. |
| M32 — Payroll configuration | 26:3137 | PASS | C | Binary choice is the whole screen; clear. |
| M33 — Payroll-ready export | 26:3169 | PASS | C | Good empty state with a next step. |
| M34 — Work settings | 26:3201 | PASS | C | Same 0–168 rule as M27 — consistent, not a defect. |
| M35 — Employment engagements | 26:3234 | PASS | C | Strong trust copy ("never rewritten"). |
| M36 — Roster workspace | 26:3274 | **FAIL** | C + U | K6 — "Publish revision" / "Validate revision" clipped (F1). K7 (Medium, internal tag). K8 (Low, list subtitle). |
| M37 — Explore home | 26:3316 | PASS | C | Best discovery screen. K14 (Low, webview error line). |
| M38 — Explore blog | 26:3341 | PASS | C | — |
| M39 — Explore news | 26:3353 | PASS | C | — |
| M40 — Explore learning | 26:3365 | PASS | C | — |
| M41 — Explore article | 26:3377 | PASS | C | Thinnest Explore screen; nothing to judge until a live article renders. |
| M42 — Community hubs | 26:3389 | PASS | C | Handoff explained. |
| M43 — Organisation profile | 26:3401 | PASS | C | — |
| M44 — Explore talent board | 26:3413 | PASS | C | "Verified" trust word + booking CTA. Sara Ahmed sample is a known flag, not a defect. |
| M45 — Marketplace home | 26:3431 | **FAIL** | C + U | K6 — three two-button rows clipped (F1) + K15 "Catalogue suggestions" probable clip (F2). |
| M46 — Listing detail | 26:3472 | PASS | C | Trust + scope stated well. K16 (Low, "from code" phrasing). |
| M47 — My listings | 26:3490 | PASS | C | Tip section clean; good empty state + "Add item" CTA. K17 (Info, Audience widening missing). |
| M48 — Marketplace exchanges | 26:3507 | PASS | C | Good empty state. |
| M49 — New listing wizard | 26:3522 | PASS | C + L | Best flow-selling screen: 6 steps, each explained in one line. K18 (Low, closing line). |
| M50 — Ethical marketplace access | 26:3550 | PASS | C | Best gating copy: honest "not open yet", no false promise. |
| M51 — Ethical inventory | 26:3573 | PASS | C | Best process copy: two-stage import explained. |
| M52 — Ethical listings | 26:3606 | PASS | C | Careful S8 scoping. |
| M53 — Ethical transfers | 26:3623 | **FAIL** | C + U | K6 — "Documents" / "Transfer actions" clipped (F1). |
| M54 — Finance home | 27:625 | PASS | C | Wayfinding list works. K19 (Low, empty subtitle). |
| M55 — Finance BAS | 27:638 | PASS | C | "Estimate" is honest; inputs named. |
| M56 — Finance customers | 27:650 | PASS | C | "Reusable" value + ABN verification named. |
| M57 — Finance expenses | 27:666 | PASS | C | Receipt evidence named. |

**Counts: 47 PASS, 10 FAIL (M14, M19, M23, M25, M26, M28, M30, M36, M45, M53).**

## Findings

### K1 — What good looks like (M1, no action)
- "Locum shifts. Pharmacy teams. Better together." + "Find pharmacy work, discover
  talent and keep your team connected." Names both sides of the marketplace in one
  breath — the ChemistTasker core rule (everybody posts from both sides) is visible
  on the first screen. "Explore ChemistTasker — Browse the public boards and learning
  hub without signing in." lowers the barrier before asking for an account. Keep as
  the voice benchmark for the batch.

### K2 — Tip copy verified verbatim and clean (M2, M7, M12, M16, M24, M29 — no action)
- M2 callout "Sign-in was cancelled." (red error callout, viewed); M7 "Mobile verified."
  (green success callout, viewed) + SPEC NOTE "Verified state only — no delayed redirect;
  the root auth gate chooses the next screen." (yellow note, viewed, readable — annotation,
  not product UI); M12 conflict panel, singular + plural + "Times render in the device
  timezone. Unparseable values show "Time unavailable"." (viewed); M16/M29 format panels
  "Recorded-time format (en-AU, with seconds): 4 Dec 2026, 10:30:00 am AEST" /
  "Leave balances use the singular form: 1 hour" (viewed, identical on both screens);
  M24 refund panel "Worker cancellation pay: {amount} AUD" + partial-refund copy +
  "Request the approved platform remedy for this booking." + "Total cancellation pay:
  {amount} AUD" + "Platform booking-fee refunds are separate." (viewed).
- All six are verbatim against `delta-567ff208.md` §3.3/§3.5/§3.7, no clipping, no overlap.
  The M24 distinction between worker pay and platform-fee refunds is now explicit in
  plain language — that is the tip change doing its marketing job. The `{amount}` /
  `{n}` tokens are template placeholders in the schematic, not live copy.

### K3 — Low: M2 shows two mutually exclusive success states stacked
- Screen: M2. Evidence: build script draws both "Password updated. Sign in with your
  new password." and "Email verified. Sign in with your password to continue." in the
  same form card. Each line is true after its own flow; drawn together they read as
  two different reasons to sign in at once. This is the shell's states-documentation
  convention, not live behaviour — confirm the live screen shows only the state that
  applies. No Figma change proposed.

### K4 — Low: M7's subtitle promises mobile-only, the form asks for identity too
- Screen: M7. Evidence: subtitle "Confirm your mobile number to complete account
  verification." but the form collects first name, last name, username and mobile
  number. The body line does explain it ("Confirm your legal name, username and mobile
  number to open your workspace.") — so the reader is not misled, but the first line
  undersells the ask. Suggested wording for fixers (report only, not applied):
  "Confirm your details and mobile number to open your workspace."

### K5 — Low: M9 has no empty-state copy
- Screen: M9. Evidence: the only body lines describe mechanics ("Notifications are
  loaded on every focus, and any unread items are marked read."). A reader with no
  notifications learns how the inbox works, not that they are caught up. Confirm the
  code carries an empty state ("No notifications yet" / "You're all caught up") — if
  it does, draw it; if it doesn't, that is a product gap, not a Figma defect.

### K6 — Medium (NEW, shared root cause): the screen's own actions are clipped — 9 screens
- **Screens:** M14, M19, M23, M25, M28, M30, M36, M45 (three rows), M53.
- **Marketer's reading:** these are not cosmetic clips. On each screen the clipped row
  *is* the conversion: M14 request-leave / find-cover, M19 clock in/out, M23 review /
  decline an offer, M25 accept / decline a membership, M28 approve a timesheet, M30
  approve / reject leave, M36 publish a roster revision, M45 the marketplace navigation,
  M53 transfer documents / actions. A worker on the go who cannot read or trust the
  tap target for the one thing they came to do will not do it. That is why these are
  FAILs from the marketing side, not just layout notes.
- **Evidence (structural, from the sibling UI/UX review):** `w3-dash.js` — "Button
  variants are FIXED 160w — long verbatim labels clip"; `mobCard` inner width 326;
  two Medium buttons + 12 gap = 332 > 326 (6px overflow). M19 is the screenshot-
  confirmed precedent (repair report: "Clock out" running to the card edge).
- **Fix (for fixers):** same as the UI/UX review's F1 — make the pair share the 326px
  (btnWide + FILL) or stack vertically. Do not shrink the labels — copy is verbatim.
  Component-level fix preferred: one fix covers all nine screens.

### K7 — Medium (record only — contradiction, do not change): internal decision tags in user-facing copy
- **Screens:** M16 ("Leave requests relate to the roster: approved leave that clashes
  with a roster blocks publish (GM-06-Q07, as shipped)."), M28 ("No set-as-rostered
  control is offered (GM-08-Q11, as shipped)."), M36 ("An approved leave clash blocks
  publish — blocking error, not a warning (GM-06-Q07, as shipped).").
- The plain-language rule in each sentence is genuinely useful — a worker/owner needs
  to know a leave clash blocks publish, and that there is no set-as-rostered shortcut.
  The parenthetical `(GM-06-Q07, as shipped)` / `(GM-08-Q11, as shipped)` is internal
  trace jargon that means nothing to the reader and breaks the voice. These sentences
  document the v2-trace contradictions, so per the brief they are recorded only and
  not changed here. Recommendation for Eslam/fixers: keep the rule sentence, drop only
  the parenthetical tag — no product decision needed for that, but the underlying
  contradictions (GM-06-Q07, GM-08-Q11) still await his ruling per NOTES-for-review §1.

### K8 — Low: M19 / M36 subtitles are feature inventories, not value lines
- M19: "Clock in/out, published roster, kiosk status, location check, corrections,
  exceptions, manager reviews and decisions." M36: "Full roster manager: build,
  validate, publish, copy week, coverage, approvals, audit, templates, staff, shift
  editor." Both are hub screens, so a list is doing wayfinding work — acceptable —
  but neither says what the reader gets. If either is ever rewritten, lead with the
  outcome ("See your roster, clock in, and fix anything in one place.") rather than
  the catalogue. No change proposed in this pass.

### K9 — Low: M20 "Choose a valid pharmacy rating inbox." is unexplained
- Screen: M20. Evidence: the line sits under "No ratings yet / 0 reviews" with no
  actor and no path — who chooses, where, and when? It reads like a validation error
  shown by default. Confirm when it appears in code; if it is an error state, it
  should not read as the screen's standing copy.

### K10 — Low: M22's instruction line is clunky
- Screen: M22. Evidence: "Choose a pharmacy — Open team cover from your roster or a
  current invitation." The em-dash joins two different instructions. The card's main
  sentence is strong (the "stays assigned until replacement" guarantee) — this line
  only needs splitting: "Choose a pharmacy to continue." + "Or open team cover from
  your roster or a current invitation." Report only.

### K11 — Medium: M24's replacement-consent line states no consequence
- Screen: M24. Evidence: "Replacement referral — I consent to the pharmacy
  considering me as the suggested replacement". A worker is being asked to consent
  with no line saying what happens next (am I contacted? can I decline? does it
  commit me to the shift?). Consent copy without a consequence is a trust gap on a
  screen that is otherwise now very clear about money. Suggested addition for fixers
  (report only): one line under the consent — e.g. what the pharmacy does with the
  referral and that the worker can still decline. Do not invent the product rule;
  confirm it in code first.

### K12 — Low, the batch's weakest copy: M26's only body line restates its title — FAIL
- Screen: M26. Evidence: title "App preferences", subtitle "App-level preferences,
  including notification permission.", card "Preferences" + body "Notification
  permission and app preferences are set here." The body line says nothing the title
  and subtitle have not already said, and no preference is ever named. Every other
  thin screen in the batch at least names what is inside (M54 lists its sections;
  M32 states the Enabled/Disabled choice). Fix: draw the actual preference rows —
  at minimum the notification-permission control the subtitle promises — so the
  screen shows the reader something to do.

### K13 — Record only: M30 Approve/Reject row stays tappable under the error state
- Per NOTES-for-review §1 (product decision owed by Eslam): the 401 leave copy has no
  sign-in affordance and on M30 the Approve/Reject row stays tappable under the error.
  M30 already FAILs on K6. No Figma fix in this pass.

### K14 — Low: M37 carries a webview error line
- Screen: M37. Evidence: "The website could not be opened. Please check your
  connection and retry." drawn under the Explore cards. It is code-verbatim, but it
  reads oddly on a native Explore home — confirm in code when it shows (webview
  fallback?) and whether it belongs on this screen at all.

### K15 — Medium (needs live confirm): M45 "Catalogue suggestions" probably clips
- Screen: M45. Evidence (from the sibling UI/UX review's F2): same fixed-160w
  premise as K6; "Catalogue suggestions" (21 chars, ≈155px text + ≈32px padding
  ≈187px > 160px). M45 already FAILs on K6; this row would fail on its own if the
  Button variant does not hug content. One screenshot settles it once the rate limit
  clears.

### K16 — Low: M46 "Price modes Free / Swap / AUD from code."
- Screen: M46. Evidence: the trailing "from code" is builder annotation leaking into
  drawn copy. Should read "Price modes: Free / Swap / AUD." (report only).

### K17 — Info: M47 "Scheduled widening" reads correctly, but its intended order cannot be verified
- Screen: M47. Evidence (`tip-update-p14-m47.md`): the new section (title Outfit
  SemiBold 15, rows "Organisation" / "12 Dec 2026, 09:00 am" and "Platform owners" /
  "19 Dec 2026, 09:00 am", caption "Shown only when widening steps are pending.")
  renders as a clean white card; frame grew 390×432 → 390×605 with no overlap; the
  rest of the screen is unchanged. But the delta places it *above* the existing
  "Audience widening" section, and that section does not exist in the Figma build —
  the Manage listing card previously held only heading + subtitle — so "Scheduled
  widening" is now the first (only) content section. As drawn, the hierarchy reads
  correctly on its own, and the empty state ("No listings yet — Create your first
  Marketplace listing." + "Add item") is good. The intended order can only be
  verified once "Audience widening" is built. Row dates are example values in the
  code's `dateLabel` en-AU format, not real data. Not a FAIL.

### K18 — Low: M49's closing line reads like a closed-service notice
- Screen: M49. Evidence: "You can still browse listings. Check back soon to list
  your own." sits under a 6-step create-listing wizard. If it is an eligibility gate
  (shown only when the reader cannot list yet), it is fine — confirm when it shows
  in code; if it shows to everyone, it undercuts the wizard above it.

### K19 — Low: M54's subtitle adds nothing to its title
- Screen: M54. Evidence: title "Finance", subtitle "Finance workspace". The card
  below does the real work (listing the sections). Suggested wording for fixers
  (report only): "Invoices, expenses and BAS in one place." — do not apply without
  confirming it matches the code's scope.

## Tip-changed screens in this batch — verification

| Screen | Tip change (delta §3–§4) | Check |
|---|---|---|
| M2 | Error "Sign-in was cancelled." (AuthContext) | Callout `63:2966`, screenshot viewed — verbatim, clean. PASS. |
| M7 | "Mobile verified." (was "Mobile verified! Redirecting..."); no delayed redirect | Callout `63:2968` + SPEC NOTE `63:2970`, screenshots viewed — verbatim, clean. PASS. |
| M12 | Zoned times, "Time unavailable", conflict copy (mobile wording, no "Review the affected work…") | Panel `63:2972`, screenshot viewed — all three lines verbatim, no clip. PASS. |
| M16 | Recorded-time en-AU format + "1 hour" singular | Panel `63:2977`, screenshot viewed — "4 Dec 2026, 10:30:00 am AEST" and "1 hour" verbatim. PASS. |
| M24 | "Worker cancellation pay", refund copy, fallback "Request the approved platform remedy…", "Total cancellation pay", "Platform booking-fee refunds are separate." | Panel `63:2985`, screenshot viewed — all lines verbatim, no clip. PASS. |
| M29 | Same format panel as M16 | Panel `63:2994`, screenshot viewed — identical, verbatim. PASS. |
| M47 | NEW "Scheduled widening" section (layout change) | Section `63:3014`, 324×163 inside Manage listing card; tip screenshot recorded clean; rest of screen unchanged. PASS (see K17). |

No non-verbatim copy was spotted on any tip screen. No contradiction / P10 UI was
touched (record only, per brief). M47's section title size (Outfit SemiBold 15) is a
documented judgement call (no nested-section-title precedent in the mobile build) and
reads correctly between the 13px body and the 17px card title — no change recommended.

## Black-fill repair — rendering verified (from the evidence available)

- Repair rebound **831 dead bindings on M1–M57** (326 fills + 98 strokes + 407 texts);
  full-batch re-probe afterwards: **57/57 screens, 0 dead paints remaining**.
- Spot check: M2 "Welcome back" text `26:2163` now resolves `var(--ct-text-primary)
  #06123a` (was `{}` dead before repair); M2 root resolves bg/page `#f7f9fc`,
  bg/surface `#ffffff`, border/default `#e5ecf7`, text/primary `#06123a`,
  text/secondary `#5e6b8d`, text/muted `#525d7a`.
- Post-repair full screenshots viewed (repair report): M1, M2, M7, M15, M19, M21, M49 —
  all white/readable, 0.00% black pixels (M7 0.01% = intentional SPEC NOTE text).
- Tip close-ups viewed in this review (M2, M7, M12, M16, M24, M29): every repaired
  panel/callout renders in the correct colours with legible text — the repaired
  rendering reads correctly wherever it could be checked.
- The only rendering item still open is the live-screenshot re-check per screen
  (rate limit, below).

## Cross-cutting checks (all 57 screens)

- **Voice:** plain Australian English throughout; no American spellings spotted
  ("Organisation", "authorised", "frozen" period language consistent with the code);
  en-AU date format on the tip panels ("4 Dec 2026, 10:30:00 am AEST"). No screen
  is off-brand. The batch's voice benchmark is M1 (K1).
- **Role clarity:** every screen names its reader by role or task in the H1/subtitle —
  owner (M3, M27–M36, M50–M53), worker/locum (M12–M25), signed-out browser (M37–M44),
  seller (M45–M49). No screen leaves its audience guessing, except the thin M26 (K12).
- **Value:** the screens that sell hardest are M1, M3, M17 (protective PIN guidance),
  M35 ("Historical payroll evidence is never rewritten"), M49 (6 explained steps),
  M50 (honest gating), M51 (two-stage import). The screens that sell least are the
  parity/settings shells (M26, M31, M32, M54) — they describe rather than persuade,
  which is acceptable for settings but is the batch's weakest seam.
- **Flow:** auth M1 → M2/M3 → M4/M5/M6/M7 is ordered and consistent (no tab bar while
  signed out — correct); worker screens M12–M36 share one tab set; Explore M37–M44
  and marketplace/finance M45–M57 correctly have no tab bar. No dead-end screen found.
  Known file-wide items are confirmed in scope only, not re-flagged per screen:
  tab-bar centre "Post shift" label clip on the 27 tabbed screens (M9, M11, M12–M36)
  and 40px Medium buttons vs 44/48pt minima — both owned by the UI/UX review
  (F3/F4) and the library, not by this review.
- **Empty states:** genuinely good where they exist — M13 ("No upcoming confirmed
  shifts"), M33 (with a next step), M47 ("No listings yet — Create your first
  Marketplace listing."), M48, M51, M52. Missing only on M9 (K5).
- **Route-label mismatches (NOTES §5, labelling only, not screen defects):** M6/M7 vs
  the single `/verify-otp` route; M18 `/kiosk-pairing` vs `/kiosk-link`; M21 recorded
  as `/profile/ratings/history` in `state-wave3.json` while the live Figma copy proves
  it is `/shift-reviews`; M23–M26/M28–M36 short labels vs the `/workforce/…` routes.
  Fix the labels/records when the state file is next updated.
- **Sample data:** M44's Sara Ahmed profile is the code's sample (known flag, replace
  with live board data when captured); M47's widening dates are example values.
  No other invented identities, prices or figures were found on any screen.

## Not verified live (owed once the Figma rate limit clears)

1. **Full screenshots for 50 of 57 screens** — only M1, M2, M7, M15, M19, M21, M49
   have a viewed post-repair full screenshot (repair report), plus the six tip
   close-ups viewed here. The rest passed on verbatim copy; a live screenshot per
   screen (or at minimum per FAIL screen + a PASS sample) is still needed to close
   the gate.
2. **K6 live confirm per screen** — the overflow is proven by construction and by the
   M19 screenshot precedent, but each of the eight other screens should have its
   clipped edge seen on a screenshot.
3. **K15 live confirm** — whether the M45 "Catalogue suggestions" label actually clips
   depends on the Button variant's text behaviour; one screenshot settles it.
4. **Live-app verification** — all screens are from-code, not live renders (deploy
   limited); unchanged from the standing position in NOTES-for-review §3.

## For fixers (priority order)

1. **K6 (9 screens):** make the two-button card rows share the 326px inner width
   (btnWide + FILL) or stack them — one component/pattern fix, nine screens. Do not
   shrink the labels — copy is verbatim.
2. **K12 (M26):** draw the actual preference rows (notification permission at minimum)
   instead of the circular body line.
3. **K11 (M24):** add one consequence line under the replacement-referral consent
   (confirm the product rule in code first — do not invent it).
4. **K7 (M16/M28/M36):** drop only the `(GM-…​ , as shipped)` parentheticals, keep the
   plain-language rule sentences. The underlying contradictions still need Eslam's
   ruling — this is a copy tidy, not a contradiction fix.
5. **K15 (M45):** FILL the "Catalogue suggestions" button; confirm on screenshot.
6. **Lows (K3, K4, K5, K8–K10, K14, K16, K18, K19):** wording/confirmation items —
   no Figma change until the code behaviour is confirmed for each.
7. **K13 / K17:** product/record items — K13 needs Eslam's decision (401 affordance);
   K17 needs the "Audience widening" section built before M47's order can be verified.
