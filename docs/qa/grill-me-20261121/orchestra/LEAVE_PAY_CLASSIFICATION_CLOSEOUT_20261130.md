# Approved leave classification — GM-06-Q04 / owner row 207

## Original authority and bounded implementation

`codex-handover/research/answers-all-379.txt:207` records **D (Keep all seven types and set pay rules) = recommended**. The GM-06-Q04 recommendation in `research/areas/GM-06-employment-leave.md` specifies annual, sick, compassionate and carer's leave as paid for full/part-time employees and unpaid for casuals; study, other and unpaid leave are unpaid. The continuation owner approved classification from frozen applicable employment evidence, distinct from payable amounts and the unresolved balance decision in row 208.

This change uses the existing `WorkforceLeaveRequest` and its existing approval transaction. It adds no second leave ledger or approval route.

| Saved applicable employee type | Annual / sick / compassionate / carer's | Study / other / unpaid |
| --- | --- | --- |
| Full-time or part-time | PAID classification | UNPAID classification |
| Casual | UNPAID classification | UNPAID classification |
| Missing or ambiguous employee evidence | UNKNOWN | UNKNOWN |

An invoice/ABN or outside booking interval cannot establish employee leave entitlement from a current membership. Such intervals remain UNKNOWN. A request spanning different classifications exposes MIXED with its exact classified intervals. These labels implement the owner's product rule; they are not a remaining-entitlement calculation.

## Frozen evidence and current authority

`workforce/leave_pay_treatment.py` records a versioned `EMPLOYMENT_LEAVE_CLASSIFICATION_V1` snapshot at approval. It includes the exact leave window/type, classification intervals, dated engagement identities/types/effective dates, applicable frozen staff-assignment evidence, timezone and capture time. It deliberately omits pay rates and amounts.

Already frozen staff-assignment terms take priority within their applicable dates. Date-range leave uses unambiguous dated EmploymentEngagement records, with interval boundaries at the applicable local dates. Accepted booking-site timezones remain authoritative for their occurrences, including a generic date-range request over a Perth occurrence after the pharmacy timezone changes to Brisbane. No current mutable membership label fills an evidence gap.

Approval retains the existing leave-row and worker serialization, uses `FOR NO KEY UPDATE` on the worker to permit cross-party actor foreign-key references, and takes the established Membership/Engagement locks before reading dated terms. The existing staffing choices, classification and status commit atomically. The service fetches the current active actor and rechecks current pharmacy delegation after worker/assignment/employment waits. Stale affected assignments, failed evidence capture and revoked management all leave the request pending without staffing audit or classification.

The JSON field is server-owned and noneditable in model forms. Creation and pending-update APIs reject supplied classification fields; repeat approval cannot overwrite the saved decision. Ordinary model writes cannot replace a nonempty classification snapshot. Existing approvals keep the empty default and display historical UNKNOWN; there is no inferred backfill from today's employment terms.

## Timesheets and actual clients

The canonical timesheet builder copies the saved classification into new approved-leave snapshot rows and LEAVE-segment metadata. Old approval rows with no snapshot gain no new source fields, preserving their existing revision-fingerprint inputs. Historical locked revisions keep their recorded classification after employment changes or member removal.

The actual Vite and Expo worker leave history, manager leave history, and timesheet detail screens all display the classification. Mixed intervals show their dates and timezone. The screens state that classification does not add leave pay to reviewed hours or payroll exports and that leave amounts/balances require separate payroll review. Worker history remains accessible without a current membership; account changes and delayed responses are fenced.

**Existing time and money behavior remains authoritative:** `approve_timesheet` still sets reviewed minutes from worked minutes, and `payroll_csv` still exports worked PAYROLL rows from the frozen manifest. A fully leave-covered day with no recorded work remains zero worked/reviewed minutes and contributes no worked payroll-export row. No accrual, balance enforcement, deduction, payroll payment, ABN invoice change or attendance prerequisite is introduced.

## Verification and exact source

Worktree: `/workspace/scratch/08e399605b90/lanes/workforce-hours-leave`; opening commit `5b410bd84baf139b1fa2dc6b91df7ced09b88e4f` contains the already supplied row 206 commit and a local copy of row 142's already integrated prerequisite. **Only the new classification commit should be integrated; do not duplicate local prerequisite 5b410bd8.**

- PostgreSQL 16 regression: **92 tests passed, zero skips**, frozen delta `347c93db655e2cf5dd66560fbac6652bdfc54bf70d3409efc735695df313ea0e`, source unchanged. Evidence: `/workspace/scratch/08e399605b90/evidence/leave-treatment-final-pg-03.log`.
- The final model-form read-only declaration and assertion then passed the **14 focused classification/PostgreSQL tests**, frozen final delta `593a0cdb65cf8a24f5c1d3bd14888e96af807e2a87a0e0ab96214aeb8c4cd759`, source unchanged. Evidence: `/workspace/scratch/08e399605b90/evidence/leave-treatment-final-pg-04.log`.
- Coverage includes all seven leave types across FT/PT/casual; missing/ambiguous/historical UNKNOWN; half-open overnight term changes; accepted occurrence timezone boundaries; invoice/ABN exclusions; current/foreign/revoked manager visibility; removed-member own history; immutable snapshot and repeat refusal; rollback; unchanged worked/reviewed/exported time; locked history; existing staffing, overlap, timesheet state-machine, payroll-export and exact correction-context regressions.
- Forced PostgreSQL races observe `pg_stat_activity` reporting the real worker-lock wait. A concurrent term change is read before freezing, a manager revoked during the wait cannot approve, and opposite manager/worker actors can complete without a foreign-key deadlock. The existing overlapping-approval contract still proves one approval and one refusal. Its barrier now synchronizes only the initial permission checks, with an exact count of three including the winning post-lock recheck.
- Actual client cohort: **21 passed** (nine new actual-screen/helper cases plus twelve existing workforce request/scope cases), `/workspace/scratch/08e399605b90/evidence/leave-treatment-clients-02.log`. Existing Vite manager staffing flow: **2 passed**, `/workspace/scratch/08e399605b90/evidence/leave-treatment-web-regression-01.log`. New cases execute all six production screens and both real classification display components, including logout and delayed historical responses.
- Shared-core build, full Vite `tsconfig.app.json` typecheck, and full native typecheck passed: `/workspace/scratch/08e399605b90/evidence/leave-treatment-shared-build-01.log`, `leave-treatment-web-app-types.log`, `leave-treatment-native-types.log`.
- `makemigrations --check --dry-run`: **No changes detected**, immutable final source, `/workspace/scratch/08e399605b90/evidence/leave-treatment-migrations.log`. Migration `workforce.0014_leave_pay_treatment_snapshot` depends on row 142's `0013_timesheet_correction_context`.
- `git diff --check` passed. Test-only corrections supply current component imports and the actual timing helper; no permission, overlap, publication, payment or source-freeze assertions were relaxed.

## Explicit remainder

Row 208's balance/accrual policy remains unresolved as recorded in `OWNER_TRACE_DELTA_20261130.md`. This slice does not resolve that policy by implication. Hosted/device/visual acceptance and held Package C remain in the consolidated acceptance record.
