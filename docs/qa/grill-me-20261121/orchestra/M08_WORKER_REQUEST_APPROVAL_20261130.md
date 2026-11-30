# M8 worker cancellation requests and manager approval — 30 November 2026

## Requirement and correction

Original PR184 owner register `c786a4b8182ebf9b505d47cd81980eb3b9851ce3`, Round 3 **R04D=A**, requires manager approval for public-platform worker cancellation even near the start. D04 also preserves staff assignments until approved or replaced. Root retained this authoritative source at `47765ab0`, `orchestra/evidence/package-c-20261130/PR184_OWNER_DECISION_REGISTER.md`.

The later `codex-handover/research/answers-all-379.txt` does not authorize automatic self-cancellation. **GM15-05=C** defines at least seven days as normal approval notice; **GM15-06=OTHER** selects the poster and relevant manager/owner/admin for reminders; **GM15-07=A** treats an unanswered request followed by non-attendance as a reviewed late cancellation, not a silent no-show. NOPEN continues to prohibit worker monetary penalties. GM15-09 limits private proof to disputed consequences, and GM15-24 requires a five-day support response and 14-day appeal.

The earlier immediate worker release was an implementation defect. This slice corrects it; it does not retroactively erase recorded cancellations or their financial history.

## Canonical behavior

- A worker `cancel` request creates `awaiting_approval`. The original assignment, accepted offer, paid reservation and spent Pills remain intact. No platform remedy, invoice, incident or release is created by submitting or waiting.
- The preview states `manager_approval_required` and `approval_mode` (`standard` at exactly seven elapsed days or more; otherwise `urgent`). The server freezes `requested_at` after validating the preview, keeping retries usable across seconds. Accepted occurrence facts, booking origin and the original pharmacy owner remain frozen.
- `approve_worker`, `decline_worker` and `withdraw_worker` require a shareable reason. A current pharmacy manager other than the booked worker may approve or decline. Only the booked worker can withdraw an undecided request. A worker who also has manager authority cannot approve their own request.
- Approval uses the existing Shift → Pharmacy → offers/profiles → ordered Users → case/assignment locks, reloads current authority and verifies the accepted occurrence identity and terms. Only then does the existing canonical release run. Decline/withdraw keeps work confirmed and permits a later new request. Idempotent retries return the recorded decision; another payload or competing transition cannot create a second release.
- At or after any selected start, approval requires explicit confirmation that the worker has **not performed the selected work being released**. It remains kind `cancel`, with reviewed incident consequences and the normal appeal route. The service does not infer absence from optional clock-in data or invent an automatic no-show cutoff.
- Manager delay cannot reprice a worker fee, change the request's 72-hour eligibility or move a qualifying incident's six-month lookback forward. Request time is frozen; historical cases without the new request snapshot retain their old recorded timestamp.
- Support cannot use the existing resolution endpoint to bypass an undecided manager approval or revive a declined/withdrawn request as a cancellation.
- The existing M14 scheduled task emits one durable notice when a standard pending request enters the urgent window and one if start passes unanswered. Current poster/manager authority is checked at delivery. Start escalation opens the five-day support response deadline without changing the assignment or incident. No unapproved repeating 15-minute notification schedule is introduced.
- The shared DTO/controller contract was separately committed at `7d4c409a9b4b399d8f3b7ca9797cfdf3c8fea5f1`. Vite and Expo consume server action eligibility and require the after-start attestation; they do not calculate release permissions or money.

## Migration and source ownership

`shifts/0004_worker_cancellation_approval.py` depends on published `0002_protect_cancellation_action_history`. It adds the `awaiting_approval` and `withdrawn` model choices without rewriting cases or immutable audit history. M13 independently owns `0003_account_intent_closure`; root will explicitly join both successors with a merge migration and test the final graph. No released migration is edited or renumbered.

Root owns the support admin and native client. The M8 web lane owns Vite. The cancellation, booking, financial and notification engines remain canonical; no parallel engine or production action is introduced.

## Local test evidence

The targeted cohort ran on local isolated PostgreSQL 16 with fsync and synchronous_commit enabled. Source HEAD was `45feb23e068beb5441faa9b2316af10463bfae21` plus delta SHA-256 `cc5c1ea1bbbc6633454729d50fdf90cc5be951363c094762decbabad4d953fe9`. The runner reported `unchanged=True` and **100 tests passed in 120.753 seconds**. This is patch-attributed local evidence, not hosted exact-head CI or cumulative acceptance.

Evidence: `/workspace/scratch/edcae5380c29/evidence/m08-worker-approval-pg-first.log`. Command:

```text
/workspace/scratch/08e399605b90/runtime/backend/bin/python /workspace/scratch/edcae5380c29/runtime/run_pg.py --repo /workspace/scratch/edcae5380c29/lanes/m08 --lane m08 -- test shifts.test_worker_cancellation_approval shifts.test_booking_cancellation shifts.test_booking_cancellation_postgres shifts.test_cancellation_referrals billing.test_cancellation_finance worker_finance.test_cancellation_access --noinput --keepdb --verbosity=2
```

