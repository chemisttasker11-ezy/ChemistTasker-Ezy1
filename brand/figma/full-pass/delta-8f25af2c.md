# Branch-tip move → Figma impact delta (ae7c5175 → 8f25af2c)

- **From:** `ae7c51753e19c6a54a7ac633fa17ea669a24bc44` (2026-12-02 06:41:40 UTC, "Keep attendance approvals tied to the selected pharmacy" — the head `delta-ae7c5175.md` was computed against).
- **To:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6` (2026-12-02 07:58:43 UTC, "Tell kiosk email recipients how to report an unexpected pairing code" — last deployment 18:34 from this commit).
- **Computed:** 2026-12-02, read-only via GitHub reviewed read tools (`list_commits`, `pull_request_read` get/get_files, `get_file_contents`, `search_code` — no merge, no deploy, no Figma edit, no code change).
- **Scope note:** PR #283's body still says "Do not merge or deploy from this pull request" (QA checks only) and still names its verified head as `8c8836ac` (stale body text — the live head is `8f25af2c`). This delta covers the Figma build only, exactly like `delta-ae7c5175.md` did, and covers the WHOLE range `ae7c5175 → 8f25af2c` so a tip builder needs only this one report plus `delta-ae7c5175.md` (the f74eaa08 → ae7c5175 leg).

## 1. Commit structure — the range is 4 linear commits, no merges, and the tip is verified

The range `ae7c5175..8f25af2c` is **exactly 4 commits on one line**, verified from the ancestry order returned by `list_commits` on `8f25af2c` (perPage 30): `8f25af2c → d9eac533 → 429605c4 → 11fbf38e → ae7c5175 → 3ee61d85 → …`. So **`ae7c5175` is an ancestor of `8f25af2c`** and the merge-base is `ae7c5175` itself. PR #283's commit count went 32 → 36, exactly the 4 commits below — consistent with a linear range, no merge commit inside it. (Merge-parent verification caveat, as before: `get_commit`/`compare_commits` are not in the reviewed read-only set, so parents were not read directly; the evidence is the ancestry order, the +4 commit count, and that none of the 4 messages is a merge message.) PR #283's live head at check time is `8f25af2c1da8235ac077b53dbc6b11c5419272f6` (383 files, 36 commits vs base `59685a8d`), so **the tip has not moved past `8f25af2c`**. (If the branch moves again, this delta must be recomputed from the new tip.)

| Commit | Message (full) | Date (UTC) |
|---|---|---|
| `11fbf38edd364d32435c96f0c32d00a97a7ac712` | Finish Expo public discovery and role eligibility controls | 2026-12-02 07:07:47 |
| `429605c4360b0ad2eeb95898b78ea5c7f0922a55` | Respect confirmed agreement and approved kiosk delivery boundaries — "Deliver formal agreements at confirmation, retain the approved manager screen and email pairing experience, and gate generic kiosk alerts on mail acceptance. Preserve scoped browser checks, decision tracing, and objective CI evidence." | 2026-12-02 07:30:32 |
| `d9eac533b5625cb4b8e2af6c5b1f7522cbb58a51` | Match start-date availability to overnight public shifts — "Keep existing date exclusions and roster rules, explain how alerts apply in both clients, and record exact verified PostgreSQL results." | 2026-12-02 07:35:52 |
| `8f25af2c1da8235ac077b53dbc6b11c5419272f6` | Tell kiosk email recipients how to report an unexpected pairing code | 2026-12-02 07:58:43 |

**Method note — `compare_commits` is not available.** As in the previous deltas, the range diff was computed the hard way, in two stages: (1) per-file attribution of all 383 files in PR #283 (get_files, 4 pages) via `list_commits --path <file> --sha 8f25af2c` (perPage 5), gating on `"ok":true`; (2) a **byte-level content diff** (`get_file_contents` at both SHAs) for every one of the 44 in-range files. Completed cleanly: **383/383 attributed, 44 in range, 339 out of range, 0 failures, 0 rate limits** (no HTTP 429 was hit at any point). Work files (attribution, per-file diffs, both-heads contents) are kept at `full-pass/.delta-scratch-8f25af2c/`. Caveat, as before: a file changed in the range and then reverted to its exact `ae7c5175` content would be invisible to this method; nothing in the 4 commit messages suggests such a revert.

## 2. Changed files — 44 total in the range (+1135/−180 text, 0 binary)

| Area | Files | Figma-relevant? |
|---|---|---|
| `backend/` source (non-test) | 4: `attendance/credentials.py`, `attendance/kiosk_api.py`, `shifts/agreement_delivery.py`, `talent/availability_rules.py` | Yes, via UI copy/states — §4 (kiosk email + push bodies, agreement-delivery gating, overnight matching) |
| `backend/` tests | 7 | No (tests only) |
| `docs/` (4 Phase 3 docs + `RUNTIME_CYCLE_LEDGER_20261029.json`) | 5 | No — but the disposition index, compliance doc and Owner Decision Register are the evidence for §5 (28 rows move; **no contradiction or P10 moves**) |
| `frontend_mobile/` source | 13 (incl. 1 new: `publicApplicationEligibility.ts`) | **Yes — §4 (M106 only)** |
| `frontend_mobile/` tests/scripts | 6 (incl. 1 new: `public-shift-eligibility.test.cjs`) | No (tests/scripts; the CI workflow adds the new eligibility test to its run list) |
| `frontend_web/` source | 3: `KioskPage.tsx`, `KioskActivationView.tsx`, `SetAvailabilityPage.tsx` | **Yes — §4 (W20, W55)** |
| `frontend_web/` e2e specs + tests | 3 | No (tests only — but see the §3.6 smoke-test note) |
| `shared-core/` source | 1: `shifts/api.ts` | Yes, plumbing only — §4 (`getPublicJobBoard` viewer-eligibility flag) |
| `shared-core/` tests | 1: `shifts/discovery.test.ts` | No |
| `.github/workflows/` | 1: `shared_core_consolidation_ci.yml` | No (CI — adds the new eligibility test to the run list) |
| **Total** | **44** | **17 source files touch screens** |

Per-commit file counts (docs + 2 backend files are shared across commits, so the parts sum to more than 44): `11fbf38e` 25 files, `429605c4` 18 files, `d9eac533` 7 files, `8f25af2c` 2 files. New files in range: 2 (`frontend_mobile/roles/shared/shifts/publicApplicationEligibility.ts`, 7 lines; `frontend_mobile/scripts/public-shift-eligibility.test.cjs`, 188 lines). Deleted files: 0. Binary files: 0.

### Frontend + shared-core source files changed (17)

| File | Commit | What changed |
|---|---|---|
| `frontend_mobile/roles/shared/shifts/ShiftsScreen.tsx` | `11fbf38e` | NEW explorer-only link card "Browse all public shifts" (§3.1) |
| `frontend_mobile/roles/shared/shifts/PublicShiftsView.tsx` | `11fbf38e` | Role-eligibility gating on apply / counter-offer (§3.1) |
| `frontend_mobile/roles/shared/shifts/AnonymousShiftBoardScreen.tsx` | `11fbf38e` | Explorer eligibility hints + "Refresh shifts" button in the sheet (§3.1) |
| `frontend_mobile/roles/shared/shifts/SharedShiftLandingScreen.tsx` | `11fbf38e` | Eligibility notice replaces the action body when ineligible (§3.1) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/components/ShiftList.tsx` | `11fbf38e` | New ineligibility note line on board cards; Apply disabled, counter-offer hidden when blocked (§3.1) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/components/ShiftList.model.ts` | `11fbf38e` | `applicationUnavailableReason` prop type only |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/hooks/useCounterOffers.ts` | `11fbf38e` | Counter-offer blocked + error shows the role reason (§3.1) |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/index.tsx` | `11fbf38e` | Prop plumbing only (+3/−0) — **no visible change** |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/types.ts` | `11fbf38e` | `applicationUnavailableReason` prop type only |
| `frontend_mobile/roles/pharmacist/shifts/[id].tsx` | `11fbf38e` | Role-eligibility gating on the pharmacist shift-detail apply/counter-offer (§3.1) |
| `frontend_mobile/roles/shared/shifts/publicApplicationEligibility.ts` | `11fbf38e` | **New file (7 lines).** The two role-reason strings (§3.1) |
| `frontend_mobile/roles/shared/shifts/publicShiftRoute.ts` | `11fbf38e` | `allowWorkerHandoff` gate — plumbing, no visible string |
| `frontend_mobile/roles/shared/availability/SetAvailabilityScreen.tsx` | `d9eac533` | Notify-toggle description copy change (§3.2) |
| `frontend_web/src/pages/attendance/KioskPage.tsx` | `429605c4` | Pairing-code request: new error + email-delivery feedback copy (§3.3) |
| `frontend_web/src/pages/attendance/KioskActivationView.tsx` | `429605c4` | Kiosk activation copy: heading, step 2, button, back link; Alert severity success → info/warning (§3.3) |
| `frontend_web/src/pages/dashboard/sidebar/SetAvailabilityPage.tsx` | `d9eac533` | Same notify-toggle description copy change as mobile (§3.2) |
| `shared-core/src/domains/shifts/api.ts` | `11fbf38e` | `getPublicJobBoard` gains a `viewerEligibility` option (auth is now sent when true) — plumbing |

