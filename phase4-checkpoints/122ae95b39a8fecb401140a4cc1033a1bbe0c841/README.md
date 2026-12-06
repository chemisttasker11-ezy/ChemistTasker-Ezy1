# Advance the Phase 4 baseline to staging-hardening main

Previous exact product source recorded in backup: `3aef3b10ae08e61d536325c9cf69eb2ec0a80343` (tree `2e233f1ae1b0d5178e3d89bbe0315f94df300a8b`).

New exact product source: `122ae95b39a8fecb401140a4cc1033a1bbe0c841`.

Expected tree: `6c7d65dd90d39094a9e62b9aa5703d9602748c36`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact two-parent reconciliation of the prior Phase 4 source and merged staging hardening PR #295. The merge was conflict free. The Web (including public Next and kiosk renderer), Expo and shared-core trees are byte-identical to the prior candidate. All eight changed paths exactly match upstream, including its staging QA timeout line, retained only inside the inert archive patch (no active workflow on the backup branch). Local StagingGatewayConfigurationTests passed. No new route credit. No staging or production action or installed acceptance.
