# Keep chat filters and public recovery usable on narrow screens

Previous exact product source recorded in backup: `4bf9002f8f11cc9bf8b1c3a58b11d0901971acf4` (tree `6c174a7cb25f31c2f70eafe4ca4b0fa088dd15fe`).

New exact product source: `27f6f3cf2153e586d55eae64ab0bad0ddf9c00d5`.

Expected tree: `a2f1792992eff34abc0d7d8fc0d1f74356923055`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Two exact Expo browser checks, two layout baseline reproductions and six Node chat regressions plus scoped exact TypeScript passed. Actual narrow Explorer plates show the cutoff filter before and the original filter wrapped below after; standard healthy and both error plates are byte-identical. Vite four exact production Chromium and four intended baseline reproduction checks, a production build, and scoped exact TypeScript passed. Matched QR plates show why the compact width fix matters. No credentials, live chat body, send/open, clipboard, payment, auth, or provider interactions. No hosted workflow, merge/deploy or installed/full journey sign-off.
