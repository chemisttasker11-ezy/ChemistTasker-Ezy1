# Wave A Expo worker booking recovery

Previous exact product source: `237deb802153718bc4dfcd12e3d958248f16079d`.

New exact product source: `c4e57ccc8ce2ae4bace36cf3c4b3ed12f33040fc`.

Expected tree: `05ea788c60f9a9d805acf30c36c46a38b812373b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Expo 56 focused Node tests passed, including held reads, malformed responses, same-scope retry and session/access cases; parent independently reran 34 relevant assigned-board cases. Expo typecheck passed. 27 mounted renderer cases on actual worker wrappers with synthetic data (320 enlarged and 390), with keyboard recovery, minimum 44px controls, denial clearing private content and retained last-loaded rows clearly marked on transient errors. Exact internal scope preserves route intent, not adjacent boards. Healthy hierarchy and established palette preserved; independent visual review found legible warnings/actions and no brand loss. On definite denial private rows, prior details and History rating dialog clear, without changing the independently scoped Booking Outcomes flow. Existing action destinations continue own current authorization; no invoice/payment/booking/rating submitted, no live data, native device or full journey acceptance.
