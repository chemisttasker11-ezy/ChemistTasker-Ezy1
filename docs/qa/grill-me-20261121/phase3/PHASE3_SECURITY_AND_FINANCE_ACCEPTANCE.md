# Phase 3 security and finance acceptance

Scope: defensive source review and authored synthetic business regression. No external penetration testing, real identity submission, real provider payment/refund or production interaction.

| Boundary | Source/control evidence | Remaining proof |
|---|---|---|
| Worker/pharmacy identity | Awaiting-payment vs confirmed booking tested in backend; authorization still checked on actual routes. Government photo settlement queues deletion after commit. | Render/cache/notification parity, storage/file-byte purge and applicable history treatment. |
| Marketplace enquiry replay | Regression observed original wrong target success with one authorised synthetic buyer and two discoverable listings; fixed by checking stored receipt against the authorised listing and buyer. SQLite and PostgreSQL regression/concurrency passed. | Continue buyer/seller scenarios and ordinary client retry; no restricted categories enabled. |
| Invoice initial retry | Expo recovers accepted-shift source and optional defaults independently, with scoped messages and preserved draft. 45 finance/default component checks and TypeScript passed. | Installed role and actual PDF/share journeys. |
| Concurrent charging and cancellation | Approved bands, exact pricing, source locks and regular/late payment compensation traced. Verify only in synthetic settings until provider authorization. | Reconcile the exact-cent ledger through test-mode provider callbacks; preserve manual bundled partial-review fallback. |
| Payroll and leave | Commercial floor preserves higher applicable rate. Payroll opt-in doesn't gate core workforce; standalone leave inputs and concurrent approvals on baseline PostgreSQL. | Actual type-specific roster/export and access, particularly concurrent revocation and replay. |

The owner approved marginal repricing for the standard A$50 two-date bundle reduced to one A$30 date: the A$20 difference is the basis, not an equal share. The owner clarified that the timing percentage applies separately to total agreed worker payment. There is no platform refund for the pharmacy cancellation in the final 24 hours; for an otherwise eligible earlier cancellation this worker percentage is not deducted from the platform A$20. Provider reconciliation and prior-day ledger behavior are not accepted. Current partial settlements still route through support review; no partial provider execution is activated by this record. No-show thresholds/restrictions and the financial-retention start event still require clarification. Staged provider authorization and production sign-off are open.

On the first Phase 3 source tree, 33 focused PostgreSQL finance cases passed with no skips: locum pricing, posting purchases, cancellation concurrency and cancellation finance. This uses isolated provider doubles, not live or staging providers.
