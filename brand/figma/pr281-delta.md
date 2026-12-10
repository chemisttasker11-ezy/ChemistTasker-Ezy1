# PR #281 delta for the Figma build — head `3b33d6a6`

**Repo:** `chemisttasker11-ezy/ChemistTasker-Ezy1`, branch `grill/orchestra-package-candidate`, PR #281 (draft, open, unmerged)
**Head:** `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c` (1 Dec 2026, 13:24 UTC)
**Base:** `main` head `1f00f6b4c8e9f9d85f94110741211998b38c7465` (merge #268, 21 Nov 2026)
**Previous trace head:** `823eef17` → `b4428072` → `d8c6bcda` → `3b33d6a6`
**Checked:** 1–2 Dec 2026. Read-only; nothing merged, closed, commented on, or changed.

## Method and limits — read first

- **File diff is by blob-SHA directory walk, not by PR diff.** `pull_request_read` is NOT in this environment's reviewed read-only set (attempted once — the `github` binary rejected it: "not in Muse's reviewed read-only set"), so no PR file list was available. Instead every file under `frontend_web/src`, `frontend_mobile`, `shared-core/src` and `presentation_web` was listed at both refs (`get_file_contents`, sequential, ~600 calls) and compared by blob SHA: same path + different SHA = changed, path only at head = new, path only at main = deleted. `backend/` and `docs/` were **not** enumerated this way (out of Figma scope); their scale is quoted from the earlier PR review.
- **Counts in this doc cover those four roots only.** In them: **358 new, 353 changed, 0 deleted** (711 touched). The PR as a whole is 1,223 files (+112,750/−3,970 per the task brief); the remaining ~500 files are backend/docs/tests outside these roots. **Nothing was deleted in the frontend/shared roots** — every screen that existed at `main` still exists at this head; treat all `main` screens as still present.
- **Test files are counted separately** and excluded from screen counts: 122 new + 75 changed test files (`.test.*`, `test_*`) inside these roots.
- **Commit list:** `list_commits` returns 30 per page; pages 1–8 were read. It returned **240 unique commits** vs the 239 stated in the brief (off by one — likely a counting-method difference; the extra commit is not identified).
- **The v1 decision trace (head `823eef17`) is SUPERSEDED** — Eslam's correction of 1 Dec 2026 records that v1 misread several answers (see §4). Its 17 "contradicted" verdicts were re-checked file-by-file at `3b33d6a6` for this delta; 5 are overturned, 11 still stand, 1 is unresolved. Do **not** quote v1's 194/132/17/12/75 counts as current.
- **Brand decisions are now DECIDED** (Eslam, 1–2 Dec 2026): fonts Inter + Outfit (the code), tokens logo-pixel `#021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0`, look Set A navy. `shared-core/src/constants/brandIdentity.ts` is **unchanged** between `main` and this head, and all theme files are unchanged except `frontend_web/src/utils/tokenService.ts` — so the code tokens still differ from the decided values; **Figma uses the decided values, not the code tokens**.

## 1. Commit range `main` → `3b33d6a6` — summary

The 240 commits stack the whole Grill Me programme on `main`: gateway PR #270 (15 build branches, booking/payment, 2FA off by default, ABN/indemnity, migrations), the #271 Codex handover and documentation, milestones M1 (posted booking + PostgreSQL triage), M2 (identity/shared-core transport), M3 (attendance/PIN/kiosk), M4 (memberships/pharmacy setup/gov-ID deletion), M9 (marketplace), M10 (employment/leave), M14 (reminders/alerts), then cumulative Packages A (#279), B (#280) and C (#281: cancellations + finance remedies, private calendar sync, Explorer upgrade consent, account pause/30-day deletion, support-case history, shift sharing). The **39 commits after the old trace head `823eef17`** are mostly acceptance recovery and new-feature completion, not docs churn: `b4428072` implements the guarded FT/PT upfront posting-purchase engine and the leave-balance engine; `d8c6bcda` fixes cumulative acceptance and FT/PT payload contracts; `d05355c3`/`14279ccf`/`8623aa3e` add native GPS/location attendance and permanent two-way profile-QR networking (`1473318d`, `2ab32fea`); `3d837887` restores talent links and fences private calendar/membership state; `268320cc` rechecks queued booking reminders against the current confirmed occurrence; `e7f476a3`/`33d32617`/`a4c911e8`/`3b33d6a6` correct observed browser routes, Next referee-token decoding, iOS camera reachability and the iOS acceptance runner; `16dfed7d`/`edb52d65` publish the six-approved-policy handover and continuation corrections; the rest are evidence/CI-boundary records, fixture repairs and native acceptance fixes. In short: **the delta since the trace is a working leave-balance + posting-purchase backend with new mobile surfaces (location attendance, profile QR, leave balances, booking cancellations, referee flows), on top of the already-traced Package C.**

## 2. Changed files by area (frontend-relevant)

Counts are new / changed in that area (test files included in the counts, described separately).

### frontend_web — Vite dashboard (73 new / 118 changed)

- `src/pages/dashboard/` (14 new / 58 changed) — the bulk of the dashboard: ActiveShiftsPage (candidates, payment actions, tabs, reduced-dates review), ShiftsBoard (filters, counter-offers, engagement terms), TalentBoard (feed, cards, pitch/offer dialogs), roster owner/worker pages + dialogs, chat (list, panel, composer, bubbles, header), owner pages (billing, staff, locum manager, overview, subscription cancellation), shift centre (booked shifts, tabs, agreements/changes/withdrawals), organisation overview, pharmacy + calendar pages, confirmed/history/my-shifts pages, PostShiftPage, PublicShiftsPage, CommunityShiftsPage. One line: **nearly every dashboard screen changed; the shift/offer/roster/talent/chat surfaces are the most touched.**
- `src/features/` (50 new / 9 changed) — **new feature-sliced modules, all new at this head**: workforce (17), cancellations (11), offers (4), ratings (4), booking-notes (3), shifts (3), talent (3), calendar (2), pharmacies (2), notifications (1). One line: dashboard logic was extracted into per-feature modules; these are the components behind the changed pages.
- `src/pages/attendance/` (2 new / 13 changed) — KioskPage, pairing/break/evidence dialogs, manager + worker attendance review, PIN guidance. One line: kiosk/PIN/evidence-review screens reworked with new notice-code + manager-PIN screens.
- `src/pages/` top level (1 new / 9 changed) — AlertsPage (new), login, register, OTPVerify, PricingPage, public job/talent boards, shared-shift landing, membership apply, terms/privacy, account deletion. One line: auth + public boards + pricing updated.
- `src/pages/finance/` (2 new / 3 changed) — FinanceWorkspace, invoice review drawer, invoice-reminder dialog. One line: invoicing/reminder UI added.
- `src/pages/onboarding/` (1 new / 4 changed) — IndemnityCover (new), referee questionnaire/reject pages, pharmacist ProfileV2, staff RegulatoryV2. One line: onboarding + referee + indemnity screens updated.
- `src/layouts/`, `src/components/`, `src/contexts/`, `src/api/`, `src/config/`, `src/kiosk/` (0 new / ~10 changed) — DashboardSideNav, DashboardTopShell, TopBarActions, AuthContext, ProtectedRoute, notifications API, kiosk desktop bridge, RouteAccessDenied + LegalAgreementsPanel (new components). One line: shell/nav/auth plumbing updated around the new pages.
- `src/main.tsx`, `src/navigation.tsx` (changed) — the web router; new routes `/dashboard/alerts`, `/dashboard/alerts/settings`, `/kiosk-link`, `/attendance-pin` (see §3).
- `src/theme/`, `src/styles/`, `src/constants/brandTheme.ts` (unchanged) — **no token/theme change in code**; only `src/utils/tokenService.ts` changed. Figma tokens come from `brandIdentity.ts` + the decided values, not from a changed theme.

### frontend_mobile — Expo app (179 new / 173 changed)

- `app/` routes (20 new / 25 changed) — see §3 for the full lists. One line: **20 new routes** (booking cancellations, referee, leave balances, profile QR network, personal calendar, marketplace catalogue/transfers, ratings, shift reviews, team cover, offline changes, alert settings, access denied, location attendance) and nearly every existing route file touched (auth, roster, leave, hubs, talent board, kiosk link).
- `roles/shared/` (29 new / 54 changed) — the shared role screens (shifts, pharmacies, chat, dashboard, invoices, memberships, availability, calendar, hub, forms). One line: the shared screen library behind all roles was heavily reworked.
- `roles/{pharmacist,owner,explorer,otherstaff,organization,admin}/` (5 new / ~15 changed) — role-specific screens and layouts. One line: per-role screens and `_layout.tsx` files updated for the new routes.
- `features/` (new modules, ~60 new / ~20 changed) — workforce (10 new: leave balances etc.), personalCalendar (8 new), nextShift (7 new), explore (5 new), profileQr (5 new), referees (4 new), attendance/cancellations/offers (3 new each), booking-notes/ratings/shifts (2 new each), share/support (1 new each); parity (11 changed), nextShift (3 changed). One line: **new feature modules mirror the web `features/` split and carry the new mobile surfaces (profile QR, personal calendar, offline next-shift, cancellations).**
- `components/`, `context/`, `hooks/`, `constants/`, `utils/` (~4 new / ~10 changed) — IndemnityCover, LegalAgreementsPanel (new), shell/UI components, theme/tokens **unchanged**. One line: shared components updated; mobile theme files untouched.
- `.maestro/` (6 new) — native acceptance flows: `package-c-acceptance`, `native-location-attendance`, `native-profile-qr-acceptance`, `native-invoice-return-android`, `native-engine-acceptance`, `ios-safari-driver-control`. One line: test automation for the new native journeys.
- `plugins/`, `patches/`, `app.json` (changed) — Android incoming-intent plugin (`withAndroidIncomingIntent.js`), `react-native+0.88.1.patch`, deep-link retention fix. One line: native plumbing for QR/deep links and location attendance.

### landing_next (Next.js public app) — EXISTS at `frontend_web/landing_next`

- **CORRECTION (Musy, 2 Dec 2026): the Next app exists.** `frontend_web/landing_next/app/landing-page.tsx` is present at head `3b33d6a6` (SHA `55a823f6…`), a real Next.js page with the headline "Locum shifts. Pharmacy teams. Better together.", hero photos, persona rail, FAQ and footer. The earlier "no Next app" line was wrong: the directory walk covered `frontend_web/src`, `frontend_mobile`, `shared-core/src` and `presentation_web` only, and `landing_next` sits under `frontend_web/`, not under `frontend_web/src`. `presentation_web/` itself contains only `index.html`, which is what misled the walk. **Figma builders: capture the public pages from the running Next app (`landing_next`, `publicTheme`), as the plan says — not from Vite.** Whether `landing_next` changed between `main` and this head was not diffed in this pass; the file exists at the head, which is what the build needs.

### shared-core (106 new / 62 changed)

- `src/domains/shifts/` (27 new / 8 changed), `workforce/` (21 new / 1 changed), `talent/` (12 new / 2 changed), `auth/` (10 new / 6 changed), `billing/` (7 new / 3 changed), `roster/` (6 new / 1 changed), `organizations/` (4 new / 2 changed), `calendar/` (3 new), `onboarding/` (3 new / 1 changed), `attendance/` (2 new / 2 changed), `memberships/` (2 new / 2 changed), `ratings/` (2 new), plus `chat/` (4 changed), `finance/` (2 changed), `notifications/`/`pharmacies/`/`rewards/`/`shiftRequests/` (1 changed each). One line: **shared-core grew a full domain layer for shifts/workforce/talent/auth/billing that the web + mobile clients now consume** (incl. `contracts/workforceLeave.ts`, `contracts/offlineActions.ts` — the leave-balance and offline-action contracts behind the new screens).
- `src/api.ts`, `src/constants/endpoints.ts`, `src/constants/platformEndpoints.ts`, `src/contracts/*.ts` (changed) — API surface and contract definitions updated for the new domains.
- `src/constants/brandIdentity.ts` (**unchanged**) — tokens source of truth in code is as at `main`.

### docs

- Not enumerated by the directory walk (out of Figma scope). From commit messages and the earlier review: the bulk is Grill Me handover/acceptance evidence (`docs/qa/grill-me-20261121/`, PACKAGE_C reconciliation, owner-answer ledgers, OWNER_GRILL.html, QA/run evidence) plus the six-policy handover records in the 39 post-trace commits. No screen copy lives in docs; Figma copy comes from the code strings, not docs.

## 3. Screens / routes

### New screens and routes — 36 (20 mobile routes + 16 web pages, of which 7 web are dialogs/controls inside existing screens)

Mobile (Expo Router — file path is the route):

| Route | Source file | What it is |
|---|---|---|
| `/access-denied` | `frontend_mobile/app/access-denied.tsx` | Access-denied screen |
| `/alert-settings` | `frontend_mobile/app/alert-settings.tsx` | Alert/notification settings |
| `/attendance/location` | `frontend_mobile/app/attendance/location.tsx` | GPS/location attendance (new in `d05355c3`) |
| `/booking-cancellations` | `frontend_mobile/app/booking-cancellations/index.tsx` | Cancellation cases list |
| `/booking-cancellations/[caseId]` | `frontend_mobile/app/booking-cancellations/[caseId].tsx` | Cancellation case detail |
| `/booking-cancellations/referral` | `frontend_mobile/app/booking-cancellations/referral.tsx` | Replacement referral flow |
| `/explorer/memberships` | `frontend_mobile/app/explorer/memberships.tsx` | Explorer memberships |
| `/finance/expenses/[id]/receipt` | `frontend_mobile/app/finance/expenses/[id]/receipt.tsx` | Expense receipt |
| `/marketplace/catalogue` | `frontend_mobile/app/marketplace/catalogue.tsx` | Marketplace catalogue |
| `/marketplace/transfers` | `frontend_mobile/app/marketplace/transfers.tsx` | Marketplace transfers |
| `/offer-requirements/[id]` | `frontend_mobile/app/offer-requirements/[id].tsx` | Offer requirements detail |
| `/offline-changes` | `frontend_mobile/app/offline-changes.tsx` | Offline queued changes |
| `/onboarding/referee-reject/[token]` | `frontend_mobile/app/onboarding/referee-reject/[token].tsx` | Referee rejection (token link) |
| `/personal-calendar` | `frontend_mobile/app/personal-calendar.tsx` | Personal calendar (consent-fenced busy sync) |
| `/profile/network` | `frontend_mobile/app/profile/network.tsx` | Profile-QR networking (two-way) |
| `/ratings` | `frontend_mobile/app/ratings.tsx` | Ratings |
| `/referee/questionnaire/[token]` | `frontend_mobile/app/referee/questionnaire/[token].tsx` | Referee questionnaire (token link) |
| `/shift-reviews` | `frontend_mobile/app/shift-reviews.tsx` | Shift reviews |
| `/team-cover` | `frontend_mobile/app/team-cover.tsx` | Team cover requests |
| `/workforce/leave-balances` | `frontend_mobile/app/workforce/leave-balances.tsx` | **Leave balances — new screen for the new balance engine (§4, GM-06-Q05)** |

Web (Vite — route from `frontend_web/src/main.tsx` where routed; the rest are rendered inside existing dashboard screens):

| Route / placement | Source file | What it is |
|---|---|---|
| `/dashboard/alerts`, `/dashboard/alerts/settings` | `frontend_web/src/pages/AlertsPage.tsx` | Alerts inbox + alert settings |
| `/kiosk-link` (pairing), `/attendance-pin` (pin) | `frontend_web/src/pages/attendance/KioskNoticeCode.tsx` | Kiosk notice-code / pairing + PIN entry |
| Dashboard — shift centre tab/dialog | `frontend_web/src/pages/dashboard/shiftCenter/BookingAgreements.tsx` | Booking agreements |
| Dashboard — shift centre tab/dialog | `frontend_web/src/pages/dashboard/shiftCenter/BookingChanges.tsx` | Booking changes |
| Dashboard — shift centre tab/dialog | `frontend_web/src/pages/dashboard/shiftCenter/OfferWithdrawals.tsx` | Offer withdrawals |
| Dashboard — ActiveShifts sub-view | `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/ReducedDatesReview.tsx` | Reduced-dates review |
| Dashboard — sidebar page | `frontend_web/src/pages/dashboard/sidebar/AwaitingBookingReview.tsx` | Awaiting-booking review |
| Dashboard — attendance | `frontend_web/src/pages/attendance/ManagerWorkerPins.tsx` | Manager worker PINs |
| Dashboard — onboarding | `frontend_web/src/pages/onboarding/IndemnityCover.tsx` | Indemnity cover display |
| Dialog in TalentBoard | `frontend_web/src/pages/dashboard/sidebar/TalentBoard/components/TalentOfferDialog.tsx` | Talent offer dialog |
| Dialog in chat | `frontend_web/src/pages/dashboard/sidebar/chat/ChatMuteControl.tsx` | Chat mute control |
| Dialog in chat | `frontend_web/src/pages/dashboard/sidebar/chat/ChatPrivacyControls.tsx` | Chat privacy controls |
| Dialog in chat | `frontend_web/src/pages/dashboard/sidebar/chat/ChatReportDialog.tsx` | Chat report dialog |
| Dialog in chat | `frontend_web/src/pages/dashboard/sidebar/chat/ConversationSafetyControl.tsx` | Conversation safety control |
| Dialog in owner billing | `frontend_web/src/pages/dashboard/sidebar/owner/SubscriptionCancellationDialog.tsx` | Subscription cancellation dialog |
| Dialog in finance | `frontend_web/src/pages/finance/InvoiceReminderDialog.tsx` | Invoice reminder dialog |

### Changed screens and routes — 103 (25 mobile + 78 web)

Mobile (25): `_layout.tsx`, `admin/_layout.tsx`, `explorer/_layout.tsx`, `organization/_layout.tsx`, `otherstaff/_layout.tsx`, `owner/_layout.tsx`, `pharmacist/_layout.tsx` (all role layouts); `login.tsx`, `register.tsx`, `verify-otp.tsx`, `mobile-verify.tsx`, `attendance-pin.tsx`, `kiosk-link.tsx`, `contact.tsx`, `settings/mobile.tsx`, `my-leave.tsx`, `my-roster.tsx`, `next-shifts.tsx`, `workforce/leave-requests.tsx`, `otherstaff/interests.tsx`, `explore/talent-board.tsx`, `explore/hubs/index.tsx`, `explore/hubs/[hub].tsx`, `explore/hubs/post/[id].tsx`, `attendance/published-roster.tsx`.

Web (78): auth/public — `login.tsx`, `register.tsx`, `OTPVerify.tsx`, `PricingPage.tsx`, `PublicJobBoardPage.tsx`, `PublicTalentBoardPage.tsx`, `SharedShiftLandingPage.tsx`, `MembershipApplyPage.tsx`, `TermsOfServicePage.tsx`, `PrivacyPolicyPage.tsx`, `AccountDeletionPage.tsx`; attendance — `KioskPage.tsx`, `KioskPairingDialog.tsx`, `KioskBreakDialog.tsx`, `KioskEvidenceReview.tsx`, `ManagerAttendanceReviewPage.tsx`, `WorkerAttendancePage.tsx`; onboarding — `RefereeQuestionnairePage.tsx`, `RefereeRejectPage.tsx`, `onboarding_pharmacist/ProfileV2.tsx`, `onboarding_staff/RegulatoryV2.tsx`; finance — `FinanceWorkspace.tsx`, `InvoiceReviewDrawer.tsx`; dashboard — `OrganizationOverviewPage.tsx`, `StaffShiftCentreTabs.tsx`, `WorkerBookedShifts.tsx`, `ActiveShiftsPage/index.tsx` + `ActiveShiftCard.tsx` + `PublicLevelView.tsx` + `WorkerProfileDialog.tsx` + `useShiftPaymentActions.ts` + `useTabData.ts` + `types.ts` + `candidateHelpers.ts`, `CommunityShiftsPage.tsx`, `ConfirmedShiftsPage.tsx`, `HistoryShiftsPage.tsx`, `MyConfirmedShiftsPage.tsx`, `MyHistoryShiftsPage.tsx`, `OwnerAssignedShiftBoard.tsx`, `PharmacyPage.tsx` + `PharmacyPage.model.ts`, `PharmacyCalendarPage.tsx`, `PostShiftPage.tsx`, `PublicShiftsPage.tsx`, `RosterOwnerPage.tsx` + `RosterOwnerPage.model.ts` + `RosterOwnerDialogs.tsx`, `RosterWorkerPage.tsx` + `RosterWorkerPage.model.ts` + `RosterWorkerDialogs.tsx`, `SetAvailabilityPage.tsx`, `ManageMembershipsPage.tsx`, `LogoutPage.tsx`, `ShiftsBoard/index.tsx` + `CounterOfferDialog.tsx` + `ShiftEngagementTermsDialog.tsx` + `useCounterOffers.ts` + `useFilterSort.ts`, `TalentBoard/index.tsx` + `TalentCardV2.tsx` + `PitchDialog.tsx` + `useTalentFeed.ts` + `talentModel.ts` + `types.ts`, chat (`ChatPage.tsx`, `ChatSidebar.tsx`, `ChatListItem.tsx`, `ConversationHeader.tsx`, `ConversationMessageList.tsx`, `ConversationPanel.tsx`, `MessageBubble.tsx`, `MessageComposer.tsx`), owner (`OwnerBillingPage.tsx`, `OwnerOverviewContainer.tsx`, `StaffManager.tsx`, `LocumManager.tsx`, `inviteUtils.ts`).

What changed on these screens was **not** diffed line-by-line in this pass (no PR diff available) — the change is established by blob SHA only. Figma builders should capture each screen fresh from the running head; do not assume a `main`-era capture still matches.

## 4. The 17 v1 "contradicted" cards — re-checked at `3b33d6a6`

Each card was re-read in the actual file at this head (`get_file_contents` + grep). Result: **5 overturned (v1 was wrong), 11 still contradicted, 1 unresolved.** The v1 trace itself is superseded; a corrected v2 trace is running separately — where this delta says "v2 to settle", do not treat the flag as final.

### Overturned — v1 was wrong; do NOT flag as a Figma blocker

| Card | Decision (as recorded) | What the code at `3b33d6a6` actually does | Evidence |
|---|---|---|---|
| ON-R01 | Keep ID documents 7 years (Eslam's answer explicitly excepted ID deletion: "not id, ids deleted at once") | Gov-ID purge machinery exists (`purge_recorded_gov_id_files`, deletes stored gov-ID files for non-recorded rows) — consistent with the exception wording, not a contradiction of it | `backend/onboarding/services/gov_id.py` (purge/delete paths); `backend/onboarding/management/commands/delete_recorded_gov_id_files.py` (14 lines, `--apply` deletes). No UI screen involved. |
| GM-06-Q05 | Track leave balances + enforce from launch | **Leave-balance engine is built at this head** (commit `b4428072`): append-only `LeaveBalanceScope/Policy/Account/Entry`, accrual (`leave_accrual.py`, `leave_accrual_jobs.py`), ledger, budget, estimates, imports, posting, authorization, views, entitlement catalog/models | `backend/workforce/leave_balance_*.py` (12 modules), `leave_accrual*.py`, `leave_entitlement_*.py`; new mobile screen `frontend_mobile/app/workforce/leave-balances.tsx`; `shared-core/src/contracts/workforceLeave.ts`. Enforcement wiring (whether balances actually block/approve in the roster flow) was not fully traced here — v2 to confirm — but "unbuilt" no longer holds. |
| GM-11-Q08 | Pharmacy name shown only after payment confirmed | Mask lifts when the offer status is `ACCEPTED` — the post-payment confirmed state, not the unpaid `ACCEPTED_AWAITING_PAYMENT` state | `backend/shifts/pharmacy_visibility.py:25` — `shift.offers.filter(user_id=user.pk, status=ShiftOffer.Status.ACCEPTED).exists()`. Matches decision C. |
| GM-12-Q12 | Several accept, first paid booking wins | Competitors are expired only in the **paid/finalize branch** of accept, not on unpaid acceptance: after `finalize_shift_offer(offer)` with `payment_status='PAID'`, other `PENDING`/`ACCEPTED_AWAITING_PAYMENT` offers for the slot/date are set `EXPIRED` | `backend/shifts/offers.py:493-511`; `backend/shifts/finalize.py:64` `expire_competing_offers`. First *paid* booking wins, as decided. |
| GM-12-Q15 | Shift open until confirmed; others notified when confirmed/paid | Same mechanism as Q12 — expiry happens at payment/finalization, so the shift stays open through unpaid acceptances | Same evidence as Q12. |

Also verified while checking the above (not among the 17, but relevant to the build): two-month trial is `TRIAL_SHIFT_DAYS = 10` (`backend/billing/posted_trial.py:16`); subscriber discount halves the booking fee (`backend/billing/locum_fee_policy.py:3-8`, `is_subscriber`); the FT/PT upfront posting-purchase engine exists (`backend/billing/posting_purchases.py` + 10 `posting_purchase_*` modules, `recruitment_entitlements.py`). The **$50 minimum locum rate is CONFIRMED at this head** (Musy, 2 Dec 2026): `backend/shifts/commercial_rates.py` sets `LOCUM_PHARMACIST_MINIMUM = Decimal('50.00')`, policy `locum-pharmacist-aud50-2026-12-01`, validated at new-work boundaries for ABN and TFN. This pass had looked in the wrong files (`posting.py`, `locum_fee_policy.py`). V2 trace to confirm its call sites.

### Still contradicted — verified at `3b33d6a6`; these touch UI the Figma build will reproduce

| Card | Decision | What the code does instead | Figma implication |
|---|---|---|---|
| GM-04-Q09 | Closest relationship at acceptance decides cancellation rules | Cancellation case keys on `public_origin` (`qualifies_public_reliability` of the engagement snapshot), not relationship-at-acceptance | Cancellation screens/flow show public-origin-based rules |
| GM-06-Q07 | Notices + warn on clash, publish anyway | `APPROVED_LEAVE_CONFLICT` is an error, and publish raises `Cannot publish roster with blocking errors` on any blocking error | Roster publish flow shows a hard block, not a warn-and-continue |
| GM-08-Q11 | No clear completion rule for timesheets (KEEP) | Code enforces a completion rule: `ROSTER_WITHOUT_ATTENDANCE` is a `BLOCKER` ("Rostered shift has no attendance session or approved leave") | Timesheet screen shows blockers + a completion rule |
| GM-10-OD-10 | Phone drafts deferred to end-of-app update (decided KEEP) | Phone drafts implemented: `PostShiftScreen.tsx` imports `PrivatePostingDrafts` + `restorePrivatePostingDraft` and renders `<PrivatePostingDrafts>` | Post Shift screen includes private drafts — build it as shipped, flag the deferral conflict to Eslam |
| GM-11-Q02 | Offer pauses widening; later groups miss out after decline/expiry (KEEP) | `_has_open_posted_work` docstring: "Do not use interest or provisional offer state as proof that work is booked" — pending offers do not pause escalation | Shift widening/escalation UI behaves as if offers don't pause it |
| GM-11-Q10 | Nadia's group not reached after decline (KEEP) | `reject_shift` calls `_prompt_escalation`: "If you need to reach a wider audience, you can escalate the shift to the platform with a single click" | Decline flow prompts the owner to widen |
| GM-12-Q22 | Warn Omar and let him accept a clashing offer | Overlap raises `ValidationError {'code': 'worker_booking_overlap'}` — a hard block, not a warning | Offer-accept screen shows a blocking overlap error |
| GM-18-Q02 | Reveal name on firm-offer accept | `reader_sees_author`: "Even legacy named posts are anonymous to every non-author at launch"; `ANONYMOUS_NAME = "Anonymous candidate"`; identity only via DM after a confirmed booking | Talent cards never show a name, even on offer accept |
| GM-20-Q16 | Check posters in wider hubs only | Hub `verified(user)` = authenticated + active + `is_otp_verified` only — no AHPRA/registration check | Hub posting screen has no registration check |
| GM-21-Q05 | Identity up front, deal continues if check withdrawn (KEEP) | `accept_exchange` re-runs `buyer_can_contact` at acceptance, which re-checks `evaluate_marketplace_access` blockers for both parties — a withdrawn check blocks acceptance | Marketplace accept flow re-checks identity and can block |
| GM27-Q06 | Check booking before opening calendar/directions from a saved booking | `calendarEditorUrl` builds the link straight from the saved offline snapshot; details text reads 'Confirmed ChemistTasker shift. Recheck the app for changes before travelling.' — no live check | Saved-shift calendar/directions link opens unchecked |

### Unresolved — do not present as settled either way

| Card | Status |
|---|---|
| ON-Q03 | Decided B: Nadia + Sara checked on every outside booking (chain, org, Talent Board, public). At this head `require_public_ahpra` reads broader than v1 claimed — "Require public credentials for every public post and for other work outside the worker's own pharmacy", with own-pharmacy employees exempt and a `allow_group_booking` warning path for group tiers (`backend/onboarding/verification/state.py:211-260`). Whether chain/org/Talent Board booking paths actually call it was **not** verified in this pass. V2 trace to settle; Figma should not bake an AHPRA gate into chain/org booking screens on the strength of either verdict. |

## 5. CI status of head `3b33d6a6`

**Not verifiable with the tools available to this pass** — one attempt was made (`pull_request_read`, rejected by the binary as outside the reviewed read-only set) and no other reviewed read tool exposes check runs, so no CI claim is made here. Do **not** carry forward the old head's "13 workflows green" claim: it belonged to `823eef17` and the synthesis already records Full Isolated QA and Shared Core Consolidation as failed on the newer head. What the commits themselves record: `16dfed7d` (1 Dec 2026, 06:55 UTC) — "The handover records passing focused cohorts and **failed broad backend and workforce acceptance. Fresh hosted CI is required on this commit.**" The 39 later commits are acceptance fixes, but no commit message at `3b33d6a6` claims a green run. **Treat CI at this head as unknown/not green until a fresh hosted run is read directly.**

## 6. Notes for the Figma builders

- **Biggest new UI areas to frame:** booking cancellations (web routes + 3 new mobile routes), leave balances (new mobile screen + backend engine), referee questionnaire/reject (token routes, web + mobile), profile-QR networking (`/profile/network`), location attendance (`/attendance/location`), personal calendar, marketplace catalogue/transfers, alerts inbox + settings, chat safety/mute/report controls, subscription cancellation, invoice reminders.
- **Most-changed existing screens to re-capture (do not reuse `main` captures):** PostShiftPage, ShiftsBoard, TalentBoard, ActiveShiftsPage, roster owner/worker pages, KioskPage + PIN/evidence screens, chat screens, login/register/OTP, PricingPage, public boards.
- **Tokens:** use the DECIDED values (Inter + Outfit; `#021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0`; Set A navy) — the code's `brandIdentity.ts` is unchanged from `main` and still carries the old values.
- **The Next.js public app exists at `frontend_web/landing_next`** (verified at head `3b33d6a6`, SHA `55a823f6…`) — capture public pages from the running Next app, not from Vite. The earlier "no Next app" line was an error in this doc, corrected 2 Dec 2026.
- **Contradiction flags (§4) are owner decisions, not Figma errors:** build the screens as the code ships them (e.g. phone drafts in Post Shift, anonymous talent cards, blocking overlap error) and surface the 11 still-contradicted items to Eslam for a ruling — do not silently "fix" them in Figma to match the decided text.

## What could not be verified in this pass

- CI/check-run status at `3b33d6a6` (tool not available; see §5).
- Full per-PR file lists for the stack (only the `main`↔head blob diff in the four roots was computed; `backend/` + `docs/` not enumerated).
- Line-level "what changed" for each of the 103 changed screens (blob SHA proves change, not its content).
- ON-Q03 call-site coverage; GM-06-Q05 enforcement wiring beyond the balance engine's existence. (The $50 minimum locum rate's code location is now confirmed: `backend/shifts/commercial_rates.py` — see §4.)
- The 240-vs-239 commit count discrepancy (1 commit).
- Web route mapping for the 8 new dashboard sub-pages/dialogs not present in `main.tsx` routing (they render inside existing dashboard screens; their exact tab/dialog placement was not traced).