### Backend source files changed (4, grouped — no Figma screen of their own)

- **Kiosk pairing email (`429605c4` + `8f25af2c`):** `backend/attendance/credentials.py` (+64/−26) — new `issue_kiosk_pairing_code` emails the issuer the code (subject "ChemistTasker kiosk terminal pairing code", §3.4) and reports mail acceptance; `_send_kiosk_credential_email` refuses console/dummy/file backends before touching a code. Push/in-app bodies change: pairing "A kiosk pairing code is ready." → "Check your email for your kiosk pairing code." (`:413`); PIN setup "Your PIN code is ready." → "Check your email for your kiosk PIN verification code." (`:990`). `backend/attendance/kiosk_api.py` (+6/−4) — the pairing-request response now returns `"email_delivery": "ACCEPTED" | "FAILED"` and message "Check your registered email for the pairing code." / "The code was created, but the email could not be sent."
- **Agreement delivery (`429605c4`):** `backend/shifts/agreement_delivery.py` (+16/−5) — formal agreement email now waits for an actual confirmed booking with its exact still-booked assignment and terms version; a pre-confirmation terms version displaced by revised dates stays in history and is never mailed as the booking. No user strings; feeds the M106/W35/W36 accept flow invisibly.
- **Overnight availability matching (`d9eac533`):** `backend/talent/availability_rules.py` (+4/−1) — matching is anchored to the advertised start date; a strictly earlier end clock is treated as next-day ("With a strictly earlier end clock, that end is tomorrow and follows every start today"). No user strings; feeds §3.2.

