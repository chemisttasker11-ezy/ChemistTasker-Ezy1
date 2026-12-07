# Polish public landing typography, navy footer and escalation demo

Previous exact product source recorded in backup: `3534d3e8d782366a2b1cb311b33fffd3500addb3` (tree `4e2dfb9e0eed8f648c5c30c7d66a4dbbebbe7556`).

New exact product source: `7726afca144677e1a5c1c5eaf852557bbbdaa2de`.

Expected tree: `155a457956f97829f8ad74a448aa5ea8edd7b3bb`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Wave 103 Public landing: typography, positioning and navy

Source 7726afca144677e1a5c1c5eaf852557bbbdaa2de from Wave 102 parent 3534d3e8. Production Next standalone build including TypeScript passed. Six real Chromium 153 browser profiles at 320, 390, 800, 1024 and 1440px, including 320px at 200% root text; three focused Playwright regressions also passed. At 320/200%, the old page scrolled to 370px; the candidate stays at 320px. Headline and role links can wrap, the value strip stacks when larger text needs room, and the hero no longer jumps to an oversized 73.6px heading at 800px (now 62.4px). The matched 390px and 1440px hero screenshots are pixel-identical. Initial placement and photos, palette, illustration and layout at those healthy widths remain unchanged.

The landing footer and pricing footer resolve to the same #07152F surface token. It extends edge-to-edge; the dark original wordmark stays legible on its light backing rather than losing the artwork, and the scoped public links retain generous touch targets and cyan keyboard focus. Pricing navigation worked from the footer in all profiles. The escalation demo has the same navy family with a retained violet glow, branded tier accents and 15px supporting text (formerly 12px). Reduced motion starts paused, keyboard selection reaches the last tier and changes the displayed caption. Tier logic, timing, animation code, auth and destinations were not changed. Region captures hide the sticky header solely for screenshot readability; the committed tests also ran with it present. No new route credit, no cosmetic redesign to the approved Boards, no staging, no main merge or deployment.

No staging, production deployment or main merge. The browser scope is the signed-out landing page, explanatory demo and pricing footer colour cross-check, not complete public or installed acceptance.
