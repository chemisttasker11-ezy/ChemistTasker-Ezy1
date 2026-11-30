# M8 cancellation navigation appearance review — 30 November 2026

Mode: Light Senior Review of the ten failed Windows desktop appearance fixtures.

**Disposition: these ten intentional sidebar differences are individually reviewed and accepted for regression comparison.** The original appearance run remains failed. This is an engineering visual disposition for exact stored PNGs, not owner release sign-off, cumulative Package C acceptance, accessibility certification or a prediction that a later hosted run passes.

## Exact evidence and source

| Item | Immutable identity |
| --- | --- |
| Product source actually rendered | `e4c05826fbd1c3cb68f79b7a0da4b07bdce66897` |
| Original Windows workflow / job | [46414445560 / 141833444838](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46414445560/job/141833444838), attempt 1, final test retry 1 |
| Original appearance result | 14 expected/passed, 10 unexpected/failed, zero flaky, zero skipped; one 24-test cohort |
| Saved artifact | `15376661179`, `vite-appearance-artifacts`, 114,502,970 bytes |
| Artifact SHA-256 | `e7182fdfc9785b2c5246d64613af98167fb2f833ef7a203e94f70515a1ea304d` |
| JSON report | `test-results/appearance-diagnostic.json`, SHA-256 `818bd106a49d36d6b689395920d77b332f99c9b7843d0afa0fe0dfd59d5e8ae6` |
| Original job log | 8,860,044 bytes, SHA-256 `d0e407c4bcb3e207c8c2dca3d633baa24f9b61c41529d2c662b168fe1e1a175a` |
| Reader source used for reconstruction | `3c2e67c64dad02f55ebd8f7901b4e3b1f6f3128a` |
| Reader workflow / preparation | [46419662176 / 141851239137](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46419662176/job/141851239137) |
| Full reconstructed inventory | 42 individually verified log groups, 30 PNGs, 6,313,472 bytes, ten failed fixtures, zero omitted images |
| Prior reference policy | Immutable approved main `25ef200f0c32b2b6fc764a4d05a648b604038794` plus the existing separately reviewed chat and shift-filter overrides |

The read-only reader checked the original GitHub run/job/artifact identities, archive size/digest, report digest, final retry and finite fixture inventory. The cloud reconstruction then independently checked every group digest and every PNG's complete canonical base64, byte count, SHA-256, signature and 1440 × 960 dimensions. No partial stream was treated as a complete image. All thirty full images were displayed and visually inspected individually in the review lane. The integration lead independently reconstructed and viewed the chat-dark expected, actual and diff as a representative second review.

The reader's 43 successful jobs are data validation and transport evidence, not 43 product tests. Its source remains separate from the rendered product source. The later test-only reader child `c9fca8e3bc201aacef50b77fcb60d677d8ffa887` also passed its hosted self-test in [run 46420510224, job 141854147253](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46420510224/job/141854147253). That log explicitly confirms refusal of a corrupt surviving chunk even when intact recovery bytes are available. It does not relabel the reconstruction above as a different source.

## Requirement and implementation correspondence

The current owner task requires real Vite and native access to canonical cancellations, no-show responses, disputes, appeals and retained history. Original owner decisions **D04** and **R04D** establish authorized manager cancellation and manager-approved worker requests; the original decision register is preserved at `docs/qa/grill-me-20261121/orchestra/evidence/package-c-20261130/PR184_OWNER_DECISION_REGISTER.md`. **GM15-08/13/24/25/37** in `codex-handover/research/answers-all-379.txt` require in-app agreement, the worker response, appeal/reply windows, protected evidence and visible shift outcomes. These decisions justify an accessible entry to the implemented workflow. They do not constitute owner approval of every future visual change.

At the rendered source, `frontend_web/src/navigation.tsx` (blob `836162fc798498f7e3c07fe019a49a3e9b8f8c3e`) adds **Cancellations and incidents** for owner, pharmacist, other staff and authorized pharmacy/organization personas. It targets the canonical `/dashboard/booking-cancellations` route. The actual `main.tsx` registration keeps the board and case under `ProtectedRoute` and the shared authenticated dashboard. `features/cancellations/routes.test.mjs` contains actual navigation/route controls, including Explorer exclusion; this document does not claim to have rerun those functional tests.

`M08_VITE_IMPLEMENTATION_SLICE_20261130.md` records the previously implemented workflow and its independent functional evidence. The pixels reviewed here concern its navigation entry only. The source comparison from rendered `e4c05826` to preparation parent `49908cc1d8b814273b260b8e1e639e9de1dd407c` is four commits ahead, zero behind, and contains only test fixtures and documentation. Product UI, fixture renderer and appearance assertion source did not change in that interval.

