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

Use the existing Brand, [Genjutsu and frontend rules](IMPECCABLE_UI_UX_RULES.md), and platform primitives. Retain branded imagery, palette, depth, typography and approved Job and Talent Boards. Keep operational errors calm and clear. Use matched before/after desktop and phone evidence, large text, keyboard/focus, reduced motion and contrast. Review functional usability, visual sophistication, brand personality and emotional appeal independently.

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

## Mandatory post-Phase 4 milestones

The following milestones follow the in-scope Phase 4 implementation and polishing work. They do not add feature scope to the current pass or remove its focused regression checks and independent visual review. Final Senior Package Testing, installed-device acceptance and controlled staging acceptance are mandatory before launch. Reporting or recording a milestone does not authorise a merge, deployment or launch.

1. **Optional tailored dashboard during onboarding.** Make it opt-in, role-appropriate and easy to skip. Keep the existing onboarding and role/permission rules.
2. **Contextual first-time user navigator across pages and journeys.** Guide the next useful action where someone needs it. Make it dismissible, accessible and relevant to the current role and screen.
3. **Final comprehensive Senior Package Testing and installed-device acceptance.** Freeze one exact integrated candidate. Verify the full connected persona, platform and state matrix, backend/shared-core regressions, independent visual quality, and physical Android, iPhone and installed Windows kiosk behavior. A browser, simulator or scoped route check is not final acceptance.
4. **Controlled staging acceptance and launch readiness.** After approval for the rollout, verify the exact deployed release, database and attachment recovery, rollback, external smoke, affected production-like journeys and Watcher. Obtain explicit launch approval separately.

### Current execution and coordination

Keep the five established lanes (Web, Expo, Public, Windows Kiosk and independent Design/Visual QA). Assign larger coherent families where ownership is disjoint; test the representative routes and platform/permission variants, then close linked user journeys from entry to verified outcome. Use Genjutsu with the golden rules to preserve imagery, colour, depth, accessibility and each screen's purpose. Avoid new architecture and defer only refinements that do not affect product quality.

Use a single Phase 4 integration owner. Reconcile Claude and Codex changes against the agreed exact candidate at batch boundaries: record role and file scope, candidate or PR SHA, meaningful proof, and overlaps before taking changes. Preserve their verified work; do not reimplement it or let parallel lanes overwrite a shared contract. Keep one concise tracker/receipt per meaningful batch and a replayable GitHub checkpoint. Focused batches continue while hosted CI runs; do not cancel a useful in-flight run just to post the next checkpoint or weaken acceptance criteria.
