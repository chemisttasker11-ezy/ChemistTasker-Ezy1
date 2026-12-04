# M3 attendance, timesheets, PIN and kiosk completion

Base: reviewed packaged candidate 8f529acb285888b8f91483dd67dbbb82b191b907; independent wave 1 branch. No merge or deployment. Owner review required after full gates.

## Approved change list from Appendix C
- Confirm optional Expo locum location stamp, >15 minute flags and clock-out notes.
- Confirm per-entry set as rostered, worker correction challenge, paid/unpaid break and missing clock-out warning.
- Verify spreadsheet export and own history scope.
- Keep server/native 5-try 5-minute PIN lock, 4–6 ASCII digit validation and birth-year refusal, scoped manager reset/unlock, existing offline authorization limits.
- Repair combined-tree web tests for the new PIN manager child; ensure pharmacy selection cannot carry old PIN rows or confirmation into another pharmacy on web or Expo. Add regression tests for late responses and selection changes.
- Improve status feedback, touch targets, focus, loading/error/empty states on the affected manager screens, using standing UI rules. Next owns public routes, not the signed-in attendance page; verify routes without duplicating business logic.
- Verify email-only kiosk/security codes and B63 security candidate.

## My call: confirm or change
Keep existing offline trust expiry; never claim that an online reset instantly changes an offline kiosk. Disable actions when the current list is not trusted. Existing payroll and roster behavior remains intact. No migration or new offline authority unless an approved functional gap requires one.

## Verification
Light Senior Review during changes. Full Senior Package and exact candidate vs baseline PostgreSQL attendance/workforce, shared-core, all three architecture audits, API/OpenAPI/URL/Celery drift, web and Expo tests/build/typecheck/lint at completion. Real native Android/iPhone, Windows kiosk offline and agy screenshots remain owner-local gates. Prior candidate 257/257 PG attendance, 41/41 PIN, Rust 5/5 and prior release build are historical evidence only.
