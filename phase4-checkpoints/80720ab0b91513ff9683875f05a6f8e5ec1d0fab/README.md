# Wave A Expo expense receipt recovery

Previous exact product source recorded in backup: `492dabcd1af162b10dec5c88d22a66fc9f1c3592` (tree `e4da1caac9bc68e32f0a817174d5c6752f352f41`).

New exact product source: `80720ab0b91513ff9683875f05a6f8e5ec1d0fab`.

Expected tree: `ec9639cef2b8ffe7711369f109dc7af197992439`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Actual Expo /finance/expenses/:id/receipt and existing FinanceAccess, real RNW and Paper with local synthetic collection read. 503 no false missing or raw diagnostics; keyboard reload performs one fresh read in synthetic fixture. Confirmed not found gives Expenses, access denial gives Finance. Invalid route and Explorer make no read; stale previous-account response ignored. Existing attachment button and receipt destination unchanged; visible label matches accessible name. Eight candidate and four baseline mounted browser scenarios, five scoped Axe scans zero, 107 mounted tests and Expo TypeScript passed. Long supplier, amount, evidence wording and filename fit 320/160%; 390 healthy image byte-identical, independent visual GO. No real picker/upload, native device, payment or extra route destination credit.
