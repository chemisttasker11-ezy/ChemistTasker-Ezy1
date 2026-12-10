# Fix report — Mobile batch A (M1–M57), ChemistTasker Figma mirror

**Status: RESUMED 2026-12-02 evening — all 9 fix scripts + gating ran and are read-back
verified; 21 of 28 screenshots captured and viewed. 3 visual defects found (one is a
fix05 regression — M26 lost its H1/subtitle; repair scripted, not yet run) and 7
screenshots still missing — all blocked on the Figma MCP daily limit, which was hit
twice more this session. See “Resume (2026-12-02 evening)” at the end. Scripts live in
`~/workspace/chemisttasker-figma-build/full-pass/fix-a-scripts/` (the `/tmp/fix-a/scripts/`
path in the old “How to resume” is stale).** The ShellTabBar library geometry
fix (item 1c) is done and verified by read-back. All remaining fixes are scripted
(`fix01-overflow.js` … `fix09-m47.js`, `verify10-gating.js`) but could
not run: the Figma MCP Education-plan limit (200 calls/day, shared with the ongoing Figma
pass) was hit at 2026-12-02 ~15:37 AEST; per the task rules the fixer paused 30 minutes
and retried once (~16:12 AEST) and was still limited. Figma publishes no reset time or
timezone for the daily cap, so the remaining work must run after the allowance resets
(and ideally while the Figma pass is paused, so the 200 calls are not consumed by other
agents). Nothing below marked PENDING has been applied or verified in Figma yet — the
table records the intended fix, its code basis and its script, not a completed edit.
The `figma` CLI offers no non-MCP route (only MCP tools), so there is no alternate write
path; do not try to bypass the limit.

- **File:** "ChemistTasker — Dashboard + Mobile", `v27mvg0NQIkUEWwxCAz7jG`
- **Page:** "03 — Mobile screens" (`26:2138`); Components page `9:2`
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, `phase3/acceptance-20261202`)
- **Scope:** M1–M57 + shared library components. Web (W1–W62), Mobile B (M58–M115) and the
  Public file untouched. No code changes; repo read-only. No page re-layout (M15/M16
  415px overlap left as-is, per coordinator decision).

## Library-component fixes (owned here for the whole mobile set)

### 1c. ShellTabBar centre "Post shift" clipped — DONE, verified by read-back
- **Component:** `11:69`, now 390×80 (was 390×68). Fill made transparent (the lift strip
  is transparent per code and overlaps the scene).
- **New children:** `surface` rect `103:14` 390×68 @ y=12, fill bound `color/bg/surface`
  (`2:120`); `top-border` rect `103:15` 390×1 @ y=12, fill bound `color/border/default`
  (`2:132`).
- **Tab frames:** 70×80, content bottom-aligned (`paddingBottom` 8, `primaryAxisAlignItems`
  MAX, `counterAxisAlignItems` CENTER). Hero tab `11:78` `itemSpacing` 2; regular tabs
  `itemSpacing` 4.
- **Read-back geometry:** hero ellipse `11:79` 56×56 @ y=0; "Post shift" label `11:80`
  @ y=58..72; regular pills `11:71` 56×30 @ y=24..54; labels @ y=58..72 — one shared
  baseline, nothing clipped (was: label @ y=50..64 inside a 56-high tab with
  `clipsContent`, bottom 8px cut).
- **Code basis:** `ShellTabBar.tsx` — `HERO` 56, `LABEL_LINE` 14, `HERO_PAD` 8,
  `HERO_LIFT` = 56+2+14+8−68 = 12, `HERO_BAR` 68; total 80.
- **Open micro-item:** tab frames sit at y=1 (component `paddingTop`/`paddingBottom`
  already 0) — a 1px below-frame overhang, cosmetic; `layoutPositioning` check queued
  with the retry. Screenshot verification PENDING (MCP limit).

### 1a. Two-button overflow — PENDING (script `fix01-overflow.js` ready)
- **Decision — no new Button variant added.** `btnWide` is a build-helper pattern (wrap
  frame + FILL instance), not a library variant; a fixed "Wide" width is wrong for other
  widths and a ~30-variant set is disproportionate. Fix = `layoutSizingHorizontal='FILL'`
  on the 22 instances. Variants are HORIZONTAL auto-layout with `primaryAxisAlignItems`
  CENTER, so labels re-centre on resize. Precedents already in the file: M14 tip buttons,
  M36 republish button, M45 Catalogue wrap, M51 "Choose CSV".