### Files in the PR but NOT in this range (339 — unchanged since ae7c5175)

The whole `delta-ae7c5175.md` frontend set (Post Shift named-patterns/copy files, `DatedWorkerOffers.tsx`, both `ShiftEngagementTermsDialog.tsx` files, `ManagerAttendanceReviewPage.tsx`, `LocumManager`/`StaffManager`/`teamUi`, `WorkerConfirmedShiftsView.tsx`, `HistoryShiftsPage.tsx`, `OwnerAssignedShiftBoard.tsx`), the `frontend_web/landing_next` public tree (no public file changes at all in this range), `KioskNoticeCode.tsx` (not in the PR's changed-file list at all — W21/W22 untouched), `TimesheetsPage.tsx` / `timesheetDisplay.ts` (not in the PR list at all — see §3.6), and all remaining tests/scripts. In particular **W30/M83, W35/W36 (web), W39, W6, W27/M77 files are byte-identical at both heads** — see §4.

## 3. What the changes do (product behaviour)

### 3.1 Expo public discovery + role eligibility controls (M106) — the feature of this range

Owner-decision context (compliance doc, new "Explorer and Hub decisions at exact `5ebabe3`" section): GM-24-Q21 was "Partial at this revision" because "Expo `publicShiftRoute.ts:181–185` normalizes the flag, but `PublicShiftsView.tsx:287–327` does not use it at application entry or dispatch." This range closes that gap: "Keep viewing open and add an eligibility explanation and client action guard while preserving backend authority." The new follow-up section records: "Expo's Explorer shifts tab still shows its qualified board. A separate **Browse all public shifts** link opens the same public-only catalogue used by anonymous discovery. Only a signed-in Explorer opts into its existing viewer projection. An explicit yes opens the existing eligible detail; a no explains the New to Pharmacy rule while preserving viewing; an unknown result stays view-only and offers Refresh."

New visible UI, all mobile M106 (verbatim, line numbers at `8f25af2c`):

- **Explorer link card on the board** (`ShiftsScreen.tsx:92–107`, explorer persona only; reuses the existing `rosterLink`/`rosterTitle`/`rosterDetail` styles of the "My roster" card at `:115–120`): title "Browse all public shifts" (`:102`, accessibilityLabel `:98`), detail "See other roles. You can apply for New to Pharmacy shifts." (`:103`). Taps through to the existing route `/shifts/public-board` (`frontend_mobile/app/shifts/public-board.tsx` — pre-existing, unchanged vs base, not in the PR list; it renders the anonymous public catalogue). **No new screen, no new route.**
- **Role-eligibility reason strings** (new file `publicApplicationEligibility.ts:3–4`): "You can view this shift, but your account isn't eligible for this role." (`PUBLIC_APPLICATION_ROLE_REASON`) and "You can review the offer, but your account can't send a new counter offer for this role." (`PUBLIC_COUNTER_OFFER_ROLE_REASON`). `publicApplicationRoleReason(shift)` returns the first string exactly when `shift.canApply === false`, else `undefined`.
- **Board cards** (`ShiftList.tsx:284`): when a shift is role-ineligible, a note line renders under the card — `{applicationBlocked ? <Text style={styles.note}>{applicationBlocked}</Text> : null}` — Apply is disabled (`:157`, except in Offers/Confirm mode), slot selection is disabled, and the counter-offer button is hidden (`:163`). In Offers mode the counter-offer path shows the counter-offer reason instead (`useCounterOffers.ts`, `setCounterOfferError(reason)`).
- **Public view** (`PublicShiftsView.tsx:305–309, :364–371`): apply-all / apply-slot / apply-slots and counter-offer submission first call `requireApplicationRole`, which shows the reason via `showError` and throws; eligibility is remembered across pages for already-open counter offers (`ineligibleShiftIds` / `ineligibleOfferShiftIds` refs).
- **Pharmacist shift detail** (`roles/pharmacist/shifts/[id].tsx:242–251, :513`): same guard on apply and counter-offer; no new strings of its own.
- **Anonymous board sheet** (`AnonymousShiftBoardScreen.tsx`): for a signed-in Explorer, the sheet shows "You can apply for shifts marked New to Pharmacy." (`:47`, card footer `:206`) when `canApply === false`, or "Refresh the board to check if you can apply." (`:48`) when eligibility is unknown; the sheet title becomes "View shift" instead of "Shared opportunity" / "Apply for this shift" (`:290`), and the unknown case adds an outlined "Refresh shifts" button (`:294–295`). The board itself is now account/session-scoped (remounts on session generation / user / role change) — invisible.
- **Shared shift landing** (`SharedShiftLandingScreen.tsx:170–171, :206`): when the viewer is signed in and the shift is a public (`PLATFORM`) shift they cannot apply for, the action body is replaced by the role reason; otherwise the existing copy is unchanged ("You can review this shared opportunity. Applications require an eligible worker account." / signed-out "Sign in or create a ChemistTasker account to apply, submit counter-offers, and access verified roster details."). Read-only public handoff is blocked for worker personas (`publicShiftRoute.ts`, `allowWorkerHandoff`) — invisible.

### 3.2 Set Availability notify copy (W55 / M97) — copy-only

Both Set Availability forms change the matching-alerts toggle description, web `SetAvailabilityPage.tsx:454` and mobile `SetAvailabilityScreen.tsx:1084`, from "By checking this box, you will get an instant notification when a public shift matches any availability dates and times you add." to **"Turn this on before you save a time slot to hear about matching public shifts."** The compliance doc's "Availability copy and agreement privacy follow-up" confirms: "Both Set Availability forms now explain that the person can turn on matching alerts before saving a time slot. The setting, existing navigation and dispatch rules are unchanged." Backend: the overnight rule in §2 (`availability_rules.py`) fixes a missed alert for a permitted public 22:00–06:00 posting against saved 19:00–23:00 availability, anchored to the shift's start date. No layout change on either screen.

### 3.3 Kiosk pairing-code request flow (W20) — copy-only

Owner decision (Owner Decision Register, new entry, `429605c4`): GM26-Q44 — asked whether an authorized manager can also see the kiosk pairing code on the separate setup screen, or receive it by email only, the owner answered **both**. "New notices carry neither the code nor a retrieval link. Email is addressed to the authorized issuer's registered account, not a destination supplied to the request. If email is unavailable, do not claim it was sent; the existing approved manual setup remains available."

W20 (`KioskPage.tsx` + `KioskActivationView.tsx`) changes, verbatim at `8f25af2c`:

- Missing Pharmacy ID error: "Please enter your Pharmacy ID to dispatch the code to the owner's mobile app." → **"Enter your Pharmacy ID to request a pairing code."** (`KioskPage.tsx:398`).
- The old success line "Pairing code notification sent to owner's mobile device!" is gone. The feedback Alert is now severity-aware (info/warning, `KioskActivationView.tsx:122–125`, was always success) with six outcomes (`KioskPage.tsx:411–423`):
  - Email failed + code shown: "We couldn't send the email. You can still use the pairing code shown here." (warning)
  - Email failed + no code: "We couldn't send the email. Request a new pairing code." (warning)
  - Email accepted + code shown: "Check your registered email for the pairing code, or use the code shown here." (info)
  - Email accepted + no code: "Check your registered email for the pairing code." (info)
  - No delivery status + code shown: "Your pairing code is ready. Use the code shown here." (info)
  - No delivery status + no code: "Check the signed-in dashboard or mobile app for the pairing code." (info)
- "How to receive the pairing code:" → **"How to get your pairing code:"** (`KioskActivationView.tsx:224`); step 2 "Generate the 6-digit pairing code for this pharmacy." → **"Request a code for this pharmacy and check your registered email."** (`:230`); button "Send Code Notification to Owner Phone" → **"Request pairing code"** (`:273`); back link "← Switch back to 6-Digit Mobile Pairing Code" → **"Back to pairing code"** (`:338`).
- No layout change: same Alert, same button, same three steps. W21/W22 (kiosk-link / attendance PIN, `KioskNoticeCode.tsx`) are untouched.

### 3.4 Kiosk email + notification bodies — email and M9-adjacent copy

The `8f25af2c` commit's copy lives in the email itself (`backend/attendance/credentials.py:398–402`): subject "ChemistTasker kiosk terminal pairing code", body "Your single-use pairing code for {pharmacy.name} is {code}." / "It expires in {n} minutes. Enter it on the terminal you are connecting." / **"If you didn't request this code, report it to ChemistTasker Support. Do not share the code."** Email is not a Figma screen; recorded so the W20 briefs use the matching wording. The two changed in-app/push notification bodies ("Check your email for your kiosk pairing code.", `:413`; "Check your email for your kiosk PIN verification code.", `:990`) surface as notification rows — M9-adjacent copy only, no inbox layout change.

### 3.5 No visible change — recorded so they are not re-checked

- `ShiftsBoard/index.tsx` (mobile, +3/−0): `applicationUnavailableReason` prop plumbing only. The §3.4-of-`delta-ae7c5175` empty-state copy is byte-identical at `8f25af2c` (`:620`, "Set your availability and turn on notifications to hear about new shifts.").
- `shared-core/src/domains/shifts/api.ts` (+3/−3): `getPublicJobBoard` viewer-eligibility flag only.
- `agreement_delivery.py`: agreement-email timing only; no screen copy.
- CI workflow (+1/−1): adds `public-shift-eligibility.test.cjs` to the test run list.
- The new test files assert only the §3.1 strings (verified by grep — no additional UI copy in them).
- No `landing_next` (public) file changes at all in this range — P01–P49 are untouched.

### 3.6 Smoke-test string fix — test-only, no Figma impact

`frontend_web/e2e/frontend-smoke.spec.mjs` (+1/−3, `429605c4`) changes an attendance-approval assertion from "Successfully approved shift for Smoke Pharmacist" to "Approved hours for Smoke Pharmacist." The master register explains the test "expected the superseded success sentence; the test now checks the exact new wording without removing endpoint, reason or pharmacy assertions." **No source file carrying that string changed in this range** — `TimesheetsPage.tsx` and `timesheetDisplay.ts` are not in the PR's changed-file list at all, and `ManagerAttendanceReviewPage.tsx` is byte-identical at both heads (newest commit `ae7c5175`). This is a stale-test correction only; W12/M28 and W6 frames need no change from it. (The posting-purchases spec change in the same commit is test-timing only — it waits for the failed POST; the asserted strings "An earlier request needs verification" / "Your posting purchase is saved" are unchanged.)

## 4. Per-screen impact table

| Screen | Source file(s) | Change | Classification |
|---|---|---|---|
| **M106** — Shifts board (all views incl. public, anonymous, shared landing, pharmacist detail) | `ShiftsScreen.tsx:92–107`, `PublicShiftsView.tsx:305–371`, `AnonymousShiftBoardScreen.tsx:47–48, :192–193, :206, :290–295`, `SharedShiftLandingScreen.tsx:170–171, :206`, `ShiftList.tsx:157, :163, :284`, `[id].tsx:242–251`, `publicApplicationEligibility.ts:3–4` | NEW explorer-only "Browse all public shifts" link card; role-ineligibility note line on board cards + Apply disabled + counter-offer hidden; role-reason strings shown on apply/counter-offer attempts, in the anonymous sheet, and on the shared landing (§3.1) | **Layout change (small)** — new card + new note line + sheet button + copy |
| **W55** — Set availability | `SetAvailabilityPage.tsx:454` | Notify description → "Turn this on before you save a time slot to hear about matching public shifts." (§3.2) | Copy-only |
| **M97** — Worker availability | `SetAvailabilityScreen.tsx:1084` | Same description change as W55 (§3.2) | Copy-only |
| **W20** — Kiosk | `KioskPage.tsx:398, :411–423`, `KioskActivationView.tsx:224, :230, :273, :338` | Pairing-code request copy overhaul: error, six email-delivery feedback lines, heading, step 2, button, back link; Alert severity success → info/warning (§3.3) | Copy-only |
| **M9** — Notifications (adjacent only) | `credentials.py:413, :990` | Push/in-app bodies → "Check your email for your kiosk pairing code." / "Check your email for your kiosk PIN verification code." (§3.4) | Copy-adjacent only — no inbox change |

**The 9 tip-3 screens (from `delta-ae7c5175.md`), re-checked explicitly — only M106 changes again:**

| Screen | Changes again in this range? |
|---|---|
| W30 — Post Shift | **No.** `PostShiftForm.tsx` / `PostingPatterns.tsx` / `PostShiftPage.tsx` newest commits are `4f336ea7`/`61a32aac`/`fa25aeb1` (leg 1 of the ae range) — byte-identical at both heads. Tip-3 builders keep the ae7c5175 strings. |
| M83 — Owner post-shift | **No.** Same files as W30 — byte-identical. |
| W35 — Shift Centre — public | **No (web).** `PublicShiftsPage.tsx` newest `61a32aac` — byte-identical. (Its mobile counterpart is M106's public view — see M106.) |
| W36 — Shift Centre — community | **No (web).** `CommunityShiftsPage.tsx` newest `61a32aac` — byte-identical. |
| W39 — History shifts (poster) | **No.** `HistoryShiftsPage.tsx` / `OwnerAssignedShiftBoard.tsx` newest `5d587770` — byte-identical. |
| M106 — Shifts board | **Yes — layout small + copy (§3.1).** The tip-3 M106 changes themselves (empty-state copy, Pay summary section, confirmed-view error copy) are NOT re-touched here — `ShiftEngagementTermsDialog.tsx` (both), `WorkerConfirmedShiftsView.tsx` and the empty-state line (`ShiftsBoard/index.tsx:620`) are byte-identical — but the tip-3 builders must build on the `8f25af2c` board (explorer card + eligibility gating are additive on the same frame). |
| W6 — Attendance reviews (manager) | **No.** `ManagerAttendanceReviewPage.tsx` newest `ae7c5175` — byte-identical. |
| W27 — Owner pharmacies | **No.** `LocumManager.tsx` newest `5d587770` — byte-identical. |
| M77 — Owner pharmacies | **No.** Mobile `LocumManager.tsx` / `StaffManager.tsx` — out of range. |

**The 7 #283 screens, re-checked explicitly:**

| Screen | Changes again in this range? |
|---|---|
| W5 — My attendance | **No.** `WorkerAttendancePage.tsx` is not in the PR's changed-file list at all. |
| W14 — Manager leave | **No.** `ManagerLeavePage.tsx` is not in the PR's changed-file list at all. |
| W35 — Shift Centre — public | **No (web).** See tip-3 table above. |
| W36 — Shift Centre — community | **No (web).** See tip-3 table above. |
| M30 — Leave requests | **No.** `leave-requests.tsx` is not in the PR's changed-file list at all. |
| M106 — Shifts board | **Yes — layout small + copy (§3.1).** |
| M110 — Invoices | **No visible change.** No invoice file is in range. |

**Screens explicitly NOT affected:** P01–P49 (no public-tree file changes); W1–W19, W21–W29, W31–W34, W37–W54, W56–W62 (except W20/W55) — in particular **W21/W22 kiosk-link/PIN** (`KioskNoticeCode.tsx` not in the PR list), **W30 post-shift**, **W6 attendance**, **W27 pharmacies**, **W12/M28 timesheets** (§3.6); M1–M96, M98–M105, M107–M115 (except M97/M106) — in particular **M83 post-shift**, **M77 pharmacies**, **M110 invoices**, **M9 inbox structure** (only notification bodies change). **W38 Confirmed shifts (poster)** is not affected.

**New screens / routes:** none. The explorer card links to the pre-existing `/shifts/public-board` route (renders the anonymous public catalogue, part of M106). **Removed screens:** none. **TO BUILD:** nothing new — every affected screen already has a Figma frame at `f74eaa08` (M106, W55, M97, W20 all framed).

## 5. Contradictions + P10 + fees — no contradiction or P10 moves; 28 index rows move, none flagged

Checked the full range diff (44 files) plus the disposition-index and compliance-doc diffs against every flagged item. **None of the 6 v2-trace contradictions moves, and P10 is untouched.** The index changed 28 rows in total (all "Not yet verified" → Implemented/Partial/etc.), but the flagged rows are byte-identical at both heads (verified by grep at `8f25af2c` and by their absence from the index diff):

| Item | This range's effect |
|---|---|
| **GM-16-W02** — seats on mobile (decided website-only) | No movement. Row still "Not yet verified". No seats/subscription file touched. Stands. |
| **GM-06-Q07** — approved-leave clash blocks roster publish | No movement. Row still "Implemented locally: exact KEEP approved leave warning and scope on week and single republish; installed acceptance outstanding" — the narrowed disposition from `delta-f74eaa08.md`. No roster file touched. Eslam's ruling on the narrowed rule is still owed. |
| **GM-08-Q11** — strict timesheet completion, no set-as-rostered | No movement. Row still "Implemented: source or existing assertions traced; rendered or physical acceptance outstanding". No timesheet file touched. Stands. |
| **GM-10-OD-10** — phone drafts shipped despite deferral | No movement. Row still "Not yet verified". No draft-shipping file touched. Stands. |
| **GM-11-Q02** — open offer doesn't pause auto-escalation | No movement. Row still "Implemented: source and existing assertions traced; acceptance outstanding". No escalation file touched. Stands. |
| **P10** — restriction ladder (14/28/56 days + permanent) doesn't exist | No movement. Row still "Not yet verified". No restriction code added. **Still blocked on Eslam's ruling.** |

Other disposition-index movement in this range (not contradictions, recorded for the trace — 28 rows): GM-24-Q21 → "Implemented: public browse and eligibility controls traced and mounted; installed acceptance outstanding" (the §3.1 M106 work — this closes the compliance doc's "does not use it at application entry" gap); GM-24-Q22/Q23/Q27/OD-17 → Implemented; GM26-Q44 → "Implemented: separate authorized setup and issuer email; notification no code; real delivery and device acceptance open" (the §3.3/§3.4 kiosk work, owner answered "both"); GM14-Q06 → "Partial: confirmed email and retry controls verified; pending PDF preview disposition remains separate" (the agreement-delivery gating); GM-19-Q03 → "Implemented: start-date overnight and daytime overlap…" and GM-19-Q08/Q09 → Implemented (the §3.2 availability work); GM-03-Q09, GM-04-Q05/Q06/Q07, GM14-Q01/Q09, GM15-19/Q30/Q36, GM16-Q08/Q11/Q13/Q18, GM20-Q16/Q17, GM25-Q06/Q12, GM26-Q38 → Implemented/Partial/Superseded. The compliance doc now counts **137 rows with no verified disposition beyond "Not yet verified"**. Fee-adjacent note (no screen change): GM16-Q18 is now "Partial: no exact versioned pharmacy-owner fee-term acceptance evidence before charging" and GM16-Q08 is "Superseded for booked trial allowance by later ten-shift-day two-calendar-month decision" — evidence rows only; no fee amount, fee rule or fee string changes, and no fee screen is touched.

## 6. Tokens / library / screen count

- **Tokens/library/variables:** none. No token, theme, `brandIdentity`, colour, type-scale or component-set file is in the 44 (the only "credential" hit is backend kiosk credentials, not design tokens). The violet scale and 47-component library are untouched.
- **Screen count:** unchanged at **226 (49 public + 62 web + 115 mobile)**. No new routes (the explorer card links to the pre-existing `/shifts/public-board`), no new screens, none removed. The 2 new files are a utility module and a test file rendered inside existing screens.
- **Corrections to `delta-ae7c5175.md` (checked, nothing now wrong):** every claim re-checked against the new head still stands — the Pay summary dialog files, the empty-state line (`ShiftsBoard/index.tsx:620`), the W6/M106-confirmed copy and the fee reconciliation are all byte-identical at both heads, so nothing in that delta is contradicted. Two of its statements are overtaken by events (not errors): "M106's own file `ShiftsScreen.tsx` is unchanged" was true at `ae7c5175` and is now changed (§3.1), and the compliance doc's ae-time note that Expo "does not use it at application entry" for GM-24-Q21 is now fixed by this range. The "Corrections (verified at f74eaa08)" note appended to `delta-567ff208.md` also stands — the W55 web conflict copy (`PersonalCalendarBusyPanel.tsx:55`) and the duplicate-schedule error path (`backend/talent/serializers/availability.py:123`) are both out of range, and the M19 link-subtitle flag stands (`features/parity/attendance.tsx` out of range).

## 7. Verdict — how much Figma work the tip update is

**Small: a focused pass over 4 framed screens + 1 adjacent note — smaller than the ae7c5175 delta (9 screens), driven by one mobile feature (Explorer public discovery + role eligibility) plus two copy swaps.**

- **4 framed screens touched, 3 of them copy-only:** W55, M97 (one shared sentence), W20 (kiosk pairing-code copy). (M9 is adjacent only: notification bodies, no wording on the inbox itself.)
- **1 small layout change:** M106 — new explorer-only "Browse all public shifts" link card, ineligibility note line on board cards (Apply disabled, counter-offer hidden), explorer hints + "Refresh shifts" button in the anonymous sheet, role-reason copy on the shared landing and detail apply paths.
- **1 of the 7 #283 screens changes again** (M106); W5, W14, W35, W36, M30 are untouched, M110 has no visible change.
- **1 of the 9 tip-3 screens changes again** (M106) — its tip-3 builders must use the `8f25af2c` board; the other 8 keep their ae7c5175 strings.
- **0 public screens, 0 new routes, 0 new screens, 0 removed screens, 0 token/library changes.**
- **No contradiction or P10 movement** — the 6 flagged contradictions and the P10 block carry over unchanged into the `8f25af2c` build; GM-24-Q21 and GM26-Q44 move to Implemented on the strength of this range's work.

Suggested application order when the Figma update runs: (1) M106 — explorer link card, ineligibility note line + disabled Apply / hidden counter-offer, anonymous-sheet explorer hints + "Refresh shifts" button, shared-landing/detail role-reason copy (note the two reason strings are the same everywhere); (2) W55/M97 — one sentence swap on the notify toggle; (3) W20 — pairing-code request copy (error, six feedback lines, heading, step 2, button, back link; Alert severity success → info/warning); (4) note the kiosk email body (§3.4) for the W20 brief (no frame change) and the M9 notification bodies; (5) re-verify counts (still 226: 49 + 62 + 115) and update `state-wave3.json` / `locked-head.json` to head `8f25af2c` once applied. Work files for this delta (attribution, per-file diffs, both-heads contents) are kept at `full-pass/.delta-scratch-8f25af2c/` for the tip builder.
