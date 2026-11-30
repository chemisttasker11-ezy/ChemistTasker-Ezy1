# Calendar logging and offline attendance error privacy — 1 December 2026

This bounded correction follows static review of the retained Python SARIF at published candidate `78220c643b55e69faf63715ae5e4c402bc6be257`. Its implementation parent is `226d4ca02243208cd4605ec09d699aa85c8fcbb3`, which adds only the separately reviewed recovery startup test correction to that production source.

## Corrected behavior

`team_calendar/tasks.py` logged the membership and birthday date when generating a calendar event. It now records only the generated event's identifier. The event, its audit history, manager access and idempotent generation remain intact.

`attendance/protocol.py` previously handled authored `ValidationError` and database `IntegrityError` together. A database diagnostic could therefore become both the stored rejection reason and the kiosk response. The database-error branch now uses the fixed public message: “Attendance could not be recorded. Contact the pharmacy manager.” Authored validation text retains its existing handling. The existing savepoint, `REJECTED` status, signed evidence, sequence acknowledgement and replay behavior remain intact; no exception diagnostics are newly logged.

No schema, attendance eligibility, financial policy, authorization, timing rule or scanner suppression changes are included. The new controls live in existing CI test modules, so the workflow label lists are unchanged.

## Executed evidence

| Run | Result |
| --- | --- |
| Three new boundary controls before production edits, real PostgreSQL | Three tests in 0.328s: two privacy failures; authored validation passed |
| Affected calendar and attendance cohort after correction, real PostgreSQL | 125 passed, zero skips, 53.686s |
| Exact runtime cycle ledger check | Passed unchanged: zero direct cyclic edges and 36 combined cyclic edges |

The birthday control actually generates the event twice, requires one event and one audit entry, and checks that its application log contains neither birthday date, membership reference, name nor email.

The kiosk control sends a real signed HTTP batch. A real PostgreSQL unique-email violation occurs after the first live attendance write and includes a synthetic private email in its diagnostic. The test verifies rollback of that write, successful application of the second event in the same batch, two durable signed receipts, acknowledgement through sequence two, unchanged account data and a replay that never reapplies the rejected event. It checks the first response, persisted rejection and replay response for the fixed safe text, and refuses attendance warning/error logs. A separate actual clock-out request preserves the authored “No active open attendance session found for worker.” validation message.

The affected cohort was `attendance.test_kiosk_review`, `attendance.test_break_kind`, `attendance.test_pin_eligibility`, `team_calendar.test_api`, `team_calendar.test_closeout` and `team_calendar.test_concurrency`, run with `--settings=core.postgres_test_settings --noinput --keepdb --verbosity 2` on PostgreSQL with `fsync=on`. The architecture check was `python scripts/runtime_cycle_ledger.py --check`.

Raw logs are retained in the recovery workspace's `authority-evidence` directory:

| Log | SHA-256 |
| --- | --- |
| `calendar-attendance-privacy-before.log` | `920dfb4c41406cbd5974278ae9e6f8a5b4dd7db5368f9bf50c72ca7ffbba575d` |
| `calendar-attendance-privacy-after-postgres.log` | `d5584000f1acc2dd80c058c744906bff5fa09f740df85e74c148bf1016ffb0e3` |
| `calendar-attendance-ledger.log` | `ba5739693385f91856e3cb8f2f555aaed805dee794e7854856247eb5de33e2b1` |

These results establish the two runtime privacy corrections. A fresh scan of the next published candidate remains separate from this execution evidence and from the assessment of other inherited scanner results.
