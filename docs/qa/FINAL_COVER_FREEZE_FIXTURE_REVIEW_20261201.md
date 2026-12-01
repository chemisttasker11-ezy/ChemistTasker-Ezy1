# Final completed-cover freeze fixture review — 2026-12-01

## Result and source

The sole remaining failure from the fresh final PostgreSQL aggregate is closed by
a test-only positive-fixture prerequisite. The bounded follow-up passed **72 tests,
zero failures, zero errors and zero skips in 17.257 seconds** on actual PostgreSQL.

- Reviewed base: `44f73c5d1f5f54df3941aaf1945a027d016901d9`.
- Tested correction: `d38157d3e16dc1a1afba54c994bc045fa1a9edaa`.
- Tested backend tree: `54c3ebac15baf288038eecf88891d2f5b80f216e`.
- Backend was clean and unchanged before and after execution.
- Run interval: 2026-12-01 07:59:26–08:02:53 UTC, including fresh schema creation.

The original aggregate remains **2,711 tests, one failure, zero errors and zero
skips in 1,350.193 seconds** on backend
`af1564572c2777f4234823366b66cc6fe8cc3b1e`. This follow-up resolves that one residual
fixture failure; it is not a repeated whole aggregate or a hosted acceptance run.

## Cause and bounded correction

`CoverAssignmentFreezePostgresTests.test_abn_cover_approval_preserves_its_existing_recording_workflow_after_freeze`
expects `INVOICE` after manager approval and an unchanged frozen manifest. Its call
to `cover(approve=False)` bypassed the shared helper's later assignment-rate setup.
No pharmacy rate was supplied either. Current completed-work approval correctly
retains an unpriced assignment as `TIMESHEET_ONLY` pending price review.

The correction adds only a comment and two setup statements inside this positive
test: set the pharmacy weekday rate to `73.50`, then save that field. The existing
fixture fixes the cover to Thursday, 2026-10-29, 08:00–09:00 in Australia/Brisbane
and supplies a complete verified ABN profile. This establishes the priced invoice
precondition before freezing, through the existing production rate resolver.

No production code, shared fixture, expected result, test skip, concurrency event,
timeout or manifest/consent assertion changes. Removing the two new setup
statements makes the entire test module AST identical to the reviewed base.
The independent CI reviewer reproduced that comparison, traced the real fixture
and rate-resolution path, and reported no source blocker for the immutable commit.

## Actual PostgreSQL execution

From `backend`, with the existing hermetic Python runtime and `DEBUG=true`:

```sh
python manage.py test \
  workforce.tests.test_assignment_freeze_postgres \
  attendance.test_cover_terms_acceptance \
  attendance.test_cover_terms_review \
  --settings=core.postgres_test_settings --noinput --keepdb --verbosity 2
```

| Module | Executed | Result |
| --- | ---: | --- |
| `workforce.tests.test_assignment_freeze_postgres` | 4 | Passed |
| `attendance.test_cover_terms_acceptance` | 33 | Passed |
| `attendance.test_cover_terms_review` | 35 | Passed |
| **Total** | **72** | **Passed, zero skips** |

Counts come from actual Django execution, including dynamically generated routing
controls. The earlier planning count of 53 covered directly declared test methods
only; it was not the executed count.

The full freeze module retains both paid-fulfillment/freeze lock-order cases and
both completed-cover frozen-manifest cases. The unchanged attendance controls
cover missing pharmacy and weekday rates, zero and below-floor assignment rates,
below-floor provider segments, exact single price resolution, manager-set rate
authority, explicit worker consent, consent replay and ownership, unaccepted
invoice exclusion, manager approval without worker acceptance, incomplete ABN,
TFN/local-staff precedence, and unpaid invoice/draft duplicate prevention.

The fresh disposable database used PostgreSQL 16.14 under `/tmp`, with `fsync=on`,
`synchronous_commit=on` and `checkpoint_timeout=1min`. Migrations and Django system
checks completed; the test process exited zero and PostgreSQL shut down cleanly.

## Retained evidence

Raw evidence remains local under `/workspace/scratch/329b5223d4bc/`.

| Local file | SHA-256 |
| --- | --- |
| `final-tmpfs-pg-a2a2c28b.log` — original aggregate | `7503c8a66101f6d58b9b4f96581ebf4da6747006e941d2ba67000148287140e1` |
| `final-cover-freeze-pg-d38157d3.log` — bounded actual test output | `2fd49f05196403b4be1c98166ddd9ef064a57104439f129e1096a5bbc8ecb956` |
| `final-cover-freeze-pg-d38157d3.json` — command/source/result manifest | `99390baf42429cec616fbfd08ffd342cf30736ef623fadca1e877ec14a6eb862` |
| `final-cover-freeze-pg-d38157d3-server.log` | `b8b28c191cdc09ad52ed653ff54455376f8cff2fd3293fa8b110e35c0d173ad2` |
| `final-cover-freeze-pg-d38157d3-capacity.jsonl` | `bd9caacbb4e610e4c865045dc79978501ea4a88d10b29d67dd6d55cc913e7b83` |

Only the reviewed test prerequisite and this concise evidence document are
committed. No remote mutation was performed by this review lane.
