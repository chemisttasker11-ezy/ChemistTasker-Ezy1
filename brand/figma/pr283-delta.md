# PR #283 → Figma impact delta (vs PR #281 locked head)

- **From:** PR #281 head `59685a8dc36acbcc31b11e03dbc820966ae92274` (branch `grill/orchestra-package-c-candidate`) — the locked Figma build head (Waves 2–3, 222/222 screens).
- **To:** PR #283 head `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7` (branch `phase3/acceptance-20261202`, draft, "Phase 3 QA: combined engineering acceptance candidate").
- **Computed:** 2026-12-02, read-only via GitHub reviewed read tools (`list_commits`, `pull_request_read` get_files/get_diff, `search_code`, `get_file_contents` — no merge, no deploy, no Figma edit).
- **Scope note:** PR #283's body says "Do not merge or deploy from this pull request" (QA checks only). Eslam overrode that for the Hostinger staging deploy on 2026-12-02; this delta covers the Figma build only.

## 1. Commit structure — the range is a merge, not two linear commits

The range `59685a8d..6c8cec4a` is **4 commits on two lines**, verified from parent chains (`list_commits` on each SHA):

| Commit | Message | Line |
|---|---|---|
| `5b8e7ce3` | Start Phase 3 acceptance and correct three verified defects | Side line, forked from `3b33d6a6` |
| `1bf9cce3` | Gate Android invoice journey on disposable-device reachability | Side line, child of `5b8e7ce3` |
| `3d1aa4a8` | Phase 3: reconcile Package C, warn on offer clashes, and clear revoked leave reviews | **Merge** — first parent `59685a8d`, second parent `1bf9cce3` |
| `6c8cec4a` | Limit unsuccessful applicant notices to advertised listing facts and record authority evidence | Child of `3d1aa4a8`, PR head |

Proof: `59685a8d`'s ancestry (`c9e70d63 → 3b33d6a6 → …`) does **not** contain `5b8e7ce3`/`1bf9cce3`, while `3d1aa4a8`'s history contains both lines. So the PR's 53-file list **is** the true range diff (merge-base = `59685a8d`), not an inflated list. Per-file attribution below was verified with `list_commits --path` (newest toucher per file).

## 2. Changed files — 53 total

| Area | Files | Figma-relevant? |
|---|---|---|
| `backend/` (shifts booking/offers/serialization, marketplace views, emails, email templates, tests, fixtures) | 13 | No — except the not-selected email copy (§4.4, email only, no screen) |
| `docs/qa/…/phase3/` (13 new Phase 3 QA docs + 2 CSVs) | 15 | No — but `PHASE3_FRONTEND_SCREEN_INVENTORY.md` and `frontend-route-source-index.csv` are useful cross-check references for the Figma build |
| `frontend_mobile/` source (6 files) | 6 | **Yes — §4** |
| `frontend_mobile/` tests/scripts/maestro (9 files) | 9 | No (tests + transport script + Maestro config) |
| `frontend_web/` source (4 files) | 4 | **Yes — §4** |
| `frontend_web/` e2e specs (2 files) | 2 | No (tests) |
| `shared-core/` (`api.ts`, `types.ts`, `api.test.ts`) | 3 | Plumbing only — enables the overlap warning (§4.1) |
| `.github/workflows/`, `scripts/run-staging-qa.sh` | 3 | No (CI) |
| **Total** | **53** | **10 source files touch screens** |

**Zero `frontend_web/landing_next` files changed → no public P-screen (P01–P49) is affected.**

### Frontend source files changed (10)