## Individual pixel findings

| Fixture pair, both 1440 × 960 | Observed change | Preserved visible content |
| --- | --- | --- |
| Chat, light and dark | The cancellation row appears after Manage Invoices; Discover and its lower entries move down by one row. | Conversation list, team heading, messages, composer, toolbar and selected Chat state show no highlighted difference. |
| Invoices, light and dark | The same pharmacist sidebar addition and lower-menu reflow. | Summary cards, amounts, tabs, invoice rows, actions, filter geometry and date-input borders/icons show no highlighted difference. Full expected/actual images were also viewed; the supplied diff retains the pre-existing narrow native date-text mask. |
| Invoice review, light and dark | The owner sidebar gains the row after Invoices; Discover, Talent Hub and Learning Materials move down beneath the modal backdrop. | Review drawer width, invoice data, payment summary, controls, modal backdrop and page body show no highlighted difference. |
| Pharmacy overview, light and dark | The same owner sidebar addition and lower-menu reflow. | Pharmacy heading, team/attention cards, tabs, quick actions and page spacing show no highlighted difference. |
| Pharmacy settings, light and dark | The same owner sidebar addition and lower-menu reflow. | Settings tabs, payroll/shift-request toggles, explanatory content, edit controls and page spacing show no highlighted difference. |

Across all ten diff images, highlighted changes are confined to the sidebar entry and affected lower-menu text/icons. The fixed Logout footer remains in place. Lower menu items move below the initially visible scroll area; this image review does not claim an additional executed scrolling or keyboard journey. The footer implementation is byte-identical to the earlier approved source.

The dark captures retain a **pre-existing low-contrast global header candidate**: pale workspace/page labels sit on a pale background. It is present in both expected and actual images, is unchanged by this patch and was also recorded in the earlier chat review. It remains a cumulative accessibility item. No contrast ratio was measured here, and this document neither declares a measured WCAG failure nor approves that styling.

## Recovery provenance

The original image manifest/summary were intact, but four framed chunk streams had a missing index. Four additional prefix-bearing lines were not framed as valid records (original log lines 2801, 2987, 3170 and 3354). The reader preserved that incomplete-log status and accepted alternate bytes only after the complete PNG matched the original BEGIN/END byte count/hash and every surviving observed chunk.

| Image | Missing original chunk | Matching original source used |
| --- | --- | --- |
| Invoice review, light, expected | 8 | Same artifact `playwright-report/data/50a3f74df194484d7aa039256e73386a9a5c9109.png` |
| Invoices, light, actual | 17 | Original JSON report's `actual` attachment body |
| Pharmacy overview, light, actual | 24 | Same artifact final-retry `pharmacy-overview-light-1440-actual.png` |
| Pharmacy settings, light, actual | 20 | Same artifact final-retry `pharmacy-settings-light-1440-actual.png` |

The source report/archive supplied every recovery. No regenerated screenshot, later candidate, image edit, guessed pixel, partial base64 or separate reference artifact was used. The manifest stores exact ZIP paths, image IDs, missing indices, original/reader identities and group-to-job hashes for all thirty images.

## Narrow application and retained gates

The ten reviewed actual PNGs are committed unchanged under `frontend_web/e2e/reviewed-appearance/cancellation-navigation-20261130/`. Its manifest binds each prior expected image, reviewed actual image and inspected diff by full SHA-256.

`scripts/apply-reviewed-cancellation-navigation-appearance.mjs` follows the existing separately reviewed reference mechanism. It requires the exact ten names, fixed provenance and a checksum-pinned manifest; it verifies the old reference hash and new PNG hash, byte count and 1440 × 960 header before copying anything. A different original reference is a new review requirement and fails closed. `--check` validates without copying. The script never captures a page or selects current output automatically.

The workflow continues to capture and upload immutable-main references, then applies the existing chat and shift overrides. One additional step applies these ten reviewed desktop PNGs before the original candidate comparison. The other fourteen current references remain unchanged. Original failed runs and their artifacts are preserved. The failure diagnostic's reference-policy text is updated to describe this additional override; its selection, parsing and output logic remain unchanged.

No test, viewport, reporter, screenshot assertion, skip, readiness condition, native date-text mask, pixel threshold or comparison tolerance is removed or weakened. A later differing candidate still fails. No product source, database migration, A/B branch, main ref or production environment is modified.

