# Wave A Public checkout return clarity

Previous exact product source recorded in backup: `356187c9f19c96ee8d50362c7053b74733d3a145` (tree `1f7b36dab0a9df38fc74a342860fa26b6b26f223`).

New exact product source: `200002a820899ff4049a2ce360f4cadc164b8fae`.

Expected tree: `37885738fda9b4b74831487ed1b1f13a51772a11`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact standalone production Next /mobile-checkout-return in local Chromium. Fixes measured title clipping at 320px/130% with semantic H1 and matched visual styling. Payment, checkout and posting_checkout markers give provisional guidance to check in the app or dashboard; nonpayment cancellation referral stays generic. Existing native URI, app-store and web fallback destinations preserved; keyboard web fallback goes to sign-in without propagating provider or referral details. Eight matched baseline and eight final Chromium tests, six final scoped Axe checks zero, build and TypeScript passed. Paired typography, violet actions, desktop card and phone icon retained. No provider call, real payment, installed device or Vite sibling acceptance.