| File | Commit | What changed |
|---|---|---|
| `frontend_web/src/pages/dashboard/sidebar/PublicShiftsPage.tsx` | `3d1aa4a8` | Offer re-fetch by ID before terms dialog; `scheduleOverlapWarning` opens the dialog for review; Confirm disabled while `termsConfirming` |
| `frontend_web/src/pages/dashboard/sidebar/CommunityShiftsPage.tsx` | `3d1aa4a8` | Same as PublicShiftsPage |
| `frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx` | `3d1aa4a8` | Overlap warning callout + confirm button label change |
| `frontend_web/src/features/workforce/ManagerLeavePage.tsx` | `3d1aa4a8` | 401/403 handling on leave review (clear review, new error copy) |
| `frontend_mobile/roles/shared/shifts/PublicShiftsView.tsx` | `3d1aa4a8` | Same re-fetch + review gate as web boards |
| `frontend_mobile/roles/shared/shifts/CommunityShiftsView.tsx` | `3d1aa4a8` | Same as PublicShiftsView |
| `frontend_mobile/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx` | `3d1aa4a8` | Overlap warning callout + confirm button label change |
| `frontend_mobile/roles/pharmacist/shifts/[id].tsx` | `3d1aa4a8` | Per-offer accept confirm; fresh offer re-fetch; accept-dialog copy change |
| `frontend_mobile/app/workforce/leave-requests.tsx` | `3d1aa4a8` | 401/403 handling on leave review (clear review, new error copy) |
| `frontend_mobile/roles/shared/invoices/FinanceInvoiceEditor.tsx` | `5b8e7ce3` | Invoice defaults + accepted-shift sources load independently; new loading / error / empty states with retry buttons |

## 3. What the changes do (product behaviour)

### 3.1 Offer schedule-overlap warning (the one new UI behaviour — `3d1aa4a8`)
Backend computes `has_worker_schedule_overlap()` (`backend/shifts/booking.py`): an **advisory only** — it checks the worker's existing assignments and unpaid holds against the offered occurrences. The API exposes it as `schedule_overlap_warning` on the pending-offer terms preview (`backend/shifts/serialization/offers.py`, `shared-core/src/types.ts`), worker-only, only on offer retrieve, only when the offer is the worker's own PENDING offer. The frontends re-fetch the selected offer(s) by ID before opening the terms dialog; if any has the warning, the dialog opens for review instead of a direct accept. Accepting an overlapping offer **does not reserve/book the shift** — the clash must be resolved before the booking can be confirmed (the hard overlap guard at checkout/assignment is unchanged). Accepting still goes through the same terms dialog.

New dialog copy (both web and mobile, verbatim from the diff):
> "This offer overlaps work already in your schedule. You can accept the offer without reserving the shift. Resolve the clash before the booking can be confirmed."

Confirm button: web `Accept & confirm shift` / `Accept & confirm vacancy` → `Accept offer` when overlap; mobile `Accept & confirm` → `Accept offer` when overlap.

Worker shift-detail accept dialog copy (mobile `[id].tsx`) changed:
- Old: "You will be confirmed and booked for this shift at {pharmacy}."
- New: "Accept this offer at {pharmacy}? If manager confirmation is required, this does not book the shift."

### 3.2 Invoice editor load states (`5b8e7ce3`)
`FinanceInvoiceEditor` now loads invoice defaults and accepted-shift sources independently, each with its own loading / error / retry state. New visible copy (mobile, verbatim):
- Loading: "Loading accepted shifts…"
- Defaults failure: "Could not load your saved invoice details. You can retry or enter them manually." + button "Retry invoice details"
- Sources failure: "Could not load accepted shifts. Your draft is unchanged." + button "Retry accepted shifts"
- Empty: "No eligible accepted shifts to invoice."
- A failed load no longer hides the other section or the draft.

### 3.3 Leave-review permission handling (`3d1aa4a8`)
On a 401/403 while acting on a leave request, the review is discarded (rows/balances cleared) instead of showing a stale review. New error copy (mobile, verbatim): 401 — "Your session expired. Sign in again and review the request."; 403 — "You do not have permission to manage leave for this pharmacy." Web `ManagerLeavePage` applies the same handling (error text via the existing error path).

### 3.4 Not-selected email copy (`6c8cec4a`)
`shift_not_selected_after_payment` (HTML + text): "Thanks for confirming your availability for {pharmacy}. This shift was finalized with another candidate…" → "Thanks for your interest in this shift at {pharmacy}. Another candidate was selected…"; "Shift:" → "Advertised shift:"; the per-slot **rate line was removed** (only advertised listing facts are shared now). Email only — no Figma screen.

## 4. Per-screen impact table

