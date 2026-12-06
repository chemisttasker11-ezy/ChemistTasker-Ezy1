# Branch-tip move → Figma impact delta (6c8cec4a → 567ff208)

- **From:** `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7` (PR #283 head at the Figma lock — the head `pr283-delta.md` was computed against).
- **To:** `567ff2081726161590b4cc8e980d64bd5a6a3992` (new tip of branch `phase3/acceptance-20261202`, 2026-12-02 01:18 UTC, "Phase 3: integrate reviewed acceptance fixes and evidence").
- **Computed:** 2026-12-02, read-only via GitHub reviewed read tools (`list_commits`, `pull_request_read` get/get_files/get_diff, `get_file_contents`, `search_code` — no merge, no deploy, no Figma edit, no code change).
- **Scope note:** PR #283's body still says "Do not merge or deploy from this pull request" (QA checks only). This delta covers the Figma build only, exactly like `pr283-delta.md` did for #281→#283.

## 1. Commit structure — the range is two linear commits, and the tip is verified

The range `6c8cec4a..567ff208` is **exactly 2 commits on one line**, verified from the ancestry order returned by `list_commits` on `567ff208` (perPage 5):

| Commit | Message (full) | Date (UTC) |
|---|---|---|
| `1cac237ece6ca63af7854c21a45cc4cf7783c0b5` | Phase 3: verify posting, chain scope, public notices, Shift Centre and isolated refund policy | 2026-12-02 01:09:31 |
| `567ff2081726161590b4cc8e980d64bd5a6a3992` | Phase 3: integrate reviewed acceptance fixes and evidence — "Includes cancellation support and privacy, date presentation, talent rank and availability integrity, Expo workspace and Hub recovery, marketplace reporting and draft QA evidence. This is an exact-tree draft QA candidate only: no approval to merge, deploy, run a pilot, activate providers, or certify installed native or staging acceptance." | 2026-12-02 01:18:08 |

Proof the range diff is the true diff: `list_commits` on `567ff208` returns, in order, `567ff208 → 1cac237e → 6c8cec4a → 3d1aa4a8 → 59685a8d`, so `6c8cec4a` is the immediate ancestor of `1cac237e` and the merge-base of (`6c8cec4a`, `567ff208`) is `6c8cec4a` itself — a linear range, no merge, no side line. PR #283's live head at check time is `567ff2081726161590b4cc8e980d64bd5a6a3992` (6 commits, 186 files, +8189/−628 vs base `59685a8d`), so **the tip has not moved again since the move the parent agent reported**. (If the branch moves again, this delta must be recomputed from the new tip.)

Per-file attribution was verified with `list_commits --path` in two date windows (`01:00–01:14 UTC` for `1cac237e`, `from 01:14 UTC` for `567ff208`). Method note: two parallel attribution workers first disagreed on 53 files because of intermittent `list_commits` call failures (a failed call returns no SHA and looks like "not in range"). That was caught and resolved by a **sequential re-check of all 140 files that any worker had called "not in range"**, gating on `"ok":true` with retries (140/140 classified, 0 failures), plus a **byte-level content diff** (`get_file_contents` at both SHAs) proving the 10 #283 frontend files and `shared-core/src/domains/shifts/api.ts` are identical between the two heads. Final tally: **148 files in range, 38 not in range, 0 conflicts** (148 + 38 = 186 = the PR's full file list).

## 2. Changed files — 148 total in the range

| Area | Files | Figma-relevant? |
|---|---|---|
| `backend/` source (non-test) | 45 | Yes, via UI copy/states — §4 (cancellations refund, chain D17 errors, availability duplicate error, public-notice alert kind) |
| `backend/` tests + migrations (2) + admin template (1) | 27 | No — except the case-history line "Support recorded an initial review." (§3.7, copy-only) |
| `docs/qa/grill-me-20261121/phase3/` (12 new docs + 1 CSV) | 13 | No — but `PHASE3_OWNER_DECISION_REGISTER.md` and `PHASE3_VERIFIED_DECISION_COMPLIANCE.md` are the evidence for §5 (P10 still blocked) |
| `frontend_mobile/` source (18 files) | 18 | **Yes — §4** |
| `frontend_mobile/` tests/scripts (12 files) + 2 scripts | 14 | No (tests + iOS-simulator config script) |
| `frontend_web/` source (10 files, incl. 1 `landing_next`) | 10 | **Yes — §4** |
| `frontend_web/` e2e specs + tests (7 files) | 7 | No (tests) |
| `shared-core/` source (6 files) | 6 | **Yes — §4** (chain error copy, hub validation, refund field, leave-balance wording, role-lock flag) |
| `shared-core/` tests (4 files) | 4 | No |
| `scripts/` (`phase3_synthetic_trial_preflight.py`, its test, `run-staging-qa.sh`) | 3 | No |
| `.github/workflows/shared_core_consolidation_ci.yml` | 1 | No (CI) |
| **Total** | **148** | **34 source files touch screens** |

### Frontend + shared-core source files changed (34)

| File | Commit | What changed |
|---|---|---|
| `frontend_web/shared/postShift/PostShiftForm.tsx` | `1cac237e` | Role-lock plumbing: `roleLocked` from `detail.roleChangeRequiresNewPost`, passed to DetailsStep |
| `frontend_web/shared/postShift/PostShiftDetailsStep.tsx` | `1cac237e` | Locked-role state: role radio group replaced by static "Role: {label}" + hint (§3.1) |
| `frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx` | `1cac237e` | Same role-lock plumbing as web |
| `frontend_mobile/roles/shared/shifts/PostShiftDetailsStep.tsx` | `1cac237e` | Same locked-role state as web + `EXPLORER: 'New to pharmacy'` label |
| `frontend_web/src/pages/dashboard/sidebar/ChainPage.tsx` | `1cac237e` | Batch settle + `chainPharmacyUpdateMessage` error mapping (§3.2) |
| `frontend_mobile/roles/owner/chain/ChainScreen.tsx` | `1cac237e` | Same error mapping as web |
| `shared-core/src/domains/organizations/chainPharmacyUpdates.ts` | `1cac237e` | **New file.** D17 error copy + `settleChainPharmacyBatch` |
| `shared-core/src/index.ts` | `1cac237e` | Exports the two chain helpers |
| `shared-core/src/types.ts` | `1cac237e` | Adds `role_change_requires_new_post?: boolean` only (range diff verified byte-level; the `schedule_overlap_warning` lines in the PR diff are old-range) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/index.tsx` | `1cac237e` | New paged empty states, "Back to first page", "Filters" drawer heading, Clear-all gating (§3.4) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx` | `1cac237e` | Empty state now comes from parent `emptyState` prop (old "No shifts match your search…" copy retired) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftBoardPreview.tsx` | `1cac237e` | Passes the new `emptyState` prop (preview empty copy, §3.4) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/index.tsx` | `1cac237e` | Same paged empty states + "Back to first page" as web (§3.4) |
| `frontend_web/src/features/cancellations/CancellationCaseCard.tsx` | `1cac237e` | Partial-refund display + "Worker cancellation pay" label + remedy gating (§3.5) |
| `frontend_mobile/features/cancellations/BookingCancellationsScreen.tsx` | `1cac237e` | Same as web card + "Total cancellation pay" (§3.5) |
| `shared-core/src/domains/shifts/cancellations.ts` | `1cac237e` | Adds `platform_booking_fee_refund_amount_cents?` (plumbing for §3.5) |
| `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx` | `567ff208` | **New "Report listing" feature** + photo-placeholder copy change (§3.6) |
| `frontend_mobile/features/parity/marketplace.tsx` | `567ff208` | **New "Scheduled widening" section** on My listing detail (§3.6) |
| `frontend_mobile/roles/shared/hub/HubScreen.tsx` | `567ff208` | Fixed error copy, `HubPlaceholder` removed (§3.3) |
| `shared-core/src/domains/pharmacyHub/api.ts` | `567ff208` | `fetchHubContext` validates shape, throws 'Could not load Hub context.' (plumbing for §3.3) |
| `frontend_mobile/app/login.tsx` | `567ff208` | Post-login routing via `resolveInitialWorkspace`; session-generation guards (no copy change except via AuthContext) |
| `frontend_mobile/app/_layout.tsx` | `567ff208` | Auth-gate routing recovery (return-to, mobile-verify round-trip, owner setup) |
| `frontend_mobile/app/index.tsx` | `567ff208` | Home routing: unverified mobile → `/mobile-verify` first |
| `frontend_mobile/app/mobile-verify.tsx` | `567ff208` | "Mobile verified." status copy; no more 800 ms delayed redirect (§3.3) |
| `frontend_mobile/context/AuthContext.tsx` | `567ff208` | Session-generation guards; new error 'Sign-in was cancelled.' |
| `frontend_mobile/context/WorkspaceContext.tsx` | `567ff208` | Workspace/persona resolution via `mobilePersona` |
| `frontend_mobile/context/AdminWorkspaceContext.tsx` | `567ff208` | Admin workspace recovery (same generation guards) |
| `frontend_mobile/utils/mobilePersona.ts` | `567ff208` | `resolveWorkspacePersona` / `selectOrganizationPersona` (routing only) |
| `frontend_mobile/roles/shared/dashboard/dashboardScope.tsx` | `567ff208` | Persona-switch generation guards; org workspace via `selectOrganizationPersona` (no copy change) |
| `frontend_mobile/features/personalCalendar/PersonalCalendarScreen.tsx` | `567ff208` | Zoned date display + conflict-copy grammar fix (§3.7) |
| `frontend_web/src/features/talent/PersonalCalendarBusyPanel.tsx` | `567ff208` | Same zoned display + conflict-copy fix as mobile (§3.7) |
| `frontend_mobile/features/workforce/LeaveBalanceSummary.tsx` | `567ff208` | Recorded-time format → en-AU with seconds (§3.7) |
| `frontend_web/src/features/workforce/LeaveBalanceSummary.tsx` | `567ff208` | Same recorded-time format as mobile (§3.7) |
| `shared-core/src/domains/workforce/leaveBalance.ts` | `567ff208` | "1 hours" → "1 hour" singular fix (§3.7) |

### Backend source files changed (45, grouped — no Figma screen of their own)

- **Posting / role revision (`1cac237e`, + `posting.py` also in `567ff208`):** `backend/shifts/posting.py` — `role_change_requires_new_post()` (role immutable once advertised; slot replacement blocked while applications/pending offers refer to existing slots, with errors "Create a new post to advertise a different role." and "An application or pending offer refers to an existing slot. Keep the current slots to save other edits."); `backend/shifts/serialization/shifts.py` — exposes the flag on manager retrieve. Comment in the diff is explicit: "This does not implement re-confirmation of changed advertisement terms (GM-10-Q06)."
- **Chain scope / D17 (`1cac237e`):** `backend/organizations/chains.py`, `serializers.py`, `views.py` — one-active-owner-chain rule, chain-pharmacy locking, attach/detach through the serializer; new backend copy: "A pharmacy can belong to only one active owner chain. Remove its existing chain link before adding it here.", "The selected pharmacies changed. Reload and try again.", "The chain's pharmacy links changed. Reload and try again.", "This chain is no longer available."
- **Public notices (`1cac237e`):** `backend/shifts/announcements.py`, `escalation.py`, `opportunity_delivery.py`, `backend/notifications/alerts.py`, `delivery_port.py` (both commits) — durable public-availability-match receipts (`record_public_availability_matches`, fired when a post becomes public via edit or escalation); new alert kind `public_shift_availability_match`, email-only, copy: "A shift that matches your availability is now public".
- **Isolated refund policy (`1cac237e`):** `backend/billing/cancellation_eligibility.py`, `cancellation_finance.py`, `cancellation_bundle_refunds.py` (new), `cancellation_refund_models.py` (new), `migrations/0017_cancellation_bundle_refund.py` (new), `models.py`, `locum_fees.py`, `webhooks.py`, `backend/core/settings.py` (`BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED`, default `False` — the refund support is present but **default-off**, matching the PR body), `backend/composition/foundation_services.py`, `backend/shifts/cancellation_policy.py` (72 h boundary: `within_72_hours` is now strictly `< 72h` — "GM15-26: 'inside 72h'; the boundary itself is not a reliability incident"), `backend/shifts/cancellation_port.py`, `tasks.py`. The approved commercial rule (Owner Decision Register): two-date A$50 standard bundle, A$30 retained for the surviving date, A$20 marginal platform refund when eligible, **no** booking-fee refund for cancellation in the final 24 hours; worker cancellation pay is separate and never deducted.
- **Cancellation support clocks (`567ff208`, + `booking_cancellation.py` / `cancellation_views.py` in both):** `backend/shifts/support_deadlines.py` (new), `migrations/0007_cancellation_support_clocks.py` (new), `cancellation_admin.py`, `cancellation_models.py`, `cancellation_notifications.py`, `support_history.py`, `domain_history.py`, `templates/admin/shifts/bookingcancellation/resolve.html` — GM15-24 provisional clocks: first support review in 2 Brisbane business days, appeal answer in 120 elapsed hours, 14-day filing and 48-hour worker no-show response unchanged. Admin-only strings: "Record first support review without deciding the case", "Review overdue" / "Review scheduled" / "Calendar unconfigured", "Answer overdue" / "Answer scheduled"; case-history line "Support recorded an initial review."; first-review validation "Give an internal first-review rationale of 1–4000 characters.", "This case has no outstanding first support review."
- **Talent rank / availability integrity (`567ff208`):** `backend/talent/ranking.py` (new), `post_visibility.py`, `models.py` (`feed_rank_at`, `ProfessionalTalentRank` tombstone, 30-day window — "A professional can replace a card without moving it up in Recent"), `booking_offers.py`, `migrations/0017_professional_talent_rank.py`, `account_cleanup.py`, `receipt_cleanup.py`, `serializers/availability.py` (duplicate positive-availability schedules rejected: "This availability schedule is already saved."), `views/availability.py`, `views/explorer.py`, `views/saved_contacts.py`. Discoverability now requires current professional admission (verified onboarding, AHPRA unexpired + verified for pharmacists, mobile verified, active lifecycle).
- **Other backend in range:** `backend/organizations/foundation_history.py`, `backend/shifts/support_history.py`, `backend/pharmacy_hub/test_api.py` (test), plus 27 backend test files (not enumerated — tests only).

### Files in the PR but NOT in this range (38 — unchanged since 6c8cec4a)

The whole #283 frontend set (`PublicShiftsPage`, `CommunityShiftsPage`, `ShiftEngagementTermsDialog` web + mobile, `ManagerLeavePage`, `PublicShiftsView`, `CommunityShiftsView`, `[id].tsx`, `leave-requests.tsx`, `FinanceInvoiceEditor`), `backend/shifts/booking.py` (the overlap-warning backend — all old-range), `offers.py`, `serialization/offers.py`, `emails.py`, the not-selected email templates, `marketplace/views.py`, `marketplace/tests.py`, 4 Phase 3 docs (`PHASE3_FRONTEND_SCREEN_INVENTORY.md`, `PHASE3_FUNCTIONAL_ACCEPTANCE_MATRIX.md`, `frontend-route-source-index.csv`, `synthetic-trial-accounts.csv`), `.github/workflows/native_mobile_acceptance.yml`, Maestro/location fixtures, `offer-overlap-warning.test.cjs`, `native_android_invoice_transport.py` + its tests, `m4-finance.test.cjs`, `test_native_invoice_transition.py`, `test_native_location_config.py`, `test_native_profile_qr_config.py`, `financeInvoiceDefaults.test.mjs`, `api.test.ts`, `api.ts`, `test_payment_notification_isolation.py`, `test_shift_actions_contract.py`.

## 3. What the changes do (product behaviour)

### 3.1 Posted-role lock — the one new edit-time behaviour (`1cac237e`)
Once an ordinary vacancy has been advertised (posted, withdrawn, or with published slots), its role is immutable in place. Editing such a post in Post Shift (web W30 / mobile M83) now shows the role as static text instead of the role selector:
> "Role: {label}"
> "To advertise a different role, create a new post."

The backend rejects a role change with "Create a new post to advertise a different role." and rejects slot replacement while applications or pending offers refer to existing slots with "An application or pending offer refers to an existing slot. Keep the current slots to save other edits." (Other edits still save.) The role list itself is unchanged; the mobile `EXPLORER` label ('New to pharmacy') only brings mobile in line with web, which already had it.

### 3.2 Chain scope — one active owner chain, D17 (`1cac237e`)
A pharmacy can belong to only one active owner chain. Adding it to a second active owner chain fails; the frontend maps that specific 400 to (verbatim):
> "This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here."

Fallback error copy also changed: mobile "Could not update this chain pharmacy. Your other pharmacies are unchanged." → "Could not update this chain pharmacy. Review the current links and try again."; web "Failed to update pharmacies." → "Failed to update pharmacies. Review the current links and try again." Chain add/remove batches now settle (all started writes finish before refresh) instead of failing fast on the first error.

### 3.3 Expo workspace / Hub recovery + mobile-verify copy (`567ff208`)
- Sign-in, workspace and auth-gate routing were reworked around a session generation so a stale sign-in/workspace switch cannot land on the wrong screen ("Sign-in was cancelled." is the new error string in `AuthContext`). No layout or button copy changes on M2/M1; routing only.
- Mobile verify (M7): status copy "Mobile verified! Redirecting..." → "Mobile verified."; the 800 ms delayed redirect is gone — the root auth gate now chooses setup, a validated return link, or the saved workspace (profile-initiated verification still round-trips locally).
- Hub (mobile M109): a failed Hub load no longer shows a dynamic error or the `HubPlaceholder` — it shows fixed copy "Could not load the Hub. Please try again." + Retry. Web W19 is **unaffected**: its `HubPage.tsx` is unchanged and renders its own fixed string 'Failed to load hub data. Please try again.' (verified at the tip).

### 3.4 Shift Centre — paged empty states, Filters button, pagination (`1cac237e`)
The shared ShiftsBoard (web + mobile) gained page-aware empty states and an out-of-range page state. New copy (verbatim, both platforms):
- Saved tab, page > 1: "No saved shifts on this page" / "Look on another page for saved shifts."
- Open list, page > 1: "No open shifts on this page" / "Look on another page for open shifts."
- Out-of-range page: button "Back to first page".
- The old web ShiftList empty copy ("No shifts match your search" / "Try another location, role, date or rate to discover more opportunities.") is retired; the empty state now comes from the parent (per-tab copy: "No saved shifts" / "Tap the heart on a shift to keep it here.", "No interest shown yet" / "Shifts you apply for or counter show here.", "Nothing rejected" / "Shifts and dates you turn down show here.", "No shifts match your filters" / "Try fewer filters to see more shifts." with "Reset filters").
- Mobile: the filter icon-button in the board header becomes a labelled outlined button "Filters" (minHeight 44). Web: the filter drawer heading "Filters" → "Shift filters" (with `aria-labelledby`), close button gains "Close shift filters", drawer width `min(320px, 100vw)`. Pagination hides while loading and only renders when there is more than one page or the page is out of range. The preview (`ShiftBoardPreview`, used by Post Shift) gains the empty copy "No shift preview available" / "Enter the shift details to review the job board card."

### 3.5 Isolated refund policy — partial platform-fee refund display (`1cac237e`)
For a pharmacy-cancelled case where a partial platform booking-fee refund applies (the approved A$50 → A$30 → A$20 bundle case, default-off behind `BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED`):
- Status line: "Cancellation pay: …" → "Worker cancellation pay: …" when the fee recipient is the worker (both web card and mobile case).
- Refund action copy (verbatim): "{amount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice." (web) — mobile adds "Request the approved platform remedy for this booking." as the fallback when no refund amount is known.
- The Refund remedy button is hidden when a pharmacy cancellation has no refund amount; the refund action is blocked until an amount exists.
- Preview line (mobile): "Total cancellation fee: …" → "Total cancellation pay: …" + "Platform booking-fee refunds are separate."
- No refund is automated by this change: the case shows whether the provider confirmed it or support must review it.

### 3.6 Marketplace reporting + scheduled widening (`567ff208`)
- **P14 — new "Report listing" feature.** A "Report listing" button under the enquiry form opens a form: label "Why are you reporting this listing?", textarea (required, max 2,000 chars), "Submit report" / "Sending report…". Error copy (verbatim): "Enter a reason of up to 2,000 characters.", "Check your reason and try again." (400), "Too many reports. Try again later." (429), "This request could not be verified. Refresh the page before trying again." (401/403), "This listing can no longer be reported here." (404), "We could not confirm this report. Please avoid submitting it again." Success: "Report submitted. Reference: {reference}". Also on P14: the no-photo placeholder "Image awaiting approval" → "No photo available".
- **M47 — new "Scheduled widening" section** on My listing detail: pending widening steps listed as rows (target circle label + due date) under the heading "Scheduled widening", above the existing "Audience widening" section.

### 3.7 Date presentation + availability integrity (`567ff208`)
- Personal calendar (mobile M12) and busy-times panel (web W55): times now render in the device timezone via a zoned formatter, with fallback "Time unavailable" for unparseable values; last-sync and busy intervals use the same display. Conflict copy grammar fixed (verbatim): "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed." / "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed." (web: "…Review the affected work with the other party.").
- Leave balances (web W13/W17, mobile M16/M29): recorded time now formats en-AU as e.g. "4 Dec 2026, 10:30:00 am AEST" (day numeric, month short, year, hour, minute, 2-digit seconds, short zone) instead of the locale default; "1 hours" → "1 hour".
- Availability (backend): saving an identical positive availability schedule is rejected with "This availability schedule is already saved." — surfaces as an error state on W55 / M97.
- Talent board data gating (backend only, no new copy): discoverable talent posts now require current professional admission; a professional replacing a card keeps its original feed position for 30 days.

### 3.8 Public notices — new alert kind (`1cac237e`)
New email-only alert `public_shift_availability_match`: "A shift that matches your availability is now public". It is recorded durably when a shift becomes public (post edit or escalation) and emailed to opted-in matching workers. It is in `EMAIL_ONLY_KINDS`, so **no in-app notification is created — M9 is unaffected** and there is no new screen: the only visible surface is email.

## 4. Per-screen impact table

Screen ↔ source mapping was verified against `state-wave3.json` (222 entries) **and** live at the tip: host files were fetched at `567ff208` and grepped for the changed components (Public/Community pages render `ShiftsBoard`; `ShiftsScreen` renders the Public/Community views; `BookingCancellationsPage` renders `CancellationCaseCard`; `app/booking-cancellations/index.tsx` re-exports `BookingCancellationsScreen`; `SetAvailabilityPage` renders `PersonalCalendarBusyPanel`; `LeaveAdministrationPage` / `MyLeavePage` / `app/workforce/leave-balances.tsx` / `app/my-leave.tsx` import `LeaveBalanceSummary`; `app/personal-calendar.tsx` re-exports `PersonalCalendarScreen`).

**Caveat found while mapping:** `state-wave3.json`'s `sourceFile` values are stale for several screens — `ShiftCentrePage.tsx`, `CancellationsPage.tsx`, `LeaveBalancesPage.tsx` and `features/parity/cancellations.tsx` / `leaveBalances.tsx` do not exist at the tip (W31's Shift Centre is `ActiveShiftsPage/` + `ConfirmedShiftsPage.tsx` + `HistoryShiftsPage.tsx`; W7's host is `features/cancellations/BookingCancellationsPage.tsx`; W13's host is `features/workforce/LeaveAdministrationPage.tsx`; M24's host is `app/booking-cancellations/index.tsx`; M29's host is `app/workforce/leave-balances.tsx`). The table below uses the verified hosts.

