# Organization roster recovery stays on the selected pharmacy

Previous exact product source recorded in backup: `4da6b090883b3dfe460c816885b8609eee85ec37` (tree `d61fda322b51e1c6b8fdd154bae5767d356d174a`).

New exact product source: `2f0b6970096fafd5c2edcccefaf5ac8a47657bfd`.

Expected tree: `2fc688b9a6a8ee4686563a9e54dc22a28fbb8adf`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Web organization roster recovery

- Exact baseline `0c26006777cc8739f23d657441dcef8f1ab81f2b` inherits verified main `5695f0b0`. Exact isolated candidate `9aeef3d69a6a696b56c61706dcaf144e91b4fab7`, tree `45151c4854719a93111617c2429da3111ffc3aed`.
- One new scoped tracker key: `/dashboard/organization/manage-pharmacies/roster`. Timesheets and My Pharmacies are existing connected destinations; no separate route credit.
- Actual mounted production Vite Chromium selected synthetic site 102 at 320×960, 140% root text, dark theme, and 1440×960, light. A confirmed populated roster renders the branded weekly overview and selected pharmacy, then a real keyboard activation opens the actual Timesheets route with the same pharmacy identifier and exactly one matching fixture read.
- Candidate differentiates a 503 from a 403 and from a confirmed empty week. During the 503 there is no roster edit/plan control or false empty view. Keyboard Retry repeats exactly the same pharmacy/date-window read once, lands focus on Workforce roster content, and renders an empty week only after successful empty response. A 403 performs no additional planner read, hides all roster edit sections, and its sole return opens the organization’s existing My Pharmacies view without carrying the denied selection. A linked site absent from the authorized list never falls back to the other available pharmacy and makes no roster or plan read.
- Baseline characterization reproduces generic retry and enabled Add shift on 403, a planner read despite denial, and silent fallback to a different available pharmacy for a stale link. One ordinary baseline run also observed an extra exact primary read across the failure transition; no fixed count is claimed for the baseline.
- Production Vite build and app TypeScript pass. Chromium 5/5 candidate and 5/5 baseline characterization; scoped recovery Axe name, permitted ARIA attribute, and ARIA value checks passed. Matched healthy desktop 1440 is byte-identical; compact 320 differs by one pixel at x12,y468, no layout movement. Existing visual identity and positive controls retained. Product recovery is scoped to organization route entry, not every post-mount roster state or role.
- Only synthetic fixtures and loopback. No live authorization probe, account or roster writes, new product dependency, deployment, publication, installed-device or full J06 claim. No push.

Integrated exact files match reviewed source. One exact authenticated route. Timesheets destination and My Pharmacies actually reached; no roster mutation, publish or cross-scope permission change.
