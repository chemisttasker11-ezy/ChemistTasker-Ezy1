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

The next small follow-up adds a support reply for an unanswered pending request without approving it and corrects the repost audience projection to include the current allowed audience. A public case currently has no wider tier, so the existing narrower projection prevents the client from selecting a valid current-audience repost. Both are tracked integration defects, not claims of completed functionality.
