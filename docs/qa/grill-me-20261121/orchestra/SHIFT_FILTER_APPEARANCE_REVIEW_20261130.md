# Shift-filter appearance review — 30 November 2026

Mode: Light Senior Review of the two failing Windows desktop filter captures.

The next 24-hour filter is an approved owner requirement (answer row87). Its separate control makes the rolling scheduled-start interval distinct from the urgency flag. The implementation adds one pill below Urgent only when the two controls do not fit in the filter column.

## Immutable evidence

- Candidate 00eabc49a259c6506d65dd942570861928f5f4bd and approved-main 25ef200f0c32b2b6fc764a4d05a648b604038794.
- Workflow 46370061773: Windows appearance job 141684581535. The comparison failed exactly the two 1440px light/dark date-input geometry assertions; both 390px captures passed.
- Approved-main artifact 15353948522, ZIP SHA-256 20758508a022f7d10a68bf82090642e4f65c1f9a45d03801ec8e4dd1c5256af4.
- Separately captured proposed-reference artifact 15354053171, ZIP SHA-256 9a46d675ebf3c4fcc4993b5335ab3093694ff23c21f6e7bebdfc2a4d0703ddf9. The reviewed PNGs come from that dedicated capture job, not a regenerated local browser or an automatically accepted failed test.
- Both full-size desktop themes were visually inspected against the independently captured approved-main images. Both 390px images are pixel-identical. The full viewport to the right of the filter column is unchanged. Raw changed desktop pixels are confined to the new control/lower filter contents plus 16 (light) / 21 (dark) small sidebar rasterization pixels; those small pixels were quantified separately. At the existing pixelmatch threshold0.2, there are zero changed pixels outside the affected filter rectangle in either desktop theme. That rectangle was used for analysis only; no regression-test exclusion was added.

## Assessment and narrow disposition

The additional Starts within 24 hours pill is readable, visually separate from Urgent only, and uses the existing filter control styling. Job role, employment type and dates move down by 42.796875px. Their spacing, borders, labels and widths are retained. There is no overlap, missing result content, changed navigation layout or mobile regression. The date inputs are lower in the scrollable filter panel; source controls and all field interactions remain present.

A second senior reviewer independently opened all four before/after desktop images and agreed that the new control and consistent row growth introduce no overlap, truncation or horizontal overflow. Below-fold geometry remains an explicit test obligation. The two intentional desktop references are accepted for engineering regression comparison. This is not owner release approval, installed-device acceptance, or a claim that a later hosted run has passed. The unchanged low contrast in the dark global header remains outside this filter-only disposition.

The original main reference capture still runs. A separate checksum-pinned script then applies exactly these two reviewed desktop PNGs. The other 22 references remain as before (including the separately reviewed four chat references). The date-input fixed positions become 964.9375 and 1014.9375 with unchanged x 386, width 278, height 40; normal Windows acceptance must verify both positions. No tolerance, glyph mask extent, viewport, skip, readiness assertion or zero-pixel comparison is relaxed. The script never reads current candidate screenshots to select a baseline and rejects extra filenames, missing provenance and altered image hashes.

Final hosted Windows comparison on the published combined source is still required.
