# Per-page marketer review — Mobile batch B (M58–M115)

- **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "03 — Mobile screens" (`26:2138`)
- **Branch tip:** `567ff208` (PR #283, `phase3/acceptance-20261202`)
- **Reviewer role:** per-page marketer (Step 2) — review only, read-only in Figma, no edits made
- **Date:** 2026-12-02 (AEST)
- **Verdict: 48 PASS / 10 FAIL out of 58 screens.** Every FAIL is **minor severity** — a one-line copy fix in a headline/subtitle position. No screen fails on purpose, flow, or value; the batch's job-to-be-done is clear throughout.

## Method and evidence (read this first — it bounds every verdict below)

- **Full text read-back, all 58 screens:** one read-only `use_figma` call dumping every text node per screen (node ids from `state-wave3.json` for M58–M111, build reports for M112–M115). 58/58 screens found, 0 missing. All copy verdicts rest on this dump plus the tip build reports.
- **Screenshots viewed by me:** repair-pass after-shots `shot-m58-after.png`, `shot-M83-after.png`, `shot-M94-after.png`, `shot-M106-after.png`, new-screen verify shots `shot-M112/113/114/115-verify.png`, and tip panels `tip-shots/M78-panel.png`, `M97-callout.png`, `M109-panel.png`. M113's correction-request intro was re-verified with an enlarged crop plus the code line (`TimesheetCorrectionRequests.tsx:95`) — it renders in full (see F-25).
- **Screenshots NOT re-taken fresh:** the Figma MCP Education-plan call limit was hit repeatedly during this review (shared budget; sibling agents were actively screenshotting at the same time). My first `use_figma` call hit the limit; a retry after a 4-minute pause succeeded. One `get_screenshot` succeeded early (M106) but the returned URL downloaded as a Figma auth page, so URL-based screenshots were abandoned; a base64 retry after 5 minutes was still limited. Per the task's triage rule I prioritised the tip-changed screens, the four new screens, M58/M83/M106/M110 — all covered by the on-disk shots above. **Fresh screenshots for the remaining ~47 screens are the one open evidence gap** — the repair builder's own before/after sampling (M62, M71, M84 viewed) plus my text read-back cover them, but a fresh full-set screenshot pass is still owed if the coordinator wants it.
- **Live verification pending:** all screens are from-code, not live renders (deploy limited). Nothing here is verified against the running app.
- **What "PASS/FAIL" means here:** FAIL = the screen needs a fix before marketing can call it done. All 10 FAILs are builder-voice copy sitting in a user-facing headline/subtitle slot. PASS (minor) = the screen sells and reads clearly; the noted item is a polish suggestion or a trace note to tidy.
- **Copy I did not change:** per the brief, no copy was changed in Figma. Suggested replacement lines in the findings are suggestions for the fixer, not edits.

## Per-screen table

| Screen | Verdict | Findings (detail in list below) |
|---|---|---|
| M58 — Finance invoice history + payment | PASS (minor) | Subtitle "Immutable invoice revisions…" is jargon (F-27); builder note visible in card (F-07) |
| M59 — Finance items | PASS (minor) | Clear; builder note in card (F-07) |
| M60 — Finance receipt | PASS (minor) | Purpose clear; subtitle "One receipt." is flat (F-12) |
| M61 — Finance received | PASS (minor) | Clear, action-led; builder note in card (F-07) |
| M62 — Rewards pills | PASS (minor) | Best value line in the finance group; referral empty state has no create/share action (F-13) |
| M63 — Settings (mobile) | **FAIL (minor)** | Subtitle is pure internal comparison: "Full mobile settings. No web equivalent (web has no standalone settings route)." (F-03) |
| M64 — Share saved | PASS | Clear; "Scan another code" gives the next step |
| M65 — Share scan | PASS | Clear; camera-denied states give a fallback (paste a link) |
| M66 — Share worker | PASS | Clear value + privacy reassurance ("Only data already present in the public talent feed may be QR-shared.") |
| M67 — Membership apply | PASS (minor) | Clear; "Token-gated" is jargon (F-27) |
| M68 — Referee questionnaire | PASS (minor) | Clear; trace tail in card note (F-07) |
| M69 — Referee reject | PASS (minor) | Clear; trace tail in card note (F-07) |
| M70 — Profile network QR | PASS | Clear eligibility + helpful error guidance |
| M71 — Profile ratings | PASS (minor) | Relationship-level concept explained well; history section duplicates M112 (F-10) |
| M72 — Owner setup onboarding | PASS (minor) | Clear steps; subtitle trace tail (F-01) |
| M73 — Owner setup pharmacies | PASS (minor) | Clear; trace tail in card note (F-07) |
| M74 — Not found redirect | PASS | Redirect documentation, not a rendered page — correct as documentation (F-26) |
| M75 — Owner dashboard | PASS (minor) | Good sections; subtitle trace tail (F-01); load-error sits under "Needs you" (F-08) |
| M76 — Owner profile | PASS (minor) | Clear; subtitle "Owner profile + full detail edit." is flat (F-12) |
| M77 — Owner pharmacies | PASS (minor) | Clear; subtitle trace tail (F-01) |
| M78 — Owner chain (tip) | PASS | Tip D17 + fallback error copy verified verbatim and legible; subtitle sells the value ("Group your pharmacies into one chain and see who works at each.") |
| M79 — Owner staff | PASS (minor) | Clear; subtitle "Staff list for the owner." is flat (F-12) |
| M80 — Owner locums | PASS | Clear ("Locums & favourites.") |
| M81 — Owner subscription seats | PASS | Purpose + price value clear ("Owner Subscription — $30/month with 50% off fees"); GM-16-W02 contradiction recorded only (F-22) |
| M82 — Owner onboarding | PASS (minor) | Clear; subtitle trace tail + title repeated in subtitle (F-01) |
| M83 — Owner post-shift (tip) | PASS (minor) | Locked-role + preview copy verified verbatim and legible; "Review — conditional" uses internal language (F-14); GM-10-OD-10 recorded only (F-22) |
| M84 — Owner More | **FAIL (minor)** | Shared "More" subtitle is internal documentation (F-02); "Recent activity" line is a builder note (F-07) |
| M85 — Organisation dashboard | PASS (minor) | Clear; subtitle trace tail (F-01) |
| M86 — Organisation profile | PASS (minor) | Clear; "?billing=1" leaks into the subtitle (F-30) |
| M87 — Organisation invite | PASS (minor) | Capabilities listed (sells what the invite grants); "Organization" vs "Organisation" spelling (F-11) |
| M88 — Organisation pharmacies | PASS | Clear, same flow as M77 |
| M89 — Organisation billing | **FAIL (minor)** | Subtitle is pure routing documentation with "?billing=1" (F-04) |
| M90 — Organisation More | **FAIL (minor)** | Shared "More" subtitle (F-02) |
| M91 — Admin home | PASS (minor) | Card subtitles sell each action well ("Fill an immediate staffing gap", "Resolve active and confirmed shift work"); load-error sits under "Today's roster" (F-08) |
| M92 — Admin pharmacies | PASS (minor) | Clear; subtitle trace tail (F-01) |
| M93 — Admin More | **FAIL (minor)** | Shared "More" subtitle (F-02) |
| M94 — Worker home | PASS (minor) | Best orientation line in the batch ("Start with what needs attention now…"); load-error sits under "My next shifts" (F-08) |
| M95 — Worker profile (pharmacist) | PASS (minor) | 7 tabs named clearly; subtitle trace tail (F-01) |
| M96 — Worker profile (other staff) | PASS (minor) | 8 tabs named clearly; subtitle trace tail (F-01) |
| M97 — Worker availability (tip) | PASS (minor) | Duplicate-schedule error verified verbatim and legible ("This availability schedule is already saved."); subtitle trace tail (F-01) |
| M98 — Worker publish availability | **FAIL (minor)** | Title "Find talent" does not match the screen's job — publishing availability (F-06) |
| M99 — Worker roster | PASS | Clear, benefit-led ("See your next shifts, manage requests and find team cover.") |
| M100 — Worker interests | PASS | Redirect documentation — correct as documentation (F-26) |
| M101 — Worker learning | PASS | Good value line ("Professional development and editorial resources from the pharmacy community.") |
| M102 — Worker More | **FAIL (minor)** | Shared "More" subtitle (F-02) |
| M103 — Explorer dashboard | **FAIL (minor)** | Subtitle is a builder comparison ("Its own design, not the worker home.") (F-05); sections themselves sell discovery well |
| M104 — Explorer profile | PASS (minor) | 5 tabs named clearly; subtitle trace tail (F-01) |
| M105 — Explorer More | **FAIL (minor)** | Shared "More" subtitle (F-02) |
| M106 — Shifts board (tip + #283) | PASS (minor) | Tip board states verified verbatim and legible; #283 accept + terms dialogs intact; composite subtitle is documentation, not shippable copy (F-23); accept-dialog conditional + overlap-dialog gaps are carried items (F-20, F-21) |
| M107 — Calendar | PASS (minor) | Clear; "scope gating" is jargon in the subtitle (F-17) |
| M108 — Chat | PASS (minor) | Clear; subtitle is a feature inventory, not a value line (F-28) |
| M109 — Pharmacy hub (tip) | PASS (minor) | Hub error + Retry verified verbatim and legible; subtitle trace tail (F-01) |
| M110 — Invoices (#283) | PASS (minor) | #283 generate/detail states intact (both Retry lines, "No eligible accepted shifts to invoice.", "Invoice #—"); subtitle trace tail (F-01) |
| M111 — Pills (in-workspace) | PASS (minor) | Clear; subtitle tail "NOT the M62 rewards hub" is internal disambiguation (F-29) |
| M112 — Ratings history (NEW, full gate) | PASS (minor) | Purpose instantly clear; empty + error states explain when ratings appear; builder note + route path visible in cards (F-07); history duplicates M71's section (F-10) |
| M113 — Timesheet detail (NEW, full gate) | PASS | Strongest detail screen in the batch: timezone stated ("Times shown in Australia/Brisbane…"), correction flow explained, all states present; intro renders in full (F-25) |
| M114 — Other staff More (NEW, full gate) | **FAIL (minor)** | Groups are excellent and role-correct; shared "More" subtitle (F-02); "Learning" in two groups + roster/invoices both listed (F-16) |
| M115 — Location attendance (NEW, full gate) | PASS (minor) | Best trust copy in the batch ("Your choice" note: optional, not a condition of invoicing, location checked only on tap); "Open device settings" trigger unlabelled (F-15) |

## Findings

### F-01 — Medium, systemic: builder-voice copy in subtitle slots (the batch's one real pattern)
**Evidence:** the mirror's subtitle slot repeatedly carries internal trace language instead of user copy. FAIL instances (subtitle has ~zero user value): M63, M84, M90, M93, M102, M105, M114 ("Every route the persona reaches outside the tab bar, by how often a phone user needs it."), M89 ("Organisation billing — reached from the organisation profile (?billing=1), renders the owner subscription-seats screen."), M103 ("Explorer home — discovery-led, not work-led. Its own design, not the worker home.").
PASS-minor instances (subtitle leads with real user copy, then a trace tail): M72, M75, M77, M82, M85, M92, M95, M96, M97, M107, M108, M109, M110, M111 — all carrying some form of "same content/flow as web Wxx, mobile layout".
**Fix:** subtitle slots get user-facing lines only; move the "same as web Wxx" trace into a SPEC NOTE beside the screen. One shared fix across all 23 screens; the 9 FAILs are the ones where the subtitle is *entirely* internal.

### F-02 — Minor: the "More" subtitle (M84, M90, M93, M102, M105, M114)
**Evidence:** all six More screens share "Every route the persona reaches outside the tab bar, by how often a phone user needs it." — visible on screen (confirmed in the M114 verify shot). A user learns nothing about what "More" contains; "persona" and "tab bar" are internal vocabulary.
**Suggested fix (one shared line):** e.g. "Everything else — your routes, tools and account, in one place." (fixer to word it; do not ship the current line.)

### F-03 — Minor: M63 subtitle has zero user value
**Evidence:** "Full mobile settings. No web equivalent (web has no standalone settings route)." The parenthetical is a build note, not a reason to open Settings.
**Suggested fix:** e.g. "Control how the app works on this device — permissions, security and notifications."

### F-04 — Minor: M89 subtitle is routing documentation
**Evidence:** "Organisation billing — reached from the organisation profile (?billing=1), renders the owner subscription-seats screen." A query param and a render target in a user-facing subtitle.
**Suggested fix:** e.g. "Manage your organisation's subscription and seats."

### F-05 — Minor: M103 subtitle compares against another screen
**Evidence:** "Explorer home — discovery-led, not work-led. Its own design, not the worker home." The second sentence exists only for the builder; an explorer has never seen "the worker home".
**Suggested fix:** drop the second sentence; reword the first as user copy, e.g. "Discover shifts, talent and learning."

### F-06 — Minor: M98 title does not match the screen's job
**Evidence:** title "Find talent" on the publish-availability screen; card copy is "Publish availability pitch — Renders TalentBoard with openPitchOnMount". A worker who tapped "Publish availability" lands on a screen titled "Find talent" — the opposite job (finding vs being found).
**Suggested fix:** title the screen for its job, e.g. "Publish availability" (the board itself can keep its own title inside).

### F-07 — Minor: builder notes visible as body copy inside cards
**Evidence (all verified in the text dump; several confirmed on screen):** "Revisions are API data — labelled dynamic structure, no invented revisions." (M58), "Item rows are API data…" (M59), "Balance · Earned · Spent · Shift post cost — figures are live account data, no invented numbers." (M62), "Token-gated application — the invitation token identifies the pharmacy and role." (M67), "The dashboard activity feed that used to sit on Home." (M84, M114), "Next shift at [pharmacy] — live data, labelled dynamic, no invented shift." (M94), "Same screen as /my-roster (M14) inside the pharmacist shell, with the tab bar." (M99), board-states annotation lines "Labelled outlined Filters button, min. height 44, in the board header. Opens the Filters sheet." / "Shown instead of Previous / Page n of m / Next when the page is out of range…" (M106, visible in the after-shot), "Stars, comments and dates are API data — shown as labelled structure, no specimen rating invented." and "Tapping a rating opens Report rating (/profile/ratings/[id]/report)." (M112, visible in the verify shot), "Manager-only: reason input, Resolve / Waive, Adjust times, Use rostered times, Manager decisions — not shown in the worker view." (M113).
**Fix:** these are legitimate mirror documentation, but as drawn they are indistinguishable from product copy — a developer building from the screen could ship them. Give them the SPEC NOTE treatment (visually marked annotation, or move off the screen) so they can never be mistaken for shippable copy. This is a convention fix, not 15 separate fixes.

### F-08 — Minor: "Home could not load" error anchored under a section heading
**Evidence:** "Home could not load — Check your connection, then try again." appears inside the "Needs you" card (M75), under "Today's roster" (M91), and inside the "My next shifts" card (M94, confirmed in the after-shot). It reads as an item *in* that section rather than a screen-level load failure.
**Fix:** anchor the load error to the screen (or label it as a home-load state), not to a section card.

### F-09 — Minor, carried component issue: tab-bar hero label clipped under the ellipse
**Evidence:** observed by me in the after/verify shots for M83 ("Post shift" half-hidden), M94, M106, M112 and M114 ("Roster" half-hidden); the repair report lists the same on M84, M94, M112, M114 (and M106). The centre tab is the primary action (Post shift / Roster) and its label is unreadable.
**Fix:** component-level (`Nav/ShellTabBar` instance), not per-screen. Carried from the repair report; flagging again because it directly hurts the primary CTA on mobile.

### F-10 — Minor: M71's inline "Rating history" section duplicates M112
**Evidence:** M71 carries a "Rating history" card with the same subtitle as M112 ("Relationship-level ratings received from pharmacy owners and administrators.") and the same "No ratings yet" empty state. M112 is now the dedicated history route.
**Fix:** make M71's section a preview/link into M112 rather than a second copy of the list.

### F-11 — Minor: "Organization" vs "Organisation" (M87)
**Evidence:** card title "Invite Organization Member" (US spelling, from code) on screens that otherwise use "Organisation" (M85/M86/M88/M89/M90). Australian product, Australian spelling elsewhere.
**Fix:** "Invite Organisation Member" (or confirm the code spelling is intentional and keep it — a one-word decision).

### F-12 — Minor: flat subtitles that state the obvious (M60, M76, M79)
**Evidence:** M60 "One receipt."; M76 "Owner profile + full detail edit."; M79 "Staff list for the owner." Each is accurate and none blocks understanding, but none tells the reader why the screen matters.
**Suggested fixes:** M60 e.g. "Your receipt for this payment."; M76 e.g. "Your details, notifications and account."; M79 e.g. "Everyone who works at your pharmacies."

### F-13 — Minor: M62 referral empty state has no next action
**Evidence:** "No referral links have been created yet." / "No pending referrals" / "No pill activity yet" — all state the absence, none says how to create a referral link or share the referral code that the screen already shows.
**Fix:** add the create/share action next to the empty state (the referral code field is already drawn; the action to use it is missing).

### F-14 — Minor: M83 step title "Review — conditional"
**Evidence:** visible in the after-shot. "Conditional" is internal language — in the real app the step is simply "Review" (it appears when there is something to review).
**Fix:** title the step "Review"; keep "conditional" as a SPEC NOTE if the mirror needs it.

### F-15 — Minor: M115 "Open device settings" trigger is unlabelled
**Evidence:** a Ghost button "Open device settings" sits in the clock section between the note field and "Refresh attendance", with nothing on the button saying when it applies (location permission denied). The states card explains the permission flow, but the button itself doesn't.
**Fix:** label the trigger (e.g. show the button only in the permission-denied state, or add the one-line condition next to it).

### F-16 — Minor: M114 group-content nits
**Evidence:** "Learning" appears in both the "Community" group and the "Explore" group; "This week" lists both "My roster" and "Invoices", while the build report records that code shows only one depending on workspace (internal = roster, platform = invoices).
**Fix:** one "Learning" entry (pick the group); verify which of roster/invoices shows per workspace and draw that (or annotate the switch).

### F-17 — Minor: M107 "scope gating" jargon
**Evidence:** subtitle "Shared calendar with scope gating per role" and body "Calendar scope is gated per role — only the calendars the role may see are shown." The explanation is plain; the word "gating" is internal.
**Suggested fix:** e.g. "Shared calendar — you only see the calendars your role can use."

### F-18 — Note (marketer preference, gate to rule): M106 Filters control — outlined button vs Pill
**Evidence:** the builder drew a labelled outlined "Filters" button (140×44) per the task wording; the ShiftsBoard report notes Expo code renders a labelled Filters Pill (unchanged in this range) and the icon→outlined change is in the web ≤1024px branch.
**Marketer view:** the labelled outlined button reads clearer on mobile — bigger tap target, unmistakable affordance. But this is a code-fidelity question, not a marketing one: defer to the gate's ruling (NOTES-for-review §5 carries it).

### F-19 — Note (marketer preference, gate to rule): M83 preview copy vs mobile code default
**Evidence:** M83 carries the instructed "No shift preview available / Enter the shift details to review the job board card."; the preview-copy report records that mobile code at the tip would show the `ShiftList` default "No shifts found / No shifts match what you picked." instead.
**Marketer view:** keep the instructed copy — the default would read as a failed search on a screen where the user is previewing their own draft. Gate to rule (NOTES-for-review §5 carries it). Related pre-existing gap (not a finding): the mobile preview header "Candidate board preview" + subtitle is undrawn on M83.

### F-20 — Carried, NOT re-decided: M106 accept-dialog copy conditional
**Evidence:** "Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift." — present verbatim on M106 (visible in the after-shot). This is the known open product-copy item (NOTES-for-review §2/§5): branch the copy on whether confirmation is actually required, or keep as is. Noted here only; Eslam decides.

### F-21 — Carried, NOT re-decided: M106 overlap dialog names no clash and offers no path
**Evidence:** "Review shift engagement terms / This offer overlaps work already in your schedule. You can accept the offer without reserving the shift. Resolve the clash before the bookin…" — present on M106 (visible in the after-shot). The dialog names no conflicting shift and gives no resolution path; the code exposes a boolean only. Product decision needed (NOTES-for-review §1). Noted here only.

### F-22 — Record only: contradictions and P10 (no judgment, no re-decision)
- **GM-16-W02 (M81, M89):** "Seats are changeable on mobile" is drawn, with the contradiction annotation that the decided text said website-only. Recorded only.
- **GM-10-OD-10 (M83):** the "Private posting drafts" card is drawn with its contradiction annotation ("phone drafts shipped — the mobile Post Shift screen includes the private-drafts surface (PrivatePostingDrafts). Built as code ships it."). Recorded only.
- **GM-11-Q02 (M106):** the reduced-dates frame carries "GM-11-Q02: an open offer does NOT pause auto-escalation — do not show widening as paused." Recorded only.
- **P10:** no restriction-ladder UI exists anywhere in this batch; nothing to record beyond that. Still blocked on Eslam's ruling.

### F-23 — Note: M106's composite subtitle is documentation, not shippable copy
**Evidence:** "The shift board in all its views: public, community, active, confirmed, history, booked, detail, applications, anonymous." — visible under "Shift Centre" in the after-shot. Correct as a description of this composite mirror screen; a user in the app sees one view at a time and must never see this line. The individual view subtitles ("Open shifts from pharmacies across ChemistTasker. Save the ones you like and show interest in one tap." etc.) are the shippable copy. No change needed in Figma beyond not copying this line into the app.

### F-24 — Note: M112 "Received" status is fine
**Evidence:** the "Received" status on the rating row renders as muted text (neutral tone per `statusTone.ts`). In a ratings list it reads correctly. No change.

### F-25 — Verified: M113 correction-request intro renders in full
**Evidence:** the verify shot at 153px wide made the intro look cut off at "…are changed through their". Enlarged crop shows the final line "existing review steps." present; code (`TimesheetCorrectionRequests.tsx:95`) confirms the full sentence: "Choose the work entry and explain the mistake. Your manager reviews the request. Recorded attendance and invoice amounts are changed through their existing review steps." No finding.

### F-26 — Note: M74 and M100 are redirect documentation, correctly drawn
**Evidence:** M74 ("Restoring session — Not-found route — shows the brand loader, then redirects to the role home." + per-role redirect targets) and M100 ("Redirect, not a rendered page — Redirects to /pharmacist/talent-board…"). A redirect has nothing to sell; documenting the behaviour is the right treatment. PASS, no change.

### F-27 — Minor: jargon in subtitles (M58, M67)
**Evidence:** M58 "Immutable invoice revisions and review status." ("immutable" is a backend concept — users care that revisions can't be altered, not the word); M67 "Token-gated application — the invitation token identifies the pharmacy and role." ("token-gated" is internal).
**Suggested fixes:** M58 e.g. "Invoice revisions and review status — revisions can't be changed once issued."; M67 e.g. "Application — your invitation identifies the pharmacy and role."

### F-28 — Minor: M108 subtitle is a feature inventory
**Evidence:** "Chat list + room + new chat/group + mute/privacy/report — same content as web W43, mobile layout." It tells the reader what's here, which is half the job; it doesn't say why (talking to pharmacies/workers about shifts). Acceptable for a utility screen — suggestion only, e.g. "Messages with pharmacies and workers about shifts."

### F-29 — Minor: M111 subtitle tail is internal disambiguation
**Evidence:** "Pill rewards inside a workspace — NOT the M62 rewards hub." The first half is good user copy; the second half exists to stop a builder confusing two screens.
**Fix:** keep the first half; move the "NOT the M62" disambiguation to a SPEC NOTE.

### F-30 — Minor: M86 subtitle leaks a query param
**Evidence:** "Organisation profile. Billing is reached from here via ?billing=1." The routing detail is for the builder, not the organisation admin reading their profile.
**Fix:** e.g. "Organisation profile. Billing is reached from here." (route detail to a SPEC NOTE.)

## Tip-change verification (head 567ff208)

| Change | Screens | Verified |
|---|---|---|
| Chain D17 + fallback error copy (§3.2) | M78 | Yes — both callouts verbatim ("This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here." / "Could not update this chain pharmacy. Review the current links and try again."), legible in the tip panel shot |
| Locked-role state (§3.1) | M83 | Yes — "Role: Pharmacist / To advertise a different role, create a new post." verbatim, legible in the after-shot; card grew 913 → 1163 with Review + drafts intact |
| Preview empty copy (§3.4) | M83 | Yes — "No shift preview available / Enter the shift details to review the job board card." verbatim, legible; see F-19 on the mobile-default question |
| Duplicate-schedule error (§3.7) | M97 | Yes — "This availability schedule is already saved." verbatim, legible in the tip callout shot |
| Paged empty states + Filters + "Back to first page" (§3.4) | M106 | Yes — all 7 states verbatim, "Clear filters" / "Refresh" mobile actions, "Back to first page", chips row; legible in the after-shot; see F-18 on Pill vs button |
| Hub fixed error + Retry (§3.3) | M109 | Yes — "Could not load the Hub. Please try again." + Retry verbatim, legible in the tip panel shot; no HubPlaceholder drawn (already absent, per the tip report) |

## #283 screens in this batch — intact, not re-gated
- **M106:** accept-dialog copy ("Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift.") and terms-dialog frame (`32:1314`, overlap state) both present verbatim; tip board-states frame inserted between Community and Active views without disturbing them. Intact.
- **M110:** #283 invoice editor states all present (generate loading/error/empty, detail "Invoice #—", recipient/issuer line). Intact. (M30 is not in this batch.)

## Black-fill repair verification (M58–M111)
- The repair rebound 886 dead bindings (0 remaining, per `repair-black-fill-mobile-b.md`). Every screenshot I viewed post-repair renders white/readable: M58, M83, M94, M106, M112–M115, plus tip panels M78/M97/M109 — navy titles, grey-blue body, no black-on-black text anywhere in the viewed shots.
- The repair builder's own before/after sampling (M62, M71, M84 viewed) is cited, not re-verified by me — I did not re-view those three after-shots.
- Residual rendering issue (not a repair failure): the tab-bar hero label is clipped under the ellipse (F-09) — a component-level issue, untouched by the repair.
- M112–M115 were built variable-bound from the start and were verify-only in the repair; their verify shots render white/readable (viewed).

## New screens — full marketer gate (never gated before)
- **M112 Ratings history — PASS (minor).** Title + subtitle instantly say what it is and who rates whom; empty state explains when ratings appear; error state offers Retry. Minors: builder note + route path inside cards (F-07), duplication with M71 (F-10).
- **M113 Timesheet detail — PASS.** The clearest detail screen in the batch: timezone stated up front, 8 reviewed-hour metrics labelled, correction flow explained in plain language, all states present, primary action ("Submit reviewed hours") unmistakable. Intro verified in full (F-25).
- **M114 Other staff More — FAIL (minor).** Only the shared "More" subtitle fails it (F-02); the groups are the best-organised More in the batch (This week / Find work / Manage / Money / Community / Explore + Recent activity + Mobile tools + Account). Two content nits (F-16).
- **M115 Location attendance — PASS (minor).** Best trust copy in the batch: "optional" in the subtitle, and the "Your choice" note answers the two questions a locum actually asks (will this affect my pay? is my location tracked?) before they ask them. One nit (F-15).

## Open items for the fixer / coordinator
1. The 10 FAILs are all one-line subtitle/title fixes (F-02 covers 6 More screens; F-03, F-04, F-05, F-06 cover the other 4). The shared "More" subtitle fix covers 6 screens at once.
2. Convention decision: how to mark builder notes so they can't be mistaken for product copy (F-01, F-07) — SPEC NOTE styling or off-screen placement. This is the batch's only systemic item.
3. Gate rulings still owed (not mine to decide): M106 Filters Pill vs outlined button (F-18); M83 preview copy vs mobile code default (F-19); M106 accept-dialog conditional (F-20); overlap-dialog resolution path (F-21). Contradictions + P10 recorded only (F-22).
4. Fresh full-set screenshots (47 screens not re-shot in this review — MCP Education-plan limit, shared budget) and live-render verification once the shared-account deploy is up.
