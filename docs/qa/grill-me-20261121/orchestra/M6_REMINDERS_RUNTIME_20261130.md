# M6 invoice reminders and runtime compatibility — 30 November 2026

## Source and approved behavior

Implementation is on the cumulative PR280 source, with local commits `23ae60f`, `71d169c`, and `529cf83`. The approved rule is final plan decision 4 and answers GM08-Q02/GM17-Q13: one automatic reminder four days after sending, plus an issuer-confirmed manual reminder with an optional note and the invoice attached. The superseded area research's seven/fourteen-day suggestions are not used.

The canonical `invoicing.Invoice`, frozen finance revisions and `worker_finance.Delivery` remain the owners. Migration `worker_finance.0009_invoice_reminder_delivery` adds a purpose and request receipt to Delivery, preserves a conditional unique original invoice/version, and separately enforces unique reminder intents. Existing delivery and publication readers explicitly select the original purpose so an uncertain reminder cannot downgrade a successfully sent invoice or publish an unsent revision.

`worker_finance.tasks.send_due_invoice_reminders` selects original provider-accepted deliveries at least four days old. The integration owner adds its hourly email-queue schedule. Legacy records with no genuine send timestamp are not assigned a fabricated automatic deadline; their issuer can explicitly send a manual reminder.

`POST /api/v1/finance/invoices/{id}/remind/` requires authentication, the issuer, a current version, a UUID intent and confirmation. The optional note is limited to 2,000 characters. The recipient is taken from the saved invoice. Paid, void, unsent and stale revisions are refused. The invoice is locked and eligibility is rechecked before a durable SMTP claim. A definite PDF/preparation failure may be retried with a new attempt identity under the same request; an uncertain SMTP acknowledgement cannot be automatically resent. Original Send and reminder intents remain separate.

Vite and Expo use the shared-core finance operation. Their confirmation screens show the recipient, revision and attachment, preserve the original note/request identity after a failed response, stop double taps, and ignore late results after an account change or unmount. Pending acceptance is not presented as delivered email.

## Failure-led runtime correction

Actual legacy invoice PATCH tests exposed a DRF 3.18 conditional-uniqueness change: a read-only nullable `source_assignment` was being required on manual lines. An explicit read-only null default handles ordinary input; nested partial validation also supplies server-owned existing/null provenance to validators only. The value never enters writable validated data, and the database assignment uniqueness constraint remains enforced. Tests cover manual categories, forged client provenance, nested invoice PATCH, protected generated lines, zero manual super and previously queued frozen attachments.

## Observed validation

| Gate | Result |
| --- | --- |
| Actual migrated SQLite: reminders, original delivery, real SMTP protocol, full invoice integrity, serializer runtime and finance tests | 166 tests; passed; 31 explicitly skipped contract-only/PostgreSQL cases |
| Fresh isolated PostgreSQL 17.12: reminders, serializer runtime and original invoice delivery races | 26 tests; passed; zero skips |
| Shared-core finance API payload tests | 5 passed |
| Actual web and Expo reminder TSX callbacks | 12 passed |
| Existing web finance CSV/worksheet behavior | 6 passed |
| Existing mobile finance/navigation behavior | 48 passed |
| Shared-core TypeScript build and web TypeScript check | Passed |
| Migration drift | No changes detected |
| Runtime import scan | 115 module edges, 60 delayed edges, zero direct cycles, 37 combined cyclic edges; integration owner regenerates source-line inventory |

The PostgreSQL tests include competing manual/automatic reservations and concurrent replay of one intent, plus original invoice send/payment interleavings. SMTP checks use a loopback server that never forwards mail, including actual MIME, rendered PDF text, provider rejection/lost acknowledgement and duplicate suppression.

Reproduction commands, using the resolved backend runtime and synthetic test environment from the existing CI workflow:

```sh
python backend/manage.py test worker_finance.test_reminders invoicing.test_delivery invoicing.test_smtp_protocol invoicing.test_integrity invoicing.test_serializer_runtime worker_finance.tests --settings=core.contract_test_settings
python backend/manage.py test worker_finance.test_reminders invoicing.test_serializer_runtime invoicing.test_delivery_postgres --settings=core.postgres_test_settings
python backend/manage.py makemigrations --check --dry-run --settings=core.contract_test_settings
```

Client commands:

```sh
cd shared-core
node node_modules/vitest/vitest.mjs run src/domains/finance/api.test.ts
node node_modules/typescript/bin/tsc
cd ../frontend_web
node --test src/pages/finance/invoiceReminders.test.mjs src/pages/finance/m4WorksheetDownload.test.mjs
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json
cd ../frontend_mobile
node --test scripts/m4-finance.test.cjs scripts/finance-workspace-states.test.cjs scripts/horizontal-tab-consumers.test.cjs
```

SQLite schema creation ran the complete migration graph; a retained disposable test database accelerated the failure-led rerun. The PostgreSQL run created a fresh private database and applied migrations. Local PostgreSQL 17.12 is not evidence of hosted PostgreSQL 16, staging, real inbox delivery, native device layout, or production acceptance. No remote branch publication, merge, deployment, real payment or live email was performed in this lane.

## Remaining M6 scope

The source review separately confirmed missing subscription renewal grace/warnings and no configured platform checkout GST invoice generation. Subscription grace is being implemented in its own coherent batch. No unverified tax rate, issuer identity or payment-tax configuration is invented here. Cancellation-pay invoice lines depend on the canonical M8 cancellation decision/service. These reminder results do not certify the entire M6 milestone.
