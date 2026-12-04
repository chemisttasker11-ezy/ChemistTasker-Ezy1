# Populated Package C recovery fixture

Base: `053fc6e9b` with the separate readiness-inventory commit `1c0b0caf1`.
This change extends synthetic recovery preparation. It is not a completed
dump/restore, deployed staging rehearsal or final release acceptance.

## Candidate-only extension

The existing `scripts/rehearse-candidate-recovery.sh` order is retained:
historical main migration and seed, pre-upgrade archive, candidate migration,
original-column inventory, candidate-only seed, candidate archive, candidate
restore and exact comparison, baseline restore and exact comparison, then the
original-data upgrade comparison. Neither that script nor
`compare-recovery-inventories.py` is changed.

The old fixture already populated encrypted identity, a paid checkout with its
active reservation, and two invoice revisions with PDF rendering. The candidate
phase now also creates and verifies:

| Recovered domain | Preserved facts |
| --- | --- |
| Remaining-window cancellation | Released original assignment and accepted 30-minute break; original case/occurrence; distinct unpublished replacement slot with a 15-minute break; immutable mapping, replay key and retained action. The slot must still agree with its frozen mapping. |
| Referee request | Distinct candidate/referee identities, current captured recipient, contact fingerprint, open request slot and expiry. |
| Foundation history | Actual synthetic pharmacy-to-organization change with the canonical bounded before/after snapshot, reason, affected owner and permanent domain event. |
| Retained financial identity | Canonical invoice-linked identity archive, seven-year requirement and unresolved clock marker; decryptable expected identity and encrypted database representation. |
| Personal calendar | Canonical consent and synchronization services, exact device/consent identity, sequence 7, seven-day window and two private busy intervals. |

The cancellation and referee rows are direct synthetic preservation fixtures;
they do not claim to run the user cancellation/invitation journey. No provider
or notification delivery is performed. Candidate model imports remain inside
candidate functions: the historical checkout still executes only
`seed_baseline`, `verify_identity` and the generic `inventory` functions copied
from the candidate. The encrypted historical identity contract is unchanged.

In addition to the unchanged whole-table/column/constraint/sequence comparison,
candidate verification checks that the PostgreSQL triggers for cancellation
mapping, cancellation action and support domain history remain enabled.
Financial identity's existing save protection is an application-level model
guard; this change does not incorrectly describe it as a PostgreSQL trigger.

## Independent failure controls and local proof

The original candidate fixture passed its old invoice/identity verification but
failed the new populated-C control: it created zero replacement mappings.

After the extension, seven real PostgreSQL controls passed with zero skips in
5.285 seconds on the unchanged source. They require all five new domains;
reject a missing referee request, missing busy intervals and a changed
foundation relationship; exercise real SQL immutability/uniqueness/positive-time
constraints; and reject an intentionally disabled history trigger. The trigger
is restored in a `finally` block and the test transaction is rolled back.

The regression harness adapts only the fixture's `ct_release_` database-name
guard to Django's separate loopback `test_*` database and still requires
`APP_ENV=test` and PostgreSQL. The actual release rehearsal retains its original
guard unchanged. Outbound HTTP is forbidden during the regression cohort.

| Evidence | SHA-256 |
| --- | --- |
| `evidence/m17-recovery-fixture-20261201/before.log` | `8675deeb8a765fdc0ab575359097a7e165e2fb41a3abeb9d57e8fd67d55b3d82` |
| `evidence/m17-recovery-fixture-20261201/final.log` | `59db4b9b7134b3bf119ac3af3c46a56e1af6e24c58528914c42dd2cececae588` |
| `backend/core/test_recovery_fixture.py` tested content | `3872075660777d812bb30d17f872076ffd16b868c648edb843ee778d7c93193f` |
| `backend/core/test_recovery_package_c.py` tested content | `c6babdee3cba63704db8312ff99d434bb646ad25f78527c545871b9e8540090c` |

The safe main fetch succeeded at
`1f00f6b4c8e9f9d85f94110741211998b38c7465`; it is an ancestor of this candidate.
The local embedded PostgreSQL bundle provides the server but no `pg_dump`,
`pg_restore` or `psql`, and Docker is unavailable. No replacement toolchain was
installed, and no local full backup/restore is claimed.

Root integration must register `core.test_recovery_package_c` in the PostgreSQL
gate and run the existing release-acceptance recovery workflow on the final
frozen cumulative head. Preserve both actual archives, inventories, restored
candidate verification and baseline rollback evidence. A successful fixture
cohort is not a substitute for that hosted rehearsal.
