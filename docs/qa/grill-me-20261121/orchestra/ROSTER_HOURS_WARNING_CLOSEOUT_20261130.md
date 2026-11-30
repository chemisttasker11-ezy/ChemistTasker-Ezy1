# Payroll roster ordinary-hours comparison — GM-06-Q03 / owner row 206

## Authority and scope

The original answer in `codex-handover/research/answers-all-379.txt:206` accepts showing the difference and warning Tom **only when the pharmacy uses ChemistTasker payroll**. The original question, `research/areas/GM-06-employment-leave.md` under GM-06-Q03, recommends a warning at publication and contracted versus rostered hours on the roster. This continuation preserves the seven-day period, existing publication review, and existing employment sources.

`workforce/roster/hours_comparison.py` adds a non-blocking `CONTRACTED_HOURS_DIFFERENCE` warning for active accepted part-time staff. Dated, unambiguous ordinary-hours patterns take priority; the established effective weekly-minutes setting is a fallback when no dated agreement exists. A missing/ambiguous pattern is not guessed or prorated. Differences include fewer/more weekly minutes and a changed daily pattern despite equal total minutes. A known agreement with no assigned shifts compares against zero.

The compared roster contains internal employee PAYROLL assignments. Invoice, timesheet-only, outside bookings, released cover history and pharmacies with payroll disabled do not acquire this warning. Planned paid breaks remain inside the paid span; the canonical planned unpaid duration is deducted once. No rate, entitlement, actual attendance, invoice, leave balance, or pay amount changes.

## Existing publication authority

Both roster HTTP adapters use the same validator and existing warning keys. The actual Vite publish-review dialog and actual Expo publish screen display the worker, rostered minutes, agreed minutes and difference. Their existing explicit acknowledgement allows publication. A changed agreement invalidates the old warning key; the published audit keeps the exact reviewed comparison.

Publication extends its existing sorted worker mutex to eligible part-timers with zero assignments. The existing weekly work-settings writer now shares the User `FOR NO KEY UPDATE` then Membership lock order used by employment writers, and checks current actor scope again after waiting. This protects reviewed weekly agreement data without blocking cross-party foreign-key references.

## Evidence

- PostgreSQL 16: **53 tests passed, zero skips** in `workforce.tests.test_roster_hours_comparison`, `test_publication_contract`, `test_employment_lifecycle`, and `test_assignment_freeze`.
- Frozen opening source: `e77a721e25aeaca8be46ee0612cc8a60376acc04`; delta SHA-256 `f6e50c66b38699031a67d33cef86b02893339793189e98d1e18f3d6d8676f89a`; closing source unchanged. Evidence: `/workspace/scratch/08e399605b90/evidence/roster-hours-final-pg-02.log`.
- Real concurrent transactions verify publication refuses while an employment writer holds the worker lock, including a zero-assignment worker. The actual weekly-settings API also holds that mutex and renders the prior warning stale after its update commits.
- Actual client components: **2 tests passed** via `env -u NODE_PATH node --test scripts/roster-hours-warning.test.cjs`; evidence `/workspace/scratch/08e399605b90/evidence/roster-hours-clients-01.log`. Both clients submit only the exact acknowledged key for the displayed revision.
- Positive and negative manager scope, invoice/non-payroll exclusions, both difference directions, equal-total pattern changes, retained audit, changed-source refusal, and cross-adapter replay are covered. `git diff --check` passed.
- Two initial fixture corrections are included: the pre-existing acknowledgement mock now supplies the actual empty break-plan slot fields, and the legacy scalar test explicitly supplies an unpaid duration when retiring a new plan. No production break rules or assertions were relaxed.

## Remaining boundary

This is a roster planning warning, not an overtime or minimum-pay calculator. The leave-balance policy disagreement in row 208 and held Package C remain separate. Device/visual acceptance remains in the consolidated acceptance record.
