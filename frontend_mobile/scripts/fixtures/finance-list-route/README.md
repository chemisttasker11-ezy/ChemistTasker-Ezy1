# Expo finance directory entry checks

From the repository root, after normal frontend dependency installation and Shared Core build, run
`node frontend_mobile/scripts/fixtures/finance-list-route/check.mjs`. Set `CT_CHROMIUM_PATH` for Playwright-compatible Chromium, `CT_FINANCE_LIST_EVIDENCE` for PNG captures, or `CT_FINANCE_LIST_CASE` for a single scenario. The fixture listens on loopback port 47835; shared-worktree installations can provide `CT_FINANCE_LIST_WORKSPACE`.

Mounts the three actual authenticated Expo customer, item and expense list wrappers and their existing Finance and creation destinations with React Native Web. Reads use the real Shared Core transport with in-memory synthetic GET responses; the browser blocks external traffic and the transport refuses all mutations. It checks confirmed empty destinations, held retry, access refusal and stale-account retirement at real routes. The `--baseline` mode characterizes the old list on the unchanged product source using the same fixture. This is not native installation, real account access, invoice or expense creation, external ABN lookup, CSV export or payment evidence.
