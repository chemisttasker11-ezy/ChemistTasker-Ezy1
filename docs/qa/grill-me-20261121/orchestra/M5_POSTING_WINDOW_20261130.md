# M5 posting window recovery — 30 November 2026

Mode: Light Senior Review of the existing cumulative PR280 candidate.

The approved source is `codex-handover/research/answers-all-379.txt`, GM-23-14 (up to six months), and final plan decision 55 / M5 posting criteria. GM-23-13 concerns the same worker for every date; its KEEP answer does not supersede the six-month horizon.

The Django posting service and the shared-core calendar policy still used four months. Vite also had an independent four-month limit based on the device date, memoized for the lifetime of the wizard. The correction extends the existing inclusive calendar-month convention to the last day of the sixth following month and uses the pharmacy's local date. Shared-core now owns the previously native-only pharmacy-date adapter, including the existing state/postcode fallback. Vite and Expo consume that same policy. The server remains authoritative for ordinary/community posting, changed slot and recurrence dates, open roster creation and worker-request publication. Unchanged historical slot edits remain allowed.

Past dates and dates after the approved horizon now have different messages. Draft contents survive a refused recurrence. A pharmacy change or a render after pharmacy midnight recalculates the calendar bounds; native submission also checks the clock at the actual submission boundary. No booking, pay, audience or Package C cancellation policy is changed.

Observed validation on the integrated source:

- Real isolated PostgreSQL 17.12: 37 tests passed without skips, combining posting/date/scope/sibling endpoint controls with the integrated invoice reminder and serializer runtime tests.
- Shared-core posting policy: 9 passed, including month/year rollover, leap day, Sydney/Perth boundary, invalid timezone location fallback and DST.
- Actual Vite timetable callbacks: 7 passed, retaining overnight/equal/malformed time controls and adding six-month recurrence, pharmacy change, midnight and refusal controls.
- Actual Expo posting helpers/screens: 35 passed, including posting scope, late responses, midnight submission, draft retention, retry and single-flight behavior.

The source paths above and the corresponding test modules are the reproducible evidence. Local PostgreSQL 17 is not hosted PostgreSQL 16 evidence; simulated native callbacks are not physical-device layout or GPS acceptance. Final cumulative CI and native acceptance remain separately recorded.
