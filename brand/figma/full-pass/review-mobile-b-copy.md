# Step 2 — COPY/HUMANIZER review (trio-c): Mobile batch B, M58–M115

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "03 — Mobile screens" (26:2138)
- **Code head:** `567ff2081726161590b4cc8e980d64bd5a6a3992` (branch `phase3/acceptance-20261202`, PR #283)
- **Reviewer role:** copy/humanizer only — read-only in Figma, no edits made. Findings below are for fixers to apply.
- **Method:** humanizer skill applied (`~/workspace/custom-skills/humanizer/SKILL.md`); every tip-changed and new screen checked word-for-word against host files fetched at `567ff208` via GitHub reviewed reads (full SHA — the short SHA does not resolve as a ref). Figma evidence: live `get_metadata` reads (9 screens, before the limit hit), builder read-back dumps (`full-pass/tip-dumps/verify.out.parsed.json` — full `chars` for the tip panels), and screenshots viewed (`full-pass/tip-shots/M78-panel.png`, `M97-callout.png`, `M109-panel.png`; `full-pass/repair-shots-mobile-b/shot-M83-after.png`, `shot-M106-after.png`, `shot-M112/113/114/115-verify.png`).
- **Result: 56 PASS, 2 FAIL (M83, M106) out of 58 screens.**

## ⚠️ Figma read limit — scope caveat (read first)

The Figma MCP Education-plan limit was hit during this review: `use_figma` and `get_design_context` returned the rate-limit error on every attempt (first hit, then again after a 60 s pause + retry, then again — no further hammering). `get_metadata` worked for 9 screens (M78, M83, M97, M106, M109, M112–M115) and then hit the same limit. **Consequence:**

- The 9 tip-changed / new screens below are **fully gated** (code-verified + Figma evidence).
- The other 49 screens are **spot-checked on records**: the tip delta (§4) lists every one of them as NOT affected by the `6c8cec4a → 567ff208` range, they were built at the #281 head and batch-1 gated, and no tip change touches their copy. Their table verdicts are marked **PASS\*** (records-based, live re-read blocked). If the coordinator wants a live re-read of those 49, it needs a fresh Figma MCP budget window — nothing in this report should be read as a live re-read of them.
- No screenshot could be taken in this session (same limit); the screenshots cited are the builders' post-build shots on disk, viewed by this reviewer.

## Gate question — M83 preview copy: RULING

**RULED: switch M83 to the mobile default.** Figma currently shows the web copy ("No shift preview available" / "Enter the shift details to review the job board card."). That copy is verbatim only from the **web** `ShiftBoardPreview.tsx`, which passes `emptyState` explicitly. At the tip, mobile `NativeShiftBoardPreview.tsx` (verified in full at `567ff208`) passes **no** `emptyState` to `ShiftList`, and mobile `ShiftList.tsx` L88–93 falls back to `{ title: 'No shifts found', description: 'No shifts match what you picked.', actionLabel: 'Reset filters', onAction: clearAllFilters }`. The brief's rule is verbatim-from-code, and the mobile code as it ships shows the default — so M83 must show the default, including the **Reset filters** action. Keeping the web copy would depict a state the mobile code cannot render. (If product later wires the preview `emptyState` on mobile, the copy can switch back — that is a code change, not a Figma decision.)

## Per-screen table

| Screen | Verdict | Findings |
|---|---|---|
| M58 — Finance invoice history + payment | PASS\* | No tip change (delta §4 NOT affected). Records-based. |
| M59 — Finance items | PASS\* | No tip change. Records-based. |
| M60 — Finance receipt | PASS\* | No tip change. Records-based. |
| M61 — Finance received | PASS\* | No tip change. Records-based. |
| M62 — Rewards pills | PASS\* | No tip change. Records-based. |
| M63 — Settings (mobile) | PASS\* | No tip change. Records-based. |
| M64 — Share saved | PASS\* | No tip change. Records-based. |
| M65 — Share scan | PASS\* | No tip change. Records-based. |
| M66 — Share worker | PASS\* | No tip change. Records-based. |
| M67 — Membership apply | PASS\* | No tip change. Records-based. |
| M68 — Referee questionnaire | PASS\* | No tip change. Records-based. |
| M69 — Referee reject | PASS\* | No tip change. Records-based. |
| M70 — Profile network QR | PASS\* | No tip change. Records-based. |
| M71 — Profile ratings | PASS\* | No tip change. Records-based. (M112 is the history screen; M71 keeps the summary.) |
| M72 — Owner setup onboarding | PASS\* | No tip change. Records-based. |
| M73 — Owner setup pharmacies | PASS\* | No tip change. Records-based. |
| M74 — Not found redirect | PASS\* | No tip change. Records-based. |
| M75 — Owner dashboard | PASS\* | No tip change. Records-based. |
| M76 — Owner profile | PASS\* | No tip change. Records-based. |
| M77 — Owner pharmacies | PASS\* | No tip change. Records-based. |
| M78 — Owner chain | PASS | Tip copy fully verified (see F-findings: none). D17 + fallback verbatim. |
| M79 — Owner staff | PASS\* | No tip change. Records-based. |
| M80 — Owner locums | PASS\* | No tip change. Records-based. |
| M81 — Owner subscription seats | PASS\* | No tip change. GM-16-W02 contradiction recorded only (F12), no change. |
| M82 — Owner onboarding | PASS\* | No tip change. Records-based. |
| M83 — Owner post-shift | **FAIL** | F1 (preview copy is web copy, not mobile code), F3, F4. Role-lock copy PASSES. |
| M84 — Owner More | PASS\* | No tip change. Records-based. |
| M85 — Organisation dashboard | PASS\* | No tip change. Records-based. |
| M86 — Organisation profile | PASS\* | No tip change. Records-based. |
| M87 — Organisation invite | PASS\* | No tip change. Records-based. |
| M88 — Organisation pharmacies | PASS\* | No tip change. Records-based. |
| M89 — Organisation billing | PASS\* | No tip change. Records-based. (Route-label mismatch noted in NOTES §5 is labelling, not copy.) |
| M90 — Organisation More | PASS\* | No tip change. Records-based. |
| M91 — Admin home | PASS\* | No tip change. Records-based. |
| M92 — Admin pharmacies | PASS\* | No tip change. Records-based. |
| M93 — Admin More | PASS\* | No tip change. Records-based. |
| M94 — Worker home | PASS\* | No tip change. Records-based. |
| M95 — Worker profile — pharmacist | PASS\* | No tip change. Records-based. |
| M96 — Worker profile — other staff | PASS\* | No tip change. Records-based. |
| M97 — Worker availability | PASS | Tip copy fully verified. Duplicate-schedule error verbatim. |
| M98 — Worker publish availability | PASS\* | No tip change. Records-based. |
| M99 — Worker roster | PASS\* | No tip change. Records-based. |
| M100 — Worker interests | PASS\* | No tip change. Records-based. |
| M101 — Worker learning | PASS\* | No tip change. Records-based. |
| M102 — Worker More | PASS\* | No tip change. Records-based. |
| M103 — Explorer dashboard | PASS\* | No tip change. Records-based. |
| M104 — Explorer profile | PASS\* | No tip change. Records-based. |
| M105 — Explorer More | PASS\* | No tip change. Records-based. |
| M106 — Shifts board | **FAIL** | F2 (Filters control is an outlined button; code renders a Pill). All 7 empty states + pagination copy PASS verbatim. |
| M107 — Calendar | PASS\* | No tip change. Records-based. |
| M108 — Chat | PASS\* | No tip change. Records-based. |
| M109 — Pharmacy hub | PASS | Tip copy fully verified. Fixed error + Retry verbatim. |
| M110 — Invoices | PASS\* | No tip change (#283 states stand; `FinanceInvoiceEditor.tsx` identical at tip). Records-based. |
| M111 — Pills (in-workspace) | PASS\* | No tip change. Records-based. |
| M112 — Ratings history (NEW) | PASS | Full copy gate vs `trustRewards.tsx` — all strings verbatim. See F8 (note only). |
| M113 — Timesheet detail (NEW) | PASS | Full copy gate vs `TimesheetDetailScreen.tsx` + `TimesheetCorrectionRequests.tsx` — all strings verbatim. |
| M114 — Other-staff More (NEW) | PASS | Full copy gate vs `useWorkerShell.ts` + `MoreScreen.tsx` — every group/item verbatim. See F5–F7 (LOW). |
| M115 — Location attendance (NEW) | PASS | Full copy gate vs `LocationAttendanceScreen.tsx` — all strings verbatim. |

\* PASS\* = records-based spot-check (see scope caveat above), not a live Figma re-read in this session.

## Findings

### F1 — HIGH — M83: preview empty copy is web copy, not mobile code (FAIL)

- **Figma:** `No shift preview available` / `Enter the shift details to review the job board card.` (frame `66:2972`, verified in `shot-M83-after.png`).
- **Mobile code at `567ff208`:** `NativeShiftBoardPreview.tsx` passes no `emptyState`; `ShiftsBoard/components/ShiftList.tsx` L88–93 defaults to `No shifts found` / `No shifts match what you picked.` / action `Reset filters` (with `onAction: clearAllFilters`).
- **Web code (where the Figma copy comes from):** `ShiftBoardPreview.tsx` passes `emptyState={{ title: 'No shift preview available', description: 'Enter the shift details to review the job board card.' }}`.
- **Fix:** replace the M83 preview empty state with `No shifts found` / `No shifts match what you picked.` + `Reset filters` action. **Ruling recorded above.**
- **Humanizer note:** no rewording — this is a verbatim-swap, not a style edit. Do not "improve" either string; both are code copy.

### F2 — HIGH — M106: Filters control drawn as an outlined button; code renders a Pill (FAIL)

- **Figma:** Secondary (outlined) `Filters` button 140×44 in frame `63:3023` (visible in `shot-M106-after.png`).
- **Mobile code at `567ff208`:** `ShiftsBoard/index.tsx` L682–690 renders `<Pill label={activeFilterCount > 0 ? \`Filters · ${activeFilterCount}\` : 'Filters'} icon={<SlidersHorizontal />} … />` in the chip row. The icon-button → labelled-outlined-button change is the **web** ≤1024 px branch only; Expo had the labelled Pill already at the old head.
- **Fix:** replace the outlined `Filters` button on M106 with a `Pill/Chip` instance labelled `Filters` (showing `Filters · N` when filters are active). Copy itself (`Filters`) is correct.
- Everything else in the M106 board-states frame is verbatim: the 7 states match `ShiftsBoard/index.tsx` L604–620 exactly (`No saved shifts on this page` / `Look on another page for saved shifts.`; `No open shifts on this page` / `Look on another page for open shifts.`; `No saved shifts` / `Tap the heart on a shift to keep it here.`; `No interest shown yet` / `Shifts you apply for or counter show here.`; `Nothing rejected` / `Shifts and dates you turn down show here.`; `No shifts match your filters` / `Try fewer filters to see more shifts.` + `Clear filters`; `No open shifts right now` / `New shifts show here as pharmacies post them.` + `Refresh`), `Back to first page` is the code's outlined variant (L759), and `Clear all` is a Pill in code too (L712).

### F3 — MEDIUM — M83: preview header + subtitle undrawn (pre-existing gap)

- **Code at `567ff208`:** `NativeShiftBoardPreview.tsx` renders header `Candidate board preview` + subtitle `How workers see this shift on the board, including hourly rates, dates, and money terms.` above the board list.
- **Figma:** neither line is drawn on M83 (confirmed in `shot-M83-after.png`; also noted in `tip-update-preview-copy.md` §1).
- **Fix (for the fixer, not this gate):** add the header + subtitle to the M83 Review card, verbatim. Pre-existing gap, not introduced by the tip update.

### F4 — MEDIUM — M83: Review-step helper undrawn (pre-existing gap)

- **Code at `567ff208`:** `PostShiftScreen.tsx` L1726–1728, review case: `This is how your shift appears on the job board. Go back to change anything.`
- **Figma:** the M83 Review card goes straight from the title to the `Job-board-card preview of the draft + fee preview + purchase panel.` summary; the helper line is absent.
- **Fix:** add the helper line verbatim above the preview in the Review card. Pre-existing gap, not introduced by the tip update.

### F5 — LOW — M114: screen subtitle is a code comment, not rendered UI copy

- **Figma:** `Every route the persona reaches outside the tab bar, by how often a phone user needs it.` under the `More` title.
- **Code:** that sentence is the doc comment at `MoreScreen.tsx` L94 (`* The More tab: every route the persona reaches outside the tab bar, by how often a phone user needs it.`). `MoreScreen` renders no subtitle.
- **Fix:** keep the wording (it is verbatim from the comment) but label it as an annotation/SPEC NOTE so it is not mistaken for user-facing copy — or remove it. No rewording needed; humanizer-clean as written.

### F6 — LOW — M114: "Recent activity" descriptor paraphrases the code comment

- **Figma:** `The dashboard activity feed that used to sit on Home.`
- **Code:** `RecentActivity.tsx` L19 comment: `The dashboard activity feed, moved from Home to More: the newest few rows, the rest in a sheet.` The rendered section title is `Recent activity` (L81) — correct on Figma.
- **Fix:** either use the comment verbatim (`The dashboard activity feed, moved from Home to More.`) or label the line as an annotation. The Figma wording is a paraphrase, not code copy. Humanizer note: the paraphrase itself has no AI tell; the issue is verbatim-ness only.

### F7 — LOW — M114: sign-out confirm dialog copy not depicted (optional state)

- **Code at `567ff208`:** `MoreScreen.tsx` ConfirmDialog — title `Sign out of ChemistTasker?`, body `You will need to sign in again to see your shifts and messages.`, `Sign out` / `Signing out…`.
- **Figma:** only the `Sign out` row is drawn (same as M84/M102).
- **Fix (optional, gate to decide):** add the dialog state verbatim if More screens are to carry it. Not a FAIL — consistent with the sibling More screens.

### F8 — LOW — M112: DataRow title shows literal "Stars / 5 stars" (labelled structure — no change)

- **Figma:** row title `Stars / 5 stars`, subtitle `Rating comment · Date received`, status `Received`.
- **Code:** `trustRewards.tsx` L28 renders `{stars} / 5 stars` and `{comment || 'No written comment'} · {date}` — the Figma words are the labelled-structure placeholders for API data (stars, comment, date), per the file's no-specimen-data convention. Acceptable as drawn; no change. All other M112 strings are verbatim: `Rating history`, `Relationship-level ratings received from pharmacy owners and administrators.`, `Reviews`, `No ratings yet` / `Ratings appear after eligible pharmacy relationships submit feedback.`, `Unable to load` / `Unable to load trust and rewards data.` (+ Retry), `Loading…`, and the tap note matches the code's `onPress` route `/profile/ratings/{id}/report`.

### F9 — LOW — M106: mobile filter drawer state not confirmed on M106

- **Code:** `ShiftsBoard/index.tsx` L789–791 — `FiltersSidebar` with title `Filters`, footer button `Show shifts`.
- **Figma:** the tip update added no drawer frame to M106 (drawer was built for W35/W36 only); whether a drawer state already exists on M106 could not be confirmed in this session (live read blocked).
- **Fix:** verify when the Figma budget clears; if absent, add the drawer state verbatim (`Filters` / `Show shifts`). Not a FAIL — the board-states frame itself is correct.

### F10 — LOW — M106: intro descriptor lines not found in the fetched code (pre-existing, not tip-changed)

- **Figma (visible in `shot-M106-after.png`):** `The shift board is all roles: public, community, applications, history, booked, detail, terms — all in one tab.` and `Open shifts from pharmacies across ChemistTasker. Save one you like and show interest in one tap.`
- **Code checked:** `ShiftsScreen.tsx`, `ShiftsBoard/index.tsx`, `ShiftsBoard/components/ShiftList.tsx` at `567ff208` — neither sentence appears there (only the `Shift Centre` page title, L86). These are pre-existing #281 descriptor lines, not tip copy, so they do not fail this gate — but their verbatim source was not established in this pass. Flag for the design gate to confirm or re-label as notes.

### F11 — INFO — M83: "Role: Pharmacist" is the example rendering of a template (no change)

- **Code:** `PostShiftDetailsStep.tsx` L94–97 — `Role: {ROLE_LABELS[roleNeeded] ?? roleNeeded}` + `To advertise a different role, create a new post.` Both Figma lines are verbatim (screenshot-confirmed); `Pharmacist` is the code default (`roleNeeded` initialises to `PHARMACIST`) and the SPEC NOTE records it as the example shown. The `EXPLORER: 'New to pharmacy'` label (L59) is carried only in the SPEC NOTE — acceptable for a single-example state.

### F12 — INFO — Recorded only, no change (contradictions / P10 / open product-copy items)

- M106 accept-dialog conditional copy (`Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift.`) — Figma is faithful to code; the marketer's flag is a product-copy decision for Eslam (NOTES §1). Not changed.
- M81 seats on mobile (GM-16-W02), GM-06-Q07, GM-08-Q11, GM-10-OD-10 (M83 private-drafts surface, built as code ships it), GM-11-Q02, P10 restriction ladder — all unchanged by the tip range (delta §5); recorded only.
- M21 vs M112 duplication is resolved: M112 is now ratings-history, M21 keeps `/shift-reviews` (verified in `rework-m112-ratings-history.md`; M21 untouched). The stale `state-wave3.json` M21 record (`/profile/ratings/history`) still needs correcting in the state file — record-keeping, not a Figma copy issue.

### F13 — INFO — Humanizer: annotation em dashes (no change)

- SPEC NOTEs and condition labels use em dashes (e.g. M112 `Stars, comments and dates are API data — shown as labelled structure, no specimen rating invented.`; M109 `HubPlaceholder removed — a failed Hub load shows this fixed copy + Retry only.`). Per humanizer §8 these are annotation voice following the file's established convention, not user-facing product copy — no rewrite. No other AI-writing tell (§1–§7, §9–§26) was found in any product copy reviewed: no not-X-but-Y contrasts, no one-line closers, no staged openers, no forced triads, no inflated/sales language, no bold-label decoration, no chatbot residue. The product copy is plain, specific and user-directed throughout.

## What passed verbatim (for the fixers' checklist)

- **M78** — `This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here.` (shared-core `chainPharmacyUpdates.ts` L12, via `chainPharmacyUpdateMessage`) and `Could not update this chain pharmacy. Review the current links and try again.` (`ChainScreen.tsx` L177 fallback). Full `chars` in `tip-dumps/verify.out.parsed.json` + `tip-shots/M78-panel.png`.
- **M97** — `This availability schedule is already saved.` (`backend/talent/serializers/availability.py` L123). Full `chars` in verify dump + `tip-shots/M97-callout.png`.
- **M109** — `Could not load the Hub. Please try again.` + `Retry` (`HubScreen.tsx` L666–668). Full `chars` in verify dump + `tip-shots/M109-panel.png`. No `HubPlaceholder` node exists under M109 (already-absent, per builder).
- **M83 role-lock** — `Role: Pharmacist` / `To advertise a different role, create a new post.` (`PostShiftDetailsStep.tsx` L94–97). Screenshot-confirmed.
- **M112** — see F8. **M113** — `Timesheet detail` / `Review worked and rostered hours` (fallbacks, `TimesheetDetailScreen.tsx` L163–164), 8 Reviewed-hours metric labels (`Worked`, `Rostered`, `Planned paid breaks`, `Planned unpaid breaks`, `Recorded paid breaks`, `Contracted`, `Approved leave`, `Reviewed`), `Times shown in Australia/Brisbane, the pharmacy's timezone.` (fallback timezone, L191), `No checks on this revision.`, `What needs correcting?` / `Send correction request` / `No shift correction requests yet.`, `No comments yet.` / `Add a comment`, `Submit reviewed hours`, States card (`Action requires attention` / `Retry loading` / `Sign in to review this timesheet.` / `Invalid timesheet link.` / `Unable to load the timesheet.`, L73/L81/L165). Screenshot-confirmed.
- **M114** — every group/item label verified against `useWorkerShell.ts` (`This week`: My roster, Invoices, My attendance, Attendance PIN, My hours, My leave, Leave balances, Calendar; `Find work`: Publish availability, Availability, Memberships, Talent Board; `Manage`: Timesheets, Team roster, Employment terms; `Money`: Finance, Pill rewards; `Community`: Pharmacy Hub, Learning, Marketplace) and `MoreScreen.tsx` (`Explore`: Learning, Blog and news, Public community; `Mobile tools`: Scan a pharmacy or worker code, Saved QR contacts, My next shifts and calendar, Security, notifications and permissions; `Account`: Profile, My ratings, Help & support, Sign out). Screenshot-confirmed.
- **M115** — `Location attendance` / `An optional way to clock in or out for your confirmed locum shift.` / `Your choice` note / `Booking cannot use location attendance` / `Another session is active` + `Choose the booking for your active session or open Kiosk QR and breaks to review it.` / `No eligible confirmed shift` + body / `Clock in with location` / `Clock-out note (optional)` / `Open device settings` / `Refresh attendance` / `Attendance options` (Kiosk QR and breaks, Kiosk PIN, My hours and corrections — subtitles verbatim, L182–184) / `No recorded attendance` + body / States card lines (`Clock-in recorded. Your attendance session is active.`, `Clock-out recorded. Your attendance history has been updated.`, `You recently recorded the opposite clock action. Review your session before confirming.`, `Request awaiting confirmation`, `Worker account required`, `Use the mobile app` / `Location attendance is available in the installed Android or iPhone app.`, `Location clocking unavailable`). Screenshot-confirmed.

## Open items for the coordinator / fixers

1. Apply F1 (M83 preview → mobile default + `Reset filters` action) and F2 (M106 Filters → Pill).
2. Decide F3/F4 (add the two undrawn M83 code lines) and F7 (sign-out dialog on More screens) — both are pre-existing gaps, not tip regressions.
3. Re-run the live Figma read for the 49 PASS\* screens when the MCP budget resets, to convert them from records-based to live-verified.
4. Correct the stale `state-wave3.json` M21 record (`/profile/ratings/history` → `/shift-reviews`) when the state file is next updated (not a copy issue).
5. Live verification against rendered app remains pending (deploy limited) — this review is from-code, as briefed.
