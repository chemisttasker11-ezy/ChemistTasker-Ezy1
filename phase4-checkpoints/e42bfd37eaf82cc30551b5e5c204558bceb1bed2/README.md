# Verify incomplete reset to sign-in on two Expo recovery routes

Previous exact product source recorded in backup: `364e145453cd89197141246032db2da265026299` (tree `66c7053ae2789b165fa0db7ce3b691c21d6965cc`).

New exact product source: `e42bfd37eaf82cc30551b5e5c204558bceb1bed2`.

Expected tree: `7611c30f8bc0936a1f8c430a9cc81c5835f26bf0`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Expo signed-out incomplete link recovery
An incomplete reset entry now shows its helpful new-link option instead of a misleading password form. The action opens actual Forgot Password, and the existing footer opens rendered sign-in without link data. Existing complete-link form and validation/submit behavior untouched. Two actual mounted Chromium and two baseline controls, final full Expo TS exact Shared Core source; 320px at 140% keyboard Enter/44px action and healthy byte-identical 390px Forgot PNG. No credentials, link values entered, auth traffic, writes, emails, hosted CI, deployment, merge, installed or full recovery acceptance. Integrated client and API checks pass.
