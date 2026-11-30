# Unfilled-shift owner reminder — 30 November 2026

Owner source: answer row 88, GM-11-Q10; `GRILL_FINAL_PLAN_2026-11-26.md`, M5: email Tom 48 hours before an unfilled shift so he can review escalation or remove a posting filled elsewhere.

Baseline: integrated `55ba92506354ecaa5c78fbe9ad4e0073021ba449`.

## Actual gap and implementation

The existing `shifts/reminders.py` handles confirmed outside workers at 24 and 2 hours. It does not implement the separate unfilled-owner event. `shifts/unfilled_reminders.py` now uses the existing escalation eligibility and `open_posted_occurrences` selector for dated posted work. It emits an optional `reminders` catalogue receipt at the first scheduler pass at or after 48 elapsed hours before a future open occurrence.

The five-minute scheduler uses the pharmacy timezone and a stable occurrence/schedule fingerprint. Recurring dates are separate occurrences; confirmed dates are excluded. Interest and unpaid acceptance do not close a vacancy. Internal roster containers, unpublished work, dedicated direct offers and moderated-hidden posts are excluded. A posting created after its 48-hour reminder time does not immediately remind its author about the new posting.

Only current managers with roster rights receive the reminder. They can review the existing shift through its established role-aware route. The reminder performs no escalation, deletion, assignment or payment change.

The existing AlertEvent catalogue owns app/email preferences, retry deduplication, durable receipts and transport claims. A domain content resolver supplies the current pharmacy/date/time and review prompt, including when app notices are disabled. The existing delivery policy rechecks manager scope, occurrence, schedule and vacancy before email, inbox/detail/count/read, broadcast and push. A later booking, date/time change, deletion or permission removal revokes the old reminder. The shared guarded WebSocket consumer follows the same kind registry once its separately reviewed follow-up is integrated.

## Light Senior Review

- Source decisions are unchanged: a reminder is a request for manager review.
- Schedule keys bind the exact slot, occurrence date, time and pharmacy timezone; 48 hours means elapsed UTC hours across daylight saving.
- The scheduler locks the Shift row, matching confirmation's ordering, before re-reading vacancy state and persisting the event.
- Real PostgreSQL concurrent scheduler workers produce one app receipt and one email enqueue for the same recipient/key.
- Positive and negative cases cover exact timing, recurring partial bookings, interest/unpaid openness, confirmed/internal/private/hidden exclusions, both channel opt-outs, email-only content, and revoked membership/changed/filled/deleted delivery.
- No migration, legal calendar, rates, goldens, provider or production data changed.

## Verification

`/workspace/scratch/08e399605b90/evidence/workforce-unfilled-reminders-02.log`: PostgreSQL 16, **60 passed**, unchanged source digest `a261001e5e7cacec84ffae8fc23d18b509733dcd18578bb9943ce7f4a8506829`.

```text
shifts.test_unfilled_reminders
shifts.test_booking_reminders
shifts.test_pr201_b14
shifts.test_pr201_holidays
shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base
shifts.test_pricing_contract
```

`/workspace/scratch/08e399605b90/evidence/workforce-unfilled-holidays-01.log`: offline holiday reconciliation passed with the existing pending declarations preserved. `git diff --check` passed.

The first exploratory run reused a test database with six old cover-alert rows left by an earlier failed flush. Its failures included unchanged existing booking-reminder tests detecting those rows. The transaction-test teardown cleared the stale data; the exact same source passed in run 02. No test assertions or application behavior were relaxed to accommodate that contaminated run.