| Screen | Source file(s) | Change | Classification |
|---|---|---|---|
| **P14** — Marketplace listing detail | `marketplace-item.tsx` | NEW "Report listing" button + form + success/error copy; photo placeholder "No photo available" (§3.6) | **Layout change (small)** — new report section + copy |
| **W7** — Cancellations and incidents | `CancellationCaseCard.tsx` | "Worker cancellation pay" label; refund-amount copy; remedy gating; case-history line "Support recorded an initial review." (§3.5, §3.7-admin) | Copy-only |
| **W13** — Leave balances | `LeaveBalanceSummary.tsx` (web) + `leaveBalance.ts` | Recorded-time format; "1 hour" singular (§3.7) | Copy-only |
| **W17** — My leave | Same as W13 | Same as W13 | Copy-only |
| **W28** — My chain | `ChainPage.tsx` + `chainPharmacyUpdates.ts` | D17 error copy + fallback copy; batch settle (§3.2) | Copy-only (error states) |
| **W30** — Post Shift | `PostShiftForm.tsx` + `PostShiftDetailsStep.tsx` (web) | Locked-role state when editing an advertised post (§3.1) | **Layout change (small)** — role selector → static role + hint |
| **W35** — Shift Centre — public | `PublicShiftsPage.tsx` (identical) + `ShiftsBoard/index.tsx`, `ShiftList.tsx` | Paged empty states, "Back to first page", "Shift filters" drawer heading, Clear-all gating (§3.4) | **Layout change (small)** — board states + copy |
| **W36** — Shift Centre — community | `CommunityShiftsPage.tsx` (identical) + same board files | Same as W35 | **Layout change (small)** — board states + copy |
| **W55** — Set availability | `PersonalCalendarBusyPanel.tsx` (+ backend availability error) | Zoned times, "Time unavailable", conflict-copy fix; duplicate-schedule error (§3.7) | Copy-only |
| **M2** — Welcome back (login) | `login.tsx` + `AuthContext.tsx` | Routing only; one new error string 'Sign-in was cancelled.' | Copy-only (error state) |
| **M7** — Verify your mobile | `mobile-verify.tsx` | "Mobile verified." (was "Mobile verified! Redirecting..."); no delayed redirect (§3.3) | Copy-only |
| **M12** — Personal calendar | `PersonalCalendarScreen.tsx` | Zoned times, "Time unavailable", conflict-copy fix (§3.7) | Copy-only |
| **M16** — My leave | `LeaveBalanceSummary.tsx` (mobile) + `leaveBalance.ts` | Recorded-time format; "1 hour" singular (§3.7) | Copy-only |
| **M24** — Cancellations and incidents | `BookingCancellationsScreen.tsx` | Same refund display as W7 + "Total cancellation pay" (§3.5) | Copy-only |
| **M29** — Leave balances | `LeaveBalanceSummary.tsx` (mobile) + `leaveBalance.ts` | Same as M16 | Copy-only |
| **M47** — My listings | `marketplace.tsx` (parity) | NEW "Scheduled widening" section with pending steps (§3.6) | **Layout change (small)** — new section |
| **M78** — Owner chain | `ChainScreen.tsx` + `chainPharmacyUpdates.ts` | Same D17 error copy as W28 (§3.2) | Copy-only (error states) |
| **M83** — Owner post-shift | `PostShiftScreen.tsx` + `PostShiftDetailsStep.tsx` (mobile) | Locked-role state (§3.1); EXPLORER label 'New to pharmacy' | **Layout change (small)** — role selector → static role + hint |
| **M97** — Worker availability | backend `serializers/availability.py` | Duplicate-schedule error "This availability schedule is already saved." (§3.7) | Copy-only (error state) |
| **M106** — Shifts board | `ShiftsScreen.tsx` (identical) + mobile `ShiftsBoard/index.tsx` via Public/Community views | Paged empty states, "Back to first page", labelled "Filters" button (§3.4) | **Layout change (small)** — board states + copy |
| **M109** — Pharmacy hub | `HubScreen.tsx` | Fixed error "Could not load the Hub. Please try again." + Retry; `HubPlaceholder` removed (§3.3) | Copy-only (error state; one state removed) |