The tests exercise actual request/action HTTP routes, positive approval, own-team posting boundaries, current authority, explicit self-approval refusal, decline/withdrawal, frozen accepted terms, timestamp stability, exact seven-day DST boundaries, late approval attestation, delayed approval's reliability lookback, pending paid reservations/Pills, support bypass refusal and notification rollback. Separate PostgreSQL connections cover approval versus withdrawal, identical concurrent approval, revoked manager during a booking wait, and the existing invoice/revocation races. A real forward/back state migration preserves case snapshots and permanent actions. Existing financial tests continue to use synthetic provider objects only.

Existing completed-cancellation fixtures now explicitly call both canonical request and approval services. The original fee, refund, audit, privacy and concurrency assertions remain; they are not removed to accommodate the corrected workflow. The 100-test cohort overlaps earlier evidence and must not be added to it as a cumulative product total.

## Remaining boundaries

This is not M8 or final release completion. Root's final source integration, independent Light Review, hosted exact-head gates and cumulative acceptance remain required. The numeric no-show cutoff and the historic restriction-ladder mapping remain explicit policy gates. Same-day remaining-time replacement still requires a canonical future-occurrence contract; this slice does not bypass the past-start booking gate.

## Follow-up: independent parties, support response and valid reposting

The follow-up closes additional boundaries identified during root and cross-client Light Review:

- A later no-show preview **and actual report route** refuse to create a separate incident over an outstanding worker request. The error supplies the existing case ID and application URL and explains the GM15-07 late-cancellation review. It neither erases the request nor assumes attendance from a missing stamp.
- `respond_to_pending_worker_request(actor, *, case_id, summary, request_key)` provides a shareable, idempotent support reply through the existing case action/outbox. It clears the response deadline while preserving state, assignment, invoice, incident and snapshot. Root owns binding it into the reasoned support-admin transaction; there is no participant-facing support-authority endpoint.
- `require_independent_support_reviewer(actor, case=None)` requires current active, non-deleted, non-Explorer staff and the case permission. Booked worker, original actor, frozen original pharmacy owner and current pharmacy business managers must use an independent reviewer. An unrelated platform superuser remains a valid support reviewer: affiliation is evaluated with the canonical pharmacy role policy, excluding only the global superuser bypass on an in-memory copy. Support reminder recipients and final delivery apply the same independence rule.
- A worker who also manages the pharmacy cannot bypass R04D by choosing `party=pharmacy` for their own booking. The board, preview, command, case action permissions and remedy selection consistently retain their worker-party context. A synthetic pre-correction invoice from self-initiated pharmacy cancellation remains readable but cannot be revised, sent, collected or legitimized by an incident verdict. Canonical M6 policy and preparation gates preserve its original financial evidence for independent review.
- Scoped M8 guards refuse legacy Explorer pharmacy/support privileges without modifying the stored administrator assignment. The worker retains access to their own historical case. M13 owns the broader current-authority guard and reviewed remediation procedure; production rows were not touched.
- `repost_audiences` now includes the current allowed audience, including `PLATFORM` for a verified public posting. Same-tier reposts run the canonical publication validator too; a withdrawn ABN verification or public moderation cannot be bypassed by omitting the target or choosing the current tier. A deleted historical posting returns a controlled review error. The DTO omits unavailable public repost choices instead of offering an impossible action.
- Delayed scheduler recovery calculates the support deadline from the actual booked start (or later request creation), not the scheduler's recovery time. It cannot silently grant a new five-day response window after an outage.

The final related cohort passed **115 tests in 98.229 seconds** on isolated PostgreSQL 16, HEAD `10b6d010259231b788bb82441640c2bb0691e3d8` plus delta SHA-256 `b1ad0e73e89c6a46b8a69dae23a0537dee837880cada6cb172b7545b56c88bb6`, with `unchanged=True`. Command labels are the same six modules above. Evidence: `/workspace/scratch/edcae5380c29/evidence/m08-worker-approval-final-pg.log`.

The preceding `m08-worker-approval-followup-pg-first.log` is retained: 106 tests ran with one fixture failure. The new public audience test had used an unverified synthetic pharmacy, so canonical `allowed_tiers` correctly returned no public tier. The confirmed-public fixture was corrected to verified and negative tests were added for withdrawn verification and moderation; no gate was relaxed. Its following 111-test pass (`m08-worker-approval-followup-pg-retry.log`, 205.167 seconds, delta `c7890a4684a9406599f2b38e7689e54d73a7301bc0ba060d2c7601dc2f62aa1a`) predates the final dual-role and legacy collection guards. These are overlapping local cohorts, not additive acceptance totals.

Independent source review also closed the M8 web lane's three related findings at immutable `9a63f802f2f5d99e1df1b5cac1eba571c34176d8`: message-only no-show response, retained uncertain-retry input/UUID with authoritative-success form reset, and accurate consequences wording. This source review did not independently rerun the web suite or claim screenshot/browser acceptance. Root's review of the complete backend follow-up and integrated exact-head gates remain required.
