# Verify offline saved changes and distinguish a failed read from empty

Previous exact product source recorded in backup: `a449c27bc364dd4d68039af0e7d540fb2e1fe947` (tree `815fc2f691c349d5447b3fb6a3e666f9d8e3a36c`).

New exact product source: `406d90428d1e72b90881743985b18471e6148e03`.

Expected tree: `49c7074ef660e87e7d1b5f5b51ff38165a75896b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Offline changes that may still be waiting
Five mounted Chromium scenarios verified: actual banner Review opens the displayed draft, true empty is preserved, read error hides the false empty, 320px/140% web offers clear phone guidance with no device queue scope, and signed-out entry redirects. The healthy saved view PNG is byte-identical d248411f…. Four Offline Banner Node regressions, full Expo TypeScript and both integrated strict audits passed. The only shared panel change is the display branch: same queue, replay, security scopes and action callbacks. No queued draft was sent, discarded or edited in these tests. Not installed/native or live sync evidence.
