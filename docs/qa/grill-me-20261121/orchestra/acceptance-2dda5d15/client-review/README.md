# Current architecture, shared core and client gates

Source `2dda5d155c578cf191db422968598e6308ef23d8`, tree
`038830417a93d107b3c5e063c14e0e1a8b9fe032`.

All seven reviewed jobs in [Shared Core Consolidation run 46512039580](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039580)
completed successfully. Their actual checkout was synthetic PR merge
`e1f3f638fe2389326a579c0f45a390e1ac5b83cd`, independently verified to have the
same tree and ordered parents B `f3496d2f` then C `2dda5d15`. This is source-tree
equivalence, not a claim that these jobs literally checked out the C head.

| Job | Observed result |
| --- | --- |
| Architecture, 142177657283 | Fourteen import-graph controls, five dependency controls and one API-cutover control passed. The strict graph, runtime ledger, architecture boundary, package convergence, transport/type ownership and API-cutover audits passed. The previously failing ledger check is closed on this source; no graph allowance was relaxed. |
| Boundary, 142177657971 | Six controls passed, followed by the strict shared-core boundary audit. No new client bypass was accepted. |
| Shared core, 142177657753 | Eight inventory controls and 888 tests across 117 files passed; typecheck, build and packed shared-core artifact completed. |
| Next, 142178745085 | Separate cohorts of 11, 14, 2, 33 and 2 passed, with typecheck and production build. |
| Vite, 142178745197 | Separate cohorts of 27, 3, 99, 49, 4, 1, 133, 14, 51, 110 and 110 passed, with application typecheck, source visual/boundary audits and production build. |
| Mobile, 142178745159 | Separate cohorts of 44, 6, 52, 61, 487, 221, 36, 151, 120 and 73 passed, with lint, TypeScript and installed dependency verification. The 151-test cohort includes all ten actual Login/TextField controls and all four OfflineBanner controls; each passing test name is retained in the JSON. |
| Kiosk, 142177658077 | Five Rust tests passed; binary/doc-test targets contained zero tests. This is the Linux Tauri test gate, not physical Windows kiosk acceptance. |

All reported Node test cohorts have zero failures, cancellations, skips and
TODOs. The Rust suite has zero failures or ignored cases. Frontend/mobile
jobs verified and installed the freshly packed shared-core artifact checksum.
These are separate, sometimes overlapping executions; they are not summed into
a unique project-wide coverage count.

The [machine-readable record](review.json) retains command-level summaries,
actual checkout receipts, step conclusions and named focus/banner regressions.
Backend and PostgreSQL gates are reconciled in the separate backend review.
Installed native, browser screenshot and Full Isolated QA acceptance have their
own records. A source visual audit is not screenshot inspection, and the banner
component tests do not establish its appearance on a disconnected physical device.
