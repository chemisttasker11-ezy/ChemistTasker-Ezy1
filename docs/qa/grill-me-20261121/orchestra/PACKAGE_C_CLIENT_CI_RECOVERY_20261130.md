# Complete client CI recovery check

Source: `5d6c124672f01c3f2e7bf34f89fe2cf71a807c5e` on the client recovery worktree. This includes `a72098d53` public/Explorer recovery and the canonical referee transport fixture follow-up. The parent publishes cumulative source separately; these results do not replace its exact cumulative acceptance gates.

The complete shared-core suite passes **888 tests in 117 files**. Each mobile Node cohort declared by `shared_core_consolidation_ci.yml`, including the dependency security script, has run to completion. Workers were limited to two to share local runtime resources; test files and assertions were retained.

| Mobile CI cohort | Passed |
| --- | ---: |
| Dependency exploit and compatibility regressions | 44 |
| Kiosk pairing account isolation | 6 |
| Personal calendar adapter and recovery | 51 |
| Cancellation and referee controls | 60 |
| Calendar, attendance, invoice and workspace contracts | 481 |
| Marketplace and post-shift regressions | 221 |
| Public community browser handoff and native hub preservation | 36 |
| Offline shift cache lifetime and logout races | 137 |
| Private pharmacy preferences and booking fee confirmation | 114 |
| Install, QR, security and next-shift contracts | 73 |
| **Total across these separate cohorts** | **1,223** |

All listed cohorts report zero failed, cancelled, skipped or pending tests. Counts are separate cohorts and may overlap other package records. Machine-readable commands, counts, source and log digests are retained in `evidence/package-c-20261130/client-ci-recovery-summary.json`.

The wider run found two existing next-24-hours wrapper harnesses which lacked the new shared public role exports. Their bindings now execute the real pure shared helper, preserving all their existing filter, pagination, request-order and refresh assertions. The affected full cohort was rerun to 221/221; the calendar/workspace cohort was rerun to 481/481 after the final Home refocus check. The wider shared-core run also found an old empty referee acknowledgement fixture; that fixture now returns canonical context and additionally checks the resulting terminal state, reaching 888/888.

Focused public/Explorer checks pass 41 controls, including actual Vite/Next public pages, preserved Career learning pages and the native Explorer route. Nine PostgreSQL public discovery/sitemap controls pass on PostgreSQL 16 with durable `fsync=on`. Shared, Vite, Next and Expo TypeScript checks pass. The changed native Home and its harness pass ESLint without warnings or errors.

These checks execute shipped client modules with explicit rendering/network/native ports where applicable. They do not claim physical-device, simulator, browser visual, provider, deployment, owner sign-off or final M17 acceptance.
