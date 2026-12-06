# Give Public Next a branded route and root failure recovery

Previous exact product source recorded in backup: `35cf8fa0d96f60bf34fc0c82f672ee54fb8050d9` (tree `598980abc769425b2c2d88498972c4772f461f9f`).

New exact product source: `7c420c1cbd17295c04924b2e57dd81ad64108ed7`.

Expected tree: `3c241c26bcb1c5c62707f03fddcef5a4cade22b1`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Public Next recovery, scoped evidence

Source base `59ed5a1f97aa1b65aedcda1f6d2f2235ee546d7b`, exact change `4c088e1fef494d66f3eef50774dfea22b059488e`, product tree `a391947c0e1d287c78e11f61d4ac60082241b6d0`.

- Public group, application, and root document are distinct Next App Router boundaries, with one shared recovery view. Group failure retains the real Public Header and Footer; root failure has its own en-AU document, title, fonts, current explanatory copy and known brand artwork. No provider/router or font-CDN dependency is added. Errors are not exposed as browser-visible exception detail or IDs. Existing editorial, community and approved boards remain untouched.
- Production-mode Next build from the exact product change plus disposable loopback fixtures completed. The isolated browser gate passed 7/7: three real boundaries at 320px/200% and 1440px, one actual home exit despite an unresolved group failure. All six fallback cases checked headings/focus, native controls, visible outline, functioning non-overlapped targets, no horizontal overflow, and scoped axe with no violations. Exact current URL and query remain through one read on retry. Browser and fixture disallowed non-read requests and access off loopback. Root fault was intentionally after hydration; it is not presented as an HTTP 500 on the earlier successful document.
- Initial comparison against baseline showed Next's raw opaque error on synthetic public server failure and generic root body on synthetic client layout failure. Candidate renders the branded recovery view with functional retry and direct home. Healthy Home hero (both pharmacist photographs decoded) and settled Pricing screen are pixel-identical between captured 390px and 1440px pairs after matching both hydration and image readiness. No accepted photo, colour, layout, or typography changes on the healthy controls.
- The independent narrow visual look confirmed whole-word wrapping and readable controls at 320px/200%, unobscured real focus, and both core fallback types. Observed colour contrast against white: navy 15.86:1, body 5.73:1, violet primary 9.21:1, blue focus 4.79:1, secondary border 3.76:1. No motion/dependency/placeholder imagery added. Focus is placed on the static heading, never on a retry action. Existing header/link actions are not changed.
- Synthetic faults were removed; none are in the product commit. A second full production build and typecheck from an entirely separate, clean, non-instrumented worktree at the exact commit passed. No new route evidence count recommended from these fixtures, and no authenticated role, full public journey, physical device, provider, staging, or remote CI acceptance is implied.

Independent visual GO on final compact enlarged, phone and desktop recovery with visible blue focus and existing shell or real wordmark. Four settled healthy captures match in the author receipt; initial unsettled loading frames were quarantined. No new canonical route count from fault-only fixtures.
