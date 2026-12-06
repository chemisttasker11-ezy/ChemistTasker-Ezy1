# Wave A kiosk feedback and shared attendance design QA

Previous exact product source: `f21f2f5db1476b20f513d10c824375ca7006121f`.

New exact product source: `8f5989f99dadec87dcfb968060a16519a08d436d`.

Expected tree: `fef9bbc243be2ca3a89cc7d9cd9a533333e54a58`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Kiosk synthetic renderer: unknown attendance feedback sits 9px above Confirm at terminal size and 640/150% enlarged text (before 461/465px away), styled as clear uncertainty and retains manager-before-retry wording, accessible description and live alert, same capture handlers. Matched healthy controls pixel-identical. 23 built Chromium and scoped axe, 71 focused Node, kiosk TypeScript passed. Separate pre-existing manager VM failures reproduced unchanged on both revisions and not credited. Independent visual QA in shared Vite fixture only: both distinct attendance controls remain visible, keyboard actionable and at least 44px at 320/200% in both light and dark, no reduced-motion animation or accidental form submit; 11 Chromium and 12 pixel-identical established controls. Actual manager route remains separate. No new product route or installed sign-off.
