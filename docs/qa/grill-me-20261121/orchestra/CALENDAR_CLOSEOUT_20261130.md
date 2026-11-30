# Communication calendar closeout — 30 November 2026

## Scope and current acceptance

Source `ca72ec2b0f72fd79b66bb61e779a741b8b69ef02` closes the backend and shared transport criteria for original owner-answer trace rows 324 (daily operational overview), 325 (confirmed outside-worker working-day read access), and 330 (complete calendar action history). The original reference rows remain historical. The corresponding Vite and Expo controls are a separate active lane; this document does not claim their completion or installed-device acceptance.

## Implemented authority and behavior

- Current owners, accepted ordinary staff, pharmacy administrators and explicitly scoped organization members retain their authorized calendar scope. A favourite/locum membership alone is not full calendar access.
- Outside workers derive read-only days from current confirmed assignment occurrences and their frozen booked-site timezone. Unpaid offers, revoked bookings, released cover assignments and unpublished slots do not grant access. Ending exactly at midnight does not grant the next day. Recurring event/note feed, list, detail and ranged-list projections expose only authorized working dates. Birthdays and internal note assignee directories are excluded; private notes require an explicit active assignment.
- Organization filters do not widen a staff member into sibling pharmacy events. Regional write authority requires actual pharmacy scope. All capabilities are checked on the server, including direct detail and completion requests.
- `/api/v1/calendar-scope/` supplies server-derived `can_manage`, `can_write_notes`, `can_daily_overview`, timezone and optional working-date restrictions. It does not expose an internal member directory.
- `/api/v1/calendar-daily/?pharmacy_id=...&date=...` requires current roster management authority. It combines staff roster and confirmed outside bookings, approved leave, retained cover source/history, events and work notes. Draft/unpublished staff rows are labelled and do not count as confirmed staffing. Approved leave intervals are subtracted without deleting original assignments or exposing private leave notes. Fallback roster periods follow the assignment's actual source date after a timezone change.
- Migration `team_calendar.0004_calendarchange` adds actor/reference, time and before/after snapshots. Event/note creation, edit, retiming, deletion, assignment changes and per-user completion/reopening write audit rows inside their content transaction. Birthday generation is audited when it creates a record. History survives content deletion and has a paginated current-manager read endpoint. This is application audit history, not a claim of resistance to privileged database tampering.
- Recurrence expansion remains anchored to the original series; daily intervals, fortnightly weekday alignment and clamped month-end dates have explicit regression tests.

## Independent Light Review and correction

The business lane independently reviewed scope, frozen occurrences, daily roster authority and transactional audit handling. It found a real race: `get_queryset` could cache management permission before waiting for a content row lock. All mutation paths now refresh the current account and the full calendar capability graph after acquiring the content lock. Real PostgreSQL tests revoke a manager while edit/delete waits; both fail with 403 and retain unchanged content/history. The negative control disables the recheck and reproduces the unauthorized edit, proving the test detects the original defect. The reviewer also identified a saved Perth overnight assignment viewed after a Hobart timezone change; the corrected fallback period lookup and a dedicated test retain its published status.

## Verification

The final exact-source PostgreSQL command is:

```sh
python scripts/run-disposable-postgres.py --postgres-bin <PostgreSQL-16.14-bin> --repo-root <checkout> --cluster-dir <disposable-cluster> -- test team_calendar shifts.test_pr201_b14 shifts.test_pr201_holidays shifts.test_pr201_award_floor shifts.test_pr201_employee_work_base shifts.test_pricing_contract --keepdb --noinput --verbosity=1
```

The runner is committed in the cumulative candidate and prints source commit and a source-tree fingerprint. Final result: **98 passed, zero failures/errors/skips**. This includes all 55 calendar tests (34 previous contracts plus 21 new acceptance/concurrency cases) and 43 required holiday/pricing guards. Earlier overlapping runs of 34, 94 and 55 tests are retained separately and are not summed. The deliberate synthetic audit failure stack trace verifies content rollback; it is not a failing test.

Strict module import/cycle checks and architecture boundaries passed; 14 import-graph unit tests passed; migration drift reported `No changes detected`. The offline public-holiday reconciliation passed without modifying legal calendar or rate data. It continues to report explicitly pending regional 2027 declarations; no unannounced date is presented as certified. Shared calendar transport tests passed 3/3 in dependency commit `f8d1a2eb7e05828a0854fe238c58eaea35aa3572` (root equivalent `955a5950`).

Portable raw outputs and hashes are in `evidence/calendar-closeout-20261130/manifest.json`. No production account, external delivery or provider was used. Package C remains on HOLD; no main merge or deployment is authorized by this record.
