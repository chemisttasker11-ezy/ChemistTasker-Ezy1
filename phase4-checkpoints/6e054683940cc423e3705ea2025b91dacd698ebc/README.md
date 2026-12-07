# Prevent competing Public sign-in redirects

Previous exact product source recorded in backup: `a6d670116fc6e6d22ff533d08ea346d6ceb5620f` (tree `4709ce56a5580d5817d9d826934ae7a705f1d4f4`).

New exact product source: `6e054683940cc423e3705ea2025b91dacd698ebc`.

Expected tree: `2933b8be0863a61912a14d5197437ae88b6b2bea`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Local synthetic browser acceptance only. Authentication provider policy and styling are unchanged. No merge or deploy.

## Prevent duplicate Community sign-in navigation
Against the previous runtime, a held loopback Community document reproduces two requests and an aborted first request after one successful Login POST. On the final production build, explicit credential routing owns the destination across the session remount; the warm-session observer no longer cancels that document or rewrites an already consumed destination. Existing mobile verification takes priority over a recent redirect marker; 503 still allows an intentional retry. Exact final focused rerun: six passes, two each for held cold handoff, 503 retry and warm mobile gate with a recent marker. Production Next build and TypeScript passed. No auth-provider, eligibility, visual, database or installed-device changes.
