# Fold recovery and release safeguards into the existing Phase 4 plan

Previous exact product source recorded in backup: `122ae95b39a8fecb401140a4cc1033a1bbe0c841` (tree `6c7d65dd90d39094a9e62b9aa5703d9602748c36`).

New exact product source: `59ed5a1f97aa1b65aedcda1f6d2f2235ee546d7b`.

Expected tree: `2b75d219589e2341cbdbe15be8a27c889c22d9f4`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Documentation only; the current functional and independent visual testing obligations stay open.

# Phase 4: Recovery and deployment readiness

This is part of the existing Phase 4 plan, not another phase. Keep the Web, Expo, Public, Kiosk and Design workstreams. Batch by shared recovery pattern and verify each affected route and role. Keep infrastructure work separate from premium visual changes. A code merge is not a staging release or acceptance.

## Scope and order

| Work | Priority and boundary |
| --- | --- |
| Public Next recovery | Add segment and root error boundaries using existing brand and direct retry/home actions; verify actual production-mode runtime behavior. Diagnose the existing blog/news `notFound()` path and response headers before changing code; streaming may commit headers before a later 404. |
| Password reset and activation | Use one read-only preflight backed by the same authority as submission. Preserve the separate eligibility and expiry rules for password reset and invited-worker first-password setup. Do not consume the link, activate a membership, or reveal account information. Still validate authoritatively at submission; recheck expiry and retryable failures separately. Both Web hosts must offer a direct new-link action when appropriate. |
| Public reference links | Reuse the existing recovery for confirmed unavailable references. Test malformed, expired, denied and temporarily unavailable links separately; show a useful safe next action rather than retrying a permanently bad link. Do not expose recipient details or broaden access. |
| Not-found states and assets | Pair branded 404s across Vite and Next without changing established route ownership. Signed-in users return to their authorised workspace; signed-out users get a relevant public destination. Keep existing stale-tab asset retention and manual reload. Serve compact favicons using approved brand art; version or revalidate replaceable assets. Change the legacy contact redirect only if it is permanently retired. |
| Staging gateway and release | #295 is merged on main at `bd8c3526`, not verified deployed. The API JSON 404 requires a release including the backend, not just a frontend restart. After an authorised rollout, verify the exact release record, HTTPS first-hop `/admin` without following the redirect, and JSON status/content type/envelope on one synthetic unmapped API read in addition to smoke/CORS/app-config and Watcher. Do not simulate an outage or upload an oversized body against staging merely to reproduce isolated evidence. |
| Security and performance | Inventory actual response/cache and third-party requests in a separate scoped review. Fingerprinted immutable assets can stay immutable; confirm homepage shared-cache behaviour before changing headers. Evaluate CSP in report-only on a controlled candidate during Phase 4. Require verified coverage of legitimate integrations before proposing enforcement for production. Preserve signed-out session revalidation and cross-tab identity behaviour; a 401 alone does not justify removing a request. |
| Infrastructure maintenance | Treat gateway recreation and shared nginx reload/502 changes as separate operations from a large frontend release. Confirm running image, mounted configuration, routing, recovery and rollback, not just Compose. The production-owned shared proxy requires explicit approval. Downtime reduction follows reliable releases and rollback. |

## One visual language, different next actions

Use the existing Brand, the Genjutsu and existing frontend rules, and platform primitives. Retain branded imagery, palette, depth, typography and approved Job and Talent Boards. Keep operational errors calm and clear. Use matched before/after desktop and phone evidence, large text, keyboard/focus, reduced motion and contrast. Review functional usability, visual sophistication, brand personality and emotional appeal independently.

- Retry a temporary read safely and retain appropriate drafts. Do not show a verified empty result or promise that changes were kept when that is unknown.
- A rejected permission or permanent link should explain the safe next action, not offer an endless retry.
- Preserve a valid intended destination through sign-in without crossing account or permission boundaries.
- For an uncertain write, check its status before allowing another submission. Do not infer success, duplicate a payment or replay a privileged action.

## Acceptance and release order

1. Identify the exact candidate commit and affected app/backend/infra surfaces; reconcile the existing tracker without re-crediting scoped checks.
2. Pass all applicable CI gates for that exact commit. Keep independent visual review, Senior Package Testing, and physical Android, iPhone and Windows kiosk acceptance distinct. No updated screenshot substitutes for a functional check, and no browser check substitutes for a physical device.
3. Verify database and attachment recovery, rollback instructions and the authorised synthetic staging scope.
4. Run the controlled staging rollout only when authorised. Verify external smoke, the specific changed contracts and Watcher, then record the release and get acceptance.
5. Use real connected journeys for organisation administrators, owners, managers, locums, employees, interns, assistants and Explorers, across multiple pharmacies, permission levels and signed-out states. Exercise kiosk and Expo on their actual acceptance targets.

Keep implementation, design feedback and independent acceptance distinct. The standing Phase 4 ownership and no-handoff instruction remain in place. No merge, deployment, production change or outside communication is granted by this plan.
