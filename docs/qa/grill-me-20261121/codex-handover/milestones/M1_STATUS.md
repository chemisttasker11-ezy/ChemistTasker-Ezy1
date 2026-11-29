# M1 Booking: status for the owner's integration decision

29 November 2026, Claude (M1 session). **In progress: this file is also the handover.** Nothing integrated, committed or pushed.

## Source state
- Frozen manifest confirmed unchanged at session start: `m1-source-manifest.frozen-20261129-1240.tsv` (75 changes) = regenerated manifest.
- Changes made in this session (after the freeze): see "What I fixed". Regenerate `m1-source-manifest.tsv` with `source-manifest.py m1` once the work stops.
- The three targeted fixes (`shifts/assignment.py`, `billing/fulfillment.py`, `shifts/events.py`) reviewed: keep the legacy slot lock for offers without `booking_occurrence_ids`, all-or-nothing selected-set finalisation with the provider's signed time for the deadline, an expired legacy hold released after rollback, one on-commit `booking_alert`. No blocker. Note: a single-user non-roster shift no longer refuses a new offer when a slot is locked (multi-accept policy); finalisation still refuses booked dates.

## Gates (run identities, this session)
| Gate | Log | Result |
|---|---|---|
| 74-test PG suite (`billing.test_posted_booking_policy`, `test_checkout_reservations_postgres`, `test_checkout_reservations`, `test_fulfillment_confirmation`), PG 16 at 127.0.0.1:55433, DB `chemisttasker_m1` | `m1-pg-74-20261129-run1.log` | **74/74 OK** (before this session's fixes) |
| Policy module after fee fix | `m1-pg-policy-fee-fix-focus.log` | 10/10 OK |
| Migration drift | `m1-drift-20261129-run1.log` | No changes detected |
| Broad PG `billing shifts workforce talent client_profile` (candidate, before Codex fix) | `m1-pg-broad-20261129-run1.log` | 1039 tests, 36 failures, 5 errors; baseline comparison running: `m1-pg-broad-baseline-20261129.log` |
| Shared-core build / vitest | `m1-frontend-gates-20261129-run1.log` | build OK; 569/570, the one failure was the unregistered M1 exports (fixed, 25/25 on rerun) |
| Vite, Next, Expo `tsc --noEmit` | same log | all pass |
| Architecture boundaries, API v1 cutover | same log | pass |
| Shared-core changed-line audit | scratch git repo (baseline commit + 34 M1 client files) | pass, no new client bypasses |

Note: `run-local-backend.ps1` aborts under Windows PowerShell 5.1 on Django's stderr (no pwsh 7 here). I ran the same environment through a bash copy of the script (session scratchpad `m1gate.sh`).

## Owner rules checked in code and tests
- First committed booking wins: no path displaces an assignment; `assert_occurrences_open` refuses booked dates; the provider's signed event time is used only for the payment deadline. Tested: `test_first_successful_checkout_wins_and_replay_never_refunds_it`, `test_confirmation_on_disjoint_dates_keeps_both_bookings`. Gap: no test gives the losing webhook an *earlier* `created` time (the code has no time comparison, so the rule holds by construction).
- Duplicate/overlap refund exactly once: `request_booking_refund` (skips when a refund id exists, Stripe idempotency key per intent), 503 on refund submission failure so Stripe retries. Tested (loser replay, distinct intent on the winning session).
- Winning-intent replay: no second booking/debit/refund (get_or_create on intent). Tested.
- Reduced dates: one validator `validate_full_booking_selection` rejects with `worker_date_consent_required` on card, free (trial / own staff / suspension repost / pre-live) and Pills. Versioned proposal, expiry = pay-by, decline keeps original, a new reduction needs new consent. Tested on card only.
- Trial: 10 shift-days per pharmacy (ledger per post and date), cutoff = join date + 2 calendar months in pharmacy time zone, posted-before-cutoff stays free, consumed on committed confirmation under a pharmacy lock, date edit after cutoff refused. Tested.
- Fees: see fix 1.
- Pharmacy name: masked until the viewer is booked (assignment or ACCEPTED offer).
- Suspension: see fix 2.
- Amendments: versioned, other party must accept, decline keeps original; hours/breaks only for non-recurring, non-payroll, non-roster-linked slots; notes otherwise. No revised-pay figure is shown in the proposal.

## What I fixed
1. **Fee per booking (decision 14, confirmed 29 Nov):** checkout priced the union of dates across all workers in one checkout (2 workers x 1 day = $50; 2 workers on the same date = $30). Now one tiered line item per worker: `billing/checkout_reservations.py`. Tests: two-worker case now 6000; new 3-day single worker 7000; consented reduced booking 3000.
2. **Suspension scope (decision 10):** only PLATFORM bookings were cancelled and credited. Codex (account B, gpt-6.2-sol) changed `shifts/cancellation.py`: every non-roster posted booking (all audiences) is cancelled and gets one repost credit; roster containers keep the PUBLIC-source rule. Tests added in `billing/test_posted_booking_policy.py`; `shifts/test_ahpra_application_gates.py` and `onboarding/test_ahpra_access.py` updated (old tests asserted member-held posts were kept). Reviewed by me. **My call: confirm or change:** own-staff and member-held posted (community/public) bookings are now cancelled too, per decision 19 "blocks pharmacist work for every audience".
3. Shared-core contract test registers the five new M1 exports.

4. Two `shifts.test_ahpra_application_gates` tests passed on the baseline and failed on the frozen candidate. Cause: the intended M1 rule 1 change in `onboarding/verification/state.py::require_public_ahpra` (own staff on their pharmacy's PLATFORM post get public checks). I updated both tests to the new rule (member exemption kept for non-public posts). SQLite: `shifts.test_ahpra_application_gates onboarding.test_ahpra_access billing.test_posted_booking_policy` 71/71 OK (`m1-ahpra-gates-sqlite-after-fix.log`).

5. **M14 asks (Codex run 2, account B, gpt-6.1-terra), reviewed by me:** `shifts/events.py` gains `local_path`, `publish_active_shift_alert`, `publish_offer_alert`, `publish_offer_expired`. `booking_confirmed` is now one per booking (`booking:{offer}:confirmed:{terms version}`). Every time-based expiry (`offers.py` sweep with a conditional per-row update, accept-time expiry, `assignment.offer_shift`) publishes `offer_expired` to the worker and managers. All producers pass local scoped links. SQLite `billing.test_posted_booking_policy billing.test_fulfillment_confirmation shifts.test_ahpra_application_gates onboarding.test_ahpra_access` **84/84 OK** (`m1-alerts-sqlite-after-codex2.log`). Codex itself could not run tests in its sandbox. Note: the first sweep after deploy alerts on any already-expired pending offers that are still PENDING (small backlog expected, since the old sweep ran on every list call).

## Handover (Claude M1 session stopped at the 40% context limit), next steps in order
Running now: **agy g2 web visual review** (brief `agy-m1-web.txt`, output `m1-visual-web-run/result.json`, screenshots `m1-visual-web/`), **baseline broad PG** (`m1-pg-broad-baseline-20261129.log`). Services: Vite 5193 (`m1-vite`), API 18091 (`m1-api`, started after Codex run 2, so it serves the current source); manager sign-in and Active Shifts with the seeded states smoke-checked OK. Leave PostgreSQL running.
1. Done (was Codex run 2): brief and output in the M1 session scratchpad
   `<owner-home>\AppData\Local\Temp\claude\0a284cc62d936372\09574e7b-e903-4b5b-9642-4ea20210f20e\scratchpad\` (`brief-alerts.md`, result `codex-alerts\result.json`). Pre-run snapshot: `pre-codex2\backend.tar` there. It covers: brief and output in the M1 session scratchpad
   `<owner-home>\AppData\Local\Temp\claude\0a284cc62d936372\09574e7b-e903-4b5b-9642-4ea20210f20e\scratchpad\` (`brief-alerts.md`, result `codex-alerts\result.json`). Pre-run snapshot: `pre-codex2\backend.tar` there. It covers: one `booking_confirmed` per booking (not per date), `offer_expired` on time-based expiry, local scoped `action_url`s. Review the diff against the snapshot (`tar -xf` to a temp dir, `diff -rq -x __pycache__`).
2. **Broad PG triage.** The baseline run of the same labels is `m1-pg-broad-baseline-20261129.log` (DB `chemisttasker_m1_base`). Candidate failures by module (before fixes): 29 `shifts.test_shift_actions_contract`, 3 `workforce.tests`, 3 `shifts.test_assignment_protection`, 2 `shifts.test_rate_visibility`, 2 `shifts.test_ahpra_application_gates` (fixed), 2 `billing.tests`. Main messages: `409 This offer has no open occurrences` (accept on shifts with no slots), `Send a public shift offer so the worker can agree before you confirm` (new rule: no direct assign on PLATFORM posts), `ACCEPTED_AWAITING_PAYMENT != EXPIRED` (legacy expiry), 403 profile verification. Many "socket offline / provider down" lines are simulated, not failures. Compare names with the baseline; for each new failure decide: intended M1 rule (update the legacy test, cite the rule) or regression (fix). Then rerun the broad suite on the candidate after all fixes, record the new log name.
3. Rerun the 74-test suite plus the policy module after all fixes; rerun shared-core vitest, three `tsc` checks, audits; regenerate `m1-source-manifest.tsv` with `source-manifest.py m1`.
4. Preview: `preview_start m1-api` (bash `m1preview.sh serve`, port 18091, needs restarting after code changes; it has `--noreload`), Vite `m1-vite` 5193 already up. Smoke the five fixture states signed in, then dispatch agy web with `agy-m1-web.txt` (`agy-relay.ps1 gN --no-sandbox --lane visual --brief ... --cd <m1>`, no model/effort override, one profile). Expo: check memory first (was 92%); emulator CT_PR165, dev client `com.chemisttasker.expolocal`, Metro from `m1/frontend_mobile` with API 18091 + adb reverse (see EXPO_AGENT_PLAYBOOK.md). Label web-viewport and native evidence separately.
- Preview: fixture seeded (`.e2e/authenticated/m1`, `seed-m1-booking.py`, log `m1-fixture.log`); Vite on 5193 is up via `.claude/launch.json` entry `m1-vite`; API entry `m1-api` (18091) not started yet. agy web brief ready: `agy-m1-web.txt`. Expo: memory was 92% used, emulator not started.

## Questions for the owner
1. Talent journey: the anonymous Talent entry offers an existing public post by reference (`offer-by-reference`); the named-profile composer stays where identity was already authorised. Is that the agreed journey?
2. Amendments to hours/breaks on recurring or payroll-locked work are refused (notes only). Accept for M1, or design now?
3. Trial activation point = the billing contact's/owner's join date in the pharmacy time zone. Right for existing and new pharmacies?
4. Interest-only applicants lose the "Shift filled" notice once M14 suppresses the legacy send. (a) accept, or (b) add `application_not_selected` (M14's call: b)?
5. Fix 2's "my call" above.
