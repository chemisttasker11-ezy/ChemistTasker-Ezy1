# Wave A Expo worker attendance correction polish

Previous exact product source: `265a260fc2fbecb1ac37907c0562ebf71d935280`.

New exact product source: `f21f2f5db1476b20f513d10c824375ca7006121f`.

Expected tree: `07cc3a5d95def7cc52f3d0306617995b05fc998b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact Expo /attendance/corrections/new mounted in Chromium with synthetic worker and the existing app wrapper/components. 10 baseline and 10 candidate in local React Native Web at 390 and 320 with 160% simulated text. Loading, failed/malformed, true empty and ready distinct. Existing timesheet selection, dates, status and detail destination unchanged; manager review and true-empty invoice guidance preserved. Retry only re-reads same list and is keyboard operable; other row consumers retain existing behavior. Paired narrow images confirmed pharmacy names wrap fully, 44px controls, no overflow; four scoped axe runs green and independent visual review GO. 80 focused Node contracts and Expo TypeScript passed. No new permission, payroll decision, booking write, actual installed-device or full journey claim.
