# Verify shift applications and attendance recovery across Phase 4

Previous exact product source recorded in backup: `bba9d9ba41574dd126d7a3166bb1c2cd7fffdbfd` (tree `7dd0e1de3835a1e644d25438f55e01b8298620d7`).

New exact product source: `974bcada4cfc8da4b8cfc4da2c411b28f18c2502`.

Expected tree: `7bd640bfed158b66a93140a6663aa24f5b51e83b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Expo Shift Board application
On a mounted React Native Web fixture with synthetic transport, an eligible user could tap Apply again while the first request was unresolved. The exact-worker-screen action now disables while pending and closes the pre-repaint gap. Role authority and current screen ownership remain required. Verified selected pharmacist submit and reload, 503 with one explicit retry, a role-denied pharmacist without a write, successful submission and reload from the actual Other Staff route, and the actual Explorer route refusing a disallowed detail with a working Upgrade option.

## Web roster recovery
A delegated roster manager without Manage Staff can open the exact NSW pharmacy review, confirm one selected overnight correction, reload the saved 7h record, and return to the same pinned queue. UTC browser display does not shift the pharmacy-local time. Locked review cannot write, and staff denial makes no workforce request. Browser uses a stateful synthetic fixture. Eight exact Chromium results passed and three new scenarios each passed two repeats.

## Kiosk recovery
Three renderer checks passed using a hash-verified build and matching inputs. A reopened kiosk does not retain manager unlock, worker detail, or auto-resend the failed upload. Explicit retry sends the same event for manager review; a failed queue read cannot claim approval or clear the protection. Comparable screenshots remained byte-identical and Axe found no violations in that checked scope.

## Isolated QA fixture repair
Three local test suites now pass all 148 cases against the changed screens (post-shift, offer requirements, and marketplace alerts). This repairs stale test imports and checks the current permission boundary without relaxing assertions. This has not rerun hosted isolated QA; remaining failures are not cleared.

Public seeded proof and full hosted/installed acceptance remain separate. No merge or deploy.
