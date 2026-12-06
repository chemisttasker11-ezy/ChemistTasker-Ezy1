# Wave A public reference link recovery

Previous exact product source: `c5e12118e09fee28cf78c00bfa0088ffe0bffcfa`.

New exact product source: `237deb802153718bc4dfcd12e3d958248f16079d`.

Expected tree: `53bd22231a6ce25c7a3e4da8de42462334aa4d47`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Built Next and TypeScript plus 58 focused Node tests. Ten focused browser scenarios at 390 and 1440: signed decline-to-questionnaire, temporary failure same-link retry, invited account login return, signed 403 and 404 recovery. Controlled expired/withdrawn link displays no protected/editable content. Contact support uses a token-free same-site route and no-referrer; no message or response submitted. Four scoped Axe main-region checks had no violations. Independent visual review: all six healthy/outage baseline and candidate pairs pixel-identical; brand and layout preserved. Shared Vite consumers still use prior behavior; Next wrappers alone opt in. No installed, live records or end-to-end outreach claims.
