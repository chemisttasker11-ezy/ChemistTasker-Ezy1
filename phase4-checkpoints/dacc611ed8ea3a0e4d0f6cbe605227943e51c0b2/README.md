# Wave A scoped Web invoice recovery

Previous exact product source recorded in backup: `5277267e236bbe4013f2df3838e9c97067399f5d` (tree `17324e18a104991e22c34243221f525aabf40180`).

New exact product source: `dacc611ed8ea3a0e4d0f6cbe605227943e51c0b2`.

Expected tree: `5d7d56cd1f51d4877147a8f97687bb600d33f418`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact built Vite pharmacist and organization invoice detail routes using synthetic data only. Confirmed 403 and final legacy 410 offer scoped Back to invoices; 503 retries the same invoice; original managed 404 fallback, 401 sign-in continuation, successful detail, paid design and invoice actions stay intact. Scoped pharmacy survives terminal return. No financial writes. Six exact Chromium checks on baseline and six candidate, four candidate scoped axe checks, six finance VM tests, Vite build. Independent paired visual comparison at 320px/175% light and desktop dark approved recovery; same existing date input clipping in both compact paid controls remains separate. Exact isolated commit tree matched integrated source. No native or full journey acceptance.
