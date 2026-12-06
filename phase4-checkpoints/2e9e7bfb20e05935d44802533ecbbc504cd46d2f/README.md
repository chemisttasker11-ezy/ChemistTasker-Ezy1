# Offer next steps on malformed public reference invitations

Previous exact product source recorded in backup: `517d94ca99d3f9d440c6a7d0c16ee04aa05fe789` (tree `7deb54a5b5121aaf6cb45dbb24b507a52481b101`).

New exact product source: `2e9e7bfb20e05935d44802533ecbbc504cd46d2f`.

Expected tree: `3b2debb043c7334c1a19be2a620c6d3061d1b8b8`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

### J01: Public reference link recovery

Isolated candidate `9385303ef51ac94e94f28bcd2de1462656785f76` (tree `3b2debb043c7334c1a19be2a620c6d3061d1b8b8`), based on `517d94c`. Vite remains on its previous path. No backend change.

Malformed Next questionnaire and decline links now tell the invited referee to open the complete original link or ask the inviter for a replacement, with a direct Contact support fallback. Validation happens before waiting for the independent account lookup. The link opens the site's own contact page without carrying the reference token in either the destination or the Referer header. No reference request, response write, candidate data or server details are exposed in this state. The missing-token component fallback was also covered by focused tests; no extra URL route is claimed for that fallback.

Production Next build and TypeScript passed. Focused contracts passed 53/53 including signed-link and account-bound authority, terminal states, and no Vite change. Actual production browser: 12 candidate and 12 matched baseline renders, using two real URL routes, two widths (390 and 1440), and three read-only synthetic states. All four malformed candidate renders sent zero reference requests and navigated by keyboard to the real contact page without a Referer. All eight existing healthy and expired state pairs were pixel-identical. Public logo, color, gradients, fonts and layout were retained, with no overflow at either width. No live providers, user data, reference mutation, full journey acceptance, merge or deployment. Baseline production build `a62a57e`: same reference sources and shared shell as `517d94c`; intervening Next changes apply only to public blog/news articles.

Root reviewed compact candidate and healthy control, and integrated to the exact tested tree without other source changes. The published workbook already credits both exact routes; both entries add proof depth only.
