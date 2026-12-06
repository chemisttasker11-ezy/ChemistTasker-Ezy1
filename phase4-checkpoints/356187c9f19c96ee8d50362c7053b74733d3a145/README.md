# Wave A kiosk staff PIN recovery

Previous exact product source recorded in backup: `dacc611ed8ea3a0e4d0f6cbe605227943e51c0b2` (tree `5d7d56cd1f51d4877147a8f97687bb600d33f418`).

New exact product source: `356187c9f19c96ee8d50362c7053b74733d3a145`.

Expected tree: `1f7b36dab0a9df38fc74a342860fa26b6b26f223`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact paired online renderer with a local mocked QR-only outage. Keyboard Go to staff PIN focuses the existing authorized form, never submits; locums without staff PIN get truthful next steps, and unbooked locum payment still requires manager approval. Existing revoked, offline, manager, ready and mixed sync behavior unchanged. Isolated renderer build and typecheck; 17 Chromium tests passed, scoped Axe clean in 320px/150% and 1280 scan regions. New focused baseline exposed both missing actions. Two matched ready controls pixel-identical; independent visual GO. No live hardware, installed Windows or route increment.
