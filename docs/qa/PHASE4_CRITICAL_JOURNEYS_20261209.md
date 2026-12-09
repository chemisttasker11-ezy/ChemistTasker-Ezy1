# Phase 4: critical journeys and payroll rollout rehearsal

This is the step 1 verification record for #294, based on `ab4373fdae2efcde5a4511ec4db79fa0ff85c5ab` (tree `3fdefcfec1975c9983b55abaae3cb74fc32d6953`). The child draft adds a PostgreSQL HTTP regression and this evidence; it does not change product code, release policy, or deployment configuration.

## What ran

- **Production Vite + Chromium:** 27 focused checks passed. Covers the roster manager's same-pharmacy recovery and return, no staff-PIN list read, locked and wrong-role denial, the repeated hour on either side of the QLD/NSW border, cancellation workspace and invoice continuity, and removal of access when permission is lost. The browser suites use hermetic HTTP fixtures; separate Django/PostgreSQL tests verify persistence and real authorisation.
- **Expo host:** 111 targeted tests passed with no skips across cancellation screens, attendance, timesheet workspace and entry scope, and approval-state/clock display policy. This is not installed-device evidence.
- **Disposable PostgreSQL 16:** 97 focused tests passed, no skips. Includes the new authenticated HTTP rollout rehearsal plus rostered recovery, cancellation list and finance/admin history privacy, and optional TFN cover. The rehearsal refused locking the old approved projection, forced recalculation and fresh authorisation, then exported exactly 120 and 360 minutes with stable CSV bytes.
- **Existing evidence on the same product source:** 214 PostgreSQL checks and 14 focused browser checks from the independent review. These totals are not cumulative; the runs overlap. The production Vite and Next builds and Shared Core TypeScript passed.
- **Hosted checks on parent #294:** [frontend browser, Vite/Next wiring and appearance](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48308188674), [serializer matrix](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48308188775), [Shared Core and backend gates](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48308188597). Check the child draft's own run separately. Skipped or pending jobs do not count as passed.

## Payroll rehearsal sequence

1. Inventory affected **open** payroll periods and verify their latest timesheet revisions. Leave already locked history alone. If the approved projection predates the routing change, the application must reject locking before settlement.
2. Recalculate the affected periods. Confirm the revision increases and the approved sheets return for review. Preserve the recorded punches, and review counted time separately across midnight.
3. Reapprove the **new** revisions with an authorised manager. The prior revision is not an acceptable approval, and a worker cannot approve their own sheet without manager authority.
4. Lock the reviewed and reapproved periods, then download both CSVs. For the synthetic Sunday 22:00–Monday 06:00 shift, the expected allocation is 120 minutes to the first period and 360 to the next, 480 in total. Re-download both exports and confirm the bytes are stable.
5. Before any real rollout, rehearse the migration/restore on an authorised restored copy, inventory affected open periods and explain reapproval to managers. The rehearsal in this draft does not inventory or modify production data.

No device testing, staging change, payment, notification delivery, or merge is in scope.
