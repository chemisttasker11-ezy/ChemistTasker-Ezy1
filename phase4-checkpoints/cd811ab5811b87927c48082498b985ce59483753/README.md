# Give Expo root crash recovery a working support option

Previous exact product source recorded in backup: `59ed5a1f97aa1b65aedcda1f6d2f2235ee546d7b` (tree `2b75d219589e2341cbdbe15be8a27c889c22d9f4`).

New exact product source: `cd811ab5811b87927c48082498b985ce59483753`.

Expected tree: `a956ee18f7c7b886fda8fd30c021117f204882f4`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Expo root crash: reachable support without changing routing

- Before: canonical `59ed5a1f97aa1b65aedcda1f6d2f2235ee546d7b`. A root crash kept the real retry, but only told users to contact support while normal app routing was unavailable. The adjacent router-confirmed 404 already has a guarded canonical home action; no duplicate route change.
- After: `cd811ab5811b87927c48082498b985ce59483753`, tree `a956ee18f7c7b886fda8fd30c021117f204882f4`. Existing retry stays primary. A second intentional action opens the same published support address without prefilled account, draft, exception or other data. A selectable address is always visible, including where the external mail app fails silently; rejected handoffs leave simple status and a retry. No implied assurance about account state.
- Baseline VM: 1/3 existing healthy contract passed; 2/3 expected failures for missing support action. Candidate: 27/27 exact Node tests, including existing Expo auth/restoration, unmatched route and eligibility guards. Expo TypeScript verified with the exact Shared Core built in the isolated checkout (temporary symlink-to-stale-compiled-core diagnostic deliberately excluded).
- Browser: matched exact product root boundary JSX and styles before/after through React Native Web; actual RNW interaction, loopback, simulated error and mocked Paper text/safe area/OS email launcher. The packaged Outfit/Inter files applied. 320×570 at 2× and 390×730 at 1×: keyboard, explicit one launch with exact address, selectable address, safe no-handler status, horizontal overflow and app retry. Two scoped Axe runs with no WCAG2A/AA violations. Matched healthy frames are byte-identical at both widths. Existing navy/violet palette and primary action hierarchy retained, no added motion.
- Not tested: physical Android/iPhone or actual email handler/install; no email was sent. This is a cross-route root component, not added route coverage or release sign-off. No main/PR/staging change.

Independently reviewed compact and default React Native Web frames: primary violet Retry remains dominant; outlined Email support and selectable address are readable. No native launcher or release claim.
