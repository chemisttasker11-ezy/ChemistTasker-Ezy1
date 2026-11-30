# Fresh browser and appearance review

Source `2dda5d155c578cf191db422968598e6308ef23d8`, tree
`038830417a93d107b3c5e063c14e0e1a8b9fe032`.
[Frontend E2E run 46512037927](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927)
completed successfully. The actual job checkouts and retained reports identify
this source. All seven artifact ZIP SHA256 values were independently verified;
the [machine receipt](review.json) records those checks and the actual results.
No earlier candidate's pass is transferred here.

## Executed results and their limits

| Cohort | Fresh result | Interpretation |
| --- | --- | --- |
| Windows appearance, job `142177652888` | **24 passed**, zero skipped/unexpected/flaky; 38.3 seconds | Candidate comparison against the workflow's established reviewed references. Separate immutable approved-main capture also passed 24 cases in 49.3 seconds; those are not added to candidate totals. |
| Vite Playwright, job `142177652657` | **251 selected: 221 passed, 30 skipped**, zero unexpected/flaky | Exact skip annotations were decoded from the retained HTML report. |
| Live Next login, job `142177652150` | **22 passed, 1 skipped** | Includes the three Next hub account/draft/capability cases. The single skip is the Vite-only login broadcast case, which the Vite report marks passed. |
| Live Vite → Next navigation, same job | **1 passed**, zero skipped/unexpected/flaky | Opens the running Next public home from the actual Vite dashboard logo. |
| Proposed Shift Centre captures, job `142177652633` | **4 captured successfully**, 27.1 seconds | Proposed screenshots for inspection; this does not approve new goldens. |

The 30 Vite skips comprise 24 Windows appearance cases, three Next hub cases,
one live-navigation case and two seeded-stack cases. **All 30 have observed
same-source companion execution.** The two seeded cases passed in the fresh
[authenticated-web job `142177657994`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039502/job/142177657994),
with zero skipped, unexpected or flaky results and one attempt each. Its artifact
`15423404835` was independently verified against ZIP SHA256
`8715f21dd57636493516a2f2486d096d15705bb8fe3cc2cc50f03b20127a2b3f`;
the report identifies exact `2dda5d15` source. Separately, the F07 real Next login handoff
case is grep-excluded, outside the 251 selected and 30 skipped counts. No
standalone current-source F07 execution is claimed by this review.

The wiring artifact is an informational main-to-candidate inventory: 65 changed
pages, seven removed global entries, 122 added entries and 45 migrated-copy drift
entries. Successful artifact generation does not approve each change or imply
zero differences. These cumulative differences are not labelled new defects in
this bounded recovery. The 67 proposed artwork PNGs remain unapproved; direct
byte comparison confirms that only `CANNABIS.png` and `INVENTORY_CONTROL.png`
differ from the tracked assets, matching the workflow's warning.

## Actual screenshots inspected individually

The fresh snapshot artifact `15423452876` has ZIP SHA256
`332bf342cc8ea93a4fda1f15beaacee1a70a0ab9505ac7464431df028e6f46f2`.
Its four actual captures and four proposed-reference copies are retained by the
workflow. Each actual image below was directly viewed:

| Capture | Finding |
| --- | --- |
| [Light 390 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927/artifacts/15423452876) | Header, navigation, sort and empty-state action remain readable, with no obvious overlap or horizontal clipping in this viewport. |
| [Dark 390 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927/artifacts/15423452876) | Main controls and content remain readable; the pale mobile header keeps the navy logo readable. |
| [Light 1440 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927/artifacts/15423452876) | Sidebar, header, filters and empty-state action remain readable without obvious overlap. |
| [Dark 1440 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927/artifacts/15423452876) | Main content is readable. Workspace/page header text is nearly invisible on its pale surface, and the navy sidebar logo blends into the dark sidebar. Finding remains open below. |

These scenes use synthetic pharmacist data, a fixed test clock and zero results.
They do not establish all roles, populated states or pages. Proposed captures
remain evidence for review, not approval to replace the tracked goldens.

## BROWSER-DARK-001 — open inherited desktop contrast defect

The fresh [approved-main dark desktop capture](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037927/artifacts/15423204011)
was also directly inspected. Its immutable source is
`25ef200f0c32b2b6fc764a4d05a648b604038794`; the fresh reference artifact
`15423204011` has verified ZIP SHA256
`977c0034216927aebe9935e509f359cefb5d0da3dfe7106897e57501d766128a`.

Exact **RGB pixel bytes** match between current candidate and approved main for
the full top 86 pixels, desktop-title region and sidebar-logo region. The whole
images differ elsewhere, so this is a bounded comparison. The two layout
components, theme file and logo also have identical Git blobs in the two
immutable sources. Passing the established appearance comparator therefore
preserves this existing defect; it does not close the finding.

Affected product styling:

- [DashboardTopShell.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/2dda5d155c578cf191db422968598e6308ef23d8/frontend_web/src/layouts/DashboardTopShell.tsx): pale `header` surface behind dark-mode pale workspace/page text. The desktop title is absent at 390 pixels.
- [sleekTheme.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/2dda5d155c578cf191db422968598e6308ef23d8/frontend_web/src/theme/sleekTheme.tsx): legacy dark-mode Typography inheritance contributes to the pale caption foreground.
- [DashboardSideNav.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/2dda5d155c578cf191db422968598e6308ef23d8/frontend_web/src/layouts/DashboardSideNav.tsx): the existing transparent navy-text logo is displayed on the dark sidebar surface.

The harness selects ordinary `ct-theme-mode=dark`; product theme styling handles
that preference. API fixtures supply scene data and do not inject a replacement
theme. A bounded follow-up can give the desktop title readable foreground styling
and add a light backing to the existing sidebar logo link while preserving
mobile behavior and layout dimensions. New computed-style checks and inspected
light/dark desktop/mobile captures should precede any reference update.
No product, artwork or golden edit was made in this review. This fresh browser
evidence review is complete; the open contrast finding and broader launch
requirements are not thereby accepted or closed.

## Screenshot evidence location

Binary screenshots are retained in the existing GitHub Actions artifacts linked
above. This repository record publishes inspected findings and image/archive
hashes, with no screenshot copies. Automatic approval review rejected a proposed
screenshot upload because its full contents could expose internal or test data;
the text-and-existing-artifact record is the safer publication alternative.
