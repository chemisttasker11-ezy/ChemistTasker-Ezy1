# M10 — Employment and leave
- Own staff/internal roster only: seven approved employment types with pay rules, expiring terms notice and roster block, contracted-hours difference warning only with ChemistTasker payroll.
- Decision 52: manager explicitly chooses how affected shifts are handled before approving leave; preserve paid/locked/confirmed work and require proper replacement/cancellation authority.
- Decision 27: leave notices and clash warnings; balances are post-launch (26). Shared-core and Vite/Expo parity; Next only if owning route. Keep timesheet and posted bookings separate.
- Test overlap, overnight, locked periods, permission, expiry, concurrency, notice replay and payroll on/off; full Senior Package at completion.
My call: confirm or change: do not silently remove or reassign any confirmed booking; keep existing explicit manager guard until replacement option is fully implemented. No deploy/merge; local visual/native gates remain.

## Decision 52 retained-assignment coverage correction
My call — confirm or change: retained leave assignments remain untouched for the existing timesheet/payroll paths; coverage calculations count only the actual non-leave segments. Query approved leave once for the pharmacy and relevant workers/window, subtract half-open overlapping intervals, retain pending and adjacent leave controls, and deduplicate assignment IDs. No new migration or automatic cover posting/reassignment. The existing M11 cover workflow must be adapted to preserve the source assignment before opening replacement cover; do not misuse the historical reassignment API. Targeted roster revision tests added; CI pending.