**The 7 #283 screens, re-checked explicitly** (their own files were byte-compared at both heads — all 10 files identical):

| Screen | Changes again in this range? |
|---|---|
| W5 — My attendance | **No.** Terms dialog identical; board changes don't touch attendance. |
| W14 — Manager leave | **No.** `ManagerLeavePage.tsx` identical. |
| W35 — Shift Centre — public | **Yes — via the shared ShiftsBoard** (layout small + copy, §3.4). Its own file is identical. |
| W36 — Shift Centre — community | **Yes — same as W35.** |
| M30 — Leave requests | **No.** `leave-requests.tsx` identical. |
| M106 — Shifts board | **Yes — via the mobile ShiftsBoard** (layout small + copy, §3.4). Its own file, `[id].tsx` and the terms dialog are identical, so the M106 accept-dialog copy from #283 is unchanged. |
| M110 — Invoices | **No.** `FinanceInvoiceEditor.tsx` identical; the #283 editor states stand as built. |

**Screens explicitly NOT affected:** P01–P13, P15–P49 (except P14); W1–W6, W8–W12, W15, W16, W18–W27, W29, W31–W34, W37–W62 (except W7/W13/W17/W28/W30/W35/W36/W55) — in particular **W31 Shift Centre tabs** (Active/Confirmed/History views don't render `ShiftsBoard`, verified at the tip), **W19 Hub** (fixed own error string), **W32–W34 invoices**, **W53 shift detail (worker)**; M1, M3–M6, M8–M11, M13–M15, M17–M23, M25–M28, M31–M46, M48–M62, M63–M77, M79–M82, M84–M108, M110, M111 (except M2/M7/M12/M16/M24/M29/M47/M78/M83/M97/M106/M109). M9 (notifications) is unaffected — the new alert kind is email-only (`EMAIL_ONLY_KINDS`), so no in-app notification row is created. P03/M44 talent boards change only in which cards the backend returns (discoverability gating) — no layout or copy change.

**New screens / routes:** none. **Removed screens:** none. **TO BUILD:** nothing new.

## 5. Contradictions + P10 — no movement

Checked the full range diff (148 files) against every flagged item. **None of the 5 v2-trace contradictions changes, and P10 is untouched:**

| Item | This range's effect |
|---|---|
| GM-16-W02 — seats on mobile (decided website-only) | No seats/subscription file touched. Stands. |
| GM-06-Q07 — approved-leave clash blocks roster publish | No roster-publish file touched (`RosterPublishReviewDialog`, `RosterSafePublishButton` absent from the range); leave changes are date-format/error-copy only. Stands. |
| GM-08-Q11 — strict timesheet completion, no set-as-rostered | No timesheet file touched. Stands. |
| GM-10-OD-10 — phone drafts shipped despite deferral | No drafts file touched (`PrivatePostingDrafts.tsx` absent from the range). Stands. **Adjacent but different:** the PostShift role lock (§3.1) adds a "create a new post" path for role changes; it does not touch drafts. The `posting.py` comment is explicit that re-confirmation of changed ad terms (GM-10-Q06) is *not* implemented. |
| GM-11-Q02 — open offer doesn't pause auto-escalation | **Adjacent but different:** `escalation.py` changed only to record public-availability matches when a post becomes public; `auto_escalate_due_shifts` is untouched and no pause is added. The contradiction stands. |
| P10 — restriction ladder (14/28/56 days + permanent) doesn't exist | No restriction code added. The new Phase 3 docs state it explicitly: Owner Decision Register — "No-show: Numeric cutoff and actionable restrictions for a verified incident… Do not invent durations or automatic consequences."; `PHASE3_VERIFIED_DECISION_COMPLIANCE.md` — "Bundled partial refunds, numeric no-show thresholds/restrictions, and the seven-year financial retention start event are not engineering decisions."; `decision-disposition-index.csv` — P10: "Not yet verified". GM15-29 keeps the warning after three cases until six clear months with "no automatic restriction"; GM-04-Q11: "no automatic restriction ladder is presumed approved". **Still blocked on Eslam's ruling.** The 72 h boundary correction (GM15-26 'inside 72h') is adjacent — it fixes incident eligibility at exactly 72 hours and does not create any restriction. |

## 6. Verdict — how much Figma work the tip update is

**Medium-small: a focused pass over 21 screens, bigger than the #283 update (7 screens) but still no new wave.**

- **21 screens touched, 14 of them copy-only:** W7, W13, W17, W28, W55, M2, M7, M12, M16, M24, M29, M78, M97, M109 — error-state copy, date-format rendering, refund labels, hub/verify copy. No new screens, no removed screens.
- **7 small layout changes:** P14 (new Report listing section), W35/W36/M106 (board empty states, "Back to first page", Filters button/drawer heading), W30/M83 (locked-role state in Post Shift), M47 (new "Scheduled widening" section).
- **3 of the 7 #283 screens change again** (W35, W36, M106 — all via the shared ShiftsBoard, not their own files); W5, W14, M30, M110 are untouched this time.
- **0 public screens except P14, 0 new routes, 0 token/library changes** (no variable, colour, type or component-set change; the violet scale and 47-component library are untouched).
- **No contradiction or P10 movement** — the 5 flagged contradictions and the P10 block carry over unchanged into the `567ff208` build.

Suggested application order when the Figma update runs: (1) ShiftsBoard component in both files — paged empty states, "Back to first page", Filters button (mobile) / "Shift filters" drawer heading (web), Clear-all gating — this covers W35/W36/M106 in one component-level update; (2) Post Shift locked-role state on W30/M83 (role selector → static role + hint); (3) P14 report-listing section + "No photo available" placeholder; (4) M47 "Scheduled widening" section; (5) copy edits on W7/M24 (refund display), W28/M78 (chain errors), W13/W17/M16/M29 (recorded-time format), W55/M12 (zoned times + conflict copy), M7 ("Mobile verified."), M2 ('Sign-in was cancelled.'), M97 (duplicate-schedule error), M109 (hub error copy, drop the placeholder state); (6) re-verify counts (still 222 screens; no screen added or removed) and update `state-wave3.json` / `locked-head.json` to head `567ff208` once applied. Also worth fixing while in there: `state-wave3.json`'s stale `sourceFile` values for W31/W7/W13/M24/M29 (verified hosts are in §4).

---

## Corrections (verified at f74eaa08)

Appended 2026-12-02 during the tip-2 copy update (branch `phase3/acceptance-20261202`, tip `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214`). The body above is left as written; these two errors are corrected here, not rewritten silently. Both were verified by reading the host files at the full SHA `f74eaa08` via the GitHub reviewed read tools.

1. **§3.7 misstates the W55 web conflict copy.** §3.7 wrote the web copy as "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed." / "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed." (web: "…Review the affected work with the other party."). The actual web copy at `f74eaa08` (`frontend_web/src/features/talent/PersonalCalendarBusyPanel.tsx:55`) is:
   > "1 confirmed work occurrence overlaps personal busy time. Review the affected work with the other party."
   > "{n} confirmed work occurrences overlap personal busy time. Review the affected work with the other party."
   "Your bookings remain confirmed." is the **mobile M12** copy (`PersonalCalendarScreen.tsx`), not web. The phrase "Confirmed bookings stay confirmed." does appear on W55, but in the panel's intro line (L51: "Imported busy time is separate from your manual availability. Managers see availability conflicts. Confirmed bookings stay confirmed."), not in the conflict alert. The file is byte-identical at both heads (sha256 `bb05623bb4332f94e3e2291aabd5962f7b4925e8c3547661c53647c9c281224d` at `567ff208` and at `f74eaa08`), so the error was in the first delta's wording, not in a later code change. Fixers should use the L55 wording for W55 and the M12 wording for M12. (Note: the tip-1 Figma build at `567ff208` drew the wrong combined wording — "…Your bookings remain confirmed. Review the affected work with the other party." — onto the W55 panel; that panel needs the "Your bookings remain confirmed." sentence removed.)
2. **The duplicate-schedule error path 404s as cited.** §2 ("`serializers/availability.py`") and §4 (M97 row, "backend `serializers/availability.py`") cite a bare path that does not exist at the repo root — a read of `serializers/availability.py` at `f74eaa08` resolves only to the real file. The file is **`backend/talent/serializers/availability.py`**, and the error is at **line 123**: `raise serializers.ValidationError({'date': 'This availability schedule is already saved.'})` (verified present at `f74eaa08`). The error string itself is unchanged in this range (the file is OUT of range for `567ff208..f74eaa08`).
