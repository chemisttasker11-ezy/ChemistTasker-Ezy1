# Copy / humanizer review — Mobile batch A (M1–M57)

- **Role:** trio-c (copy/humanizer), review only. No Figma edits made.
- **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`).
- **Code head:** `567ff2081726161590b4cc8e980d64bd5a6a3992` (branch `phase3/acceptance-20261202`, PR #283).
- **Sources read:** `full-pass/delta-567ff208.md` §3–§4, `full-pass/tip-update-p14-m47.md`,
  `full-pass/tip-update-copy.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` (M1–M57 entries),
  `custom-skills/humanizer/SKILL.md` (v4.0.0, applied in full).
- **Code verification:** all M1–M57 host files fetched at tip `567ff208` via GitHub reviewed
  read tools (`get_file_contents`, full SHA — the short ref `567ff208` does not resolve);
  user-facing strings extracted per file (`/tmp/copy-a/strings/`, 51 host files).
  Tip-changed copy checked verbatim string-by-string; the other 50 screens spot-checked
  against their host files (no tip change per delta §4).

## Verification status — Figma live read BLOCKED (rate limit)

- `get_metadata` on M2 (`26:2156`) returned the Figma MCP Education-plan rate limit
  ("You've reached the Figma MCP tool call limit on the Education plan").
- Retried once after a long pause (code-verification work in between) — same limit error.
  Per the task instruction I did **not** hammer the API and made no further Figma calls.
- Consequence: **no screen in this batch was live-read by this reviewer.** Figma-side
  strings below rest on the builders' read-back evidence in `tip-update-copy.md` and
  `tip-update-p14-m47.md` (every new tip string re-read after build, screenshots viewed),
  cross-checked by me against the code at `567ff208`. The 50 tip-unchanged screens rest on
  the Wave 3 build records (`state-wave3.json`: "built + structurally verified" at
  `59685a8d`) plus delta §4 ("not affected") plus my code-side spot-check at the tip.
- **A re-read pass is still needed** once the Figma MCP limit clears: `get_metadata` /
  `get_design_context` per screen, M1–M57, to confirm the Figma text directly. This report
  is a code-verified review, not a live-verified one.
- Live verification against a running app is still pending generally (deploy limited);
  this review is from-code, as instructed.

## Verdict counts

- **57 screens reviewed. 57 PASS, 0 FAIL.**
  - 7 tip-changed screens: PASS on verbatim copy (M24 and M47 carry low-severity
    completeness/annotation findings, F-01–F-04 below; none is a wrong string).
  - 50 tip-unchanged screens: PASS on code-side spot-check (see "Verification method"
    column). No non-verbatim copy found in code; no AI-writing tells found in product copy.
- **Findings: 4 low-severity** (2 annotation-wording, 1 state-panel completeness, 1
  annotation-vs-product ambiguity) + 2 recorded known items (not findings).
- **No contradiction / P10 change.** Nothing in this batch touches GM-16-W02, GM-06-Q07,
  GM-08-Q11, GM-10-OD-10, GM-11-Q02 or P10; all recorded only, per instructions.

## Per-screen table

Method key: **V** = tip string verified verbatim in code at `567ff208` against the
builder's Figma read-back; **S** = spot-check — host file read at tip, strings extracted
and scanned, no tip change per delta §4, Figma text not live-read by this reviewer.

| Screen | Verdict | Method | Findings / notes |
|---|---|---|---|
| M1 — Welcome | PASS | S | Code `app/welcome.tsx`. "Locum shifts. Pharmacy teams. Better together." + "People at the heart of pharmacy." No tells. |
| M2 — Welcome back (login) | PASS | V | "Sign-in was cancelled." verbatim in `context/AuthContext.tsx` (10 throw sites). Login title "Welcome back" / "Verify it's you" verbatim. Figma callout `63:2966` per tip-update-copy.md. |
| M3 — Create account | PASS | S | Code `app/register.tsx`. "Which describes you best?", "New to pharmacy in Australia? Start here", "I accept the Terms of Service and Privacy Policy". No tells. |
| M4 — Forgot password | PASS | S | Code `app/forgot-password.tsx`. No tells. |
| M5 — Reset password | PASS | S | Code `app/reset-password.tsx`. "Password updated. Sign in with your new password." No tells. |
| M6 — Verify your email | PASS | S | **State record stale:** `app/verify-email.tsx` does not exist at tip. Host is `app/verify-otp.tsx` (single `/verify-otp` route, shared with M7 — matches NOTES §5). Code copy plain, no tells. |
| M7 — Verify your mobile | PASS | V | "Mobile verified." verbatim in `app/mobile-verify.tsx` (`setStatus('Mobile verified.')`). Old "Mobile verified! Redirecting..." gone from code. Figma callout `63:2968` + SPEC NOTE `63:2970`. F-02 (annotation dash). |
| M8 — Contact ChemistTasker | PASS | S | Code `app/contact.tsx`. No tells. |
| M9 — Notifications | PASS | S | Code `app/notifications.tsx` (re-export, title "Notifications") + `features/notifications/NotificationsScreen.tsx`. "You're all caught up!" — single exclamation in an empty state; human register, not a tell. New alert kind is email-only, so no new row (delta §3.8). |
| M10 — Access denied | PASS | S | Code `app/access-denied.tsx`. "Access unavailable", "Request access", "Return to my workspace". Plain. |
| M11 — Saved changes | PASS | S | Code `app/offline-changes.tsx`. No tells. |
| M12 — Personal calendar | PASS | V | Conflict copy verbatim in `features/personalCalendar/PersonalCalendarScreen.tsx`: "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed." / "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed." "Time unavailable" fallback verbatim. Mobile correctly omits the web-only "Review the affected work with the other party." Figma panel `63:2972`. |
| M13 — My next shifts | PASS | S | Code `app/next-shifts.tsx`. No tells. |
| M14 — My roster | PASS | S | Code `app/my-roster.tsx`. No tells. |
| M15 — My Hours | PASS | S | Code `app/my-hours.tsx`. No tells. |
| M16 — My leave | PASS | V | Recorded-time format verbatim: `LeaveBalanceSummary.tsx` `toLocaleString('en-AU', {day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit', second:'2-digit', timeZoneName:'short'})` → "4 Dec 2026, 10:30:00 am AEST" as drawn. Singular "1 hour" verbatim via `leaveBalance.ts` (`unit === 'hours' && amount == 1 → 'hour'`). Figma panel `63:2977`. |
| M17 — Attendance PIN | PASS | S | Code `app/attendance-pin.tsx`. No tells. |
| M18 — Kiosk pairing code | PASS | S | **State record stale:** `app/kiosk-pairing.tsx` does not exist at tip. Host is `app/kiosk-link.tsx` (route `/kiosk-link` — matches NOTES §5). Code copy plain, no tells. |
| M19 — Attendance hub | PASS | S | Code `features/parity/attendance.tsx` (103 extracted strings — largest in batch). Scanned; no tells, no non-verbatim risk flagged. |
| M20 — Ratings received | PASS | S | Code `features/parity/trustRewards.tsx` (shared with M21). No tells. |
| M21 — Completed shift reviews | PASS | S | Same host as M20. **Known record error (NOTES §5):** state-wave3.json wrongly records M21 as `/profile/ratings/history`; live Figma + manifest prove M21 is `/shift-reviews`. Copy itself is PASS. |
| M22 — Team cover | PASS | S | **State record stale:** `features/parity/teamCover.tsx` does not exist at tip. Host is `app/team-cover.tsx` (re-export) → `features/workforce/TeamCover.tsx`. Code copy plain, no tells. |
| M23 — Booking requirements | PASS | S | **State record stale:** `features/parity/bookingRequirements.tsx` does not exist at tip. Host is `app/offer-requirements/[id].tsx` → `features/offers/OfferRequirements.tsx`. Title "Booking requirements", subtitle "Review the current conditions for this offer." verbatim. |
| M24 — Cancellations and incidents | PASS | V | "Worker cancellation pay: {amount} AUD" verbatim (`BookingCancellationsScreen.tsx:139`); refund copy verbatim (:207); "Total cancellation pay" + "Platform booking-fee refunds are separate." verbatim (:276); fallback "Request the approved platform remedy for this booking." verbatim. Figma panel `63:2985`. F-01 (two code sentences omitted from the panel). |
| M25 — Manage memberships | PASS | S | **State record stale:** `roles/shared/memberships/ManageMembershipsScreen.tsx` does not exist at tip. Host is `roles/shared/ManageMembershipsScreen.tsx`. Code copy plain, no tells. |
| M26 — App preferences | PASS | S | **State record stale:** `app/settings/app-preferences.tsx` does not exist at tip. Host is `app/app-preferences.tsx`. Code copy plain, no tells. |
| M27 — Workforce Settings | PASS | S | **State record stale:** `features/parity/workforceSettings.tsx` does not exist at tip. Host is `app/workforce-settings.tsx`. Code copy plain, no tells. |
| M28 — Timesheets | PASS | S | **State record stale:** `features/parity/timesheets.tsx` does not exist at tip. Host is `app/workforce-timesheets.tsx`. Code copy plain, no tells. |
| M29 — Leave balances | PASS | V | Same format panel as M16 (same `LeaveBalanceSummary.tsx` + `leaveBalance.ts`). Example "4 Dec 2026, 10:30:00 am AEST" and "1 hour" both verbatim. Figma panel `63:2994`. |
| M30 — Leave requests | PASS | S | **State record stale:** `features/parity/leaveRequests.tsx` does not exist at tip. Host is `app/workforce/leave-requests.tsx`. Code copy plain; #283 file identical at tip (no change). No tells. |
| M31 — Award preview | PASS | S | **State record stale:** `features/parity/workforceParity.tsx` does not exist at tip. Host is `features/parity/workforce.tsx`, `screen="award-preview"`. No tells. |
| M32 — Payroll configuration | PASS | S | Same host as M31, `screen="payroll-configuration"`. No tells. |
| M33 — Payroll-ready export | PASS | S | Same host as M31, `screen="payroll-export"`. No tells. |
| M34 — Work settings | PASS | S | Same host as M31, `screen="work-settings"`. No tells. |
| M35 — Employment engagements | PASS | S | Same host as M31, `screen="engagements"`. One checked-and-kept contrast: "Later changes should be saved as new dated terms rather than overwriting this frozen part-time agreement." — a real contrast, both halves carry information (§1 exception); keep. |
| M36 — Roster workspace | PASS | S | Code `features/parity/roster.tsx` (110 extracted strings). Scanned; en-dash time ranges ("7–8 am", "9 pm–midnight") are ranges, not §8 clause dashes. No tells. |
| M37 — Explore home | PASS | S | Code `app/explore/index.tsx`. No tells. |
| M38 — Explore blog | PASS | S | Code `features/explore/ArticleFeed.tsx`, `section="blog"`. No tells. |
| M39 — Explore news | PASS | S | Same host as M38, `section="news"`. No tells. |
| M40 — Explore learning | PASS | S | Same host as M38, `section="learning"`. No tells. |
| M41 — Explore article | PASS | S | Code `features/explore/ArticleDetail.tsx`. No tells. |
| M42 — Explore hubs | PASS | S | Code `features/explore/PublicHubBrowserHandoff.tsx`. No tells. |
| M43 — Explore organisation | PASS | S | Code `app/explore/organization/[slug].tsx`. No tells. |
| M44 — Explore talent board | PASS | S | Code `app/explore/talent-board.tsx`. Talent gating is backend-only (no copy change, delta §3.7). Sample profile name flag (NOTES §2) is a data flag, not a copy error. No tells. |
| M45 — Marketplace home | PASS | S | Code `features/parity/marketplace.tsx`, `screen="marketplace"` (shared 71k file with M46–M49). No tells. |
| M46 — Marketplace item detail | PASS | S | Same host as M45. No tells. |
| M47 — My listings | PASS | V | "Scheduled widening" section verbatim (`marketplace.tsx:604`); rows verbatim: labels `ORGANISATION → "Organisation"`, `PLATFORM → "Platform owners"` (:573); due dates in `dateLabel` en-AU format (`features/parity/utils.ts`: day 2-digit, month short, year numeric, hour 2-digit, minute 2-digit → "12 Dec 2026, 09:00 am"). Figma section `63:3014`, rows `63:3016`/`63:3019`. F-03, F-04, K-01. |
| M48 — Marketplace exchanges | PASS | S | Same host as M45, `screen="exchanges"`. "No exchanges" / "Marketplace enquiries and agreed exchanges will appear here." No tells. |
| M49 — New listing wizard | PASS | S | Same host as M45. No tells. |
| M50 — Ethical marketplace access | PASS | S | Code `features/parity/ethicalMarketplace.tsx` (130 extracted strings, shared with M51–M53). Scanned; no tells. |
| M51 — Ethical inventory | PASS | S | Same host as M50. No tells. |
| M52 — Ethical listings | PASS | S | Same host as M50. No tells. |
| M53 — Ethical transfers | PASS | S | Same host as M50. No tells. |
| M54 — Finance home | PASS | S | Code `features/parity/finance.tsx` (88 extracted strings, shared with M55–M57). Scanned; no tells. |
| M55 — Finance BAS | PASS | S | Same host as M54. No tells. |
| M56 — Finance customers | PASS | S | Same host as M54. No tells. |
| M57 — Finance expenses | PASS | S | Same host as M54. No tells. |

## Findings

### F-01 — M24 panel omits two sentences of the code strings (Low, completeness)

- **Figma (per tip-update-copy.md panel `63:2985`):** refund line ends at
  "...It does not change any worker cancellation pay or invoice." and the preview line
  reads "Total cancellation pay: {amount} AUD" + "Platform booking-fee refunds are separate."
- **Code (`BookingCancellationsScreen.tsx:207`, `:276`):** the refund `Text` continues
  "The case will show whether the provider has confirmed it or support must review it."
  and the preview line reads "Total cancellation pay: {money}. Recipient: booked worker
  (or pharmacy). Platform booking-fee refunds are separate." — the "Recipient: …" middle
  sentence is also omitted.
- **Fix (fixer applies):** add the trailing sentence to the refund line and the
  "Recipient: {booked worker / pharmacy}." sentence to the preview line, verbatim from
  code. No rewording. (The panel is a state record, so this is completeness, not a wrong
  string — hence Low, not Fail.)

### F-02 — Annotation em dashes, humanizer §8 (Low, annotation only — NOT product copy)

- **Where:** M7 SPEC NOTE `63:2970` ("Verified state only — no delayed redirect; the root
  auth gate chooses the next screen."), M24/M109-style panel titles ("Cancellation case —
  pharmacy-cancelled refund", "Hub — failed load"), M109 SPEC NOTE ("HubPlaceholder
  removed — a failed Hub load shows this fixed copy + Retry only.").
- **Rule:** humanizer §8 — final text must not contain em dashes unless the writer's
  sample uses them; replace with a period, comma or colon. These are builder annotations,
  so rewording them changes no product fact and breaks no verbatim rule.
- **Exact rewordings to apply:**
  - "Verified state only — no delayed redirect; the root auth gate chooses the next screen."
    → "Verified state only. No delayed redirect. The root auth gate chooses the next screen."
  - "Cancellation case — pharmacy-cancelled refund" → "Cancellation case: pharmacy-cancelled refund"
  - "Hub — failed load" → "Hub: failed load"
  - "HubPlaceholder removed — a failed Hub load shows this fixed copy + Retry only."
    → "HubPlaceholder removed. A failed Hub load shows this fixed copy and Retry only."
- **Scope note:** the same dash style appears in the W-side panels from the same tip pass
  (W7/W28/W13/W17/W55 titles and notes); the fixer may apply the same rule there, but
  that is outside this batch.

### F-03 — M47 caption reads as product copy but is builder annotation (Low)

- **Figma (`63:3022`, Inter Regular 13, `color/text/muted`):** "Shown only when widening
  steps are pending."
- **Code:** there is no such string. The code conditionally renders the whole `Section`
  only when `pendingSteps.length` is truthy (`marketplace.tsx:604`). The caption is the
  builder's accurate description of that condition, drawn inside the section in
  product-copy styling.
- **Fix (fixer applies):** move it out of the section into a yellow SPEC NOTE annotation
  (the #283 precedent), or delete it. Do not leave it styled as product text — a reader
  cannot tell it is not app copy. Wording itself is plain and accurate; no rewording needed.

### F-04 — M47 "Audience widening" section missing from the Figma build (Low, pre-existing gap, not a tip regression)

- **Code (`marketplace.tsx:607`):** when the listing is a published pharmacy listing with
  a next circle, an "Audience widening" section renders below "Scheduled widening", with
  description "Current: {label} · Maximum: {label}" and an InfoNote "Next permitted circle".
- **Figma:** the Manage listing card never contained that section (tip-update-p14-m47.md
  deviation 1); "Scheduled widening" is therefore the first content section, not the one
  above "Audience widening" as the delta places it.
- **Fix:** out of scope for this copy review — needs a build decision (build the missing
  section, or record M47 as partial). Copy itself, if built, is verbatim from code above.
  Recorded here so the gate does not mistake the ordering for a copy error.

## Known items (not findings)

- **K-01 — M47 example dates are examples, not real data.** "12 Dec 2026, 09:00 am" /
  "19 Dec 2026, 09:00 am" are example values in the code's `dateLabel` en-AU format
  (verified: `features/parity/utils.ts` produces exactly this shape). Circle labels
  ("Organisation", "Platform owners") are the code's labels. Recorded as instructed;
  not a copy error.
- **K-02 — M12/M16/M29 panel sentences that are builder summaries, not code strings.**
  "Times render in the device timezone. Unparseable values show "Time unavailable"." and
  "Recorded-time format (en-AU, with seconds): …" / "Leave balances use the singular form:
  1 hour" accurately describe code behaviour; they are annotation, and their wording is
  plain. No change.

## Humanizer sweep (whole batch)

- Applied humanizer v4.0.0 §§1–26 to every extracted code string (1,100+ strings across
  51 host files) and to all builder annotation copy in the two tip reports.
- **Product copy: no AI tells found.** No §12 watchwords (delve, crucial, pivotal,
  seamless, robust, showcase, landscape, tapestry, vibrant, nestled, breathtaking,
  groundbreaking, additionally, leverage, cutting-edge), no not-X-but-Y staging (§1),
  no one-line closers (§2), no staged openers (§4), no forced triads (§6), no sales
  language (§16), no borrowed authority (§17). En dashes present are time ranges
  ("7–8 am", "9 pm–midnight", "Weekday (0 Monday – 6 Sunday)") — legitimate ranges,
  not §8 clause dashes. One exclamation ("You're all caught up!", M9) is a friendly
  empty state in human register.
- **One §1 contrast checked and kept (M35):** "Later changes should be saved as new
  dated terms rather than overwriting this frozen part-time agreement." Both halves carry
  information; the contrast corrects a real reader assumption. Keep as code has it.
- **Rewordings proposed: only F-02** (annotation dashes). No product-copy rewording is
  proposed anywhere: code copy must stay verbatim, and it already reads plain.
- **No copy invented.** All Figma strings in this batch trace to a code string, a
  builder annotation, or the two recorded known items above.

## State-record corrections found (for the parent / state-file update)

`state-wave3.json` `sourceFile` values are wrong for 12 screens in this batch (all
verified against the tip tree by directory listing + file fetch at `567ff208`):

| Screen | State record says | Verified host at tip |
|---|---|---|
| M6 | `app/verify-email.tsx` | `app/verify-otp.tsx` (does not exist; shared `/verify-otp` route) |
| M18 | `app/kiosk-pairing.tsx` | `app/kiosk-link.tsx` |
| M22 | `features/parity/teamCover.tsx` | `app/team-cover.tsx` → `features/workforce/TeamCover.tsx` |
| M23 | `features/parity/bookingRequirements.tsx` | `app/offer-requirements/[id].tsx` → `features/offers/OfferRequirements.tsx` |
| M24 | `features/parity/cancellations.tsx` | `features/cancellations/BookingCancellationsScreen.tsx` |
| M25 | `roles/shared/memberships/ManageMembershipsScreen.tsx` | `roles/shared/ManageMembershipsScreen.tsx` |
| M26 | `app/settings/app-preferences.tsx` | `app/app-preferences.tsx` |
| M27 | `features/parity/workforceSettings.tsx` | `app/workforce-settings.tsx` |
| M28 | `features/parity/timesheets.tsx` | `app/workforce-timesheets.tsx` |
| M29 | `features/parity/leaveBalances.tsx` | `app/workforce/leave-balances.tsx` |
| M30 | `features/parity/leaveRequests.tsx` | `app/workforce/leave-requests.tsx` |
| M31–M35 | `features/parity/workforceParity.tsx` | `features/parity/workforce.tsx` (`screen="…"`) |

Also: `state-wave3.json` still lists pre-tip sizes for the 7 tip-changed screens
(M2 390×696 → 390×751; M7 390×875 → 390×992; M12 390×370 → 390×619; M16 390×559 →
390×714; M24 390×479 → 390×837; M29 390×428 → 390×583; M47 390×432 → 390×605,
per the tip reports). And M21's route record (`/profile/ratings/history`) is wrong
per NOTES §5 (M21 is `/shift-reviews`). None of these is a copy error; fix when the
state file is next updated.

## Not verified / open

1. **Live Figma re-read (required):** `get_metadata`/`get_design_context` per screen,
   M1–M57, once the Figma MCP Education-plan limit clears. This review verified the
   Figma strings only indirectly, via the builders' read-backs + code.
2. **Live render:** all screens are from-code, not live renders (deploy limited) —
   unchanged from the project position.
3. **Black-fill defect:** NOTES §5 — Wave 3 screens render black-on-black in screenshots
   (dead `VariableID:3:x` bindings); copy was therefore verified by read-back/code, not
   by screenshot. The repair pass is running separately; it does not change copy.
4. **Contradictions/P10:** unchanged, recorded only (see verdict counts).
5. **M106 accept-dialog copy** (M106 is outside this batch) remains the open Eslam
   decision noted in MEMORY/NOTES §1; nothing in M1–M57 depends on it.
