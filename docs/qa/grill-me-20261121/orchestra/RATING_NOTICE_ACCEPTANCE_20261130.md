# Rating notices and recipient inbox — 30 November 2026

## Source and owner answer

Implementation: `fe7b81ad8b074ec47511ee8c49faa221a8878a82`, based on the published continuation candidate plus backend recovery `f06c5564`.

Owner answer 292 / GM22-24 requires app notices for ratings and email additionally for public restrictions. This slice implements the ratings portion. Private pharmacy/worker blocks remain private; it does not implement Package C incident sanctions.

## Implemented behavior

- Initial ratings, changed ratings and occurrence-specific repeat feedback write a durable event and generic in-app receipt in the same transaction as the rating. Notification transport starts only after commit. A receipt write failure rolls back the domain write; retry cannot strand a successfully saved rating without a notice.
- Initial, identical update and repeat retries are deduplicated. Repeat feedback retains its private immutable answer, without creating another star rating.
- Every rating kind is app-only, including historical pending email records. Private comment text, star values, repeat answers and assignment details are absent from notification body/payload.
- Worker destinations are account-owned. Pharmacy destinations and recipient selection use current canonical manager authority, including explicit organization scope and roster capability. Revoked, communication-only, inactive and unrelated managers are excluded.
- `GET /api/v1/ratings/received/` returns the authenticated worker's rating receipts. `?pharmacy_id=N` requires current authority for that pharmacy. There is no arbitrary worker selector. Responses include pagination, aggregate repeat counts and `Cache-Control: no-store`.
- Rating writes, pending prompts and pharmacy reports now use the same current capable manager scope, replacing the older any-admin shortcut. This grants no pharmacy selling or unrelated permission.
- Shared clients export `fetchReceivedRatingsService({pharmacyId?, page?})` and `ReceivedRatingsPage`. Notification actions are `/dashboard/ratings` or `/dashboard/ratings?pharmacy_id=N`. Web/mobile screen integration is owned by the browser lane.

Composition binds the ratings-owned signal to the existing notification catalogue receiver. Ratings do not import notification implementations, and startup remains registration-only.

## Verification

| Check | Observed result |
| --- | --- |
| Full ratings domain, notification foundation, foundation startup/dependencies and signal registry on PostgreSQL | 74 passed; zero skipped/failures/errors |
| New rating notice/receipt acceptance tests within that run | 12 passed |
| Existing private-block row-lock/concurrency cases within that run | Executed on PostgreSQL, not skipped |
| Shared receipt transport and existing mapping suite | 6 passed in 2 files |
| Shared TypeScript | Passed |
| Strict import graph including cycle and baseline checks | 117 module-level edges, 60 delayed edges, zero mutual pairs; passed |
| Whitespace and Python compilation | Passed |

The initial PostgreSQL run started with the patch uncommitted and finished successfully. The same 74-test command was then repeated against the immutable implementation commit with the retained synthetic schema; the runner recorded `SOURCE_HEAD=fe7b81ad8b074ec47511ee8c49faa221a8878a82`. Its second result was 74 passed in 21.666 seconds. Counts are not added together.

Portable reproduction (install pinned backend requirements and use any PostgreSQL bin directory containing `initdb`, `pg_ctl`, and `postgres`):

```sh
python scripts/run-disposable-postgres.py --postgres-bin /path/to/postgres/bin \
  -- test ratings notifications.test_alert_foundation \
  core.test_foundation_startup core.test_foundation_dependencies \
  core.test_signal_registry_contract --noinput -v2
cd shared-core
npm ci
npm run test:ci -- src/receivedRatings.test.ts src/legacyApiMapping.test.ts
npm run typecheck
cd ..
python3 scripts/module_import_graph.py --check --check-all-cycles --check-baseline
```

The runner is supplied by the integration lane and injects synthetic credentials only. The checked-in settings are `core.postgres_test_settings`; no migration is disabled. Source test files are the portable evidence; scratch raw logs are supplemental.

Supplemental raw log SHA-256 values:

- Immutable-commit PostgreSQL run: `42a3b556ad38103b36eedfb1fb28197e188f405ef7358c10ae6910ddff82657f`.
- Initial PostgreSQL run: `039ae695d049b6c5587bd6a819868232f9871973aee4224387f0b723c4aa3bca`.
- Shared tests: `b732c90eae19bd94b48918343441209b2a589de7a75c51f3715234987c35cb1c`.
- Shared typecheck: `1ff875b4d0304af7478a9cfa75c5e5a4c8c5d7cae3716d0c3052170cbf41d3ad`.
- Strict graph: `8ad60c24b6729c374dc0c58953b1170c58f01622de982415a34b0020316eef5d`.

## Acceptance boundaries

This establishes backend/shared contract evidence for the rating-notice criterion. It does not claim real push-provider delivery, device acceptance or complete A+B acceptance. The generic historical receipt remains in an account after scope revocation, but its destination denies access and no later rating update is sent to that revoked scope. No security gate, privacy assertion, architecture baseline or historical failed-run record was removed.
