# Wave B connected public-to-worker sign-in proof

Previous exact product source recorded in backup: `d41b73ad426bfe31f695be11a620af8dac09b261` (tree `240b9fab4d109077a58daf6f62ceaedc1e2fa016`).

New exact product source: `0410253a21dbd94f7606828a8f036a09ff28e6b4`.

Expected tree: `3cd360e5e63ba128c393a7f4b66c6b0ae30a03e3`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Test and documentation only. Locally built production Next and Vite via actual same-origin rewrite; no browser-substituted app document. Synthetic signed-out public /dashboard to canonical login with consistent CSRF and synthetic HttpOnly fixture session, then actual Vite pharmacist workspace and fixture-scope confirmed shift. Loaded and reloaded successfully, exactly one synthetic login, signed-out direct protected entry returns to Next with no worker data. Three Chromium tests, two scoped Next Axe clear, 320/140% and 1440/100% arrival/reload plates byte-identical. Independent visual GO. Existing Web pharmacist shift detail, affected by previous shared patch, separately revalidated in candidate with three exact Chromium and two scoped Axe: terminal, transient and healthy. No route delta, backend authentication assurance, whole J01, hosted, installed or deploy.