- **Instances to set FILL:** M14 `26:2503`/`26:2505`, M19 `26:2689`/`26:2691`, M23
  `26:2836`/`26:2838`, M25 `26:2910`/`26:2912`, M28 `26:3025`/`26:3027`, M30
  `26:3101`/`26:3103`, M36 `26:3310`/`26:3312`, M45 `26:3447`/`26:3449`,
  `26:3452`/`26:3454`, `26:3468`/`26:3470`, M53 `26:3645`/`26:3647` (rows are 324 wide,
  so each button becomes 156px; longest labels "Review requirements", "Validate
  revision", "Publish revision" to be checked for fit after the fix).
- **M51 exception confirmed:** row `26:3582` is 358 wide; 160+12+160=332 fits — left alone.
- **M45 F2 VOID:** "Catalogue suggestions" `26:3457` is already in btn-wrap `26:3654`
  (208 wide) with FILL — label fits. Visual check only.

### 1d. ShellTabBar active state stuck on "Shifts" — PENDING (script `fix02-active.js` ready)
- **Rule (code):** `activeName = tabs.find(tab => isTabRoute(tab, currentName))?.name ?? 'more'`
  — routes outside every tab open from More, so More stays lit. Therefore the
  code-faithful active tab is **More on all 26 tabbed A screens** (M9, M11, M12–M36).
  M14 `/my-roster` is ambiguous in the Figma record (`/my-roster` vs tab name `roster` —
  `isTabRoute('roster','my-roster')` is false, so More; ambiguity recorded).
- **Mechanism:** per-instance overrides (pill fill + label font/fill + ● glyph fill) on each
  A screen's tab-bar instance — NOT a variant set (would risk all instances). Shifts pill
  `I<inst>;11:75` fills cleared, glyph/label to `color/text/secondary` (`2:128`), label
  Inter Medium; More pill `I<inst>;11:86` fill bound `tone/violet-bg` (`2:149`), glyph/label
  to `tone/violet-fg` (`2:150`), label Inter Semi Bold.
- **Propagation note:** the geometry fix (1c) propagates to Mobile B automatically; the
  active-state overrides do NOT — the Mobile B fixer must apply them there. Verification
  on M84 (`27:1264`, `/owner/more` → More), M94 (`27:1844`, `/pharmacist/dashboard` →
  Home), M112 (`55:1470`, `/profile/ratings/history` → More), M114 (`57:1382`,
  `/otherstaff/more` → More) is view-only, PENDING.

### 1e. Outlined Button variant / M15 pager — PENDING (script `fix03-m15.js` ready)
- Button/Secondary IS the outlined style (white fill, 1.5px navy border). Pager manual frame
  `97:2991` (324×48, Inter Semi Bold 14) is replaced by a Button/Secondary Medium instance
  (40 high, 15px label — library standard), label "Load earlier timesheets", FILL.
- "Try again" `97:2995` stays manual: it is a text button in code (`my-hours.tsx:129`);
  Ghost is a full 40px button and does not fit inline text usage.

## Per-screen fix table

| Screen | Finding | Fix applied / reason not fixed | Verification |
|---|---|---|---|
| M3 `26:2183` | Role cards have no selection state (UX Medium) | PENDING script `fix06-m3-m6.js`: radio rings on all cards (22px; unselected = surface fill + `text/secondary` stroke; selected = `brand/primary` fill + ✓), Pharmacist card shown selected as the example (violet-bg fill, 2px primary stroke) + SPEC NOTE (preselected only from Welcome chips, otherwise none selected). Code: `register.tsx` Choice — selected = accentStrong border + violet-bg tint + CircleCheck 22 primary; unselected = empty Circle ring. Icon tiles in code (Lucide) are not drawn — pre-existing gap, recorded. | PENDING |
| M6 `26:2244` | No OTP input drawn (UX Medium) | PENDING script `fix06-m3-m6.js`: six boxes 49×56, radius 12, surface fill, `input-border` stroke, gap 6, inserted after the "6-digit code" title in card `26:2253`. Code: `verify-otp.tsx` OtpCodeInput — six boxes over one real input, maxWidth 56, minHeight 56. | PENDING |
| M7 | SPEC NOTE em dash (copy F-02) | PENDING script `fix04-copy-m24-m30.js`: `63:2971` → "Verified state only. No delayed redirect. The root auth gate chooses the next screen." (exact rewording from review-mobile-a-copy.md). | PENDING |
| M9 `26:2327` | Missing empty state (marketer Low) | PENDING script `fix08-ctas-m9.js`: empty-state card "No notifications" / "You're all caught up!" + SPEC NOTE, before the tab bar. Code: `NotificationsScreen.tsx:504–510`. | PENDING |
| M14 `26:2470` | Two-button overflow (row `26:2502`) | PENDING script `fix01-overflow.js` (FILL). Tip-2 gating: see below. | PENDING |
| M15 `26:2507` | Pager manual frame; re-gate at f74eaa08 | PENDING script `fix03-m15.js` (Secondary Medium pager). Gating: see below. | PENDING |
| M19 `26:2657` | Two-button overflow (row `26:2688`); subtitle left unchanged | PENDING script `fix01-overflow.js` (FILL) — verify first, it is the screenshot precedent. Subtitle: NO verbatim replacement exists in code — left unchanged, open for Eslam. | PENDING |
| M23 `26:2802` | Two-button overflow (row `26:2835`) | PENDING script `fix01-overflow.js` (FILL). | PENDING |
| M24 `26:2840` | Copy F-01: two missing sentences; consent line states no consequence (marketer Low); panel title dash (copy F-02) | PENDING script `fix04-copy-m24-m30.js`: title `63:2986` → "Cancellation case: pharmacy-cancelled refund"; two sentences appended to panel `63:2985` ("The case will show whether the provider has confirmed it or support must review it." / "Recipient: booked worker/pharmacy."); consequence line added under consent `26:2875` (`BookingCancellationsScreen.tsx:169`: "A colleague must review the shift, apply and consent before the pharmacy considers them. A suggestion does not confirm work or waive a fee."). FLAG: the existing Figma consent sentence ("I consent to the pharmacy considering me as the suggested replacement") appears nowhere in `BookingCancellationsScreen.tsx` — L169 is the file's only consent line. Not rewritten on fixer authority; senior reviewer to rule. | PENDING |
| M25 `26:2876` | Two-button overflow (row `26:2909`) | PENDING script `fix01-overflow.js` (FILL). | PENDING |
| M26 `26:2918` | Only body line restates title, names no preference (marketer K12 + UX Low); weak subtitle | PENDING script `fix05-m26-m54.js`: subtitle → code copy ("Choose how ChemistTasker works with notifications and communication on this device."); "Preferences" card replaced by two verbatim cards — "Push notifications" (subtitle, "Device permission" row with status "Allowed" + SPEC NOTE that it is a live device value, Primary "Open device notification settings", Ghost "Refresh permission status") and "In-app messages and alerts" (subtitle, Primary "Open notifications", Secondary "Contact support"). Button mapping (no Tonal variant exists): contained-tonal → Primary, outlined → Secondary, text → Ghost. Code: `app-preferences.tsx`. | PENDING |
| M28 `26:2990` | Two-button overflow (row `26:3024`) | PENDING script `fix01-overflow.js` (FILL). Tip-2 gating: see below. | PENDING |
| M30 `26:3066` | Two-button overflow (row `26:3100`); 401 has no sign-in button; Approve/Reject tappable under error (UX F-20) | PENDING scripts `fix01-overflow.js` + `fix04-copy-m24-m30.js`: FILL on both buttons; labels corrected to code-verbatim "Approve" / "Reject" (`leave-requests.tsx:268–269` — "Approve leave"/"Reject leave" are the dialog titles, L278); "Try again" Button/Secondary added to both the 401 frame `38:1318` and 403 frame `38:1319` (ContentState default action, via ParityPage `onRetry`). Code truth recorded: on 401/403 the code CLEARS the decision row and rows (`leave-requests.tsx:199–206`), so Approve/Reject do NOT remain tappable in code — the Figma stacking is schematic documentation, not a live state; there is no sign-in button in code. | PENDING |
| M36 `26:3274` | Two-button overflow (row `26:3309`); GM-06-Q07 tag | PENDING script `fix01-overflow.js`: FILL; tag `26:3308` → "An approved leave clash blocks publish — blocking error, not a warning (GM-06-Q07, narrowed at f74eaa08 — KEEP warns + publishes)." (SPEC NOTE `95:2995` already states the narrowed rule.) Tip-2 gating: see below. | PENDING |
| M45 `26:3431` | Three overflow rows (`26:3446`, `26:3451`, `26:3467`); "Catalogue suggestions" clip (UI/UX F2) | PENDING script `fix01-overflow.js` (FILL ×6). Catalogue F2 is VOID — already FILL in a 208 wrap; visual check only. | PENDING |
| M46 `26:3472` | Report "Submit" with no reason field (UX Medium) | PENDING script `fix07-m46-m49-m55.js`: Form/TextArea instance inserted before "Submit report" `26:3487` in card `26:3484`, label "Reason", counter cleared (code sets no limit). Code: `marketplace.tsx:702` ReportListing. | PENDING |
| M47 `26:3490` | (a) "Audience widening" missing; (b) empty + manage states stacked; (c) nested title 15px; (d) caption is builder annotation (copy F-03) | PENDING script `fix09-m47.js`: (a) Audience section built BELOW Scheduled widening — code order `marketplace.tsx:604–607` (Scheduled first, Audience second); the brief's "above" is wrong and copy review F-04 agrees with the code. Content verbatim: description "Current: Owned pharmacies · Maximum: Platform owners" (specimen circles, flagged in a SPEC NOTE as live values), InfoNote "Next permitted circle" / "Organisation", Primary "Widen now to Organisation", DatePicker "Schedule widening date", Secondary "Choose date first" (no date chosen in the specimen; code shows "Widen at {time}" once picked), Secondary "Schedule widening". (b) STATE SPLIT SPEC NOTE inserted between the list card `26:3499` (route `mine`) and the manage card `26:3504` (route `mine-detail`). (c) Both section titles set to the code scale — SectionCard title = titleMedium = Outfit Medium 18/23, letterSpacing −0.27 (`SectionCard.tsx` + `tokens.ts`); the tip builder's 15 SemiBold is corrected. (Nested 18 Medium reads larger than the parent card title 17 SemiBold — code-faithful; noted for the senior reviewer.) (d) Caption `63:3022` removed from product text and moved into a SPEC NOTE in place. | PENDING |
| M49 `26:3522` | 6-step wizard with no navigation/progress (UX Medium) | PENDING script `fix07-m46-m49-m55.js`: bottom button on each step card — Continue ×4, Review (Audience), "Publish listing" (Review); Photos card also gets Secondary "Add photos". NO stepper drawn — no step-indicator component exists in code (6 separate route screens, `marketplace.tsx:65–71, 177–261, 519`). Closed-state text `26:3549` replaced by a labelled closed-state card: "New listings aren't open yet" / "You can still browse listings. Check back soon to list your own." + SPEC NOTE (replaces the whole wizard when new listings are closed; `NEW_LISTINGS_CLOSED`). | PENDING |
| M51 `26:3573` | Overflow exception | LEFT ALONE — row `26:3582` is 358 wide; 160+12+160=332 fits. | Verified by inventory |
| M52 `26:3606` | Described action, no CTA (UX Low) | PENDING script `fix08-ctas-m9.js`: Primary "New ethical listing" appended to list card `26:3615`. Code: `ethicalMarketplace.tsx:82` (plus IconButton → new; editor title "New ethical listing"). | PENDING |
| M53 `26:3623` | Two-button overflow (row `26:3644`) | PENDING script `fix01-overflow.js` (FILL). Code: `ethicalMarketplace.tsx:119` TransferDetail — "Documents" / "Transfer actions". | PENDING |
| M54 `27:625` | Described actions, no CTA/fields (UX Low); weak subtitle | PENDING script `fix05-m26-m54.js`: H1 → "Invoices & finances", subtitle → "Create, revise, send and track invoices."; the plain-text section line replaced by a wrapping row of 6 Pill/Chip instances (Invoices selected, Customers / Items / Expenses / GST / BAS / Existing tools). Code: `FinanceWorkspace.tsx` (SegmentTabs "Finance sections", default Invoices). | PENDING |
| M55 `27:638` | BAS worksheet with no inputs (UX Medium) | PENDING script `fix07-m46-m49-m55.js`: "Estimate only" InfoNote + DRAFT body, Secondary "Open Finance workspace for draft CSV export", Start field ("2026-01-01", the code default) and End field ("2026-12-02", today — the code default), Cash/Accrual chips (Cash selected), Primary "Calculate worksheet", SPEC NOTE that results appear only after Calculate. Fields are drawn manually (label + 48px field box) because Form/TextField's field frame holds no text node. Code: `finance.tsx:317–329` BasScreen. | PENDING |
| M56 `27:650` | Described action, no CTA (UX Low) | PENDING script `fix08-ctas-m9.js`: Primary "New customer" appended to list card `27:659`. Code: `finance.tsx:97–104, 149`. | PENDING |
| M57 `27:666` | Described action, no CTA (UX Low) | PENDING script `fix08-ctas-m9.js`: Primary "New expense" appended to list card `27:675`. Code: `finance.tsx:114–117, 203`. | PENDING |

## Tip-2 gating outcomes (code side verified at f74eaa08; Figma read-back PENDING, script `verify10-gating.js`)

- **M15** — pager "Load earlier timesheets" (outlined, `my-hours.tsx:170`), retry "Try again"
  text button on first-page failure only (`:129`), empty state "No timesheet periods are
  available yet." + "If an invoice-track shift has no timesheet, use its existing invoice
  review or contact the pharmacy. Attendance is not required to invoice." (`:137–138`),
  errors "We couldn't load earlier timesheets." / "We couldn't load your hours." (`:71`).
  Figma panel `97:2988` read-back queued.
- **M14** — notice panel strings verbatim from `PublishedRosterNotice.tsx` L27–28
  ("Roster ready to review" / "A published roster week at one of your pharmacies is ready.
  Marking it as seen is optional." / "Review roster"); sub-view from PublishedRosterSubView
  (subtext L81, success "Your manager can now see that you've seen this roster." L64,
  button "Mark this week as seen" L100). Figma panels `98:1427` / `98:1432` read-back queued.
- **M9** — junior-rate sentence from `backend/workforce/employment_lifecycle.py:123–126`
  with the SPEC NOTE condition (ASSISTANT + frozen junior review date exactly one day after
  term end; 14 days before review vs 7 days before term end otherwise). Panel `98:1441`
  read-back queued.
- **M28** — own-history error ("That timesheet is not available in your own history.",
  `TimesheetDetailScreen.tsx` L80/L88) + cap sentence ("Attendance session has no clock-out
  event. Displayed time is capped at the scheduled finish until the missing punch is
  reviewed.", `timesheet_data.py:270`, only when a linked scheduled finish exists). Panel
  `98:1446` read-back queued.
- **M36** — republish section `95:2980` + SPEC NOTE `95:2994`/`95:2995` carry the narrowed
  rule (`validation.py:89, 94–100`: KEEP proof → warning `APPROVED_LEAVE_RETAINED`,
  "Worker {name} is retained on approved leave, not counted as cover during that time.",
  publishes after "Acknowledge and republish"; unproven overlaps still BLOCK). Read-back queued.
- **M19 subtitle** — LEFT UNCHANGED: no verbatim replacement exists in code. Open for Eslam.
  SPEC NOTE `98:1453` flags the stale subtitle.

## Do-not-fix items (recorded only)
- M44 Sara Ahmed sample profile; M47 example dates ("12 Dec 2026, 09:00 am" / "19 Dec 2026,
  09:00 am" — code `dateLabel` en-AU examples); M12/M16/M29 builder-summary panel sentences;
  M37 no tab bar by design; SPEC NOTEs are not defects; 40px Medium buttons file-wide (do
  NOT mass-resize); M21 state-record error (coordinator fixes `state-wave3.json`); GM-06-Q07 /
  GM-08-Q11 contradiction tags left in place except the M36 tag update above; M15/M16 415px
  overlap left (no page re-layout); "Hub — failed load" dash rewording and the M109 SPEC NOTE
  dash are Mobile B scope (copy F-02), not this batch.

## Not verified (MCP limit)
- Every screenshot: M19 (overflow precedent), the ShellTabBar component + tabbed screens,
  M84/M94/M112/M114 active-state propagation (view only), M47, M26, M3, M6, M46, M49, M55,
  tip-2 screens M15/M14/M9/M28/M36. All fix scripts return read-backs (widths, labels,
  texts) which will be pasted into the table above once they run; screenshots to follow
  with `await node.screenshot()` per screen.
- The tab-bar y=1 micro-item (see 1c).

## How to resume (run in order once the MCP allowance has reset)
1. Probe with one cheap read first: `~/workspace/chemisttasker-figma-build/run_figma.sh /tmp/fix-a/check-tabpos.js v27mvg0NQIkUEWwxCAz7jG "Fix A retry probe"` — if it returns the limit error again, stop; do not hammer.
2. Run the fix scripts in order (each returns a read-back object — paste it into the
   table above and replace the PENDING rows): `fix01-overflow.js`, `fix02-active.js`,
   `fix03-m15.js`, `fix04-copy-m24-m30.js`, `fix05-m26-m54.js`, `fix06-m3-m6.js`,
   `fix07-m46-m49-m55.js`, `fix08-ctas-m9.js`, `fix09-m47.js`, then `verify10-gating.js`.
   Command form: `~/workspace/chemisttasker-figma-build/run_figma.sh /tmp/fix-a/scripts/<script> v27mvg0NQIkUEWwxCAz7jG "<description>"`.
3. Screenshots (`await node.screenshot()` per screen, view each): M19 first (overflow
   precedent), the ShellTabBar component `11:69`, then M15/M14/M9/M28/M36 (tip-2),
   M26, M47, M3, M6, M46, M49, M55, M54, M30, M45, M53, M23, M25, M52, M56, M57, and
   view-only M84/M94/M112/M114 for the active-state propagation. Budget ~45 calls total
   for steps 2–3; run them while the Figma pass is paused.
4. Resolve the open micro-item in 1c (tab frames at y=1) from the probe read-back
   (`layoutPositioning` of the tab frames).

## Scripts (ready to run when the MCP allowance returns)
`/tmp/fix-a/scripts/` — `fix01-overflow.js`, `fix02-active.js`, `fix03-m15.js`,
`fix04-copy-m24-m30.js`, `fix05-m26-m54.js`, `fix06-m3-m6.js`, `fix07-m46-m49-m55.js`,
`fix08-ctas-m9.js`, `fix09-m47.js`, `verify10-gating.js` (each = shared helpers + one fix
batch; each returns a read-back object). Run in order 01→09, then verify10, then
screenshots. Run via `~/workspace/chemisttasker-figma-build/run_figma.sh <script>
v27mvg0NQIkUEWwxCAz7jG "<description>"`.

---

## Resume (2026-12-02 evening) — all fix scripts ran; verification partial

Quota: confirmed available at ~17:51 AEST (probe), hit again twice during the run
(fix06 at ~18:0x, screenshots at ~18:3x and again in the retry batch). Each hit was
followed by one 30-minute pause + one retry, per the task rules; no hammering.
Background `sleep 1800` + Figma-CLI retries stall at `pending_user_confirmation`
(twice) — backgrounded CLI invocations cannot proceed; run retries in the foreground.
Scripts live in `~/workspace/chemisttasker-figma-build/full-pass/fix-a-scripts/`
(NOT `/tmp/fix-a/scripts/`). Screenshots in `full-pass/fix-a-shots/`.

### Script bug found and fixed in every script (root cause, proven by probe)
`layoutSizingHorizontal='FILL'` throws on ANY detached node (frame or instance):
probe `probe-fill.js` — detached frame: "node must be an auto-layout frame or a
child of an auto-layout frame"; detached instance: "FILL can only be set on children
of auto-layout frames". The original scripts set FILL before appending. Patched
everywhere to append-then-FILL: `btn()` (now takes the parent), `card()`,
`specNote()`, `rowF()`, plus inline spots — fix05 finance-sections wrap, fix06
textCol + otpRow, fix07 infonote/field-wrap/field-box, fix09 aud + infonote, and
the fix07 TextArea + fix09 DatePicker instances. `helpers.js` updated to match.

### Per-script results (ran / read-back)
- **fix00-tabbar-stroke.js — RAN, read-back OK.** Micro-item (a) FIXED. Cause found
  by probe: component `11:69` carried a leftover 1px INSIDE stroke bound to
  `color/border/default` (`2:132`), which insets the auto-layout area by 1px — that
  is why the tab frames sat at y=1. The stroke also drew a border around the whole
  390×80 rect including the transparent lift strip; the correct top border is the
  dedicated rect `103:15` at y=12. Stroke removed; all 5 tab frames now y=0,
  bottom=80 = component height.
- **Micro-item (b) — NOT REAL.** The "12px tab-bar overflow" does not hold on the
  screens checked: M19 instance `26:2664` 390×80 @ y=766, screen h=846,
  maxChildBottom=846; M84 instance `27:1271` @ y=796 h=80, screen h=876,
  maxChildBottom=876. Both fit exactly. The B fixer likely assumed screens were
  not resized after the 68→80 geometry change; they fit. M94/M112/M114 geometry
  NOT checked (screenshots missing) — confirm there.
- **fix01-overflow.js — RAN, read-back OK.** 22 instances FILL; pairs 152/156/158
  wide in 324 rows, no overflow (longest labels "Review requirements", "Validate
  revision", "Publish revision" — visually fit, see M23/M36 shots). M36 tag updated
  to the narrowed GM-06-Q07 wording. Catalogue F2 VOID confirmed (`26:3457`
  already FILL, 208 wide). M30 relabel ("Approve leave"/"Reject leave" →
  "Approve"/"Reject") ran after the read-back capture in the same script — the
  read-back still shows the old labels, but the script completed (M36 tag after it
  returned new text) and the M30 screenshot confirms "Approve"/"Reject".
- **fix02-active.js — RAN, read-back OK.** 27 tab-bar instances (not 26 — the
  script found 27 tabbed A screens), all More-active: Shifts pill fills 0, More
  pill fills 1, Shifts label Medium, More label Semi Bold. Active-state overrides
  do NOT propagate to Mobile B — B fixer must apply them there.
- **fix03-m15.js — FAILED once (detached-FILL bug above), patched, RETRIED OK.**
  Pager is now a Button/Secondary Medium instance 324×40, label "Load earlier
  timesheets"; manual frame `97:2991` removed; panel `97:2988` h=511, all texts
  present ("Try again" text button kept, manual, per code).
- **fix04-copy-m24-m30.js — RAN, read-back OK.** M7 note → "Verified state only.
  No delayed redirect. The root auth gate chooses the next screen." M24 title →
  "Cancellation case: pharmacy-cancelled refund"; two missing sentences appended
  (panel h=422); consent consequence line added under `26:2875`. "Try again"
  Secondary buttons added to 401 frame `38:1318` and 403 frame `38:1319`
  (300 wide, frameH 110).
- **fix05-m26-m54.js — RAN, read-back OK, BUT introduced the M26 regression
  (below).** M26 two cards rebuilt (m26H 804); M54 H1 → "Invoices & finances",
  subtitle → "Create, revise, send and track invoices.", 6 Pill/Chip instances
  (all reported 160 wide — see M54 visual defect).
- **fix06-m3-m6.js — FAILED twice, patched, RAN OK + width repair fix06b.**
  Fail 1: MCP limit (30-min pause, retry). Fail 2: "Cannot move node. Node is
  inside of an instance" — the script iterated `m3.children` and treated the
  `content` wrapper as a role card, then tried to move the Button/Primary label
  text into a new frame. Probe (`check-m3.js`) showed M3 was left intact (the
  failed run rolled back / no mutation persisted) and the real structure:
  `content` frame holds 3 card frames; third card title is "Other staff and
  explorer", NOT "Pharmacy team". Detection patched to direct-child titles via
  `findAll`. Then the cards collapsed to 134 wide (they were HUG, not FILL) —
  repair `fix06b-m3-width.js`: cards FILL + height HUG, texts resized to 292.
  Final read-back: cards 358 wide, h 79/81/79, Pharmacist selected; M6 six OTP
  boxes 49×56; m3H 585, m6H 484.
- **fix07-m46-m49-m55.js — RAN, read-back OK, BUT two side-effects repaired by
  fix07b.** M46 TextArea instance inserted (324 wide, label "Reason"); M55
  InfoNote + fields (Start 2026-01-01, End 2026-12-02) + Cash/Accrual chips +
  "Calculate worksheet" (m55H 833); M49 closed-state card created. Side-effect 1:
  the script cleared the TextArea PLACEHOLDER (`taTexts[1]`, "Add any notes for
  the pharmacy…") thinking it was the counter, leaving the real counter
  "0 / 500" (`taTexts[2]`). Side-effect 2: step detection used
  `m49.children.filter(height>100)`, which matched only the `content` wrapper,
  so a loose "photos-actions" row (124:1645) was appended to the wrapper instead
  of the Photos step card. Repair `fix07b-m46-m49-repair.js` RAN OK: placeholder
  restored, counter cleared; bad row removed; bottom button added to each of the
  6 real step cards (Continue ×4, Review, "Publish listing"; Photos also gets
  Secondary "Add photos") — heights 154/154/135/195/154/135, m49H 1399.
- **fix08-ctas-m9.js — RAN, read-back OK.** CTAs "New ethical listing" (M52),
  "New customer" (M56), "New expense" (M57), all 324 wide; M9 empty state added
  ("No notifications" / "You're all caught up!"), m9H 948.
- **fix09-m47.js — RAN, read-back OK.** Audience section built BELOW Scheduled
  widening (code order marketplace.tsx:604–607), audIdx 2, audH 532, m47H 1264;
  section titles set to Outfit Medium 18 (schedTitle read-back Medium 18); state
  split SPEC NOTE inserted; caption `63:3022` moved into a SPEC NOTE. See M47
  visual defect (description wrap).
- **verify10-gating.js — FAILED once (`textsOf` called on a TEXT node), patched,
  RETRIED OK.** All tip-2 panels read back code-matching strings: M14 notice
  ("Roster ready to review" / "A published roster week at one of your pharmacies
  is ready. Marking it as seen is optional." / "Review roster"); M14 sub-view
  (subtext + "Your manager can now see that you've seen this roster." + "Mark
  this week as seen"); M9 junior-rate sentence with ASSISTANT condition SPEC
  NOTE; M28 own-history error + cap sentence; M36 republish section + narrowed
  GM-06-Q07 SPEC NOTE; M19 stale-subtitle SPEC NOTE. Buttons "Review roster",
  "Mark this week as seen", "Acknowledge and republish" all 324 wide.

### Screenshots viewed (21 of 28) — all in `full-pass/fix-a-shots/`
Viewed and PASSING visually: M19 (Clock in/out fit, More active), ShellTabBar
component `11:69` (tabs y=0, shared label baseline — see hero-icon observation),
M15 (pager is a proper outlined button), M14 (Request leave / Find team cover
fit), M9 (empty state present, More active), M3 (cards 358 wide, Pharmacist
selected with violet tint + ✓ ring), M49 (all 6 step buttons correct, closed
state present), M6 (six OTP boxes), M46 (Reason field + placeholder restored,
no counter), M30 (Approve/Reject labels, Try again on both error panels),
M36 (Publish/Validate revision fit, tag + republish section correct), M28
(Approve/Recalculate fit, error + cap panels), M45 (all three rows fit,
Catalogue suggestions fits), M53 (Documents / Transfer actions fit), M23
(Review requirements fits), M25 (Accept/Decline fit), M52 (New ethical listing
CTA present).
NOT captured (MCP limit hit mid-batch, twice): M56, M57, M24, M84, M94, M112,
M114. Their fix08/fix04 read-backs are on record; visual check still owed.
Re-run `full-pass/fix-a-scripts/shots.sh` (skips existing files) when quota
allows — it takes the remaining 7.

### DEFECTS FOUND — for the senior reviewer (all visible in the shots above)
1. **M26 REGRESSION (fix05, must repair before sign-off).** The screen has NO
   H1 and NO subtitle. fix05's oldCard search (`m26.children` frame containing
   text "Preferences") matched the `content` wrapper, and `oldCard.remove()`
   deleted the whole wrapper — H1 "App preferences" + subtitle with it. (The
   subtitle edit in the same script was applied to a node inside the removed
   wrapper, so it is gone too.) Probe `check-m26.js` confirmed: m26 children are
   now only MobileHeader + the two new cards + tab bar; no title/subtitle text
   exists. REPAIR SCRIPTED, NOT RUN (quota): `fix-a-scripts/fix05b-m26-title.js`
   — re-adds H1 "App preferences" (Outfit Semi Bold 24/28, text/primary) and
   subtitle "Choose how ChemistTasker works with notifications and
   communication on this device." (Inter Regular 14/21, text/secondary), both
   358 wide, layoutAlign CENTER, inserted at index 1. H1 text from
   `manifest-dashboard-mobile.md` (M26 | App preferences); type ramp from
   review-mobile-b-design.md. Run it (1 call) then screenshot M26.
2. **M47 description wraps mid-word.** Audience description reads "Current:
   Owned pharmacies · Maximum: Platfo / owners" — "Platform" breaks mid-word
   (crop `M47-desc-crop.png`). Cause not pinned down from the shot alone (text
   created at 326 wide via `tx()`; likely wider than the aud frame's inner
   width). Fix: re-set the section-desc text width to the aud frame's measured
   inner width so it wraps at a word boundary ("Current: Owned pharmacies ·
   Maximum:" / "Platform owners"). Needs 1 read + 1 write when quota allows.
3. **M55 "Open Finance workspace for draft CSV export" button label is
   clipped both sides.** The verbatim code label (~44 chars) is wider than the
   Secondary Medium button's inner width at 15px; the O of "Open" and the t of
   "export" are cut. Options for the reviewer: keep verbatim and accept the
   clip (the real app button is equally tight), shorten the label (deviates from
   code), or draw the button manually with a two-line label. Do not silently
   shorten — it is code copy.
4. **M54 finance-section chips are broken.** (a) "Customers" label is clipped —
   the C is cut off ("ustomers ›", crop `M54-chips-crop.png`); the Pill/Chip
   instance's inner label text node appears fixed-width and does not grow when
   the label is set. (b) Chips report 160 wide each, so 160+8+160 > 326 and the
   wrap puts ONE chip per row (single-column stack of 6). Fix: set the chip
   instances / inner labels to hug so labels fit ("Customers" unclipped) and
   two chips fit per row. Needs a probe of the chip component's inner text
   sizing first.
- **Observation (pre-existing, out of scope, for the reviewer):** the
  ShellTabBar hero "Post shift" circle is a solid navy disc with NO icon
  (crop `tabbar-hero-crop.png`). The geometry fix did not touch the icon; the
  component as built has no visible "+" / Post glyph. Every tabbed screen shows
  a blank navy circle. Worth a separate fix, not this batch.

### Left unverified / open
- M26 repair (defect 1) — script ready, 1 call + 1 screenshot.
- M47 wrap, M55 button clip, M54 chips (defects 2–4) — diagnose + fix, then
  re-screenshot.
- 7 missing screenshots: M56, M57, M24, M84, M94, M112, M114 (last four are
  the view-only active-state propagation checks + M94/M112/M114 tab-bar
  geometry for micro-item (b)).
- M19 subtitle stays unchanged (open for Eslam) — SPEC NOTE `98:1453` flags it.
- M24 consent-sentence flag stands (Figma consent sentence not found in
  `BookingCancellationsScreen.tsx`; L169 is the only consent line) — senior
  reviewer to rule.

---

## Fixer follow-up (senior conditions) — 2026-12-02 evening (quota-hit, partial)

Closes the senior frontend review's CONDITIONAL PASS (Mobile A, M1–M57) at
`f74eaa08`. Script: `fix-a-scripts/followup-fix.js` (probes
`followup-probe.js`, `followup-probe2.js`). All Figma edits ran in ONE
`use_figma` call and returned read-backs. Quota: the Figma MCP daily limit
(200/day, shared) was hit during screenshots — tabbar captured, then 6
failures; one 30-minute pause + ONE sanctioned retry captured 4 more
(M56/M57/M24/M94), then the limit hit again on M112/M114/M19. No hammering;
the 3 remaining screenshots need the next quota window.

### 1. Hero icon — DONE, glyph CONFIRMED from code (not guessed)
- **Code proof at `f74eaa08` (GitHub reviewed reads, full SHA):**
  `ShellTabBar.tsx` hero branch renders
  `<Icon size={26} color={colors.surfaceBg} strokeWidth={2} />` where
  `Icon = tab.icon`. Tab definitions:
  `frontend_mobile/app/owner/_layout.tsx` —
  `{ name: 'post-shift', label: 'Post shift', icon: Plus, hero: true, … }`
  (Plus imported from `lucide-react-native`); identical in
  `frontend_mobile/app/admin/_layout.tsx`. **Glyph = Lucide Plus.**
  (The organisation shell's hero is different — Pharmacies/Store — but the
  Figma component models the Post-shift hero, label `11:80` "Post shift", so
  Plus is the correct glyph for this component.)
- **Edit (library component `11:69`, hero tab `11:78`):** canonical Lucide
  Plus SVG (`M5 12h14` / `M12 5v14`, stroke-width 2, round caps) imported via
  `figma.createNodeFromSvg`, named `Plus`, node **`130:25`** (FRAME, 26×26,
  `layoutPositioning: ABSOLUTE`, x=22, y=15 — centred in ellipse `11:79`
  at (7,0) 56×56), containing two VECTOR children (`130:26`, `130:27`) with
  white strokes (r=1,g=1,b=1). Absolute positioning keeps it out of the tab's
  vertical auto-layout flow (label `11:80` untouched). Hero children now:
  `11:79` ellipse, `11:80` "Post shift", `130:25` Plus.
- **Verification:** read-back (above) + screenshot `fix-a-shots/tabbar.png`
  (re-captured, VIEWED): white + centred in the navy disc, label "Post
  shift" below. Component default still shows Shifts-active — expected;
  per-instance overrides carry screen state.
- **Propagation (Mobile B, view-only):** M94 screenshot (below) shows the +
  rendering in the shared component instance. M112/M114 + M19 screenshots
  NOT captured (quota) — see §4.
- **FLAG for the re-reviewer / coordinator (code-checked, not fixed):**
  the worker shell has NO hero tab — `useWorkerShell.ts:59–64` defines five
  tabs (Home, Shifts, Invoices/Roster, Chat, More) with no `hero: true`, so
  `hasHero` is false and in code the centre tab renders as a plain tab
  (Roster = CalendarCheck 22px in a pill, no raised disc). The Figma mirror
  uses the one shared component (hero disc) on worker-shell screens too, so
  the + now renders on M94/M112/M114 and any worker-shell A screens as
  well. The + is correct for the Post-shift hero the component models; the
  shared-component-on-worker-shells modelling question predates this fix
  (the disc was blank navy there before) and is a coordinator decision
  (keep as-is vs a non-hero tab-bar variant for worker shells) — NOT changed
  here, per brief (Mobile B untouched).

### 2. M56/M57 CSV-exports button — DONE, verified
- **Code basis at `f74eaa08`:** `finance.tsx:98` (customers screen, M56)
  and `:115` (expenses screen, M57) —
  `<Button mode="outlined" onPress={()=>router.push('/finance' as any)}>Open Finance workspace for CSV exports</Button>`,
  first child of the page body in both cases.
- **Placement:** index 2 of each `content` frame (after H1 + subtitle,
  before the list card) — matches code order. Content frames are VERTICAL
  auto-layout, 390 wide, 16px side padding (inner 358).
- **Buttons (manual, same pattern as the M55 senior repair — verbatim
  label, Secondary styling):** M56 **`130:28`**, M57 **`130:30`**; white
  fill bound `color/bg/surface` (2:120), 1.5px navy stroke bound
  `color/brand/primary` (2:134), radius 12, FILL (358 wide), Inter Semi
  Bold 15 centred, text width 326. Read-back: both 358×47, text 326×20 —
  the 42-char label fits on ONE line at 326 (unlike M55's 44-char label,
  which needed two lines), so no wrap was needed. Screen heights after
  `fitScreen`: M56 499 → **562**, M57 533 → **596**.
- **Verification:** screenshots `M56.png` / `M57.png` (re-captured, VIEWED):
  outlined button "Open Finance workspace for CSV exports" unclipped,
  single line, between subtitle and list card, "New customer" / "New
  expense" CTAs intact below. No clipping/overlap/black-on-black.

### 3. M24 consent sentence — DONE (deleted), verified
- **Code re-check at `f74eaa08`:**
  `frontend_mobile/features/cancellations/BookingCancellationsScreen.tsx`
  (304 lines; reached via `app/booking-cancellations/*` re-exports). The
  Figma sentence "I consent to the pharmacy considering me as the suggested
  replacement" appears NOWHERE in the file — confirmed by full-text search.
  Only consent-adjacent code: L27 labels ("Accept replacement and waive
  consequences" / "Decline suggested replacement"), L168 "Review suggested
  replacement" button, L169 consequence line.
- **Deletion:** text node **`26:2875`** removed from frame `referral`
  (`26:2873`). Parent children before: `26:2874` "Replacement referral",
  `26:2875` (paraphrase), `122:3144` "consent-consequence"; after:
  `26:2874`, `122:3144`. The verbatim L169 line (`122:3144`, "A colleague
  must review the shift, apply and consent before the pharmacy considers
  them. A suggestion does not confirm work or waive a fee.") is UNTOUCHED,
  as are the two appended sentences. Screen height after `fitScreen`: 951.
- **Verification:** screenshot `M24.png` (re-captured, VIEWED): the
  "Replacement referral" card now shows only the verbatim L169 line; the
  paraphrase sentence is gone; the two appended sentences remain in the
  "Cancellation case: pharmacy-cancelled refund" card; hero + visible in
  the tab bar (More-active). No clipping/overlap.

### 4. Missing screenshots — 1 of 3 captured on the retry (quota)
- **M94 — CAPTURED + VIEWED** (`M94.png`, 48115 bytes): "Worker home",
  cards fit, no clipping/overlap/black-on-black. Tab bar Home-active
  (violet pill + Semi Bold — correct for `/pharmacist/dashboard`); hero +
  renders (see the worker-shell flag in §1 — propagation confirmed, model
  question flagged).
- **M112 / M114 — STILL MISSING** (geometry + active state already
  read-back verified by the senior reviewer; visual only owed). The single
  sanctioned retry hit the limit again after M94 — 3 calls failed
  (M112, M114, M19). Do NOT hammer; capture in the next quota window.
- **M19 — STILL MISSING** (hero-propagation check on an A screen; the
  component screenshot `tabbar.png` is the verified evidence in the
  meantime). `shots.sh` does not list M19 — add it (`M19 26-2657`) or
  capture directly with `get_screenshot` nodeId `26-2657`.

### Not touched, per brief
Web screens, Mobile B screens (view-only), Public file,
`state-wave3.json` / `locked-head.json`, contradictions/P10, page
re-layout. No code changes; repo read-only. No secret values printed.

---

## Worker-variant follow-up — 2026-12-02 evening (closes §R4 + §R6)

Closes the senior frontend re-review's single remaining condition (§R4, worker-shell
non-hero variant) and the new M114 sign-out dialog clip (§R6). Code head unchanged:
`f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, `phase3/acceptance-20261202`).
Scripts: `fix-a-scripts/probe-worker-variant-1.js`, `probe-worker-variant-2.js`,
`probe-worker-variant-3.js` (probes), `build-worker-variant.js`,
`rebind-worker-variant.js`, `verify-worker-variant.js`,
`shots-worker.sh`. Quota: the Figma MCP daily limit (200/day, shared) was hit
during screenshots — one 30-minute pause + ONE sanctioned retry, per the task rules;
no hammering (see §4 below).

### 1. Code facts re-verified at `f74eaa08` (GitHub reviewed reads, full SHA)

- `frontend_mobile/components/shell/ShellTabBar.tsx`: `BAR = 60`, `HERO_BAR = 68`,
  `hasHero = tabs.length === 5 && Boolean(tabs[2]?.hero)`; plain tabs render a 22px
  icon in a 56×30 pill with an 11.5px label; the hero branch renders the 26px icon
  in the 56pt navy circle. Worker `tabs[2]` is Roster/Invoices, so `hasHero` is
  false and the worker bar is 60pt with a plain centre tab — confirmed, as ruled
  in §R4.
- `frontend_mobile/components/shell/useWorkerShell.ts`: returns FOUR tabs — Home
  (`LayoutDashboard`), Shifts (`Briefcase`), tab 3 = Roster (`CalendarCheck`) or
  Invoices (`ReceiptText`) by workspace, Chat (`MessageSquare`). No `hero: true`.
- `frontend_mobile/components/shell/PersonaShell.tsx`: `allTabs = [...tabs, MORE_TAB]`
  — More is appended by the shell (5 tabs total on the bar).
- `frontend_mobile/roles/shared/dashboard/workerHomeLogic.ts`: `workerTab3 =
  workspace === 'platform' ? 'invoice' : 'roster'` — internal staff get Roster,
  platform locums get Invoices.
- M114 dialog host: `frontend_mobile/components/shell/MoreScreen.tsx` renders a
  `ConfirmDialog` (`open={confirmSignOut}`, title "Sign out of ChemistTasker?",
  body "You will need to sign in again to see your shifts and messages.",
  `confirmLabel="Sign out"`, `busyLabel="Signing out…"`).
  `frontend_mobile/components/ui/ConfirmDialog.tsx`: dialog `width 100%,
  maxWidth 380`, footer `flexDirection row, flexWrap wrap, justifyContent
  flex-end, gap space.sm`; buttons are `<Button variant="outlined" label="Cancel">`
  and `<Button variant="destructive" label={confirmLabel}>` — intrinsic-width
  buttons, right-aligned, wrapping if needed. In code the buttons do NOT overlap
  and do NOT clip.

### 2. Item 1 — Worker-shell non-hero variant: DONE, read-back verified

#### (a) Probe first — full instance list (probe-worker-variant-2.js)

67 instances of hero component `11:69` on the Mobile page. Centre-tab labels:

- **"Roster" centre — 38 instances (the full rebind set):** M12 `26:2413`, M13
  `26:2445`, M14 `26:2477`, M15 `26:2514`, M16 `26:2547`, M17 `26:2584`, M18
  `26:2630`, M19 `26:2664`, M20 `26:2707`, M21 `26:2740`, M22 `26:2775`, M23
  `26:2809`, M24 `26:2847`, M25 `26:2883`, M26 `26:2925`, M27 `26:2957`, M28
  `26:2997`, M29 `26:3039`, M30 `26:3073`, M31 `26:3112`, M32 `26:3144`, M33
  `26:3176`, M34 `26:3208`, M35 `26:3241`, M36 `26:3281` (25 in batch A), M94
  `27:1851`, M95 `27:1899`, M96 `27:1942`, M97 `27:1987`, M98 `27:2023`, M99
  `27:2055`, M100 `27:2087`, M101 `27:2119`, M102 `27:2151`, M112 `55:1484`,
  M113 `56:1363`, M114 `57:1409`, M115 `58:1422` (13 in batch B).
- **"Invoices" centre — 0 instances.** No platform-workspace screen is drawn
  with an Invoices centre tab; the SPEC NOTE on the variant covers the swap.
- **NOT rebound (centre label is not Roster/Invoices):** "Post shift" (owner
  hero: M9, M11, M75–M84), "Pharmacies" (organisation hero: M85–M90), "Talent"
  (explorer: M103–M105), "Chat" (admin/shared: M91–M93, M106–M111 — these have
  a blank 5th tab; admin-shell modelling, out of scope for this item).
- **§R4(e) — 3-tab admin bar:** probed for it (other `*TabBar*` instances and
  `*tab*bar*` frames on the Mobile page — both empty). **No 3-tab bar exists in
  the file.** Every tab bar is an `11:69` instance; the variant is available
  for the admin-without-MANAGE_ROSTER case if such a screen is ever drawn.
- **Active states recorded by the probe (pill fills):** More-active on 36 of the
  38; Home-active on M94 (`/pharmacist/dashboard`); NO pill filled on M99
  (`/pharmacist/roster` — the hero disc could not show the Roster tab as
  active, so no state was expressed at all).

#### (b) The new variant (build-worker-variant.js, 1 call)

- **Component `137:2` — "Nav/ShellTabBar — Non-hero (worker)"**, on the
  Components page (`9:2`) at (470, 5814), **390×60**. Built by cloning `11:69`
  and converting the clone; the hero component itself was not edited (see (e)).
- **Geometry (read-back):** surface `137:3` 390×60 @ y=0; top-border `137:4`
  390×1 @ y=0; all five tab frames 70×60, `itemSpacing` 4, `paddingBottom` 8;
  every pill 56×30 @ **y=4..34**; every label Inter 11.5 @ **y=38..52** — exactly
  the §R4 spec (4 + 30 + 4 + 14 + 8 = 60). No lift strip, no ellipse, no Plus.
- **Centre tab (index 2):** tab `137:13`, pill `137:27` (0 fills), ● glyph
  `137:28`, label `137:15` "Roster", Inter Medium 11.5 `text/secondary` — the
  file's regular-tab convention, as specified.
- **SPEC NOTE `137:29`** (page level, beside the variant at (470, 5890), NOT
  inside the component, so it never renders in instances): "Worker shell tab
  bar (non-hero): tab 3 is Roster / CalendarCheck by default (internal
  workspace). Platform workspace swaps tab 3 to Invoices / ReceiptText
  (workerHomeLogic.ts workerTab3). Also serves admin without MANAGE_ROSTER
  (3-tab bar, no hero)." The component `description` carries the same note.
- **Default state mirrors the hero component** (Shifts pill filled, Semi Bold —
  cloned as-is); per-instance overrides carry the screen state, as with `11:69`.

#### (c) Rebind — all 38 instances (rebind-worker-variant.js, 1 call, 0 errors)

Every instance swapped from `11:69` to `137:2` via `swapComponent`; active-state
overrides re-applied from the probe record (pill fill `tone/violet-bg`, glyph +
label fill `tone/violet-fg`, label Inter Semi Bold on the active tab; all other
tabs cleared to Medium / `text/secondary` / no pill fill); labels re-asserted
Home/Shifts/Roster/Chat/More and every ● glyph re-asserted (this also repaired
M101's corrupted Chat glyph, which read `��` — now `●`, verified in §2(d)).
Each screen shrank by exactly 20 via `fitScreen` (instance bottom == new screen
height in every case):

| Screens | Active re-applied | Height change |
|---|---|---|
| M12 631→611, M13 361→341, M14 993→973, M15 917→897, M16 726→706, M17 775→755, M18 419→399, M19 846→826, M20 392→372, M21 392→372, M22 497→477, M23 440→420, M24 951→931, M25 570→550, M26 874→854, M27 621→601, M28 980→960, M29 595→575, M30 728→708, M31 382→362, M32 363→343, M33 382→362, M34 411→391, M35 648→628, M36 1278→1258 | More | −20 each |
| M95 708→688, M96 780→760, M97 740→720, M98 401→381, M100 380→360, M101 334→314, M102 381→361, M112 620→600, M113 2449→2429, M114 1347→1327, M115 2174→2154 | More | −20 each |
| M94 1015→995 | Home | −20 |
| M99 334→314 | **Roster** (new — see below) | −20 |

**M99 Roster-active (judgement call, code-grounded):** M99 is
`/pharmacist/roster`; in code `activeName` resolves to the `roster` tab
(`isTabRoute('roster','roster')`), so the Roster pill is violet-filled. The old
hero rendering could not express this (no pill under the disc), so the Figma
instance showed no active tab at all. The rebind sets the centre Roster pill
filled + Semi Bold violet label — the first correct active state this screen
has had. (Contrast M14 `/my-roster`: `isTabRoute('roster','my-roster')` is
false, so More stays active there, per the fix02 ruling — unchanged.)

#### (d) Re-verification by read-back (verify-worker-variant.js, 1 call)

- Variant `137:2`: 390×60; surface y=0 390×60; top-border y=0; all pills y=4
  h=30; all labels y=38 h=14; centre "Roster" Medium. PASS.
- Counts on the Mobile page: **38 instances of `137:2`, 29 of `11:69`**
  (67 − 38) — no Roster-centre instance left on the hero. PASS.
- M19, M24, M94, M112, M114: main component `137:2`, h=60, instance
  bottom == screen height (M19 826, M24 931, M94 995, M112 600, M114 1327);
  centre tab "Roster" with ● glyph; **zero hero bits** (no ellipse, no Plus)
  in every instance. Active states: M19/M24/M112/M114 More (pill 1, Semi
  Bold), M94 Home (pill 1, Semi Bold). PASS.
- M99: centre pill fills 1, "Roster" Semi Bold. M101: Chat glyph `●`. PASS.

#### (e) Hero component `11:69` UNTOUCHED

Read-back after all edits: still 390×80; ellipse `11:79` and Plus `130:25`
(parent `11:78`) both present. No edit was made to `11:69` or its children at
any point in this session. The 29 remaining hero instances (owner/org/explorer/
admin) are unaffected.

#### (f) Screenshots — all 7 CAPTURED + VIEWED on the single sanctioned retry

- `tabbar-worker.png` (variant `137:2`, 3,844 bytes): five plain tabs, no navy
  disc, no +; labels Home / Shifts / Roster / Chat / More on one baseline;
  Shifts pill violet (component default). PASS.
- `M19-worker.png` (60,738 bytes): "Attendance", Clock in/out fit, SPEC NOTE
  present; tab bar non-hero, Roster centre, More-active. The + is gone. PASS.
- `M24-worker.png` (75,785 bytes): "Cancellations and incidents", Replacement
  referral card shows only the verbatim L169 line; tab bar non-hero, Roster
  centre, More-active. PASS.
- `M94-worker.png` (46,823 bytes): "Worker home", cards fit; tab bar non-hero,
  Roster centre, **Home-active** (violet pill + Semi Bold). PASS.
- `M112-worker.png` (38,686 bytes): "Rating history", Reviews + States cards
  fit; tab bar non-hero, Roster centre, More-active. PASS.
- `M114-worker.png` (57,509 bytes): "More" screen, all sections fit; tab bar
  non-hero, Roster centre, More-active; sign-out dialog visible with both
  buttons complete (see Item 2). PASS.
- All in `full-pass/fix-a-shots/` with `-worker` suffixes (pre-fix captures
  kept under the old names).

### 3. Item 2 — M114 sign-out dialog clip: FIXED, read-back verified

#### Diagnosis (probe-worker-variant-3.js)

- Dialog frame `111:71` "sign-out-dialog — ConfirmDialog (state)", 358×152,
  VERTICAL auto-layout; title `111:72` "Sign out of ChemistTasker?" (326×22,
  Outfit Semi Bold 17) and body `111:73` ("You will need to sign in again to
  see your shifts and messages.", 326×40, Inter Regular 14) — both verbatim
  code copy, both fit.
- **Cause:** the buttons row `111:74` "dialog buttons" was a **100×40 HUG**
  frame whose two Button instances were `layoutSizingHorizontal='FILL'`.
  Squeezed into 100px they measured **48px (Cancel) and 45px (Sign out)**,
  while their labels alone measure **51px ("Cancel") and 60px ("Sign out")**
  at Inter Semi Bold 15 — the labels overflowed their buttons on both sides
  (Cancel text x=−2, Sign out text x=−8), so the buttons clipped them
  ("Cance…" / "…ign ou…"). The row was also left-aligned, not right-aligned
  as the code's `justifyContent: 'flex-end'` footer requires. The buttons
  themselves are the right components (Button/Secondary `9:62` for Cancel,
  Button/Primary `9:28` for Sign out — both 160 wide at component level); the
  defect was purely the row/instance sizing, not the labels or the components.
  Nothing else on M114 was touched (its tab bar is covered by Item 1 above).

#### Fix (in rebind-worker-variant.js, same call as the rebind)

- Both instances set to `layoutSizingHorizontal='HUG'` (they are auto-layout
  frames, so HUG is valid) → Cancel **86px**, Sign out **92px** (label +
  button padding, as the code's intrinsic-width buttons).
- Row set to `layoutSizingHorizontal='FILL'` (326 wide) +
  `primaryAxisAlignItems='MAX'` (right-aligned, matching the code footer).
- **Read-back after:** row 324 wide @ x=17; Cancel 86 @ x=138 (label 51);
  Sign out 92 @ x=232 (label 60); gap 8; Sign out right edge = row right edge
  (324); dialog unchanged at 358×152. Both labels now fit inside their
  buttons with room to spare; no overlap; no clipping.
- **Not changed (flag, not fixed):** the code uses `variant="destructive"`
  (red) for the confirm button; Figma draws Button/Primary (navy). Only the
  clip was in scope for this item — the variant mismatch is flagged here for
  the Mobile B fixer / coordinator, not changed.

#### Screenshot — CAPTURED + VIEWED on the single sanctioned retry

- `M114-dialog.png` (node `111:71`, 11,087 bytes): "Sign out of ChemistTasker?"
  title, body in full, and both buttons bottom-right — "Cancel" (outlined)
  and "Sign out" (navy filled) — labels complete and unclipped, no overlap.
  Also visible in the full `M114-worker.png` (dialog at the bottom of the
  screen, both buttons complete). PASS.

### 4. Quota note

Figma MCP calls used this session: 3 probes (1 oversized return, split into 2
compact probes + 1 dialog probe), 1 build, 1 rebind, 1 verification read-back
= 7 `use_figma` calls; the 7 screenshot attempts in `shots-worker.sh` then hit
the shared daily limit ("You've reached the Figma MCP tool call limit on the
Education plan"). Per the task rules: 30-minute pause, ONE retry of the
screenshots only. **Retry outcome: SUCCESS — all 7 screenshots captured on the
retry (tabbar-worker, M19/M24/M94/M112/M114-worker, M114-dialog) and viewed;
see §2(f) and §3.** No further Figma calls were made after the retry.

### Not touched, per brief (this follow-up)

Web screens (W1–W62), Public file, hero component `11:69`, `state-wave3.json` /
`locked-head.json`, contradictions/P10, page re-layout (the 20px screen shrinks
above are the specified exception — applied only to the 38 rebound screens).
No code changes; repo read-only. No secret values printed. Nothing else on M114
was touched besides its tab bar (Item 1) and the dialog buttons (Item 2).
