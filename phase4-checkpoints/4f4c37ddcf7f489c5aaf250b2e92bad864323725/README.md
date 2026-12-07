# Improve contrast in the landing escalation illustration

Previous exact product source recorded in backup: `d7a35115c338e620e6704fbb46bf1ad150767023` (tree `054f1e3cc7cefab527eff90e734b44b434fd1421`).

New exact product source: `4f4c37ddcf7f489c5aaf250b2e92bad864323725`.

Expected tree: `15f4ee1d4c2b4d18b3bbb2e943aeb5d21c3d07fe`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Wave 105: make the escalation illustration readable and recognisably ChemistTasker

Source 4f4c37ddcf7f489c5aaf250b2e92bad864323725 from exact parent d7a35115. User rejected the previous green-heavy pairing. New cool blue-teal outer tint keeps the escalation area distinct from navy footer, while the pale lavender diagram and white controls bring back purposeful brand colours. The five active tiers use violet, blue-teal, warm amber, magenta and blue. Contrast holds through the whole diagram: inactive icon styling is subdued without dimming the group labels or numbers, and invitation labels use white on deep accent badges. Existing motion and keyboard interaction unchanged.

Production standalone Next TypeScript build; six Chromium profiles including 320px at 200% root text and 1440px, and three permanent Playwright regressions. In all six profiles computed contrast audit checked caption, legend, inactive map labels and numbers, both selected and unselected tier details, and white invitation text in all five badge states. Lowest tested text ratio 5.87:1, caption 9.39:1 against the darkest point of the lavender radial background. Measured with the actual CSS and SVG fills; no page-wide, WCAG conformance, device or staging claim. Matched 390px hero, app card, footer and 1440px footer screenshots were pixel-identical. Scoped landing change only, no extra count, no main merge or deploy.

Scope is the signed-out landing demonstration; no native or staging claims.