| Screen | Source file(s) | Change | Classification |
|---|---|---|---|
| **W5** — My attendance (worker clock) | `WorkerAttendancePage.tsx` imports `ShiftEngagementTermsDialog` | Dialog gains overlap callout + "Accept offer" label (shared component, §3.1) | Copy-only (dialog state) |
| **W14** — Manager leave | `ManagerLeavePage.tsx` | 401/403 review handling (§3.3) | Copy-only (error state) |
| **W35** — Shift Centre — public | `PublicShiftsPage.tsx` + terms dialog | Offer re-fetch + review gate; dialog gains overlap state (§3.1) | Copy-only (dialog state; board layout unchanged) |
| **W36** — Shift Centre — community | `CommunityShiftsPage.tsx` + terms dialog | Same as W35 | Copy-only (dialog state; board layout unchanged) |
| **M30** — Leave requests | `app/workforce/leave-requests.tsx` | 401/403 error copy (§3.3) | Copy-only (error state) |
| **M106** — Shifts board (incl. worker shift detail `[id]`) | `PublicShiftsView.tsx`, `CommunityShiftsView.tsx`, terms dialog, `roles/pharmacist/shifts/[id].tsx` | Offer re-fetch + review gate; dialog overlap state; accept-dialog copy change (§3.1) | Copy-only (dialog states + one dialog copy change) |
| **M110** — Invoices | `FinanceInvoiceEditor.tsx` | New loading / error / empty states + two retry buttons in the invoice editor (§3.2) | **Layout change (small)** — new states to draw in the editor; underlying form unchanged |

**Shared component update (one per file):** `ShiftEngagementTermsDialog` (web + mobile) — add the warning callout block and the conditional "Accept offer" button label. It is the same component on W5, W35, W36 (web) and M106 (mobile); one component-level update covers all hosts.

**Screens explicitly NOT affected:** P01–P49 (no `landing_next` change); W37 Active Shifts, W40 Shift detail (poster), W53 Shift detail (worker) — none renders the terms dialog (verified by `search_code`: the dialog is imported only by `PublicShiftsPage`, `CommunityShiftsPage`, `WorkerAttendancePage` on web); W32–W34 invoices (web finance files untouched — the invoice change is mobile-only); W13/W17 leave balances / my-leave; all roster, timesheet, chat, talent, marketplace, subscription and settings screens.

## 5. Contradictions + P10 — no movement

Checked the full diff for every flagged item. **None of the 5 v2-trace contradictions changes, and P10 is untouched:**

| Item | #283 effect |
|---|---|
| GM-16-W02 — seats on mobile (decided website-only) | No seats file touched. Stands. |
| GM-06-Q07 — approved-leave clash blocks roster publish | Leave changes are review error-handling only; `APPROVED_LEAVE_CONFLICT` publish block untouched. Stands. |
| GM-08-Q11 — strict timesheet completion, no set-as-rostered | No timesheet file touched. Stands. |
| GM-10-OD-10 — phone drafts shipped despite deferral | No drafts file touched (the "draft" mentions in the diff are invoice drafts, preserved as before). Stands. |
| GM-11-Q02 — open offer doesn't pause auto-escalation | **Adjacent but different:** #283 adds a worker-side *advisory* overlap warning and accept-without-reserving; it does not pause auto-escalation when an offer is open. The contradiction stands. |
| P10 — restriction ladder (14/28/56 days + permanent) doesn't exist | No restriction code added. The new Phase 3 docs explicitly record numeric no-show thresholds/restrictions as still unresolved / owner decision pending. Still blocked on Eslam's ruling. |

## 6. Verdict — how much Figma work the #283 update is

**Small: a single short pass, not a new wave.**

- **7 screens touched, 6 of them copy-only:** W5, W14, W35, W36, M30, M106 — all the visible change is the terms-dialog overlap state, the accept-dialog copy, and leave error copy. No new screens, no removed screens, no board/detail layout changes.
- **1 small layout addition:** M110 — draw the invoice editor's four new states (loading text, two error callouts with retry buttons, empty state).
- **1 shared component update per file:** the terms dialog (web + mobile).
- **0 public screens, 0 new routes, 0 token/library changes** (no variable, colour, type or component-set change; the violet scale and 47-component library are untouched).
- **No contradiction or P10 movement** — the 5 flagged contradictions and the P10 block carry over unchanged into the #283 build.

Suggested application order when the Figma update runs: (1) terms-dialog component in both files (callout + button label); (2) copy edits on W5/W14/W35/W36/M30/M106 (accept-dialog copy on M106 detail view); (3) M110 editor states; (4) re-verify counts (still 222 screens; no screen added or removed) and update `state-wave3.json` / `locked-head.json` to head `6c8cec4a` once applied. The deploy already running from `phase3/acceptance-20261202` will be the live-capture source for verifying these states.
