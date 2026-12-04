# GM15-24 support clocks: provisional integration handoff

Status: local implementation under provisional calendar authority; hosted
acceptance and release remain outstanding. No staging, actual notifications,
or provider actions were run.

## Source and calculation

- Saved answer row 189 chooses A as recommended. The original GM15-24
  card includes 14 days to file, five days for the answer, and first
  review in two business days. GM15-13 separately preserves the worker's
  48-hour no-show response.
- Provisional support calendar: Australia/Brisbane wall clock, Monday to
  Friday, excluding only full-day Queensland statewide holidays. The
  opening local date does not count, and the due timestamp retains the
  opening wall time on the second eligible date. This is a service
  target, not a payroll calendar or a participant eligibility check.
- Examples: Fri 4 Dec 2026 10:30 → Tue 8 Dec 10:30; Thu 24 Dec 2026
  10:30 → Wed 30 Dec 10:30. Brisbane Ekka is local; Christmas Eve
  after 18:00 is part-day. Neither excludes an entire support day.
- The pure helper reuses `shifts.holidays.full_day_public_holidays('QLD')`.
  Annual validation currently covers 2026 and 2027. Out-of-coverage
  openings or target dates are recorded as calendar unconfigured, not
  silently calculated with weekdays alone. Extend the support helper's
  certified-year guard only alongside newly reconciled source evidence.
- Appeal response is 120 elapsed hours after an accepted appeal, never
  calculated from a refund, earlier dispute, or the 48-hour participant
  window. It works even without the public-holiday calendar.

## Additive implementation for review

1. Shifts migration 0007 adds nullable
   case columns `support_first_review_opened_at`,
   `support_first_review_due_at`, `support_first_reviewed_at`,
   `appeal_response_due_at` and `appeal_responded_at`; add narrow
   active-clock queue indexes. Do not synthesize historical deadlines
   or completions. An opened but undated review is unconfigured; an
   untracked historical record is a separate condition. Preserve
   `response_due_at`, `appeal_until` and all previous
   `support_due_at` data/operational semantics.
2. Under the existing booking locks, open first review no later than the
   first formal support intake (reported no-show, qualifying worker
   reliability review, accepted participant dispute, or an accepted
   appeal that itself is initial intake). No ordinary mutual/pharmacy
   action or booking release for cover on its own qualifies. For an
   unanswered worker request, retain the existing operational escalation.
   Payment, Pills, invoice and provider review also retain existing clocks. Reopening,
   supplementation and repeats do not move the first-review deadline.
3. A reasoned independent reviewer POST in the existing admin resolution
   surface records and audits the first substantive review without
   performing any transaction, changing reliability, or shortening
   participant rights. An actual independent disposition can fulfill
   first review; opening the admin page, reading evidence, notifications,
   party replies, pharmacy replacement decisions and billing callbacks
   cannot. Existing replies to awaiting-approval worker requests stay
   on the operational clock; they neither open nor close the new SLA.
4. At accepted appeal insert, separately track the earliest unanswered
   accepted filing in the current appeal wave. Do not shorten that
   target by folding in the legacy support deadline or extend it on
   another filing while open. An independent substantive appeal answer
   completes an open wave; reasoned triage alone does not. A later
   legitimately accepted filing can open a new wave; the before/after
   immutable actions preserve earlier waves. Existing eligibility
   boundaries, recusal and authorized private-evidence projection remain.
5. Add separate first-review and appeal-answer queue columns and filters.
   Preserve the old five-day operational queue, scheduler and guarded
   notification identity. Reuse the support alert mechanism with distinct
   new scoped keys; authorized dispatch recomputes the current actor,
   active unfinished clock, key and admin URL. Do not send overdue alerts
   from an uncertified deadline. Its queue entry must still remain visible.
6. Extend the existing safe audit facts with only the required timestamps.
   Mark the new review action as a platform support action. Human notes
   reuse existing reasoned/admin privacy controls. Do not expose private
   evidence, exact staff identities or reviewer notes in participant history.
   Recording first review creates no participant notification. Both
   participant endpoints project only neutral first-review status, while
   authorized support retains the immutable internal rationale.

## Integration acceptance required

- Historic rows and original participant deadlines unchanged across
  migration. A no-show retains its dedicated 48-hour worker response
  and existing no-prejudicial-decision guard while support triages.
- Independent authorized support review writes atomically only once,
  duplicate requests are idempotent, and another reviewer cannot
  replace a recorded first review. GET/view/export do not complete it.
- Early or late review remains measurable, an independent disposition
  can be first review, and non-support actions cannot impersonate it.
- The five-day appeal target is independently attributable to filing;
  later simultaneous and successive filings do not lose responses or
  retain stale deadline alerts. The 14-day filing gate is unchanged.
- First-review, appeal-answer and legacy clocks can be due together
  without collisions; each receipt deduplicates and becomes stale upon
  completion or current authorization loss.
- Refund, finance/Pills and worker-request flows retain their existing
  behavior. Run the cancellation/admin/notifier cohort on PostgreSQL,
  including actual CSRF/OTP route checks and a populated migration test.

## Verified local implementation

A fresh PostgreSQL 16 run on the final support-clock source passed all
108 tests without skips. The cohort includes populated migration rollback
and reapply, row-lock races, CSRF and OTP-gated support actions, current
authority at alert delivery, and worker and pharmacy participant list/detail
responses. The participant projection uses a neutral status for first
review while retaining the original rationale in the authorized support
action. It preserves shareable worker replies and reviewed decisions. No
hosted checks, real messages, or staging acceptance were performed.
