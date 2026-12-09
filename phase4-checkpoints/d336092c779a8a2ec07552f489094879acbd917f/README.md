# Phase 4 W245: case-export access before the form

Source `d336092c779a8a2ec07552f489094879acbd917f`, tree `294e7faf145e654a70a1b8ad165608d18234d175`; parent `0dce89cb812a8df5df39624fdb7b5183ed54290f`, tree `24843389978f23d1cd781db8c679c6ffa00c37a7`. The patch independently replays from the exact parent.

Staff without case-history view access now see what permission they need and can return to administration without filling a form they cannot submit. The page stays non-cacheable. A direct submission without that authority remains denied and audited. Staff with the required export, history and domain permissions keep the existing explicitly confirmed, redacted export flow; no authority was granted or relaxed.

Two local Chromium browser checks used the actual Django password and authenticator-code sign-in at 390 px. The limited staff member could use the return link by keyboard and sent no export; the authorized staff member downloaded one non-cacheable redacted file. An independent read showed exactly one scoped export and one success audit. 47 SQLite and 36 PostgreSQL support/administration checks passed with zero skips; these suites overlap and are not additive coverage. They include denied POST auditing and the unchanged authorized and redaction contracts.

No route-count change, device test, integrated-candidate approval, merge or deployment.
