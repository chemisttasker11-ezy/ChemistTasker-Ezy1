# Historical kiosk rejection response privacy — 1 December 2026

This bounded follow-up starts from published Package C `cce8402e86be25ea85cbfe759a7e70e3913f6814`, tree `c92883768a3bc379fa0a911f3afca9281d8715c2`. The preceding correction prevents new database diagnostics from being stored as kiosk rejection reasons. An older immutable rejection could still disclose its historical diagnostic through an `already_received` response.

## Public response correction

The sole stored-reason response field in `sync_offline_batch` now calls `public_offline_rejection_reason`. That function returns a canonical value from a finite exact mapping or the existing fixed fallback: “Attendance could not be recorded. Contact the pharmacy manager.” An empty reason still produces `null`. It never returns the supplied historical string, matches a prefix or attempts to redact a diagnostic.

The mapping contains 24 exact public strings. The inventory covers the protocol's fixed employee, revoked-device, assignment and unsupported-event outcomes; the verified-kiosk transition branches' device, missing-session and break validation; the nine finite rejection codes from `resolve_attendance_eligibility`; and the fixed recording-error fallback. Exact clock-out, already-on-break and not-on-break validation remains useful on both first receipt and replay.

Offline application supplies `verified_kiosk_event=True` and no online QR/PIN or clock-out-note input. Those online diagnostics are outside this stored-reason projection. The authored open-session error interpolates a pharmacy name, so it deliberately receives the fixed fallback instead of a permissive pattern match. No eligibility decision changes.

Historical `rejection_reason`, payload, signature, timestamps, processing status and hash remain unchanged. The correction changes neither schema nor business application, savepoints, review behavior, sequence acknowledgements or replay idempotency. Existing current-write database-error handling uses the same fixed message constant.

## Executed evidence

| Run | Actual result |
| --- | --- |
| Four boundary controls before production edits, PostgreSQL with `fsync=on` | Four tests, two failures, zero skips, 0.549s |
| Six affected attendance/calendar modules after correction, PostgreSQL with `fsync=on` | 127 passed, zero skips, 53.733s |
| Strict runtime cycle ledger check | Passed unchanged: zero direct cyclic edges, 36 combined cyclic edges |

Both baseline failures were actual signed HTTP replays: one historical database diagnostic containing a synthetic private email, and one known authored reason followed by a private suffix. The original current-write boundary control and expanded actual clock-out/break validation control passed before the correction. There were no baseline errors.

The historical diagnostic control verifies the complete immutable evidence snapshot, signature and canonical payload, refuses reapplication and attendance warning/error logging, preserves `already_received` and the original event hash, and then accepts the next signed event with acknowledgement through sequence two. These evidence and sequence assertions execute before the failing privacy assertion in the baseline. The suffix control preserves an exact known reason while rejecting the same text with appended diagnostic bytes. Actual clock-out and both break-state rejection paths preserve their exact useful messages and replay results without adding attendance writes.

The after cohort was `attendance.test_kiosk_review`, `attendance.test_break_kind`, `attendance.test_pin_eligibility`, `team_calendar.test_api`, `team_calendar.test_closeout` and `team_calendar.test_concurrency`, using `--settings=core.postgres_test_settings --noinput --keepdb --verbosity 2`. The four boundary controls are included in its 127 tests. Both database runs completed with a clean PostgreSQL stop. The architecture command was `python scripts/runtime_cycle_ledger.py --check`.

Raw logs are retained in the recovery workspace's `authority-evidence` directory:

| Log | SHA-256 |
| --- | --- |
| `kiosk-historical-replay-before.log` | `7bf66b630b3e1e91e60bc7996f55ba7b29d9ea6029a6af48e6a152e1fece4d69` |
| `kiosk-historical-replay-after-postgres.log` | `cc18efc3dbaabbb8b930ba5ac500fba55f6373a536a58098eb4519f12b2a960b` |
| `kiosk-historical-replay-ledger.log` | `ba5739693385f91856e3cb8f2f555aaed805dee794e7854856247eb5de33e2b1` |

This is source and execution evidence for the confirmed historical-replay path. It does not replace the next published candidate's acceptance runs or the separate disposition of scanner findings. No scanner suppression is included.
