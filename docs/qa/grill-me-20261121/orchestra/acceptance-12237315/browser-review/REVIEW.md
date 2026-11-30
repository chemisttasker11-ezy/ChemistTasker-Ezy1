# Current-candidate browser evidence review

Source: `122373156634b4ba0ec309bf20a4166eef00022a`; tree
`8f92730f5f63d37a80501aabf275074606816727`.
[Frontend run 46502618766](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766).
All three reviewed job logs record checkout of this exact head. Full machine
receipts, archive digests, screenshot hashes and source comparisons are in
[review.json](review.json).

## Executed browser results

| Job | Observed result | Evidence boundary |
| --- | --- | --- |
| [Windows appearance 142144372106](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/job/142144372106) | Candidate comparison: **24 passed, 0 skipped, 0 unexpected, 0 flaky**, 41.9 seconds. | Separate reference capture: 24 passed against immutable approved main `25ef200f0c32b2b6fc764a4d05a648b604038794`; not added to candidate counts. Existing reviewed chat/filter/cancellation references are applied by the established workflow. Failure-only image emission was correctly skipped after comparison success. |
| [Vite Playwright 142144372206](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/job/142144372206) | **251 selected: 221 passed, 30 skipped, 0 unexpected, 0 flaky**, approximately 4 minutes. | Exact skip annotations were decoded from the retained Playwright report; details below. One real-stack handoff test is grep-excluded and is not part of the 251 or the 30 skips. |
| [Live Vite → Next 142144371634](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/job/142144371634) | Next login selection: **22 passed, 1 skipped**, 51.7 seconds. Separate actual cross-origin navigation: **1 passed, 0 skipped**, 2.6 seconds. | The one login skip is the Vite-only cross-tab broadcast case. The live navigation opens the running Next public home from the real Vite dashboard logo. API fixtures still bound much of the login coverage; this is not a production-authentication claim. |

The 30 Vite skips are exactly 24 Windows-only appearance cases, three Next hub
cases, two seeded-stack cases and one live Next navigation case. The Windows and
live-Next companion jobs execute their applicable cases. The subsequent
[isolated browser review](../full-review/README.md) verifies that both seeded
cases passed on the same candidate and records all skip companions. Separately,
`real Next login hands off to Vite and preserves the canonical Django session`
is grep-excluded, outside both the 251 selected and 30 skipped counts. Its
standalone F07 slice was not executed on this candidate; no current-source pass
is claimed. Cohort counts are not summed across jobs.

The Windows job also emitted its existing nonfatal warning for proposed
`CANNABIS.png` and `INVENTORY_CONTROL.png` rasterisation differences. This review
does not approve those generated assets or change tracked artwork.

## Four candidate images directly inspected

Artifact `15419922541`, `shift-centre-proposed-windows-baselines`, ZIP SHA256
`6dfc4929d071d4722352770695dc089a30d512ad19756317ba0e9fd79ac74d67`
was independently verified. Its eight PNG entries are four distinct actual
captures and four byte-identical proposed-reference copies. The four actual
captures were each viewed individually:

| Image | Observed result |
| --- | --- |
| [Light 390 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/artifacts/15419922541) | Header, scope selector, navigation tabs, sort, zero-results message and reset action are readable. No obvious horizontal clipping or overlapping controls in this captured viewport. |
| [Dark 390 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/artifacts/15419922541) | Main content and controls are readable. The pale header keeps the mobile logo readable. Desktop title/sidebar elements are absent at this width. |
| [Light 1440 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/artifacts/15419922541) | Sidebar, header, filters, tabs and empty-state controls are readable without obvious overlap in this captured viewport. |
| [Dark 1440 × 960](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/artifacts/15419922541) | Main content and actions are readable, but header workspace/page text is nearly invisible against its pale background; the navy sidebar logo text also blends into the dark sidebar. See the open finding below. |

These are synthetic-pharmacist Shift Centre zero-result views, with a fixed test
clock. They do not establish every role, populated state, interaction or page.
Proposed captures are evidence for inspection, **not approval of new goldens**.

## BROWSER-DARK-001 — existing desktop dark-theme contrast

**Open visual/accessibility finding; not introduced by this C correction.**
The [approved-main dark desktop capture](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766/artifacts/15418478734)
shows the same defects. Its source is the immutable `25ef200f` checkout, retained
in artifact `15418478734`; ZIP SHA256
`2056b24ea8279e34203fc71a6d8172932003f77e06e200378da70a68afba6522`
was verified before inspection.

The entire top 86 pixels, the workspace-title region and the sidebar-logo region
are **pixel-identical** between that reference and the candidate. The two layout
components, theme source and logo asset also have identical Git blobs between
approved main and `12237315`. The normal appearance comparison therefore passes
while preserving this pre-existing visual defect; passing that comparison does
not close the finding.

Affected observations and source:

- `header`, containing **Internal Workspace** and **Community Shifts**:
  [DashboardTopShell.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/122373156634b4ba0ec309bf20a4166eef00022a/frontend_web/src/layouts/DashboardTopShell.tsx)
  hardcodes `rgba(255,255,255,0.93)` behind dark-mode pale text. The title region
  is desktop-only. The legacy dark-mode Typography inheritance rule in
  [sleekTheme.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/122373156634b4ba0ec309bf20a4166eef00022a/frontend_web/src/theme/sleekTheme.tsx)
  also makes the caption inherit the pale foreground.
- `aside[aria-label="Dashboard navigation"] a[aria-label="ChemistTasker home"] img[alt="ChemistTasker"]`:
  [DashboardSideNav.tsx](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/122373156634b4ba0ec309bf20a4166eef00022a/frontend_web/src/layouts/DashboardSideNav.tsx)
  uses the same transparent navy-text logo on the dark `--ct-surface-bg`.

This is actual application theme styling in a synthetic-data scene. The harness
sets the ordinary `ct-theme-mode=dark` preference; `ColorModeProvider` reads that
same preference in product use. The API fixture supplies data and does not inject
replacement theme CSS. No new interactive browser reproduction is claimed here.

### Bounded follow-up proposal — not implemented

Preserve the current header dimensions and pale surface, and give its desktop
title region a readable dark-mode foreground that accounts for the existing
Typography inheritance. Add a light backing only to the existing sidebar logo
link. This can retain navigation, mobile header/logo behavior, brand pixels and
general typography. A broader dark header is another option, but it must also
protect the mobile navy-text logo's contrast; simply changing the header
background would introduce a new problem.

Verify the actual computed foreground/background and inspect new light/dark
desktop/mobile captures, including the collapsed sidebar, before any reviewed
reference update. Do not merely overwrite the screenshots to make the visual
gate pass. The frozen candidate, comparator, tracked goldens and artwork are
unchanged by this read-only review.

## Screenshot evidence location

Binary screenshots are retained in the existing GitHub Actions artifacts linked
above. This repository record publishes inspected findings and image/archive
hashes, with no screenshot copies. Automatic approval review rejected a proposed
screenshot upload because its full contents could expose internal or test data;
the text-and-existing-artifact record is the safer publication alternative.
