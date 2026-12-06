# Compact Shift Breakdown visual reflow

Previous exact product source recorded in backup: `89000d53e15b72c84b5b39839687735153ad5e1f` (tree `0cf33df1acf78a90eb8d0fad681d0e56d9bd959e`).

New exact product source: `85a756fa19590fa1be7b0afa10985d3224c0aa6f`.

Expected tree: `6e7aaa2f9ab5086756e91069006f19623e8be541`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Compact Shift Breakdown visual repair

- Baseline: `f0b322ddc16f4c1f6f57c74496f9348232261486`; tested candidate: `8f29b7e96dea72b301a54be9cba097029533df96` (tree `981b6304d703ba30435651ee79e402c3e3d95756`).
- One layout change in the existing Vite Shift Breakdown row: existing MUI token-sized spacing uses flex gap and allows wrapping. Same labels, icon, colors, type, card, product logic, and destinations. No new dependency or route.
- Actual compact technician public shifts at 320×820 with 165% text: previous baseline badge crossed the owning heading row by 45.03 CSS pixels. Candidate has no heading overflow, no label clipping, and no horizontal page scrolling. Visual inspection confirms the same green badge sits below the calendar/heading without overlapping the card or hiding the label. The actual built fixture still uses keyboard to expand, Space-select just one date, and Enter to request synthetic interest; it waits for the fixture reply before showing Applied and restores exact state on reload.
- Actual authenticated pharmacist detail at normal desktop width (1440×900 dark): heading, healthy-expanded and keyboard-selected full-viewport images are byte-identical before/after. Settled Applied view differs by 14 pixels in a 2×26 edge outside the heading (x1196–1198); no general identical claim. Both candidate Chrome cases pass including the existing scoped label rule. Desktop baseline passes; compact baseline deliberately fails only the new header bounds assertion. Both production Vite builds pass. Exactly the two existing route keys (/dashboard/otherstaff/shifts/public and /dashboard/pharmacist/shifts/:id) are supplemental, no coverage increment.
- Existing repo guide and Impeccable Adapt inform natural reflow instead of scaling down text or removing the badge. All fixture data is synthetic and loopback; no new evidence for booking, deployment, full journey or device acceptance.


Product and fixture files match the isolated tested source. Existing routes only; unrelated Web draft code is not involved in this surface.
