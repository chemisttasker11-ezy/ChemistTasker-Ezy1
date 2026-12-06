# Apply existing app-lock guard to Expo sign-in verification

Previous exact product source recorded in backup: `51ac8f314c3a1a377729b5e4e2d42e8008c7b53e` (tree `97eaf48a0eab8f690d0a6edeab163206488ed9af`).

New exact product source: `cf1988a132d466bbb9079ed9ccd4f83a4da2e5b7`.

Expected tree: `f32bab46688e594ffe67a9582270f5af2d8cc64a`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo sign-in verification app-lock guard

- Separate product checkpoint `cf1988a132d466bbb9079ed9ccd4f83a4da2e5b7`; tree `f32bab46688e594ffe67a9582270f5af2d8cc64a`; parent verification-only commit `51ac8f314c3a1a377729b5e4e2d42e8008c7b53e`, before that integrated `aec4d32` on current reviewed main `5695f0b`.
- The only production change swaps the raw RN sign-in verification window to the existing `GuardedModal`. Close action, request-close handler, animation, CAPTCHA markup/callback, and the inner accessible modal grouping remain unchanged. Guard already preserves children and disables locked native descendants/keyboard-accessibility and system dismissal until unlock.
- Actual JSX plus real guard in synthetic Node host: signed-out/unlocked overlay opens normally and can close via the existing control or system dismissal; a transient native lock masks descendants without tearing down the modal, exposes the existing lock cover, and prevents dismissing it with system back. Unlock restores the verification view and intentional close. No real auth tokens, network or provider action.
- Exact `cf1988a` focused Expo regression 305/305 with no skips (23 files, including 15/15 lock finding and native picker checks). Expo TypeScript passed. Exact Shared Core output rebuilt without source changes.
- Prior pre-guard Expo app tree exported 306 static Web routes offline (exit 0). First guard checkout retry using shared external symlink modules compiled server and client but failed static `admin-invitations` with `useWorkspace must be used within a WorkspaceProvider`. Module-resolution trace shows both the separate baseline app root for global layout and guard app roots for consumers in the same bundle; not established as a product regression or a pass. Physical dependency checkout with isolated Metro cache is the warranted retest (below when finished).
- No additional scoped-route credit. No push, hosted checks, install, real sign-in, or Android/iOS device acceptance. Installed acceptance still needs an owned Android/iOS run through normal signed-in, interleaved locking/backgrounding and safe dismissal.

## Exact isolated rebuild outcome

Retried exact `cf1988a` after making a private physical hardlink copy of the same installed dependency bytes (no shared cache writes), resolving the package-local link to exact locally compiled Shared Core, and starting Metro with a fresh temporary cache. Offline production Web export exited 0. Both client and server bundles came from local `node_modules`; 306 HTML routes exported, including `login.html` and the previously failed `admin-invitations.html`. Physical-worktree TypeScript also exited 0. The mixed-root failure did not recur; no app workaround, output mode override, or JSX/provider changes were used. This is a Web compile/static-render pass, not installed native verification.

Exact product/source present. Fresh isolated Expo Web static export succeeded for 306 HTML routes, including login and admin invitations. No environment workaround in product, no installed-device sign-off or new route credit.
