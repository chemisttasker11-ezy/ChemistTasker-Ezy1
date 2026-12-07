# Verify Public Board submission and align test fixtures with API audits

Previous exact product source recorded in backup: `974bcada4cfc8da4b8cfc4da2c411b28f18c2502` (tree `7bd640bfed158b66a93140a6663aa24f5b51e83b`).

New exact product source: `1bbf93ec1529f29bb423386e071181767128180d`.

Expected tree: `0696e419d022812af771b0934b504effbc1026d0`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Public Shift Board, real synthetic backend
Production Next, fully migrated loopback Django and Chromium at 390px. An anonymous visitor signs in and returns to the same organisation-scoped Board, submits one exact application (HTTP 201), reloads the document, and sees their saved matching receipt. The record omits candidate name and personal details and is not visible to a separate verified worker, who still sees Apply. No mocked API responses or real provider calls. This is one connected journey case, not physical-device or final J04 acceptance.

## Shared Core audit and test fixtures
Both API-version and strict full-tree client-boundary audits passed on the integrated checkout. Updated stale browser fixtures to use current endpoint paths; recorded 14 individually reviewed, existing loopback-only fixtures in the architecture inventory. Neither rule set nor runtime transport changed. Nine audit unit checks and 24 distinct representative production Next browser checks passed using synthetic fixtures; the Community cases used a healthy loopback SSR stub for the final run. Hosted #296 remains unchanged; local passes do not change its badges.

Historical reviewed Windows overlay restoration and the focused native pilot remain separate. No merge or deploy.