This patch has cloud source/object/PNG-integrity review evidence. The local runtime remains unavailable; the new apply script and the next full Windows comparison have not yet been executed at this preparation checkpoint. After integration, the hosted comparison must run against its actual checked-out source. Full Senior Package Testing, physical devices, staging/rollback, outstanding provider/owner obligations and final release approval remain open.

## Exact per-image hashes

All rows were viewed as full expected, actual and diff images. These hashes also identify the original failed-run evidence; replacing a reference does not erase the failure or convert it to a pass.

| Stored reviewed actual filename | Original expected SHA-256 | Reviewed actual SHA-256 | Inspected diff SHA-256 |
| --- | --- | --- | --- |
| chat-dark-1440-chromium-win32.png | `1c5b779b0f468dbe1aa7107d89fce9552c6d41d8e95444ee64f767d9abcaf308` | `e08b29bf424834899279c00f6c73a84381b32c90747ed8e233ab4178528f0469` | `aa3e3131ca29111bda4dbbb8d9c6079fb4c24b4b7e7ffe21cf650cc895cdcf16` |
| chat-light-1440-chromium-win32.png | `d585b035446bd08829242f164a850497292bea9c1c96d2ef8ed29e99320d32dd` | `e22cad6a315e446bfdfe7f9815647dfa6a7a9406a3e80e10f3670c9ae50425d4` | `14f5e0797bb9af3a2f6cbb7489f26358fde14a71b10f72e460f8b0598a0c6f51` |
| invoice-review-dark-1440-chromium-win32.png | `62687baeffd575583b39ff67fdaa1e06aa64c0c783a0c6b8cccfb2c6ba126c74` | `d16781a91c4ceb588f120004189ce5cbc8f61c72e0f82e3c86adbac9e27ab366` | `212a5fdf3a00c8db3e9b83cc71848e6a2521bc15524b88c536e89120044dbb5a` |
| invoice-review-light-1440-chromium-win32.png | `a0824d94244361f43917d0bc64fc5fe00eaecf6a3a18b3a3940ef0eeb7b504c5` | `eaf7f7138e282fa03a33daab689031fa8f7f2878be82b0c545c611d65c7ece1d` | `c499c4ee16f049c4082f3ed168c4158857a906269bda9ddcbc411a5d2f11ab6f` |
| invoices-dark-1440-chromium-win32.png | `f8407b3609ed867e5b6ce88b4fb1c6b228d84ac3e06d0cb44d9babdfac393896` | `08676c7d3c2f2ec30b93fdd9486edd950a665785f5a37762637885c969480da7` | `915318260752442830e902dd54acb244ea14940040bd4f40cb1643d1fd9400bc` |
| invoices-light-1440-chromium-win32.png | `a109396d9d7e33e93de98467c9c58adf9a6a46d3d785527decfc1e79957fbd54` | `f9a46a049b0004f3f222ad3362edb6a308cd5b922ee477dd7ccde14cd80d5167` | `e0d9c11fccea974cba7a47a13aab34ec73468da4b2f20dc80f0690d1ad78c681` |
| pharmacy-overview-dark-1440-chromium-win32.png | `8c20645230d84e3b8cbc7fdfe59ef9e878a71bc3981d6533b0a87b551a9f0e37` | `1d6472afc35705a1344ad7fd535099f92fc51f0b45b28c1fb3d4bfddcacd7573` | `6dacd26f8ff42311023ea1110b58cdc68d84072f5fe6993c84afebe24c70c227` |
| pharmacy-overview-light-1440-chromium-win32.png | `62b07c0b54acebbfdf736501ac1084718a659597e86cc09855edbbf73a7e9b2a` | `1d61172201b102387f017a30e75c2238311e81eaff544e177a37364bc4e82810` | `3420e9710fe3e3f37d688559b936433877a8bebc4a88240b626f9a1401930b18` |
| pharmacy-settings-dark-1440-chromium-win32.png | `0db76b6d30ae2b842bd51c445b1c9f89bdca5d03a01e9e62686b6aeb43103c3d` | `df08a65de146935580905897844d056df048997f14b3aeae39e3484b58f25fef` | `dc23c962d703b1be120a051a282abf05d0872eaf1e753ecdbddee229c45bf911` |
| pharmacy-settings-light-1440-chromium-win32.png | `c72a925c4c00ea7262176c8ad49e9c08366ac668726c0cf1f623f3d718ecc88f` | `e1fb626dcc79a831885be58ef2cff1e197e1a5ea0b60a324eded58b4c63aeabe` | `141f020a6f7644f48da6a765252f1f97b5999a4fcfe88b495b7800231e0a10c5` |
