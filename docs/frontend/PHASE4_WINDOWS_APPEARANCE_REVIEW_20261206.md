# Phase 4 Windows appearance reference review

Review source: `a10b58013ef224c768ff0dc34cf7603821d797cf`, tree `6d735ca5d89c6e48d50bc8cbd6bd3ca1287c06f6`.
Windows Chromium artifact: [frozen proposal run 47652370657, artifact 15988433622](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/47652370657/artifacts/15988433622).
Source archive SHA256: `fef1c4eb7da22fcf491abeaae899faabb799f173f98d91c9913ff8f3ed80ca6b`.
Candidate manifest SHA256: `864b1c60fc6c9c2ce790fe3d8edff1d36b199f36bc947490f7806bc67156139e`.

The frozen Windows run produced 24 stable normal-screen captures, no skipped or flaky captures, eight date rectangles, and four scrolled date screenshots. This is a review of those exact stable bytes, not a reference generated from the moving pull request. The previous approved images, immutable capture scripts, readiness assertions and comparator thresholds remain in force; the per-case exceptions below are explicitly layered after all previous reference steps.

| Normal screen | Light 390 | Dark 390 | Light 1440 | Dark 1440 | Reviewed change |
| --- | --- | --- | --- | --- | --- |
| Invoices | Promote | Promote | Promote | Promote | Preserves counts, amounts, dates, filters and branding; small, intentional shared header spacing. |
| Invoice review | Promote | Promote | Promote | Promote | Clear amount hierarchy and readable two-row phone actions; same statuses, amounts and button intent. |
| Pharmacy overview | Promote | Promote | Promote | Promote | Preserves scope, identity, colour, card hierarchy and useful contextual actions. |
| Pharmacy settings | Promote | Promote | Promote | Promote | Both switches still visibly Off; scope, copy, labels and edit action preserved. |
| Chat | Keep existing | Promote | Promote | Promote | Stronger selected-list read hierarchy and accessible options; retains conversation, composer and official brand. Light 390 has zero comparison pixels against the existing approved reference. |
| Community shift filters | Promote | Promote | Promote | Promote | Same Community workspace and filter controls, readable five phone tabs, and real availability/notification actions on the empty state. |

Both desktop date fixtures were reviewed in both themes with the standard candidate viewport and, for Community, scrolled directly to both date fields. The From/To labels, separate controls, calendar icons, widths and spacing are legible in both themes. Native placeholder glyph variability is pre-existing; the existing narrow mask stays unchanged.

| Desktop date view | Before (two y coordinates) | Reviewed (two y coordinates) | Unchanged x, width, height |
| --- | --- | --- | --- |
| Invoices | 594 / 594 | 597.140625 / 597.140625 | 1033 / 1215, 170, 40.125 |
| Community | 964.9375 / 1014.9375 | 968.078125 / 1018.078125 | 386 / 386, 278, 40 |

The +3.140625px move matches the shared PageHeader font and subtitle spacing changes. This moves the expected origins, not a tolerance; no axis is ignored, and the date glyph region size, per-channel threshold, and zero permissible comparison pixels stay unchanged. The original comparator and its previous guards remain byte-identical on disk in the repository. The exact four coordinate values are applied only in the disposable Windows comparison worktree after the old checks run.

As a bounded repeat, the Windows candidate captures from [the previous run 47636875915](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/47636875915/artifacts/15982557347) and the new run compare with zero perceptually different pixels in each of the 23 changed cases at the existing comparator setting, with **no additional masking or tolerance**. The unchanged light 390 chat remains an independent control. Earlier approved references remain available, and the normal Windows gate still has to pass. This review is not installed-device acceptance or merge approval.
