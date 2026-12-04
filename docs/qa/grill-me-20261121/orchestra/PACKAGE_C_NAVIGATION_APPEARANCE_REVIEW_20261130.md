# Package C cancellation navigation — inspected Windows appearance

## Disposition

The ten desktop reference changes are accepted for engineering regression comparison. They represent the already implemented **Cancellations and incidents** navigation entry on worker and owner dashboards. They do not certify final release readiness, physical devices, accessibility compliance or a future hosted run.

## Immutable evidence

- Candidate `974c4dbaeba670f857674a702d6ee36d7ff0692d`; the diagnostic metadata records synthetic merge `ddd71a5644eb44426494cbaa0a67f8bd5280b821` and source checkout `974c4dba` separately.
- [Windows appearance job 141849686423](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46419204825/job/141849686423), artifact `15378024934`, 113,733,109 bytes, SHA-256 `6a5d649a2366f88c8046d6bfa994a48d7e28075a8641b945a748cd231f78bad6`.
- The original approved-main artifact `15378361373`, captured from `25ef200f0c32b2b6fc764a4d05a648b604038794`, has SHA-256 `fad4758747edc07e890da3e6c7bde8b6c46d6738698f6057da42a6fbd514833f`.
- Every selected original image, its hash, expected-image hash and comparison bounds are recorded in `frontend_web/e2e/reviewed-appearance/cancellation-navigation-20261130/manifest.json`. The selected PNG bytes are copied unchanged from the artifact. Invoice-list images are the exact `actual` attachments in its JSON diagnostic.

## Visual and source review

Actual and expected light/dark desktop images were inspected for chat, invoice review, pharmacy overview and pharmacy settings. Both full invoice-list captures and their original references were also inspected. The new cancellation entry occupies its intended navigation row and moves the Discover group down. Existing main content, invoice amounts and actions, settings, chat messages and composer retain their positions. The existing scrollable navigation and fixed Logout control remain present. Native date-input geometry is unchanged.

Using the existing pixelmatch threshold of 0.2 and the existing date-glyph exclusions for invoice lists, all changed pixels fall within the sidebar: x=22–253 and y=742–896 for owner views, or y=791–896 for worker views. There are **zero changed pixels outside the sidebar in all ten comparisons**. Counts are 941/1,014 for light/dark chat and invoices, 857/1,042 for invoice review, and 1,332/1,454 for pharmacy overview and settings. This bounded comparison is diagnostic evidence only; the live regression gate continues comparing the complete screenshots.

The navigation source already exposes this route to workers and authorized pharmacy personas. Existing actual route/navigation controls in `src/features/cancellations/routes.test.mjs` require the protected route and pharmacy scope. Removing the entry merely to match an old reference would make the completed workflow harder to reach.

Pre-existing dark global-header contrast is outside this reference delta and is not newly accepted as accessibility compliance. The 390px references remain untouched because their screenshots do not show the collapsed desktop sidebar.

## Narrow application and verification

The immutable main reference is still captured and uploaded first. Existing reviewed chat and shift-filter overlays still run. The additional script applies only these ten inspected, checksum-bound desktop images afterward. It checks exact names, source/run/artifact identities, image hashes and the existence of the original references before writing any file. It never captures current output, updates references automatically, changes viewport/date geometry, increases tolerance, skips a test or masks the new navigation.

Local checks validate the artifact archive digests, all selected image digests, image dimensions and complete recorded comparison bounds. `node scripts/apply-reviewed-cancellation-navigation-appearance.mjs --check` passes. The exact Windows appearance workflow must run on the final integrated candidate; this record does not claim it has passed.


## Recovered original review reconciliation

The earlier authored review in original commit `5f4394b70` and its LF fix `fe16c3458775f27ffe5e5e0e4e3a339b597602f9` were recovered after this newer inspection. Their original review document is preserved unchanged as `M08_CANCELLATION_NAV_APPEARANCE_REVIEW_20261130.md`; its original checksum-pinned manifest is archived unchanged at `evidence/package-c-20261130/appearance-recovered-original-manifest.json`. That review describes source `e4c05826` and run `46414445560`, not the newer source tested here.

Seven reviewed actual PNGs are byte-identical between the two independent runs. The three different files are chat-light, invoices-dark and pharmacy-settings-light; direct RGB inspection detects small raster differences, but comparison using the unchanged existing threshold and exact invoice native-date text rectangles yields **zero** differing pixels in every pair. No older PNG replaces this newer source's inspected pixels.

The valid original manifest-checksum, finite inventory, regular-file/size, PNG signature/IHDR/dimension and Windows LF protections are reused here. The diagnostic description is also preserved. Both original documents and artifact identities remain available. A freshly rendered approved-main capture is not required to have identical compressed bytes to a different prior run: normal source-bound capture and the unchanged visual comparison remain the gate, including their existing narrow date-glyph treatment. No comparison tolerance, mask, test or viewport was changed.
