# Branch-tip move → Figma impact delta (f74eaa08 → ae7c5175)

- **From:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (merge of PR #284, 2026-12-02 03:19:24 UTC — the head `delta-f74eaa08.md` was computed against).
- **Intermediate:** `4d5fb7a0c446da2816b69cf21341165d8f41613a` (2026-12-02 05:55:04 UTC, "Restore scoped client fixture imports and reconcile fee decisions") — leg 1 ends here.
- **To:** `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` (new tip of branch `phase3/acceptance-20261202`, 2026-12-02 06:41:40 UTC, "Keep attendance approvals tied to the selected pharmacy") — leg 2 ends here. App 3 was redeployed at this tip.
- **Computed:** 2026-12-02, read-only via GitHub reviewed read tools (`list_commits`, `pull_request_read` get/get_files, `get_file_contents`, `search_code` — no merge, no deploy, no Figma edit, no code change).
- **Scope note:** PR #283's body still says "Do not merge or deploy from this pull request" (QA checks only) and still names its verified head as `8c8836ac` (stale body text — the live head is `ae7c5175`). This delta covers the Figma build only, exactly like `delta-f74eaa08.md` did, and covers the WHOLE range `f74eaa08 → ae7c5175` so a tip builder needs only this one report. No separate `delta-4d5fb7a0.md` was written (the follow-up arrived before the first-leg report was drafted); the intermediate `4d5fb7a0` is called out as leg 1 throughout.

## 1. Commit structure — the range is 18 linear commits, no merges, and the tip is verified

The range `f74eaa08..ae7c5175` is **exactly 18 commits on one first-parent line**, verified from the ancestry order returned by `list_commits` on `ae7c5175` (perPage 30): `ae7c5175 → 3ee61d85 → f09e052e → 3e49b372 → 4d5fb7a0 → 83abfa1a → 7ce461fb → 3eb11f42 → 61a32aac → 8c8836ac → 9f48923e → 4816df81 → e28982a3 → 3959f786 → 5c31ddeb → 4f336ea7 → fa25aeb1 → 5d587770 → f74eaa08 → 6290091e → edbf9d2f → …`. So **`7ce461f` is an ancestor of `4d5fb7a0`, `4d5fb7a0` is an ancestor of `ae7c5175`, and `f74eaa08` is the merge-base of (`f74eaa08`, `ae7c5175`)** — a linear range, no merge commits inside it. (`6290091e` is the second parent of the `f74eaa08` merge itself, not in range.) PR #283's live head at check time is `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` (351 files, 32 commits vs base `59685a8d`), so **the tip has not moved again since the move the parent agent reported**. (If the branch moves again, this delta must be recomputed from the new tip.)

### Leg 1 — f74eaa08 → 4d5fb7a0 (14 commits)

| Commit | Message (full) | Date (UTC) |
|---|---|---|
| `5d58777085ccb7b36bd68aa4ae1e17c600be4f09` | Reconcile reviewed Phase 3 evidence with the accepted Expo export script and Phase 4 boundary | 2026-12-02 03:27:33 |
| `fa25aeb156a3811b4b2a7dce5b30fc976300cf3b` | Add reviewed private named patterns and preserve current Phase 3 and Phase 4 scope | 2026-12-02 03:31:39 |
| `4f336ea7c2a355f9d48b6a8b38a81afca47a95e2` | Share named pattern helpers for web and mobile parity | 2026-12-02 03:35:10 |
| `5c31ddeba3bc56d607380f85d60ca3e5211dd315` | Reserve verified readback time for cold iOS simulator preflight | 2026-12-02 03:39:57 |
| `3959f7864d5ebe9065d5a6e63f95f37b058af8f7` | Report only affected dates in slot application withdrawals | 2026-12-02 03:41:34 |
| `e28982a35cd134a36300bf2d079a065faca6937e` | Enforce effective start deadlines for dated ordinary and counter offers | 2026-12-02 03:49:58 |
| `4816df813bbe15ace526bbaa77b45fe642f822ec` | Record finance decision trace and correct legacy invoice issuer heading | 2026-12-02 03:51:01 |
| `9f48923e256a0b904106355e413e63163c76d953` | Restore reviewed named shift patterns in Expo without reusing draft state | 2026-12-02 03:51:53 |
| `8c8836ac6e64ff25c72d67479e081d5470f5912c` | Reject already started dedicated work before creating offers | 2026-12-02 04:00:37 |
| `61a32aacf9ed7a483fb83089a1dfb4e293de1218` | Tighten invoice diagnostics, recurring offer consent and worker pay review | 2026-12-02 04:43:45 |
| `3eb11f42696beff6e22ec2ef82ec0617817dc52d` | Repair traced Phase 3 browser, migration and billing dependency gates | 2026-12-02 04:52:29 |
| `7ce461fb9e19d5794f1f1a7a001246f83271be9b` | Write the empty Shift Centre message for the person using it | 2026-12-02 05:08:36 |
| `83abfa1ae31e25d0a573ee98e5a610c9f0a0cc46` | Adopt reviewed Shift Centre screenshots and repair iOS quote test entry | 2026-12-02 05:52:51 |
| `4d5fb7a0c446da2816b69cf21341165d8f41613a` | Restore scoped client fixture imports and reconcile fee decisions | 2026-12-02 05:55:04 |

### Leg 2 — 4d5fb7a0 → ae7c5175 (4 commits)

| Commit | Message (full) | Date (UTC) |
|---|---|---|
| `3e49b37260b442f69479e9e87467422a8caff6de` | Protect mobile verification codes and improve confirmed shifts recovery | 2026-12-02 06:06:38 |
| `f09e052e0a9c1d6a1d56e6f1c4731af9479c19e8` | Scope queued sign-out push cleanup and verify post-reload availability | 2026-12-02 06:16:34 |
| `3ee61d8539ce4683790102e091a6e41496233aa7` | Refresh mobile dependency fixes without weakening advisory checks | 2026-12-02 06:27:42 |
| `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` | Keep attendance approvals tied to the selected pharmacy | 2026-12-02 06:41:40 |

**Method note — `compare_commits` is not available.** As in the previous deltas, the range diff was computed the hard way, in two stages: (1) per-file attribution of all 351 files in PR #283 (get_files, 4 pages) via `list_commits --path <file> --sha ae7c5175` (perPage 5), gating on `"ok":true`; (2) a **byte-level content diff** (`get_file_contents` at both SHAs) for every one of the 157 in-range files. The first attribution run was interrupted by a runtime restart that wiped `/tmp` mid-run; the work was redone from workspace scratch (`full-pass/.delta-scratch/`, which keeps the attribution, diffs and both-heads file contents) and completed cleanly: **351/351 attributed, 157 in range (122 leg 1, 35 leg 2), 194 out of range, 0 failures, 0 rate limits** (no HTTP 429 was hit at any point). One fix found during the diff run: `get_file_contents` reports a file missing at a SHA with `isError:true` / "Failed to get file contents…" — the first pass misread those as fetch failures (14 spurious FAILs, all new files); the rerun treats them as missing and completed with **0 errors**. Final tally: **157 files in range, 194 not in range** (157 + 194 = 351 = the PR's full file list). Caveat, as before: a file changed in the range and then reverted to its exact `f74eaa08` content would be invisible to this method; nothing in the 18 commit messages suggests such a revert.

## 2. Changed files — 157 total in the range (+7467/−689 text, plus 4 binary PNGs)

| Area | Files | Figma-relevant? |
|---|---|---|
| `backend/` source (non-test) | 30 (incl. 7 new: `pay_review.py`, `posting_copy.py`, `posting_templates.py`, `cancellation_payment_binding.py`, migrations `0008`/`0009`, `0012_devicetoken_session_id.py`) | Yes, via UI copy/states — §4 (pay summary, dated offers, started-date refusals, invite expiry, withdrawal dates, W6 scoping) |
| `backend/` tests | 18 | No (tests only) |
| `docs/` (13 Phase 3/4 docs + `RUNTIME_CYCLE_LEDGER_20261029.json` + `STAGING_PREVIEW.md`) | 14 | No — but the disposition index, compliance doc and Owner Decision Register are the evidence for §5 (64 rows move; **no contradiction or P10 moves**) |
| `frontend_mobile/` source | 12 (incl. 1 new: `PostingPatterns.tsx`) | **Yes — §4** |
| `frontend_mobile/` tests/scripts/maestro + `package.json`/`package-lock.json` + 1 deleted patch | 24 | No (tests/scripts/deps; the `node-forge` patch deletion follows the 1.4.3 → 1.4.4 bump) |
| `frontend_web/` source | 20 (incl. 3 new: `PostingPatterns.tsx`, `DatedWorkerOffers.tsx`, `recurringWorkerOffers.ts`) | **Yes — §4** |
| `frontend_web/` e2e specs + tests + 4 reviewed-appearance PNGs | 18 | No (tests/evidence; the 4 PNGs are the adopted Shift Centre empty-state screenshots) |
| `shared-core/` source | 8 (incl. 1 new: `namedPatterns.ts`) | **Yes — §4** (copy/pattern APIs, `income_estimate`, `can_copy_for_new_post`) |
| `shared-core/` tests | 5 | No |
| `scripts/` | 4 (incl. 1 new: `apply-reviewed-shift-empty-appearance.mjs`) | No |
| `.github/workflows/` | 3 | No (CI) |
| `docker-compose.staging.yml` | 1 | No |
| **Total** | **157** | **40 source files touch screens** |

Leg split: leg 1 +6342/−390 over 122 files; leg 2 +1125/−299 over 35 files.

### Frontend + shared-core source files changed (40)

| File | Leg / commit | What changed |
|---|---|---|
| `frontend_web/shared/postShift/PostShiftForm.tsx` | leg 1, `4f336ea7` | Copy-from-history + named-pattern seeding: copy/pattern alerts, "Previous clock windows" notice, "Automatic widening" review block, `PostingPatterns` section, Casual toggle plumbing (§3.1) |
| `frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx` | leg 1, `9f48923e` | Same named-pattern/copy flow as web, mobile variants (§3.1) |
| `frontend_web/shared/postShift/PostingPatterns.tsx` | leg 1, `61a32aac` | **New file (157 lines).** "My shift patterns" dialog (§3.1) |
| `frontend_mobile/roles/shared/shifts/PostingPatterns.tsx` | leg 1, `9f48923e` | **New file (162 lines).** Same dialog, mobile variants (§3.1) |
| `frontend_web/src/pages/dashboard/sidebar/PostShiftPage.tsx` | leg 1, `fa25aeb1` | Invalid copy/pattern seed warning Alert + "Start a blank shift" (§3.1) |
| `frontend_web/shared/postShift/PostShiftDetailsStep.tsx` | leg 1, `5d587770` | New "Casual" toggle when copying a CASUAL shift (§3.1, web only) |
| `frontend_web/shared/postShift/PostShiftVisibilityStep.tsx` | leg 1, `fa25aeb1` | Widening schedule shows "Calculated during Review" while pattern review pending (§3.1) |
| `frontend_mobile/roles/shared/shifts/PostShiftVisibilityStep.tsx` | leg 1, `9f48923e` | New "no later audience" alert + "Don't widen" button for named patterns (§3.1) |
| `frontend_web/shared/postShift/PostingPurchasePanel.tsx` | leg 1, `5d587770` | Disabled-purchases line shortens in copy flow; saved-purchases list hidden (§3.1) |
| `frontend_mobile/roles/shared/shifts/PostingPurchasePanel.tsx` | leg 1, `83abfa1a` | Same disabled-purchases line change as web (§3.1) |
| `frontend_web/shared/postShift/PrivatePostingDrafts.tsx` | leg 1, `5d587770` | New 409 error for a copy changed elsewhere (§3.1) |
| `frontend_web/shared/postShift/usePostingPurchase.ts` | leg 1, `5d587770` | Copy-aware purchase plumbing |
| `frontend_mobile/roles/shared/shifts/usePostingPurchase.ts` | leg 1, `9f48923e` | Same as web |
| `frontend_web/src/pages/dashboard/sidebar/PublicShiftsPage.tsx` | leg 1, `61a32aac` | Dated worker offers section + stale-offer error copy (§3.2) |
| `frontend_web/src/pages/dashboard/sidebar/CommunityShiftsPage.tsx` | leg 1, `61a32aac` | Same as Public (§3.2) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/DatedWorkerOffers.tsx` | leg 1, `61a32aac` | **New file (61 lines).** "Offers for specific dates" section (§3.2) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/utils/recurringWorkerOffers.ts` | leg 1, `61a32aac` | **New file (94 lines).** Dated-offer splitting/formatting (§3.2) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx` | leg 1, `61a32aac` | New "Pay summary" section (§3.3) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx` | leg 1, `61a32aac` | Same "Pay summary" section, fresh-terms only (§3.3) |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/index.tsx` | leg 1, `7ce461fb` | Empty-state description → person-first copy (§3.4) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/index.tsx` | leg 1, `7ce461fb` | Same empty-state copy (§3.4) |
| `frontend_web/src/pages/dashboard/sidebar/HistoryShiftsPage.tsx` | leg 1, `5d587770` | "Copy to new draft" entry point on history rows (§3.5) |
| `frontend_web/src/pages/dashboard/sidebar/OwnerAssignedShiftBoard.tsx` | leg 1, `5d587770` | "Copy to new draft" button (§3.5) |
| `frontend_web/src/pages/attendance/ManagerAttendanceReviewPage.tsx` | leg 2, `ae7c5175` | Pharmacy-scoped approvals: new error/success copy, session-changed state (§3.6) |
| `frontend_mobile/roles/shared/shifts/WorkerConfirmedShiftsView.tsx` | leg 2, `3e49b372` | Confirmed-shifts error copy fixed (§3.6) |
| `frontend_web/src/pages/dashboard/sidebar/owner/LocumManager.tsx` | leg 1, `5d587770` | Invite-link expiry validation error (§3.7) |
| `frontend_web/src/pages/dashboard/sidebar/owner/StaffManager.tsx` | leg 1, `5d587770` | Same as LocumManager (§3.7) |
| `frontend_web/src/pages/dashboard/sidebar/owner/teamUi.tsx` | leg 1, `5d587770` | Renders the expiry error on the "Custom days" field (§3.7) |
| `frontend_mobile/roles/shared/pharmacies/LocumManager.tsx` | leg 1, `5d587770` | Same expiry error, mobile (§3.7) |
| `frontend_mobile/roles/shared/pharmacies/StaffManager.tsx` | leg 1, `5d587770` | Same expiry error, mobile (§3.7) |
| `frontend_mobile/roles/shared/invoices/FinanceWorkspace.tsx` | leg 1, `61a32aac` | `testID="invoice-create-toolbar"` only — **no visible change** |
| `shared-core/src/domains/shifts/api.ts` | leg 1, `fa25aeb1` | `fetchPostingCopySeed`, `shiftPostingPatterns` APIs (plumbing for §3.1) |
| `shared-core/src/domains/shifts/namedPatterns.ts` | leg 1, `4f336ea7` | **New file (61 lines).** Pattern capture + widening-issue strings (§3.1) |
| `shared-core/src/domains/shifts/index.ts` | leg 1, `4f336ea7` | Exports pattern helpers |
| `shared-core/src/index.ts` | leg 1, `4f336ea7` | Exports pattern helpers |
| `shared-core/src/api.ts` | leg 1, `fa25aeb1` | Exports copy/pattern APIs |
| `shared-core/src/types.ts` | leg 1, `61a32aac` | `can_copy_for_new_post?` + `income_estimate?` on offer previews (plumbing for §3.3/§3.5) |
| `shared-core/src/domains/billing/postingPurchaseController.ts` | leg 1, `5d587770` | Fresh-copy purchase/recovery guards (plumbing for §3.1) |
| `shared-core/src/contracts/applicationExports.json` | leg 1, `fa25aeb1` | New export entries (plumbing) |

### Backend source files changed (30, grouped — no Figma screen of their own)

- **Named patterns + copy seeds (leg 1):** `backend/shifts/posting_templates.py` (**new**, 285 lines — `ShiftPostingTemplate` private named patterns), `backend/shifts/posting_copy.py` (**new**, 97 lines — copy seed: reusable job details + review-only clock windows), `backend/shifts/models.py` (+18/−0, the template model), `backend/shifts/migrations/0008_shift_posting_template.py` + `0009_shift_posting_template_settings.py` (new), `backend/shifts/urls.py` (+5/−0, `copy-seed/` and `shift-posting-templates/` endpoints), `backend/shifts/lifecycle.py` (+12/−0, `history_copy_as_of` + `can_copy_for_new_post`), `backend/shifts/serialization/shifts.py` (+5/−1, exposes `can_copy_for_new_post`), `backend/shifts/serialization/offers.py` (+13/−3, attaches `income_estimate` to the terms preview).
- **Pay summary (leg 1):** `backend/shifts/pay_review.py` (**new**, 67 lines — read-only scheduled-pay estimate; "not terms, payroll or invoice amounts"). No user strings; feeds §3.3.
- **Dated offers + started-date guards (leg 1):** `backend/shifts/assignment.py` (+38/−14) and `backend/shifts/counter_offers.py` (+13/−10) — ordinary/counter/dedicated offer creation now rejects already-started effective occurrences ("The selected shift date has already started." / "A selected shift date has already started. Review the dates and times."); `backend/shifts/base.py` (+12/−2, `slot_date` validation); `backend/shifts/payment_deadlines.py` (+7/−0, 48-hour cap); `backend/shifts/post_lifecycle_alerts.py` (+4/−1) — withdrawal notices now list only the affected dates (§3.8, M9-adjacent).
- **Fee reconciliation (leg 1, `4d5fb7a0`):** `backend/billing/cancellation_payment_binding.py` (**new**, 21 lines — `complete_cancelled_payment` moved here unchanged), `backend/billing/cancellation_eligibility.py` (+2/−20, the move + `record_cancellation_reversal` now takes `record_bundle_charge`), `backend/billing/locum_fees.py` (+1/−1, import move only), `backend/billing/payment_events.py` (+2/−1). **No fee amount, fee rule or fee string changes** — see §5.
- **Invoice heading (leg 1, `4816df81`):** `backend/templates/invoices/invoice_pdf.html` (+1/−1) — PDF title "Tax Invoice" → "Tax Invoice" if GST-registered else "Invoice" (§3.9). PDF output, not an app screen.
- **Invite-link expiry (leg 1):** `backend/memberships/views.py` (+19/−7) — expiry validation hardened, new overflow error "The requested invitation expiry is outside the supported calendar range." (§3.7).
- **Attendance scoping (leg 1 + leg 2):** `backend/workforce/attendance_edits.py` (+10/−2) — attendance edits resolve the pharmacy from the session, supporting the W6 leg-2 change (§3.6).
- **Verification codes + push sessions (leg 2):** `backend/users/api_otp.py` (+8/−3) — in-app OTP display now only for exact synthetic (email, mobile) pairs (`MOBILE_OTP_SYNTHETIC_RECIPIENTS`, empty by default); `backend/core/settings.py` (+4/−5, the old `MOBILE_OTP_DISPLAY_IN_APP` env switch removed); `backend/users/device_sessions.py` (+14/−4), `backend/users/models.py` (+2/−0), `backend/notifications/views.py` (+33/−14) — push registrations bound to the server-verified session, sign-out removes only that session's rows. No Figma screen: M7's UI is unchanged (the OTP display path is test-only), push registration is invisible. API-only error strings: "This account is no longer active.", "Refresh your session before registering the device token."
- **Other (leg 1):** `backend/composition/account_erasure.py` (+2/−0, no UI surface).

### Files in the PR but NOT in this range (194 — unchanged since f74eaa08)

The whole `delta-f74eaa08.md` frontend set (`MyHoursPage` web + mobile, `PublishedRosterNotice`, `published-roster.tsx`, `roster.tsx`, `RosterRepublishReview`, `RosterOwnerDialogs`, `RosterOwnerPage`, `marketplace-item.tsx`, `TimesheetDetailScreen`, `TimesheetDetailDrawer`, `features/workforce/api.ts`, `shared-core` roster/workforce APIs), all backend files from that delta (roster validation/publication, `timesheet_data.py`, `employment_lifecycle.py`, notification services, onboarding admin), the `frontend_web/landing_next` public tree (no public file changes at all in this range), `FinanceInvoiceEditor.tsx`, `ShiftsBoard/components/ShiftList.tsx`, `PersonalCalendarBusyPanel.tsx`, `PersonalCalendarScreen.tsx`, and the remaining tests/scripts. In particular **W5, W14 and M30's own files are not even in the PR's changed-file list** (never changed on the branch vs base) — see §4.

## 3. What the changes do (product behaviour)

### 3.1 Post Shift gains named patterns + copy-from-history (W30 / M83) — the big feature of this range

Owner-approved (Owner Decision Register, leg 1): "Saved C approves both starting from past work at the same pharmacy and using saved named patterns. Deliver the past-post route first without treating named patterns as superseded." A wholly ended, ordinary posted shift can seed a new same-pharmacy draft with reusable job details and review-only prior clock windows — never dates, pay, travel, visibility, urgency, audience, identity, worker, agreement, purchase or live shift state. Named patterns (private, per author + pharmacy) keep pay, audience and automatic escalation per the later owner direction ("keep pay and audience in a named pattern, and retain automatic escalation if selected… Restore automatic escalation as a relative mode/cadence").

New visible UI, web W30 (verbatim):

- **"My shift patterns" section** on the Post Shift form (rendered whenever a new draft is being created, not editing; save enabled only on the Review step): buttons "My shift patterns" and "Save as a shift pattern" (`PostingPatterns.tsx:107–108`). Dialog titles: "My shift patterns" / "Save as a shift pattern" / "Rename shift pattern" / "Delete shift pattern" (`:103–104`). List rows have "Use in a new draft (new tab)" / "Rename" / "Delete" (`:129` + dialog actions "Close"/"Cancel"/"Reload list"/"Delete pattern"/"Save name"/"Save pattern"). Empty state: "No shift patterns yet. Save one from Review when creating a new shift." (`:121`); footer note: "A new draft still needs new dates and a review of pay, audience, widening and any fees." (`:143`); save explanation: "Save job details, pay, audience preferences and automatic widening interval. Dates, per-date rates, manual widening times, fees and payment details are not saved. Check the description for old dates or personal details." (`:137`); delete confirm: "Delete “{name}”? This does not change any draft, posted shift or payment." Notices: "Shift pattern saved." / "Shift pattern renamed." / "Shift pattern deleted." (`:86, :91, :97`); errors: "You already have a pattern with this name at this pharmacy.", "Check the pattern name, Pay and Who sees it settings before saving. No pattern was changed.", "Could not load shift patterns. Try again.", "This pattern changed or is no longer available. Reload the list before trying again.", "Could not confirm the change. Reload the list to check before trying again.", "Enter a name of 1 to 80 characters.", "Reload My shift patterns to check the previous change."
- **Copy/pattern seed flow** (`PostShiftPage.tsx:46–47`, `PostShiftForm.tsx:1078, :1087`): invalid seed shows a warning Alert, "This shift pattern cannot be used in the selected pharmacy." / "This shift cannot be copied in the selected pharmacy." + " No existing post or draft was changed.", with a "Start a blank shift" button. While loading: "Opening this shift pattern…" / "Checking whether this completed shift can be copied…". On success: "Shift pattern opened in a new draft." / "Job details copied into a new draft." + " Add new dates and review pay, audience and fees before posting." With prior clock windows, an info Alert: "Previous clock windows: {startTime}–{endTime}, … No dates or times were scheduled. Choose new dates and review their actual times." (`:930`). Error strings: "This shift pattern cannot be used here now. No old post or private draft was changed.", "This shift cannot be copied here now. No old post or private draft was changed.", "This shift cannot be copied in the selected pharmacy.", "This browser cannot safely open a new copy.", "The selected pharmacy is not available for this new draft.", "Review the existing posting purchase or unresolved draft before opening another draft. Nothing has been changed." / "…before copying another shift. Nothing has been changed.", "Could not safely check for earlier posting recovery. No draft was changed.", "Review the earlier posting before submitting this new copy." Buttons in the blocked state: "Retry check" / "Review earlier posting" / "Start a blank shift". A confirm dialog asks: "Leave this new draft to review the earlier posting? Unsaved edits will not be kept."
- **Pattern review in Review step** (`PostShiftForm.tsx:1130–1141`): an "Automatic widening" info block — "Starts with {audience} when you post. The times below use a {n}-hour interval calculated when you opened this review. Times are shown in your local time:" with per-tier rows "{audience}: {ddd D MMM, h:mm A}" and a checkbox "I reviewed these automatic widening audiences and times." Submit is blocked until the review is confirmed. Review problems surface as: "Choose who sees this shift first.", "Choose a current organisation region.", "Review the new dates and automatic widening times before posting.", "The automatic times have expired. Check the updated times before continuing.", "Confirm the widening audiences and times in Review before continuing." Widening-issue strings (`namedPatterns.ts`): "Choose a current starting audience with another group to open to, or turn automatic widening off.", "Choose a current organisation region before automatic widening, or turn it off.", "Automatic widening cannot open to the public until the current proprietor is verified. Turn it off or complete verification." Pattern notices: "A saved rate is below the current locum pharmacist minimum. Update it in Pay before posting.", "The saved starting audience is not currently available. Choose who sees this shift first.", "The saved organisation region is no longer available.", "Automatic widening was not restored. {issue}".
- **Details step** (`PostShiftDetailsStep.tsx:124–125`, web only): a new "Casual" toggle appears beside "Locum" when the draft was seeded from a CASUAL shift ("Locum" label also shows for pharmacist or when the choice is offered).
- **Visibility step** (web `PostShiftVisibilityStep.tsx:176`): the widening schedule shows "Calculated during Review" instead of "Not scheduled" while a pattern's automatic review is pending.
- **Purchase panel** (`PostingPurchasePanel.tsx` web + mobile): when posting purchases are disabled and a copy/pattern flow is open, the line shortens to "New posting purchases are not enabled." (the "You can review any existing saved purchases here." tail and the saved-purchases list are hidden in that state).
- **Drafts** (`PrivatePostingDrafts.tsx:39`): saving a copy that changed elsewhere now errors "This copy changed elsewhere. Your current edits are still visible. Open a fresh copy from Shift History before saving again."

Mobile M83 mirrors all of it, with mobile-native variants: dialog titles "Save as a shift pattern" / "Start a new draft?" / "Rename shift pattern" / "Delete shift pattern?" / "My shift patterns" (`PostingPatterns.tsx:123–125`); per-row buttons "Use pattern" / "Rename" / "Delete" (`:144`); apply confirm "Use “{name}” in a new draft? This replaces the form on screen, not any saved draft or purchase."; delete confirm "Delete “{name}”? Existing drafts and posts will not change."; save explanation "Save job, pay and audience preferences privately. Dates and posting purchases stay out of the pattern."; notice "Shift pattern saved privately." (`:92`); errors "Could not open this pattern. Your current form was kept.", "Check the pattern name, pay and audience before saving." Review block (`PostShiftScreen.tsx:1979, :1989`): heading "Review automatic widening", button "Confirm widening times" → "Widening times confirmed" once approved; header "New draft from {name}" (`:2088`); blank-draft alert "Start a blank draft?" / "This clears the pattern from this form. Saved shifts and drafts will not change." (`:2096`). Visibility step (mobile `PostShiftVisibilityStep.tsx:222–223`): new alert "There is no later audience to widen to from this selection." + "Don't widen" button for a named pattern with no later audience. No "Casual" toggle was added on mobile (the mobile form applies the copied CASUAL type internally).

### 3.2 Dated worker offers — per-date offer rows (W35 / W36)

Pending offers on a recurring template no longer collapse to the template date. A new section renders above the pending-offers list on both public (W35) and community (W36) boards (`DatedWorkerOffers.tsx`, new file; wired in `PublicShiftsPage.tsx` and `CommunityShiftsPage.tsx`):

- Section heading "Offers for specific dates" (`DatedWorkerOffers.tsx:21`, aria-label "Offers for specific dates").
- Per row: pharmacy name, role label, date line formatted "Sat, 6 Dec 2026, 09:00 to 17:00" (en-AU, with " (ends next day)" when the end is before the start), published rate "$X / hour" when visible, buttons "Confirm offer" / "Decline offer" (`:37, :39`).
- Unavailable date fallback: "The offered date or time is unavailable. Refresh Offers before responding." (`:30`).
- Decline dialog: title "Decline this offer?" (`:46`), body "This declines only the offer for {date}." (`:48`), buttons "Cancel" / "Decline offer" (`:51, :56`).
- Stale-identity errors (both pages, e.g. `PublicShiftsPage.tsx:502, :508, :551, :565, :575`): "The offered date, time or rate changed. Refresh Offers and check the new details before confirming.", "The shift terms changed. Reopen this offer and review the updated details.", "This offer is no longer available. Refresh Offers.", "The offered date, time or rate changed. Refresh Offers and check the new details before declining." Confirm/decline now re-check the exact offer identity and visible rate and require the same current terms version before a second confirmation; missing dates and stale date/time/price never trigger writes (defects doc, GM-12-Q10/Q17). Backend: started effective occurrences are rejected before an offer is issued ("The selected shift date has already started.", `assignment.py:145`, `counter_offers.py:150`; "A selected shift date has already started. Review the dates and times.", `assignment.py:409`).

### 3.3 Pay summary in the offer-accept terms dialog (W35 / W36 / M106)

Both terms dialogs gain a "Pay summary" section (web `ShiftEngagementTermsDialog.tsx:162–172`, mobile `:193–203`):

- Heading "Pay summary" (or "Offer #{id} · Pay summary" when several offers are shown).
- "No shift total: this vacancy has no scheduled shift." / "Estimated scheduled base pay (AUD): $X" / "Estimated scheduled base pay is unavailable."
- "GST: Not applicable" / "GST: Not confirmed"
- "Super: {n}% advertised" / "Super: Amount not confirmed"
- Footnote: "Uses the quoted rates and scheduled time less unpaid breaks. It does not calculate GST, super or final pay."

The estimate comes from the new backend `pay_review.py` ("Read-only scheduled pay estimates; not terms, payroll or invoice amounts") via `income_estimate` on the offer preview. **Parity note:** the mobile section renders only when the terms preview is fresh (`isFresh`, `:188`); the web section renders whenever an `incomeEstimate` exists. The compliance doc records this as still Partial (GM17-Q09: "Both `ShiftEngagementTermsDialog.tsx` versions show row rates and a general notice, not approved GST, super and total detail… preacceptance worker pay breakdown incomplete on Web and Expo"). The #283 accept-dialog copy itself is unchanged — no removed lines in either dialog diff (+21/−0 web, +20/−0 mobile).

### 3.4 Shift Centre empty state — person-first copy (W35 / W36 / M106)

Owner-approved wording (Owner Decision Register + design review, `7ce461fb`): the genuine empty board keeps the title "No open shifts right now" and the description changes from "New shifts show here as pharmacies post them." to **"Set your availability and turn on notifications to hear about new shifts."** (web `ShiftsBoard/index.tsx:585`, mobile `:618`). Applies to the genuine empty board only, not to an active filter with zero matches. The four reviewed screenshots (light/dark × 390/1440) were adopted as the new references (`83abfa1a`, `scripts/apply-reviewed-shift-empty-appearance.mjs`).

### 3.5 Copy to new draft from Shift History (W39)

History rows gain a "Copy to new draft" button (`OwnerAssignedShiftBoard.tsx:314`, gated on history mode + `can_copy_for_new_post` + MANAGE_ROSTER for the shift's pharmacy), wired by `HistoryShiftsPage.tsx` to open Post Shift with `?copy_from={id}&copy_pharmacy_id={id}`. Web poster history only — the mobile board is unchanged, and no other page passes the copy props. This is the past-post route of §3.1; it closes GM-23-15 ("Missing general fresh post from prior shift…") to "Both Vite choices locally verified including pay audience and automatic settings; Expo and never-booked discovery open".

### 3.6 Attendance approvals tied to the selected pharmacy (W6 / M106 confirmed view) — leg 2

- W6 (`ManagerAttendanceReviewPage.tsx`, `ae7c5175`): switching pharmacy immediately clears the prior venue's rows and approval/clock dialogs; each request/handler is guarded by the current pharmacy and browser session. Copy: refresh failure "We couldn't refresh attendance for this pharmacy. Try again." (`:219`, was "Failed to load pending attendance reviews."); correction success "Clock time corrected. The original record is unchanged." (`:324`, was "Manual correction appended to audit history."); new session-changed state — title "Your session changed", description "Reload to check attendance approvals.", action "Reload" (`:350–351`). The Pharmacy select is now disabled while approving/rejecting/submitting a correction.
- M106 confirmed view (`WorkerConfirmedShiftsView.tsx`, `3e49b372`): a failed load no longer shows raw transport detail — fixed error state, title "Could not load confirmed shifts", description "Try again to check your confirmed shifts." (`:64–65`); a failed pull-to-refresh keeps the displayed bookings and shows the notice "Could not refresh your confirmed shifts." (`:38`).

### 3.7 Invite-link expiry validation (W27 / M77)

Both clients validate the invite-link "Custom days" field before generating (web `LocumManager.tsx:429` / `StaffManager.tsx:334`, mobile `LocumManager.tsx:411` / `StaffManager.tsx:501`, rendered by `teamUi.tsx`): new helper error **"Enter a whole number of at least 1 day."** Backend echoes it ("expires_in_days must be a whole number of at least 1.") and adds a new overflow error, "The requested invitation expiry is outside the supported calendar range." (`memberships/views.py`). Copy-only, in the "Invite link for favourite locums" / "Invite link for staff" dialogs.

### 3.8 Withdrawal notices list only affected dates (M9-adjacent)

`post_lifecycle_alerts.py` (`3959f786`): a slot-application withdrawal notice now lists only that slot's dates instead of all advertised dates. The notice wording template is unchanged ("Shift post #{ref}{dates} was withdrawn before confirmation. …") — only which dates are listed changes. No Figma wording change; recorded so the M9 fixer briefs don't re-verify the old multi-date body.

### 3.9 Legacy invoice PDF heading — no app-screen change

`invoice_pdf.html:43`: the PDF title is now "Tax Invoice" when the issuer is GST-registered, else "Invoice" (was always "Tax Invoice"). This is the server-rendered PDF document, not an in-app screen — no Figma frame renders it, so no screen changes. Flagged here only so the M110/W32 fixer briefs don't treat a "Tax Invoice" frame as wrong: a non-registered issuer's PDF now says "Invoice". (Defects doc GM17-Q18: "The heading now follows the persisted issued-document flag, as the modern renderer does.")

### 3.10 No visible change — recorded so they are not re-checked

- `FinanceWorkspace.tsx` (+1/−1): only `testID="invoice-create-toolbar"` on the create-invoice button. M110's visible UI is unchanged.
- `frontend_mobile/package.json` (+10/−4, leg 2): dependency overrides only (node-forge 1.4.3 → 1.4.4, minimatch bumps, terser/faye-websocket/ws pins); the `"build": "expo export --platform web"` script from #284 is untouched. The `node-forge+1.4.3.patch` file is deleted because the bump supersedes it.
- Leg-2 OTP/push work (`api_otp.py`, `settings.py`, `device_sessions.py`, `notifications/views.py`): test-fixture gating and session-bound push registration only. M7's UI is unchanged; push registration has no screen.
- No `landing_next` (public) file changes at all in this range — P01–P49 are untouched except through the shared board copy in §3.4 (which lives in the dashboard ShiftsBoard, not the public tree).

## 4. Per-screen impact table

Screen ↔ source mapping was verified against `manifest-dashboard-mobile.md` (W/M numbers + host files) and live at the tip: host files were fetched at `ae7c5175` and grepped for the changed components (`PostShiftPage` renders `PostShiftForm`; `PublicShiftsPage`/`CommunityShiftsPage` render `DatedWorkerOffers`; `HistoryShiftsPage` passes `canCopyShift`/`onCopyShift` to `OwnerAssignedShiftBoard`; `ManagerAttendanceReviewPage` is W6; `LocumManager`/`StaffManager` live under W27/M77 pharmacy detail).

| Screen | Source file(s) | Change | Classification |
|---|---|---|---|
| **W35** — Shift Centre — public | `ShiftsBoard/index.tsx:585`, `DatedWorkerOffers.tsx:20–56`, `ShiftEngagementTermsDialog.tsx:162–172`, `PublicShiftsPage.tsx:502–575` | "Offers for specific dates" section + decline dialog; "Pay summary" section in terms dialog; empty-state description "Set your availability and turn on notifications to hear about new shifts."; stale-offer / started-date error copy (§3.2, §3.3, §3.4) | **Layout change (small-medium)** — new section + dialog section + copy |
| **W36** — Shift Centre — community | Same files as W35 (`CommunityShiftsPage.tsx:493–566`) | Same as W35 | **Layout change (small-medium)** — new section + dialog section + copy |
| **W30** — Post Shift | `PostShiftForm.tsx:930, :1078, :1087, :1130–1141`, `PostingPatterns.tsx:103–143`, `PostShiftPage.tsx:46–47`, `PostShiftDetailsStep.tsx:124–125`, `PostShiftVisibilityStep.tsx:176`, `PostingPurchasePanel.tsx`, `PrivatePostingDrafts.tsx:39` | Named patterns section + dialog; copy/pattern seed alerts + "Automatic widening" review block + checkbox; "Casual" toggle; "Calculated during Review"; disabled-purchases line; draft 409 error (§3.1) | **Layout change (small-medium)** — new section/dialog + review block + copy |
| **M83** — Owner post-shift | `PostShiftScreen.tsx:1979, :1989, :2088, :2096`, `PostingPatterns.tsx:116–156`, `PostShiftVisibilityStep.tsx:222–223`, `PostingPurchasePanel.tsx` | Same feature as W30, mobile variants: "Review automatic widening" + "Confirm widening times" button, "New draft from {name}", "Start a blank draft?" alert, "There is no later audience…" alert + "Don't widen" (§3.1) | **Layout change (small-medium)** — new section/dialog + review block + copy |
| **W39** — History shifts (poster) | `OwnerAssignedShiftBoard.tsx:314`, `HistoryShiftsPage.tsx` | NEW "Copy to new draft" button on history rows (§3.5) | **Layout change (small)** — new button |
| **W6** — Attendance reviews (manager) | `ManagerAttendanceReviewPage.tsx:219, :324, :350–351` | "We couldn't refresh attendance for this pharmacy. Try again."; "Clock time corrected. The original record is unchanged."; new "Your session changed" / "Reload to check attendance approvals." state; pharmacy select disabled during writes (§3.6) | Copy-only (error/success copy + one new state) |
| **W27** — Owner pharmacies | `LocumManager.tsx:429`, `StaffManager.tsx:334`, `teamUi.tsx` | Invite-link "Custom days" error "Enter a whole number of at least 1 day." (§3.7) | Copy-only (error state) |
| **M77** — Owner pharmacies | `LocumManager.tsx:411`, `StaffManager.tsx:501` (mobile) | Same expiry error as W27 (§3.7) | Copy-only (error state) |
| **M106** — Shifts board | `ShiftsBoard/index.tsx:618`, `ShiftEngagementTermsDialog.tsx:193–203`, `WorkerConfirmedShiftsView.tsx:38, :64–65` | Empty-state description (same as W35/W36); "Pay summary" section in terms dialog (fresh-terms only); confirmed-view error copy "Try again to check your confirmed shifts." / "Could not refresh your confirmed shifts." (§3.3, §3.4, §3.6) | **Layout change (small)** — dialog section + copy |
| **M9** — Notifications | `post_lifecycle_alerts.py` | Withdrawal notice now lists only the affected dates; wording template unchanged (§3.8) | Copy-adjacent only — no wording change |

**The 7 #283 screens, re-checked explicitly:**

| Screen | Changes again in this range? |
|---|---|
| W5 — My attendance | **No.** `WorkerAttendancePage.tsx` is not in the PR's changed-file list at all. |
| W14 — Manager leave | **No.** `ManagerLeavePage.tsx` is not in the PR's changed-file list at all. |
| W35 — Shift Centre — public | **Yes — layout small-medium + copy** (§3.2, §3.3, §3.4). |
| W36 — Shift Centre — community | **Yes — same as W35.** |
| M30 — Leave requests | **No.** `leave-requests.tsx` is not in the PR's changed-file list at all. |
| M106 — Shifts board | **Yes — layout small (dialog section) + copy** (§3.3, §3.4, §3.6). Its own file `ShiftsScreen.tsx` is unchanged; the changes come via the shared board, the terms dialog and the confirmed view. The M106 accept-dialog copy from #283 is unchanged (no removed lines in either dialog diff). |
| M110 — Invoices | **No visible change.** `FinanceInvoiceEditor.tsx` is out of range; the only invoice-surface file in range, `FinanceWorkspace.tsx`, gains a `testID` only. (The PDF heading change in §3.9 is not an app screen.) |

**Screens explicitly NOT affected:** P01–P49 (no public-tree file changes); W1–W5, W7–W26, W28, W29, W31–W34, W37, W38, W40–W62 (except W6/W27/W30/W35/W36/W39) — in particular **W16/M15 My Hours** (files byte-identical at both heads), **W29/M36 republish review**, **W12/M28 timesheets**, **M14 roster notice**, **W55/M12 personal calendar**, **W13/W17/M16/M29 leave balances**, **W7/M24 cancellations**, **W28/M78 chain**; M1–M76, M78–M82, M84–M105, M107–M115 (except M77/M83/M106) — in particular **M9's inbox structure** (only the withdrawal-date listing changes), **M2/M7 login/verify** (OTP change is test-gating only), **M110** (above), **M109 Hub**, **M47 My listings**, **M97 availability**, **M12 personal calendar**. **W38 Confirmed shifts (poster)** is not affected: the "Copy to new draft" button is gated on history mode and only `HistoryShiftsPage` passes the copy props.

**New screens / routes:** none. **Removed screens:** none. **TO BUILD:** nothing new — every affected screen already has a Figma frame at `f74eaa08`.

## 5. Contradictions + P10 + fees — no contradiction or P10 moves; fees traced, not changed

Checked the full range diff (157 files) plus the disposition-index and compliance-doc diffs against every flagged item. **None of the 6 v2-trace contradictions moves, and P10 is untouched.** The index changed 64 rows in total (430 rows; all "Not yet verified" → Implemented/Partial/etc.), but the flagged rows are byte-identical at both heads:

| Item | This range's effect |
|---|---|
| **GM-16-W02** — seats on mobile (decided website-only) | No movement. Row still "Not yet verified". No seats/subscription file touched (GM-16 neighbours Q01/Q04/Q09/Q10/Q14–Q17 did move to Implemented/Partial, but W02 itself did not). Stands. |
| **GM-06-Q07** — approved-leave clash blocks roster publish | No movement. Row still "Implemented locally: exact KEEP approved leave warning and scope on week and single republish; installed acceptance outstanding" — the narrowed disposition from `delta-f74eaa08.md`. No roster file touched. Eslam's ruling on the narrowed rule is still owed. |
| **GM-08-Q11** — strict timesheet completion, no set-as-rostered | No movement. Row still "Implemented: source or existing assertions traced; rendered or physical acceptance outstanding". No timesheet file touched. Stands. |
| **GM-10-OD-10** — phone drafts shipped despite deferral | No movement. Row still "Not yet verified". The Post Shift draft work in this range is private-draft *saving* inside the wizard (`PrivatePostingDrafts.tsx` 409 handling, copy-aware recovery); the PR body states "Direct private draft saving in Expo named mode remains open." Stands. |
| **GM-11-Q02** — open offer doesn't pause auto-escalation | No movement. Row still "Implemented: source and existing assertions traced; acceptance outstanding". No escalation file touched. Stands. |
| **P10** — restriction ladder (14/28/56 days + permanent) doesn't exist | No movement. Row still "Not yet verified". No restriction code added. **Still blocked on Eslam's ruling.** |
| **Fee decisions** ("reconcile fee decisions", `4d5fb7a0`) | **Traced, not changed.** The compliance doc adds a "Fee, trial and subscription answers at exact `7ce461f`" section and the billing code is refactored (`complete_cancelled_payment` moved to `cancellation_payment_binding.py` unchanged; `record_cancellation_reversal` takes the bundle recorder as a parameter). No fee amount, fee rule or fee string changes: posting fees stay day-based A$30 / A$50 / A$20 per additional date (GM16-Q01); worker cancellation bands stay 72h 0%, 48h 5%, 24h 10%, <24h 15%, at/after start 20% on agreed worker pay (GM15-04, "Owner FEES supersedes the older bands"); the A$50 → A$30 → A$20 bundle refund stays default-off. **No fee screen changes:** `PostingPurchasePanel` only shortens the disabled-purchases line; `OwnerBillingPage.tsx` and `roles/owner/subscription-seats.tsx` are untouched. The only money-adjacent screen change is the Pay summary (§3.3), which is a worker pay *estimate*, explicitly "not terms, payroll or invoice amounts". |

Other disposition-index movement in this range (not contradictions, recorded for the trace): GM-23-15 (fresh post from prior shift) → "Both Vite choices locally verified including pay audience and automatic settings; Expo and never-booked discovery open" (the §3.1/§3.5 feature); GM-17-Q09 → "Partial; preacceptance worker pay breakdown incomplete on Web and Expo" (the §3.3 Pay summary); GM-17-Q18 → "Legacy issuer heading corrected and authenticated PDF tested…" (§3.9); GM-12-Q10/Q17 → dated-offer guards and scoped withdrawal dates (§3.2/§3.8); GM-05-OD-03 → "Superseded by explicit owner yes: scoped roster managers may approve missing clock-out and unbooked locum hours without Manage Staff" (Owner Decision Register, 2 Dec — a recorded owner decision, not a contradiction); GM-01 rows (OTP/session handling) → Implemented/Partial; GM-07-W02 → "Implemented: authorized non-terms edits distinct from own-booking cancellation; role switch still to verify".

## 6. Tokens / library / screen count

- **Tokens/library/variables:** none. No token, theme, `brandIdentity`, colour, type-scale or component-set file is in the 157 (the only "token" hit is a backend device-token migration). The violet scale and 47-component library are untouched.
- **Screen count:** unchanged at **226 (49 public + 62 web + 115 mobile)**. No new routes (the new `urls.py` entries are API endpoints only), no new screens, none removed. The new files are components/utilities rendered inside existing screens.
- **Corrections to `delta-f74eaa08.md` (checked, nothing now wrong):** the two appended corrections stand — the W55 web conflict copy ("…Review the affected work with the other party.", `PersonalCalendarBusyPanel.tsx:55`) and the duplicate-schedule error path (`backend/talent/serializers/availability.py:123`) are both untouched in this range (both files out of range), so the corrections remain correct. The M19 link-subtitle mismatch flag also stands (`features/parity/attendance.tsx` out of range). The only statement overtaken by events is that delta's forward-looking "0 of the 7 #283 screens change again", which was true for its own range and is now superseded by §4 (W35/W36/M106 change again here) — that is a new change, not an error in the old delta. Nothing else in `delta-f74eaa08.md` is contradicted by the new head.

## 7. Verdict — how much Figma work the tip update is

**Medium: a focused pass over 9 framed screens + 1 adjacent note — bigger than the f74eaa08 delta (10 surfaces, mostly copy), driven by one new feature (named patterns + copy-from-history) on Post Shift.**

- **9 framed screens touched, 3 of them copy-only:** W6, W27, M77 — attendance-approval copy, invite-link expiry error. (M9 is adjacent only: no wording change.)
- **6 small-medium layout changes:** W30/M83 (named-patterns section + dialog, copy/pattern seed alerts, "Automatic widening" review block + checkbox, "Casual" toggle on web, "Don't widen" on mobile), W35/W36 (new "Offers for specific dates" section + decline dialog, "Pay summary" section in the terms dialog), W39 (new "Copy to new draft" button), M106 ("Pay summary" section in the terms dialog).
- **3 of the 7 #283 screens change again** (W35, W36, M106); W5, W14, M30 are untouched, M110 has no visible change.
- **0 public screens, 0 new routes, 0 token/library changes.**
- **No contradiction or P10 movement** — the 6 flagged contradictions and the P10 block carry over unchanged into the `ae7c5175` build; the fee reconciliation is a trace + refactor with no fee-screen change.

Suggested application order when the Figma update runs: (1) W30/M83 Post Shift — patterns section + dialog (web + mobile variants), copy/pattern seed alerts, "Automatic widening" review block + checkbox, "Casual" toggle (web), "Don't widen" (mobile), "Calculated during Review", disabled-purchases line; (2) W35/W36/M106 — "Offers for specific dates" section + decline dialog, "Pay summary" section in the terms dialog (note the mobile fresh-only gating), empty-state description; (3) W39 — "Copy to new draft" button; (4) copy edits on W6 (refresh/correction/session copy), W27/M77 (expiry error), M106 confirmed view (error copy); (5) note the §3.9 PDF heading for the invoice briefs (no frame change); (6) re-verify counts (still 226: 49 + 62 + 115) and update `state-wave3.json` / `locked-head.json` to head `ae7c5175` once applied. Work files for this delta (attribution, per-file diffs, both-heads contents) are kept at `full-pass/.delta-scratch/` for the tip builder.
