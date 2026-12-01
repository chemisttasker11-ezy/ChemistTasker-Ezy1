# Phase 3 security and finance acceptance

Scope: defensive source review and authored synthetic business regression. No external penetration testing, real identity submission, real provider payment/refund or production interaction.

| Boundary | Source/control evidence | Remaining proof |
|---|---|---|
| Worker/pharmacy identity | Awaiting-payment vs confirmed booking tested in backend; authorization still checked on actual routes. Government photo settlement queues deletion after commit. | Render/cache/notification parity, storage/file-byte purge and applicable history treatment. |
| Marketplace enquiry replay | Regression observed original wrong target success with one authorised synthetic buyer and two discoverable listings; fixed by checking stored receipt against the authorised listing and buyer. SQLite and PostgreSQL regression/concurrency passed. | Continue buyer/seller scenarios and ordinary client retry; no restricted categories enabled. |
| Invoice initial retry | Expo recovers accepted-shift source and optional defaults independently, with scoped messages and preserved draft. 45 finance/default component checks and TypeScript passed. | Installed role and actual PDF/share journeys. |
| Concurrent charging and cancellation | Approved bands, exact pricing, source locks and regular/late payment compensation traced. Verify only in synthetic settings until provider authorization. | Reconcile the exact-cent ledger through test-mode provider callbacks; preserve manual bundled partial-review fallback. |
| Payroll and leave | Commercial floor preserves higher applicable rate. Payroll opt-in doesn't gate core workforce; standalone leave inputs and concurrent approvals on baseline PostgreSQL. | Actual type-specific roster/export and access, particularly concurrent revocation and replay. |

Existing owner-clarification items: bundled partial-refund allocation, no-show thresholds/restrictions, and financial-retention start event. None are silently superseded. Security approval, staged provider authorization and production sign-off are open.

On the first Phase 3 source tree, 33 focused PostgreSQL finance cases passed with no skips: locum pricing, posting purchases, cancellation concurrency and cancellation finance. This uses isolated provider doubles, not live or staging providers.
