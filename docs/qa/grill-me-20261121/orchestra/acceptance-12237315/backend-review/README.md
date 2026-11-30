# Backend review of source 12237315

This review is bound to published head `122373156634b4ba0ec309bf20a4166eef00022a` and tree `8f92730f5f63d37a80501aabf275074606816727`. GitHub's Shared Core merge checkout `5d4cc896da3f37e528e4620438426c4d35aab9e6` has that identical tree and the expected B/C parents. Other reviewed jobs checked out the published head directly.

**The full backend job failed.** The historical referee correction's Kernel/domain cohort passed 964 tests with 61 expected skips. Pharmacy contracts 20, promoted contracts 1731 with 166 expected skips, and public hub 31 also passed. The subsequent Attendance group stopped at its fifth command: kiosk pairing 10 tests, 1 error. Its remaining nine commands and all four later workflow steps did not execute in that hosted job. The precise failure and all 24 observed runner cohorts are retained in [backend-evidence.json](backend-evidence.json) and the timestamped [failure excerpt](shared-backend-failure-log-excerpt.txt).

Separate completed hosted receipts are successful: Shared Core PostgreSQL 9 producer tests and 2124 concurrency tests; serializers 1840 on PostgreSQL with zero skips and 1840 on SQLite with 205 expected skips; finalization 77 on PostgreSQL with zero skips and 77 on SQLite with 9 expected skips. SQLite-only transitional adapter subprocesses also passed 3, 9, 9. These overlapping cohorts are never added into a unique-test total.

[skip-map.json](skip-map.json) maps the actual SQLite skip counts back to the same source's predicates and matching PostgreSQL test IDs. The two omitted subscription cancellation races independently passed on real local PostgreSQL 16.14, fsync on, against the clean same-tree source. Their additive workflow registration is a separate follow-up. The live isolated ClamAV test and both actual SDK/browser methods have separate source-bound companion receipts; the browser uses intercepted synthetic DOM and does not establish live provider acceptance.

## Bounded fixture repair

The original failure was reproduced before editing. An observer that called and rethrew from the real notification service exposed `no such table: notifications_alertevent`. The manually created fixture omitted three current notification dependencies. Atomic notification creation rolled back, causing the missing notification assertion.

Local repair commit `f84c9a3f6c8ba17e3293aa921eae5278656f5835` changes one fixture file, adding the three real tables and stricter model-derived cleanup. The existing owner test now also checks the actual issuer token and code-free protected routes through transport-only observers. Recipient authorization, preference reads, issuer-only code lookup and post-consumption rejection execute unchanged.

All 14 standalone Attendance/kiosk subprocess commands passed with zero skips on this patch. [pairing-fixture-repair.json](pairing-fixture-repair.json) binds that dirty-source execution to the subsequent committed patch by an identical diff SHA256 and fixture blob `ed6956c9efb5e6877a807a04253816f4f85829ba`. Before, diagnostic and after log hashes are preserved. This local result does not convert the hosted 122 failure into a pass or certify a later cumulative candidate.
