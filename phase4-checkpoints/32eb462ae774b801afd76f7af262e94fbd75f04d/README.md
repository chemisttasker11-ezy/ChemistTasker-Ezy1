# Verify private memberships and exact Chat-link recovery

Previous exact product source recorded in backup: `afdf620c41014c0cda6211bd9869a84959b7b369` (tree `d910832cea9fd9d90cd4208798cc8b372833302d`).

New exact product source: `32eb462ae774b801afd76f7af262e94fbd75f04d`.

Expected tree: `628d77783add17c1a773ef63cf7dc2870d4f4c4c`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Expo memberships
The existing role wrappers now fence invitation and membership rows by current account/session, give a clear same-scope Retry for transient or malformed reads, and show useful profile/sign-in actions for denial or expiry. The exact signed-in return remains supported by the real login sanitizer on an expired session. A partial failure does not unlock invitation decisions or show a false empty inbox. Healthy before/after captures for the three roles were byte-identical. Eleven final mounted Chromium, fifteen auth-return Node tests and Expo TypeScript passed. No section claim for the unmounted standalone admin-invitations path; no real membership change.

## Web Chat
An older authorised link outside the first inbox page now verifies its exact conversation before fetching history or opening a live channel. Missing, denied, malformed or mismatched targets do not show another room as the requested one; the authorised inbox remains a working exit. Existing account-wide authorisation policy is unchanged, including other authorised pharmacies; pharmacy selection only sets the relevant default. A wrong-role route does not initiate route-owned conversation/history reads. Existing global unread badge requests remain outside the route. Ten final new route checks and twenty existing Chat browser cases passed on the production Vite bundle; Vite build and TypeScript passed. Both matched 390px and 1440px authorised Chat captures were pixel-identical. Earlier combined test assertions around route canonicalisation and global badge reads were corrected without claiming that exploratory run was green. Synthetic accounts and transport only, no real messages or writes.

Integrated version and strict architecture audits passed. Scope is six routes, not final acceptance. No merge, deployment, or change to pilot or draft #296.
